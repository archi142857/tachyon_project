// 12. 구글 캘린더 실시간 양방향 연동 (담당: 서버 세션 · 11-18 사람 "구글/노션 캘린더랑 연동되어서 실시간으로 둘 다 반영되게 해줘")
//
// 노션 캘린더는 API가 없고 연결된 구글 캘린더를 그대로 보여 주므로, 구글 기본 캘린더(primary)와 맞추면 노션에도 보인다.
//
//   GET    /api/gcal           (로그인) → { ready, linked, error, pulled_at }   ready = 표·비밀값이 있어 연결할 수 있음
//                             error = 'reconnect'(토큰이 죽어 다시 연결) · 'failed'(그 밖의 실패, 원문은 서버에만) · null
//   GET    /api/gcal/connect   (로그인) → 구글 동의 화면(calendar.events 권한, 오프라인 토큰)
//   POST   /api/gcal/app       (로그인, 안드로이드 앱) → { url: …/api/gcal/connect?t=<2분짜리 서명 표> } — 11-20 사람 "원터치로"
//                             앱 안 화면(WebView)은 구글이 동의 화면을 막아서 폰 브라우저(Custom Tab)로 연다. 그 브라우저에는
//                             로그인 쿠키가 없으니 표로 누구인지 알리고, 끝나면 tachyon://gcal?r=ok|… 로 앱에 돌아간다(native.js).
//   GET    /api/gcal/callback  → refresh 토큰을 잠가 저장 → 처음 맞추기 → /?gcal=ok|denied|scope|state|google|config|server|db_limit
//   POST   /api/gcal/push      (구글이 부름, 로그인 없음) 바뀜 알림 → 바로 맞추기
//   POST   /api/gcal/sync      (로그인) 지금 맞추기(화면에 돌아올 때) → GET과 같은 상태 + changed(받아서 바뀐 일정 수, 맞췄을 때만)
//                             실패해도 500 대신 그 상태(error). 30초 안에 다시 부르면 구글에 다시 묻지 않는다
//   DELETE /api/gcal           (로그인) 끊기: Tachyon이 넣은 구글 일정 지우기 · 알림 끄기 · 토큰 폐기 → { linked: false, cleaned }
//                             cleaned false = 구글에 남은 Tachyon 일정이 있을 수 있음(화면이 '직접 지워 주세요')
//
// 맞추는 법
// - 구글 → Tachyon: 알림 채널(events.watch)이 바뀔 때마다 /api/gcal/push를 부른다 → updatedMin 뒤에 바뀐 것만 받는다.
//   구글에서 처음 보는 일정은 source 'google'(ext_id = gcal_id = 구글 일정 id). 하루 한 번은 기간 전체를 받아 빠진 것을 지운다.
// - Tachyon → 구글: 쓰기 요청이 끝날 때마다(index.js) 기간 안 일정의 지금 내용을 마지막으로 맞춘 내용(gcal_seen)과 견줘
//   넣기·고치기, 지운 일정은 트리거가 gcal_gone에 남긴 id로 구글에서도 지운다. 구글 batch(한 요청에 50개)로 보낸다.
// - 넣는 것: 8_calendar_feed와 같다(구글·애플·네이버·폰 캘린더에서 온 것 빼고). 할 일은 안 넣는다(구독 주소에 마감이 남음).
// - 둘 다 바뀌면 칸(이름 · 시각 · 장소)마다 Tachyon에서 바꾼 칸이 이긴다: 고칠 때 지난번 맞춘 것과 달라진 칸만 보내고,
//   구글에서 바꾼 나머지 칸은 다음 받기 때 받아 온다.
// - 기간은 수집기와 같은 지난 30일 ~ 앞으로 6개월.

import { seal, unseal, b64url, utf8 } from './lib/secret.js';
import { getCookie, cookie } from './lib/auth.js';
import { readFlow, signFlow } from './1_login.js';
import { json, fail } from './lib/http.js';
import { dbProblem } from './lib/dberror.js';
import { kstIso, kstDate, kstMidnight, DAY_MS } from './lib/time.js';
import { syncWindow, deviceTwinCleanup } from './2_collect_ics.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const CAL = 'https://www.googleapis.com/calendar/v3';
const BATCH = 'https://www.googleapis.com/batch/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const STATE_COOKIE = 'tachyon_gcal';
const APP_RETURN = 'tachyon://gcal'; // 앱(app/README.md)이 받는 주소 — 로그인과 같은 tachyon:// 칸
const TICKET_SECONDS = 120;
const now = () => Math.floor(Date.now() / 1000);
export const SKIP = ['google', 'apple', 'naver', 'device']; // 넣지 않는 출처(그 캘린더에 이미 있음). 8_calendar_feed 구독 주소도 이것을 뺀다
// 이 일정(events)과 같은 일이 구글 연동으로 받은 구글 일정에 있다: 같은 날 + 이름이 서로를 품음(띄어쓰기 무시). (user_id, start) 색인으로 그날만 본다
const GOOGLE_TWIN = `EXISTS (SELECT 1 FROM events x WHERE x.user_id = events.user_id AND x.source = 'google'
    AND x.start >= substr(events.start, 1, 10) AND x.start < date(substr(events.start, 1, 10), '+1 day')
    AND (instr(replace(x.title, ' ', ''), replace(events.title, ' ', '')) > 0 OR instr(replace(events.title, ' ', ''), replace(x.title, ' ', '')) > 0))`;
const TC_ID = /^tc[0-9a-f]{30}(_|$)/; // Tachyon이 정한 구글 id('tc' + 16진 30자, push)와 그 반복 회차. 구글이 만든 id도 'tc'로 시작할 수 있어 모양 전체로 본다
const PER_RUN = 200; // 한 번에 보내는 넣기·고치기·지우기(batch 4번). ponytail: 나머지는 다음 쓰기·30분 Cron이 잇는다
const USERS_PER_CRON = 3; // 한 사람에 외부 요청 3~12개·DB 질의 약 14개 → 무료 요금제 한 번 50개 안. ponytail: 사람이 많아지면 Cron을 자주
const WAIT_MS = 15000; // 구글 요청 하나를 기다리는 한도: 늦게 답해도 화면 · 끊기 · Cron이 끝없이 붙잡히지 않게(넘으면 일시 오류 → 다음에 다시)

export async function handle(request, env, ctx, user) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '/api/gcal/push') return onPush(request, env, ctx);
  if (path === '/api/gcal/callback') return finish(request, url, env, ctx, user);
  if (path === '/api/gcal/connect' && url.searchParams.has('t')) return startFromApp(url, env);
  if (!user) return fail(401, '로그인이 필요해요');
  if (path === '/api/gcal/connect') return start(url, env, user);
  if (path === '/api/gcal/app' && request.method === 'POST') {
    const t = await signFlow(env, { gcal: user.id, exp: now() + TICKET_SECONDS });
    return json({ ok: true, url: `${url.origin}/api/gcal/connect?t=${encodeURIComponent(t)}` });
  }
  if (path === '/api/gcal/sync' && request.method === 'POST') {
    // 맞춘 뒤의 상태를 그대로 돌려준다(11-21): 끊긴 연결(error)이 '연결됨'으로 보이지 않게 — 화면이 한 줄로 알린다.
    // 실패는 sync가 gcal.error에 적어 두니 500 대신 그 상태로. changed = 받아서 바뀐 일정 수.
    // prev = 맞추기 전 받은 시각 — 그 사이 구글 알림 · 다른 기기가 받아 둔 것이 있는지 화면이 본다(Dashboard, 11-27)
    let changed;
    const before = await status(env, user.id);
    if (before.linked) {
      changed = await sync(env, user.id, { gap: 30000 }).catch((err) => console.error('구글 캘린더: 지금 맞추기 실패', err && err.message));
    }
    return json({ ...(await status(env, user.id)), prev: before.pulled_at, ...(changed != null && { changed }) });
  }
  if (path === '/api/gcal' && request.method === 'GET') return json(await status(env, user.id));
  if (path === '/api/gcal' && request.method === 'DELETE') return json(await disconnect(env, user.id));
  if (['/api/gcal', '/api/gcal/sync', '/api/gcal/app'].includes(path)) return fail(405, '그 방법으로는 안 받아요');
  return fail(404, '없는 주소예요');
}

// ── 다른 번호 파일이 묻는 것 ──────────────────────────────────────

const noTable = (err) => /no such table|no such column/i.test(String(err && err.message));

/** 연동 중인가(2_collect_ics: 구글 ICS 건너뜀 · 7_items: 구글 일정도 고치고 지움 · 8_calendar_feed: 일정 빼고 마감만). 표가 없으면 false.
 *  live = 끊긴 연결(error 'reconnect' — 다시 연결할 때까지 구글에 안 보냄)은 연동 안 한 것으로(8_calendar_feed) */
export async function isLinked(env, userId, { live = false } = {}) {
  try {
    return !!(await env.DB.prepare(`SELECT 1 FROM gcal WHERE user_id = ?${live ? " AND error IS NOT 'reconnect'" : ''}`).bind(userId).first());
  } catch (err) {
    if (noTable(err)) return false; // 원격 D1에 표를 넣기 전
    throw err;
  }
}

/** index.js가 쓰기 요청 뒤에 부른다: 바뀐 일정만 구글에 보낸다(바뀐 게 없으면 구글에 안 묻는다) */
export async function afterWrite(env, userId) {
  if (await isLinked(env, userId)) await sync(env, userId, { pull: false });
}

// ── 연결 ─────────────────────────────────────────────────────────

async function status(env, userId) {
  const ready = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  try {
    const row = await env.DB.prepare('SELECT error, pulled_at, channel_exp FROM gcal WHERE user_id = ?').bind(userId).first();
    const error = !row?.error ? null : row.error === 'reconnect' ? 'reconnect' : 'failed'; // 오류 원문(구글 HTTP 번호 · D1 글)은 내보내지 않는다
    // live = 구글 알림 채널이 열려 있다(구글에서 고치면 몇 초 안에 받는다). 아니면 화면에 돌아올 때 · 30분마다만
    const live = !!row && row.channel_exp > Date.now();
    return { ok: true, ready, linked: !!row, live, error, pulled_at: row?.pulled_at ? kstIso(row.pulled_at) : null };
  } catch (err) {
    if (noTable(err)) return { ok: true, ready: false, linked: false, live: false, error: null, pulled_at: null };
    throw err;
  }
}

// 앱이 연 폰 브라우저: 표(gcal = 사용자 id)가 맞으면 그 사람으로 동의 화면에 간다. 로그인 표(uid · app)와 칸 이름이 달라 섞이지 않는다
async function startFromApp(url, env) {
  const t = await readFlow(env, url.searchParams.get('t'));
  let user;
  try {
    user = t?.gcal != null && (await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(t.gcal).first());
  } catch (err) {
    // DB가 실패해도 폰 브라우저에 오류 쪽을 남기지 않고 앱으로 돌려보낸다(1_login과 같은 이유 글)
    console.error('구글 캘린더: 앱 연결 시작 실패', err && err.message);
    return backHome(url, dbProblem(err) === 'limit' ? 'db_limit' : 'server', null, true);
  }
  if (!user) return backHome(url, 'state', null, true);
  return start(url, env, user, true);
}

// state 쿠키 = 서명한 { s: state, v: PKCE 비밀, who: 사용자 id, phone: 앱이면 1 } — 돌아올 때 누구 것인지 · 어디로 돌려보낼지
async function start(url, env, user, phone = false) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return backHome(url, 'config', null, phone);
  const state = (phone ? 'p.' : '') + b64url(crypto.getRandomValues(new Uint8Array(16))); // 'p.' = 앱: 쿠키가 끝나도(10분) 콜백이 앱으로 돌려보낸다
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32))); // PKCE(1_login.js와 같음): 새어 나간 code를 남의 흐름에 끼워 넣지 못하게
  const google = new URL(AUTH);
  google.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/api/gcal/callback`,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent', // 다시 연결할 때도 refresh 토큰을 새로 받게
    login_hint: user.email,
    state,
    code_challenge: b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(verifier)))),
    code_challenge_method: 'S256',
  }).toString();
  const flow = await signFlow(env, { s: state, v: verifier, who: user.id, ...(phone && { phone: 1 }), exp: now() + 600 });
  return new Response(null, { status: 302, headers: { location: google.toString(), 'set-cookie': cookie(STATE_COOKIE, flow, 600, { path: '/api/gcal' }) } });
}

async function finish(request, url, env, ctx, user) {
  const flow = await readFlow(env, getCookie(request, STATE_COOKIE));
  const clear = cookie(STATE_COOKIE, '', 0, { path: '/api/gcal' });
  const phone = flow ? !!flow.phone : !!url.searchParams.get('state')?.startsWith('p.'); // 쿠키가 없거나 끝났으면 state 앞의 'p.'로
  const back = (reason) => backHome(url, reason, clear, phone);
  const googleError = url.searchParams.get('error');
  if (googleError) return back(googleError === 'access_denied' ? 'denied' : 'google'); // access_denied = 사용자가 취소
  // 웹은 지금 로그인한 사람이 시작한 사람과 같아야 하고, 앱(폰 브라우저, 로그인 쿠키 없음)은 서명한 쿠키의 사람
  const uid = phone ? flow?.who : user?.id;
  if (!flow || flow.s !== url.searchParams.get('state') || !url.searchParams.get('code') || uid == null || flow.who !== uid) return back('state');
  let token;
  try {
    token = await tokenCall(env, {
      code: url.searchParams.get('code'),
      ...(flow.v && { code_verifier: flow.v }), // v가 없는 쿠키 = PKCE를 넣기 전에 시작한 흐름(10분 안)
      redirect_uri: `${url.origin}/api/gcal/callback`,
      grant_type: 'authorization_code',
    });
  } catch (err) {
    console.error('구글 캘린더: 토큰 교환 실패', err && err.message);
    return back('google');
  }
  if (!String(token.scope || '').split(' ').includes(SCOPE)) return back('scope'); // 동의 화면에서 캘린더 칸을 껐다
  if (!token.refresh_token) return back('google');
  // 다시 연결: channel_exp를 비워 첫 맞추기가 (다른 계정일 수도 있는) 지금 캘린더에 알림 채널을 새로 연다(옛 채널은 watch가 닫음).
  // pulled_at을 비우면 첫 받기가 기간 전체 — 그 캘린더에 없는 Tachyon 일정은 다시 보낸다(pullChanges)
  try {
    await env.DB.prepare(
      `INSERT INTO gcal (user_id, refresh, hook) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET refresh = excluded.refresh, hook = excluded.hook, error = NULL, pulled_at = NULL, full_at = NULL, channel_exp = NULL`,
    )
      .bind(uid, await seal(env, token.refresh_token), url.origin)
      .run();
  } catch (err) {
    console.error('구글 캘린더: 토큰 저장 실패', err && err.message);
    return back(dbProblem(err) === 'limit' ? 'db_limit' : 'server'); // 오류 쪽에 멈추지 않고 웹 · 앱으로 돌려보낸다
  }
  ctx?.waitUntil?.(sync(env, uid, { token: token.access_token }).catch((err) => console.error('구글 캘린더: 처음 맞추기 실패', err && err.message)));
  return back('ok');
}

function backHome(url, reason, setCookie, phone = false) {
  const headers = { location: phone ? `${APP_RETURN}?r=${reason}` : `${url.origin}/?gcal=${reason}` };
  if (setCookie) headers['set-cookie'] = setCookie;
  return new Response(null, { status: 302, headers });
}

/** 끊기(1_login.js 계정 지우기도 부른다). 구글 쪽 정리는 단계마다 따로: 하나가 실패해도 알림 끄기 · 권한 폐기는 한다 */
export async function disconnect(env, userId) {
  const row = await env.DB.prepare('SELECT * FROM gcal WHERE user_id = ?').bind(userId).first();
  if (!row) return { ok: true, linked: false };
  // Tachyon이 넣은 일정과 아직 못 보낸 지우기(gcal_gone)를 구글에서 지운다(남기면 Tachyon과 따로 놀아서)
  // (source google 줄은 구글이 만든 일정 — id가 우연히 'tc'로 시작해도 지우지 않는다)
  const { results } = await env.DB.prepare("SELECT gcal_id FROM events WHERE user_id = ?1 AND gcal_id LIKE 'tc%' AND source != 'google' UNION SELECT gcal_id FROM gcal_gone WHERE user_id = ?1 LIMIT 1000")
    .bind(userId)
    .all();
  let cleaned = !results.length; // false = 구글에 Tachyon 일정이 남았을 수 있음 → 화면이 '직접 지워 주세요'
  const fault = (what) => (err) => console.error(`구글 캘린더: 끊기 중 ${what} 실패`, err && err.message);
  const refresh = row.error === 'reconnect' ? null : await unseal(env, row.refresh).catch(fault('토큰 열기')); // 'reconnect' = 이미 죽은 토큰
  const token = refresh && (await tokenCall(env, { refresh_token: refresh, grant_type: 'refresh_token' }).catch(fault('토큰 받기')))?.access_token;
  if (token) {
    const done = await batch(token, results.map((r) => ({ method: 'DELETE', path: `/events/${encodeURIComponent(r.gcal_id)}` }))).catch(fault('구글 일정 지우기'));
    cleaned = !!done && results.length < 1000 && done.every((r) => r === 'ok' || r === 'gone');
    if (row.channel) await gfetch(token, 'POST', `${CAL}/channels/stop`, { id: row.channel, resourceId: row.resource }).catch(fault('알림 채널 끄기'));
  }
  if (refresh) {
    // 권한 폐기는 refresh 토큰만으로 된다(위가 실패해도). 토큰은 주소가 아니라 본문에
    const res = await fetch(REVOKE, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refresh }),
      signal: AbortSignal.timeout(WAIT_MS),
    }).catch((err) => err);
    if (!res.ok) console.error('구글 캘린더: 끊기 중 권한 폐기 실패', res.status || res.message);
  }
  await env.DB.batch([
    // 구글에서 받아 온 일정은 지우고(구글 ICS 주소가 있으면 다음 수집 때 다시 들어온다), 남은 일정의 짝 id는 비운다
    env.DB.prepare("UPDATE events SET gcal_id = NULL, gcal_seen = 'gone' WHERE user_id = ? AND source = 'google' AND gcal_id IS NOT NULL").bind(userId),
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND gcal_seen = 'gone'").bind(userId),
    env.DB.prepare('UPDATE events SET gcal_id = NULL, gcal_seen = NULL WHERE user_id = ? AND (gcal_id IS NOT NULL OR gcal_seen IS NOT NULL)').bind(userId), // 'off'(구글에서 지운 eTL)도 다시 연결하면 새로 넣게
    env.DB.prepare('DELETE FROM gcal_gone WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM gcal WHERE user_id = ?').bind(userId),
    env.DB.prepare("UPDATE feeds SET last_hash = NULL, last_try_at = NULL WHERE user_id = ? AND kind = 'google'").bind(userId), // 내용이 같아도 다시 쓰게
  ]);
  return { ok: true, linked: false, cleaned };
}

// ── 알림·Cron ───────────────────────────────────────────────────

async function onPush(request, env, ctx) {
  const channel = request.headers.get('x-goog-channel-id');
  const resource = request.headers.get('x-goog-resource-id');
  // 채널 id는 우리가 만든 무작위 UUID라 그 자체가 비밀. 모르는 채널이어도 200(구글이 되풀이하지 않게)
  if (channel && request.headers.get('x-goog-resource-state') !== 'sync') {
    const row = await env.DB.prepare('SELECT user_id FROM gcal WHERE channel = ? AND resource = ?').bind(channel, resource).first().catch(() => null);
    if (row) ctx?.waitUntil?.(sync(env, row.user_id).catch((err) => console.error('구글 캘린더: 알림 뒤 맞추기 실패', err && err.message)));
  }
  return new Response(null, { status: 204 });
}

export async function scheduled(event, env) {
  let rows;
  try {
    // 실패 중인 사람은 뒤로: 계속 실패하는 사람이 자리 3개를 다 차지해 잘 되는 사람의 받기 · 채널 새로 열기가 밀리지 않게
    ({ results: rows } = await env.DB.prepare("SELECT user_id FROM gcal WHERE error IS NOT 'reconnect' ORDER BY error IS NOT NULL, pulled_at LIMIT ?").bind(USERS_PER_CRON).all());
  } catch (err) {
    if (noTable(err)) return;
    throw err;
  }
  for (const r of rows) await sync(env, r.user_id).catch((err) => console.error('구글 캘린더 Cron 실패', err && err.message));
  await env.DB.prepare('DELETE FROM gcal_gone WHERE user_id NOT IN (SELECT user_id FROM gcal)').run(); // 사람을 지울 때 남은 것
}

// ── 맞추기 ───────────────────────────────────────────────────────

/** 보내기 → (pull이면) 받아 오기(처음엔 받기 → 보내기) → 알림 채널이 하루 안에 끝나면 새로. 실패는 gcal.error에 적는다. 받았으면 바뀐 일정 수를 돌려준다.
 *  gap(ms): 그 안에 받은 적이 있으면 아무것도 안 한다(화면의 '지금 맞추기'를 자주 불러도 구글 · D1을 마구 쓰지 않게) */
export async function sync(env, userId, { pull = true, token = null, now = Date.now(), gap = 0 } = {}) {
  const row = await env.DB.prepare('SELECT * FROM gcal WHERE user_id = ?').bind(userId).first();
  if (!row || row.error === 'reconnect') return;
  if (gap && row.pulled_at > now - gap) return;
  const auth = async () => (token ??= await accessToken(env, row));
  try {
    // 처음(다시 연결 포함)은 받기 먼저: 구글에 이미 있는 일정을 알고 나서 보내야 같은 일정을 한 번 더 넣지 않는다(push의 GOOGLE_TWIN, 11-28)
    const first = pull && !row.pulled_at;
    const daily = !row.full_at || row.full_at < now - DAY_MS; // 받기가 기간 전체를 받는 차례(하루 한 번)
    if (!first) await push(env, userId, auth, now, daily);
    if (!pull) return;
    const changed = await pullChanges(env, row, auth, now);
    if (first) await push(env, userId, auth, now, true);
    // 알림 채널은 못 열어도 맞추기는 된 것: 오류로 적지 않고 다음 맞추기 · Cron이 다시 연다
    if (!row.channel_exp || row.channel_exp < now + DAY_MS) await watch(env, row, await auth()).catch((err) => console.error('구글 캘린더: 알림 채널 열기 실패', err && err.message));
    return changed;
  } catch (err) {
    const error = err.dead ? 'reconnect' : String(err.message || err).slice(0, 200);
    await env.DB.prepare('UPDATE gcal SET error = ? WHERE user_id = ?').bind(error, userId).run();
    if (!err.dead) throw err;
  }
}

function range(now) {
  const { from, to } = syncWindow(now);
  return { from, to, fromDay: kstDate(from.getTime()), toDay: kstDate(to.getTime()) };
}

/** Tachyon → 구글 */
async function push(env, userId, auth, now, daily = false) {
  const { fromDay, toDay } = range(now);
  // 새로 보내는 것은 지난 30일부터(수집 기간은 학기 개강부터지만 지난 일정을 구글에 새로 채우지는 않는다)
  const sendFrom = kstDate(kstMidnight(now) - 30 * DAY_MS);
  const [, , , rows, gone] = await env.DB.batch([
    // 11-28 감사: 구글에 이미 있는 일정(같은 날 · 이름이 서로를 품음, 띄어쓰기 무시)을 Tachyon이 한 번 더 넣어 구글 · 노션 캘린더에 두 번 보였다
    // (보낸 40줄 중 25줄) → 이미 보낸 그런 사본은 구글에서 지우고(gcal_gone) 짝을 끊는다(그 사람의 보낸 일정을 다 훑어서 하루 한 번, daily).
    // 아래 id 정하기도 그런 일정은 건너뛴다
    env.DB.prepare(
      `INSERT OR IGNORE INTO gcal_gone (user_id, gcal_id) SELECT user_id, gcal_id FROM events
        WHERE ?6 AND user_id = ?1 AND gcal_id LIKE 'tc%' AND source NOT IN (${SKIP.map((_, i) => `?${i + 2}`).join(', ')}) AND ${GOOGLE_TWIN}`,
    ).bind(userId, ...SKIP, daily ? 1 : 0),
    env.DB.prepare(
      `UPDATE events SET gcal_id = NULL, gcal_seen = NULL
        WHERE ?6 AND user_id = ?1 AND gcal_id LIKE 'tc%' AND source NOT IN (${SKIP.map((_, i) => `?${i + 2}`).join(', ')}) AND ${GOOGLE_TWIN}`,
    ).bind(userId, ...SKIP, daily ? 1 : 0),
    // 아직 짝이 없는 일정에 구글 id를 먼저 정해 둔다(보내다 끊겨도 다음에 같은 id로 → 두 번 안 들어감). base32hex 32자.
    // gcal_seen 'off' = 구글에서 지운 eTL 일정(pullChanges) → 다시 넣지 않는다
    env.DB.prepare(
      `UPDATE events SET gcal_id = 'tc' || lower(hex(randomblob(15)))
        WHERE user_id = ?1 AND gcal_id IS NULL AND gcal_seen IS NULL AND moved_to IS NULL AND source NOT IN (${SKIP.map((_, i) => `?${i + 4}`).join(', ')})
          AND start >= ?2 AND start < ?3 AND NOT ${GOOGLE_TWIN}`,
    ).bind(userId, sendFrom, toDay, ...SKIP),
    // 기간 안 일정 + 맞춘 뒤 기간 뒤(6개월 넘어)로 옮긴 일정(맞춘 시작과 다름). ponytail: 기간 앞(30일 전)으로 옮긴 것은 못 봄 — 지난 일정을 다 읽어야 해서
    env.DB.prepare(
      `SELECT id, title, start, "end", place, source, moved_to, gcal_id, gcal_seen FROM events
        WHERE user_id = ? AND gcal_id IS NOT NULL AND start >= ?
          AND (start < ? OR CASE WHEN json_valid(gcal_seen) THEN json_extract(gcal_seen, '$[1]') IS NOT start ELSE 0 END)`,
    ).bind(userId, fromDay, toDay),
    env.DB.prepare('SELECT gcal_id FROM gcal_gone WHERE user_id = ? LIMIT ?').bind(userId, PER_RUN),
  ]);
  // 지우기 먼저: 시간표 · eTL을 다시 넣을 때 새 일정만 먼저 들어가 구글에 두 벌 보이지 않게(지우기는 실패해도 해가 없다)
  const ops = gone.results.map((g) => ({ gone: g.gcal_id, method: 'DELETE', path: `/events/${encodeURIComponent(g.gcal_id)}` }));
  for (const e of rows.results) {
    let k;
    try {
      k = seenKey(e);
    } catch {
      console.error('구글 캘린더: 시각이 틀린 일정 건너뜀', e.id); // 한 줄 때문에 맞추기 전체가 멈추지 않게
      continue;
    }
    if (e.moved_to != null && e.source === 'google') continue; // 가려진 구글 일정은 구글에서 지우지 않는다(설명 · 참석자 · 알림이 사라지고 되돌릴 수 없어서)
    if (e.moved_to != null) ops.push({ e, kind: 'drop', method: 'DELETE', path: `/events/${encodeURIComponent(e.gcal_id)}` }); // 메모로 '일정 변경'·고친 사본에 가려짐
    else if (e.gcal_seen == null) ops.push({ e, k, kind: 'insert', method: 'POST', path: '/events', body: { id: e.gcal_id, ...toGoogle(e), reminders: { useDefault: false } } }); // 구글 기본 알림은 붙이지 않는다(알림은 Tachyon 것만)
    else if (e.gcal_seen !== k) ops.push({ e, k, kind: 'patch', method: 'PATCH', path: `/events/${encodeURIComponent(e.gcal_id)}`, body: patchBody(e, k) });
  }
  if (!ops.length) return;

  const list = ops.slice(0, PER_RUN);
  const results = await batch(await auth(), list);
  const marks = []; // { id, gid, seen }
  const drop = [];
  const undo = []; // { id, seen } 구글이 거절한 구글 일정 고치기(남이 만든 초대의 403 등) → 마지막으로 맞춘 구글 값으로 되돌린다
  list.forEach((op, i) => {
    const r = results[i];
    if (r === 'retry') return; // 다음에 다시
    if (op.gone) return drop.push(op.gone);
    const keep = { id: op.e.id, gid: op.e.gcal_id };
    if (op.kind === 'drop') marks.push({ id: op.e.id, gid: null, seen: null });
    else if (r === 'gone') marks.push({ id: op.e.id, gid: null, seen: null }); // 구글에서 사라짐 → Tachyon 것은 새 id로 다시 넣고, 구글 것은 하루 한 번 전체 받기 때 지움
    else if (r === 'exists') marks.push({ ...keep, seen: '' }); // 이미 있음 → 다음에 고치기로
    else if (r === 'bad' && op.kind === 'patch' && op.e.source === 'google') undo.push({ id: op.e.id, seen: op.e.gcal_seen });
    else marks.push({ ...keep, seen: op.k }); // ok, 또는 구글이 안 받는 Tachyon 일정(bad) — 되풀이해 보내지 않는다
  });
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE events SET gcal_id = j.gid, gcal_seen = j.seen
         FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.gid') AS gid, json_extract(value, '$.seen') AS seen FROM json_each(?)) AS j
        WHERE events.user_id = ? AND events.id = j.id`,
    ).bind(JSON.stringify(marks), userId),
    env.DB.prepare('DELETE FROM gcal_gone WHERE user_id = ? AND gcal_id IN (SELECT value FROM json_each(?))').bind(userId, JSON.stringify(drop)),
    // 맞춘 값 = [이름, 시작, 끝, 장소](seenKey). 그사이 받기가 바꿨으면(gcal_seen이 다름) 건드리지 않는다
    ...(undo.length
      ? [
          env.DB.prepare(
            `UPDATE events SET title = json_extract(j.seen, '$[0]'), start = json_extract(j.seen, '$[1]'), "end" = json_extract(j.seen, '$[2]'),
                   place = nullif(json_extract(j.seen, '$[3]'), '')
               FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.seen') AS seen FROM json_each(?)) AS j
              WHERE events.user_id = ? AND events.id = j.id AND events.gcal_seen IS j.seen AND json_valid(j.seen)`,
          ).bind(JSON.stringify(undo), userId),
        ]
      : []),
  ]);
}

/** 구글 → Tachyon. 처음·하루 한 번은 기간 전체, 그 밖에는 지난번 뒤에 바뀐 것만(지운 것 포함) */
async function pullChanges(env, row, auth, now) {
  const { from, to, fromDay, toDay } = range(now);
  let full = !row.pulled_at || !row.full_at || row.full_at < now - DAY_MS;
  let items;
  try {
    items = await listEvents(await auth(), from, to, full ? null : row.pulled_at - 120000);
  } catch (err) {
    if (err.status !== 410) throw err; // updatedMin이 너무 옛날이면 410 → 전체로
    full = true;
    items = await listEvents(await auth(), from, to, null);
  }
  // 내가 거절한 초대(참석자 중 나 = declined)는 구글 캘린더처럼 숨긴다: 받지 않고, 이미 받은 것은 지운다
  const declined = (g) => g.attendees?.some((a) => a.self && a.responseStatus === 'declined');
  const live = items.list.filter((g) => g.status !== 'cancelled' && !declined(g) && (g.start?.date || g.start?.dateTime)).map(fromGoogle);
  const dead = items.list.filter((g) => g.status === 'cancelled' || declined(g)).map((g) => g.id);
  const j = JSON.stringify(live);
  const cols = `json_extract(value, '$.gid') AS gid, json_extract(value, '$.title') AS title, json_extract(value, '$.start') AS start,
                json_extract(value, '$.end') AS e, json_extract(value, '$.place') AS place, json_extract(value, '$.seen') AS seen`;
  const userId = row.user_id;
  const whole = full && items.complete; // 기간 전체를 다 받음
  // 바뀌거나 지워지는 구글 일정(지운 것은 seen '-' = 늘 다름). 폰 캘린더도 같은 구글 계정을 비추니
  const touched = JSON.stringify([...live.map((g) => ({ gid: g.gid, seen: g.seen })), ...dead.map((gid) => ({ gid, seen: '-' }))]);
  const done = await env.DB.batch([
    // 11-27: 구글에서 옮긴 일정의 폰 사본(source device)이 폰이 다시 보낼 때까지 옛 시각에 따로 남았다 →
    // 바꾸기 전 이름·시작이 같은 폰 사본을 먼저 지운다(사람이 고른 리마인드 · 중요 · 가림이 있는 줄은 남김, deviceTwinCleanup과 같음).
    // CROSS JOIN = 이 순서 그대로: 받은 목록 → gcal_id 색인 → (user_id, start) 색인. 그냥 JOIN이면 SQLite가 폰 일정 전체(최대 3천 줄)부터
    // 훑어 받을 때마다 D1 읽기가 든다(EXPLAIN QUERY PLAN으로 확인)
    env.DB.prepare(
      `WITH j AS MATERIALIZED (SELECT json_extract(value, '$.gid') AS gid, json_extract(value, '$.seen') AS seen FROM json_each(?2))
       DELETE FROM events WHERE id IN (
         SELECT d.id FROM j CROSS JOIN events x CROSS JOIN events d
          WHERE x.user_id = ?1 AND x.gcal_id = j.gid AND x.gcal_seen IS NOT j.seen
            AND d.user_id = ?1 AND d.start = x.start AND d.title = x.title
            AND d.source = 'device' AND d.moved_to IS NULL AND d.remind IS NULL AND d.important = 0)`,
    ).bind(userId, touched),
    // 이미 짝이 있는 일정(어느 쪽에서 왔든)은 구글에서 바뀐 것만 고친다. MATERIALIZED: 받은 목록을 한 번만 풀고 일정은 색인으로 찾는다
    // (안 그러면 일정마다 JSON을 다시 읽어 '일정 수 × 받은 수'로 느려진다)
    env.DB.prepare(
      `WITH j AS MATERIALIZED (SELECT ${cols} FROM json_each(?))
       UPDATE events SET title = j.title, start = j.start, "end" = j.e, place = j.place, gcal_seen = j.seen
         FROM j
        WHERE events.user_id = ? AND events.gcal_id IS NOT NULL AND events.gcal_id = j.gid AND events.gcal_seen IS NOT j.seen`,
    ).bind(j, userId),
    // 처음 보는 구글 일정 → source google. Tachyon이 넣은 것(TC_ID)은 Tachyon 쪽이 지워졌으면 다시 만들지 않고,
    // Tachyon에서 지웠는데 아직 구글에 못 보낸 것(gcal_gone)도 되살리지 않는다
    env.DB.prepare(
      `INSERT INTO events (user_id, title, start, "end", place, source, ext_id, gcal_id, gcal_seen)
       SELECT ?1, j.title, j.start, j.e, j.place, 'google', j.gid, j.gid, j.seen FROM (SELECT ${cols} FROM json_each(?2)) AS j
        WHERE NOT EXISTS (SELECT 1 FROM events WHERE user_id = ?1 AND gcal_id = j.gid) AND NOT EXISTS (SELECT 1 FROM gcal_gone WHERE user_id = ?1 AND gcal_id = j.gid)
       ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, start = excluded.start, "end" = excluded."end",
          place = excluded.place, gcal_id = excluded.gcal_id, gcal_seen = excluded.gcal_seen`,
    ).bind(userId, JSON.stringify(live.filter((g) => !TC_ID.test(g.gid)))),
    // 구글에서 지운 것(거절한 초대 포함): 표시('gone')하고 짝 id를 비운 뒤 지운다 → 트리거가 다시 구글에 지우라고 남기지 않는다.
    // eTL 일정은 수집(9_etl · 2_collect_ics)이 다시 넣으니 줄은 남기고 짝만 끊어('off') 구글에 다시 넣지 않는다
    env.DB.prepare(
      "UPDATE events SET gcal_id = NULL, gcal_seen = CASE WHEN source = 'etl' THEN 'off' ELSE 'gone' END WHERE user_id = ? AND gcal_id IN (SELECT value FROM json_each(?))",
    ).bind(userId, JSON.stringify(dead)),
    // 기간 전체를 다 받았으면 구글에 없는 구글 일정(옛 ICS로 받은 것 포함)도 지운다
    env.DB.prepare(
      `UPDATE events SET gcal_id = NULL, gcal_seen = 'gone'
        WHERE ?1 AND user_id = ?2 AND source = 'google' AND start >= ?3 AND start < ?4
          AND (gcal_id IS NULL OR gcal_id NOT IN (SELECT json_extract(value, '$.gid') FROM json_each(?5)))`,
    ).bind(whole ? 1 : 0, userId, fromDay, toDay, j),
    // (다시) 연결한 뒤 첫 받기에서 그 캘린더에 없는 Tachyon 일정(다른 계정으로 다시 연결 등)은 '안 넣음'으로 → 다음 보내기가 같은 id로 넣는다(있으면 409로 그침)
    env.DB.prepare(
      `UPDATE events SET gcal_seen = NULL
        WHERE ?1 AND user_id = ?2 AND gcal_id LIKE 'tc%' AND gcal_seen IS NOT NULL AND start >= ?3 AND start < ?4
          AND gcal_id NOT IN (SELECT json_extract(value, '$.gid') FROM json_each(?5))`,
    ).bind(!row.pulled_at && items.complete ? 1 : 0, userId, fromDay, toDay, j),
    // 지우는 일정에 가려 둔 옛 일정은 다시 보이게(7_items 지우기와 같음). 'gone'이 생길 때(지운 것이 있거나 전체를 받음)만 —
    // 둘 다 그 사람 일정을 다 훑어서(D1 읽기) 바뀐 것만 받을 때마다 돌리지 않는다
    env.DB.prepare("UPDATE events SET moved_to = NULL WHERE ?2 AND user_id = ?1 AND moved_to IN (SELECT id FROM events WHERE user_id = ?1 AND gcal_seen = 'gone')").bind(userId, dead.length || whole ? 1 : 0),
    env.DB.prepare("DELETE FROM events WHERE ?1 AND user_id = ?2 AND gcal_seen = 'gone'").bind(dead.length || whole ? 1 : 0, userId),
    env.DB.prepare('UPDATE gcal SET pulled_at = ?, full_at = ?, error = NULL WHERE user_id = ?').bind(now, full ? now : row.full_at, userId),
  ]);
  // 11-28 감사: 새로 받은 구글 일정과 이름 · 시작이 같은 폰 사본이 폰이 다시 올릴 때까지 남아 693줄이 겹쳤다 → 새 줄이 들어왔으면 바로 치운다
  // (폰 일정 전체를 훑으니 새 줄이 있을 때 · 하루 한 번 전체 받기 때만 — 전체 받기가 그전에 쌓인 사본도 치운다)
  const cleaned = done[2].meta?.changes || full ? await deviceTwinCleanup(env, userId).run() : null;
  // 바뀐 일정 줄 수(gcal 줄을 고치는 맨 끝 질의는 빼고, 0이면 화면이 다시 받지 않는다). 한 일정이 두 번 셀 수는 있다
  return done.slice(0, -1).reduce((n, r) => n + (r.meta?.changes ?? 0), cleaned?.meta?.changes ?? 0);
}

async function listEvents(token, from, to, updatedMin) {
  // showDeleted는 전체 받기에도: 지운 일정(cancelled)이 와야 구글에서 지운 Tachyon 일정('tc…')을 놓치지 않는다
  // (구글 일정은 전체 받기의 '목록에 없으면 지움'이 메우지만 Tachyon 일정은 아니다)
  const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '2500', timeMin: from.toISOString(), timeMax: to.toISOString() });
  if (updatedMin) q.set('updatedMin', new Date(updatedMin).toISOString());
  const list = [];
  for (let page = 0; page < 4; page++) {
    const r = await gfetch(token, 'GET', `${CAL}/calendars/primary/events?${q}`);
    list.push(...(r.items || []));
    if (!r.nextPageToken) return { list, complete: true };
    q.set('pageToken', r.nextPageToken);
  }
  return { list, complete: false };
}

async function watch(env, row, token) {
  const id = crypto.randomUUID();
  const r = await gfetch(token, 'POST', `${CAL}/calendars/primary/events/watch`, { id, type: 'web_hook', address: `${row.hook}/api/gcal/push` });
  await env.DB.prepare('UPDATE gcal SET channel = ?, resource = ?, channel_exp = ? WHERE user_id = ?').bind(id, r.resourceId, Number(r.expiration) || null, row.user_id).run();
  // 옛 채널은 새 채널을 연 뒤에 닫는다(그 사이 바뀜을 놓치지 않게)
  if (row.channel) await gfetch(token, 'POST', `${CAL}/channels/stop`, { id: row.channel, resourceId: row.resource }).catch(() => {});
}

// ── 모양 바꾸기 ─────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** DB 시각을 한 모양으로: 종일은 날짜(끝 = 다음 날, 8_calendar_feed와 같음), 시각은 kstIso(끝이 없으면 시작과 같음) */
export function times(start, end) {
  if (DATE.test(start)) {
    return { allDay: true, start, end: end && DATE.test(end) && end > start ? end : kstDate(Date.parse(`${start}T00:00:00+09:00`) + DAY_MS) };
  }
  const s = Date.parse(start);
  const e = end ? Date.parse(end) : NaN;
  return { allDay: false, start: kstIso(s), end: kstIso(e > s ? e : s) };
}

/** 두 쪽이 같은지 견주는 글: 이름·시각·장소 */
export function seenKey(e) {
  const t = times(e.start, e.end);
  return JSON.stringify([e.title, t.start, t.end, e.place || '']);
}

export function toGoogle(e) {
  const t = times(e.start, e.end);
  const at = (v) => (t.allDay ? { date: v, dateTime: null } : { dateTime: v, date: null });
  return { summary: e.title, location: e.place || '', start: at(t.start), end: at(t.end) };
}

/** 고치기 본문: 지난번 맞춘 것(gcal_seen)과 달라진 칸만 — 구글에서 바꾼 다른 칸(아직 안 받음)과 구글 쪽 글을 덮지 않게.
 *  gcal_seen이 ''(구글에 있는지 모름)이면 전부 */
function patchBody(e, k) {
  const body = toGoogle(e);
  let old;
  try {
    old = JSON.parse(e.gcal_seen) || [];
  } catch {
    return body;
  }
  const cur = JSON.parse(k);
  if (old[0] === cur[0]) delete body.summary;
  if (old[1] === cur[1] && old[2] === cur[2]) {
    delete body.start; // 시작 · 끝은 같이(종일 ↔ 시각)
    delete body.end;
  }
  if (old[3] === cur[3]) delete body.location;
  return body;
}

const clip = (s, n) => String(s).slice(0, n).replace(/[\uD800-\uDBFF]$/, ''); // 이모지 가운데에서 잘리면 짝 없는 반쪽을 뺀다

export function fromGoogle(g) {
  const allDay = !!g.start.date;
  const start = allDay ? g.start.date : kstIso(Date.parse(g.start.dateTime));
  const end = allDay ? g.end?.date : g.end?.dateTime && kstIso(Date.parse(g.end.dateTime));
  const max = TC_ID.test(g.id) ? 500 : 200; // Tachyon이 넣은 일정은 수집기(lib/ics.js)와 같은 500자(왕복해도 안 잘리게), 구글 일정은 고치기 검사(7_items)와 같은 200자
  const e = { title: clip(g.summary || '(제목 없음)', max), start, end: end || null, place: g.location ? clip(g.location, max) : null };
  return { gid: g.id, ...e, seen: seenKey(e) };
}

// ── 구글에 묻기 ─────────────────────────────────────────────────

async function tokenCall(env, params) {
  const res = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
    signal: AbortSignal.timeout(WAIT_MS),
  });
  const body = await res.json().catch(() => ({}));
  // invalid_grant = 사용자가 권한을 거뒀거나 토큰이 죽음(시험 모드 앱은 7일) → 다시 연결해야 함
  if (!res.ok) throw Object.assign(new Error(`구글 토큰 HTTP ${res.status} ${body.error || ''}`.trim()), { dead: body.error === 'invalid_grant' });
  return body;
}

async function accessToken(env, row) {
  // 잠근 토큰을 못 열면(APP_SECRET을 바꿈 → AES-GCM OperationError) 다시 연결해야 한다 → 'reconnect'
  const refresh = await unseal(env, row.refresh).catch((err) => {
    throw err?.name === 'OperationError' ? Object.assign(new Error('잠근 구글 토큰을 열 수 없음'), { dead: true }) : err;
  });
  return (await tokenCall(env, { refresh_token: refresh, grant_type: 'refresh_token' })).access_token;
}

async function gfetch(token, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(WAIT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`구글 캘린더 HTTP ${res.status}`), { status: res.status });
  return res.status === 204 ? {} : res.json();
}

/** 구글 batch: 요청 50개를 한 번에(외부 요청 하나로 셈). 결과는 ops 순서대로 'ok' | 'gone' | 'exists' | 'bad' | 'retry' */
export async function batch(token, ops) {
  const out = [];
  for (let i = 0; i < ops.length; i += 50) {
    const part = ops.slice(i, i + 50);
    const boundary = `tachyon${crypto.randomUUID()}`;
    const body =
      part
        .map((op, k) =>
          [
            `--${boundary}`,
            'Content-Type: application/http',
            `Content-ID: <op${k}>`,
            '',
            `${op.method} /calendar/v3/calendars/primary${op.path} HTTP/1.1`,
            ...(op.body ? ['Content-Type: application/json', '', JSON.stringify(op.body)] : ['']),
            '',
          ].join('\r\n'),
        )
        .join('') + `--${boundary}--`;
    const res = await fetch(BATCH, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/mixed; boundary=${boundary}` },
      body,
      signal: AbortSignal.timeout(WAIT_MS),
    }).catch((err) => err); // 시간 넘김 · 연결 끊김도 아래에서 같이
    if (!res.ok) {
      // 앞 묶음은 이미 구글에 갔다 → 그 결과는 살려 돌려주고 나머지는 다음에(첫 묶음이면 실패)
      if (i) return [...out, ...ops.slice(i).map(() => 'retry')];
      throw res instanceof Response ? Object.assign(new Error(`구글 batch HTTP ${res.status}`), { status: res.status }) : res;
    }
    const codes = part.map(() => 'retry');
    for (const m of (await res.text()).matchAll(/Content-ID:\s*<response-op(\d+)>[\s\S]*?HTTP\/1\.1 (\d{3})([\s\S]*?)(?=\r?\n--|$)/gi)) {
      codes[Number(m[1])] = outcome(Number(m[2]), m[3]);
    }
    out.push(...codes);
  }
  return out;
}

function outcome(code, text) {
  if (code >= 200 && code < 300) return 'ok';
  if (code === 404 || code === 410) return 'gone';
  if (code === 409) return 'exists';
  if (code === 401 || code === 429 || code >= 500 || (code === 403 && /rateLimit|usageLimits|quotaExceeded/i.test(text))) return 'retry';
  return 'bad';
}
