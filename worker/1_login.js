// 1. 구글 로그인 (담당: 서버 세션)
//
// 구글 기본 범위(openid·email·profile)만 쓴다 → 이름·이메일만 받는다. 구글 캘린더 권한은 쓰지 않는다.
//
//   GET  /api/login?next=/          구글 로그인 화면으로 보낸다(next = 끝나고 돌아올 화면 주소)
//   GET  /api/login?app=<확인값>     안드로이드 앱의 로그인(아래 '앱 로그인')
//   GET  /api/login/ticket?t=&v=     앱 로그인의 마지막: 표를 로그인 쿠키로 바꾼다
//   GET  /api/login/callback        구글이 돌려보내는 곳. users 행을 만들고(google_sub로 찾음, 있으면 이메일·이름만 고침) 로그인 쿠키를 준다
//   GET  /api/login/me              내 정보 {id, email, name, dept, year(이번 학년도 학년), entry(학번)} + needsSetup(학과·학번이 비었으면 true)
//   PUT  /api/login/me              첫 설정: {"dept": "동물생명공학전공", "entry": 2025}(학번 = 입학 연도. 옛 화면의 {"year": 2}도 받는다)
//   POST /api/login/logout          로그아웃(쿠키 지움)
//   DELETE /api/login/me            계정 지우기 {"confirm": true}: 내 주소·일정·할 일·메모·브리핑·기록·시간표 사진, eTL·구글 캘린더·AI 앱 연결·공부방,
//                                   같이 쓰기(친구·그룹·초대 링크)를 모두 지우고 로그아웃 → { ok, gcalLeft? }(true = 구글에 Tachyon 일정이 남았을 수 있음)
//
// 로그인 실패는 화면으로 돌려보내며 ?login_error=<이유>를 붙인다: denied · state · google · email · config · db_limit · server
//   (앱 로그인은 앱으로 tachyon://login?error=<이유>)
//
// 앱 로그인: 구글은 앱 안 화면(WebView)에서의 로그인을 막는다. 그래서 앱은 폰의 브라우저로 /api/login?app=… 을 열고,
//   구글 로그인이 끝나면 이 서버가 tachyon://login?ticket=… 으로 돌려보내 앱이 다시 뜬다(2분짜리 서명한 표, 쿠키는 브라우저에 안 준다).
//   앱 화면이 /api/login/ticket 으로 표를 내면 로그인 쿠키를 받는다. 표를 다른 앱이 가로채도 못 쓰게, 앱이 처음에 만든
//   비밀(v)의 SHA-256(app=확인값)을 표에 넣어 두고 v를 같이 내야만 받아 준다(PKCE와 같은 방식).
//   ponytail: 표는 2분 안에 여러 번 쓸 수 있다(v를 아는 그 앱만). 한 번만 쓰게 하려면 쓴 표를 DB에 적는다.
//   /api/login/ticket은 이 사이트 화면이 연 것만 받는다(Sec-Fetch-Site: same-origin, 없으면 Referer가 이 사이트).
//   남이 자기 표를 링크로 보내 피해자 브라우저를 '남의 계정'으로 로그인시키는 것(로그인 CSRF)을 막는다.
//
// 필요한 비밀값: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_SECRET
// 구글 콘솔의 '승인된 리디렉션 URI'에 <배포 주소>/api/login/callback 을 넣어야 한다.

import { makeSessionCookie, clearSessionCookie, getCookie, cookie } from './lib/auth.js';
import { deriveKey, b64url, fromB64url, utf8 } from './lib/secret.js';
import { json, fail, readJson } from './lib/http.js';
import { logAction, logStatement, reportLater } from './lib/log.js';
import { deleteAccountStatements as togetherCleanup, TOGETHER_TABLES } from './10_together.js';
import { kstIso } from './lib/time.js';
import { dbProblem } from './lib/dberror.js';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const FLOW_COOKIE = 'tachyon_oauth';
const FLOW_SECONDS = 600;
const APP_RETURN = 'tachyon://login'; // 앱(app/README.md)이 받는 주소
const TICKET_SECONDS = 120;

export async function handle(request, env, ctx, user) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;

  if (pathname === '/api/login' && method === 'GET') return startLogin(url, env);
  if (pathname === '/api/login/callback' && method === 'GET') return finishLogin(request, url, env, user, ctx);
  if (pathname === '/api/login/ticket' && method === 'GET') return useTicket(request, url, env);
  if (pathname === '/api/login/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
  }
  if (pathname === '/api/login/me') {
    if (!user) return fail(401, '로그인이 필요해요');
    if (method === 'GET') return json({ ok: true, user: publicUser(user), needsSetup: needsSetup(user) });
    if (method === 'PUT') return saveProfile(request, env, user);
    if (method === 'DELETE') return deleteAccount(request, env, user);
    return fail(405, '그 방법으로는 안 받아요');
  }
  return fail(404, '없는 주소예요');
}

export function publicUser(user, now = new Date()) {
  return { id: user.id, email: user.email, name: user.name || null, dept: user.dept || null, year: gradeOf(user, now), entry: user.entry ?? null };
}

const needsSetup = (user) => !user.dept || !(user.entry || user.year);

// 학년도: 3월에 바뀐다(한국 시간, 1~2월은 앞 해) — web/src/setup.js schoolYear와 같은 셈
function schoolYear(now) {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.getUTCMonth() < 2 ? kst.getUTCFullYear() - 1 : kst.getUTCFullYear();
}
// 학번(입학 연도)이 있으면 학년은 부를 때마다 센다(11-28: 학년만 저장해 해가 바뀌면 보이는 학번이 1씩 밀렸다). 8 = '8학년 이상'
const gradeOf = (user, now) => (user.entry ? Math.min(8, Math.max(1, schoolYear(now) - user.entry + 1)) : (user.year ?? null));

// ── 로그인 시작: 구글로 보낸다 ───────────────────────────────────

async function startLogin(url, env) {
  const app = url.searchParams.get('app');
  // 앱 로그인의 실패는 앱으로 돌려보낸다(폰 브라우저에 웹 화면이 남지 않게, 앱이 /?login_error=…로 보여 줌)
  const stop = (reason) =>
    app != null ? toApp({ error: reason }, cookie(FLOW_COOKIE, '', 0, { path: '/api/login' })) : backToApp(url, '/', reason);
  // APP_SECRET이 없거나 짧으면 아래 signFlow가 던진다(lib/secret.js) → 날 JSON 500 대신 'config' 안내
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.APP_SECRET || env.APP_SECRET.length < 16) return stop('config');
  if (app != null && !/^[A-Za-z0-9_-]{43}$/.test(app)) return stop('state'); // SHA-256의 base64url은 43자
  const state = (app ? 'a.' : '') + randomText(16); // 'a.' = 앱 로그인: 흐름 쿠키가 끝나도(10분) 콜백이 앱으로 돌려보낸다
  const verifier = randomText(32);
  const next = safeNext(url.searchParams.get('next'));
  const flow = await signFlow(env, { state, verifier, next, ...(app && { app }), exp: Math.floor(Date.now() / 1000) + FLOW_SECONDS });

  const google = new URL(GOOGLE_AUTH);
  google.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(url),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: await challenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();

  return new Response(null, {
    status: 302,
    headers: { location: google.toString(), 'set-cookie': cookie(FLOW_COOKIE, flow, FLOW_SECONDS, { path: '/api/login' }) },
  });
}

// ── 구글이 돌려보냄: 사용자 확인 → users 행 → 로그인 쿠키 ───────────

async function finishLogin(request, url, env, user, ctx) {
  const flow = await readFlow(env, getCookie(request, FLOW_COOKIE));
  const next = flow ? flow.next : '/';
  const clearFlow = cookie(FLOW_COOKIE, '', 0, { path: '/api/login' });
  // 이미 로그인돼 있으면 실패를 보이지 않고 그냥 돌아간다: 아이폰 홈 화면 앱은 같은 콜백이 두 번 와서
  // (작은 브라우저와 앱) 두 번째가 state·google 실패가 될 수 있다(화면 세션 11-09 18:30 쪽지).
  // 앱 로그인은 흐름 쿠키가 끝났어도(10분) state 앞의 'a.'로 알아 앱으로 돌려보낸다
  const fromApp = flow ? flow.app : url.searchParams.get('state')?.startsWith('a.');
  const back = (reason) =>
    fromApp ? toApp({ error: reason }, clearFlow) : backToApp(url, next, user ? null : reason, clearFlow);

  const googleError = url.searchParams.get('error');
  if (googleError) return back(googleError === 'access_denied' ? 'denied' : 'google'); // access_denied = 사용자가 취소
  if (!flow || flow.state !== url.searchParams.get('state')) return back('state');
  const code = url.searchParams.get('code');
  if (!code) return back('state');

  let claims;
  try {
    claims = await exchangeCode(env, code, flow.verifier, redirectUri(url));
  } catch (err) {
    console.error('구글 토큰 교환 실패', err && err.message);
    // 비밀값이 틀어지면 모든 로그인이 여기서 막힌다 → 이슈로 알린다(이미 로그인한 사람의 두 번째 콜백은 빼고)
    if (!user) reportLater(env, ctx, err, { request, where: '서버 로그인 구글' });
    return back('google');
  }
  if (!claims.sub || !claims.email || claims.email_verified !== true) return back('email');

  // 구글 계정 고유 번호(sub)로 찾는다(이메일은 바뀔 수 있음). 있으면 이메일·이름만 새로.
  // DB가 실패하면(11-12 무료 D1 하루 읽기 한도) JSON 500 대신 앱으로 돌려보내 화면이 안내한다: db_limit · server
  // 새 사람에게 지운 계정의 번호를 다시 주지 않는다: 그냥 두면 SQLite가 '가장 큰 번호 + 1'을 줘서(AUTOINCREMENT 아님) 지운 사람의
  // 옛 쿠키 · 폰 캘린더 구독 주소가 새 사람 것을 연다. 번호는 늘 '가장 큰 번호 + 1'이었으니 지금까지 준 번호는 모두
  // '사람 수 + 지운 수(account_delete 줄, 계정 지우기마다 하나)' 이하다 → 그보다 큰 번호를 준다.
  let row;
  try {
    row = await env.DB.prepare(
      `INSERT INTO users (id, google_sub, email, name, created_at)
       VALUES (1 + max((SELECT coalesce(max(id), 0) FROM users),
                       (SELECT count(*) FROM users) + (SELECT count(*) FROM log WHERE action = 'account_delete')),
               ?1, ?2, ?3, ?4)
       ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name
       RETURNING *`,
    )
      .bind(String(claims.sub), String(claims.email).toLowerCase(), claims.name ? String(claims.name).slice(0, 100) : null, kstIso())
      .first();
    if (!row) throw new Error('users 줄을 돌려받지 못함');
  } catch (err) {
    console.error('로그인: users 저장 실패', err && err.message);
    const problem = dbProblem(err);
    reportLater(env, ctx, err, { request, where: problem ? '서버 D1' : undefined });
    return back(problem === 'limit' ? 'db_limit' : 'server');
  }
  ctx?.waitUntil?.(logAction(env, row.id, 'login', flow.app ? { app: true } : null)); // 기록은 응답 뒤에(실패해도 로그인은 됨)
  if (flow.app) {
    const ticket = await signFlow(env, { uid: row.id, app: flow.app, exp: Math.floor(Date.now() / 1000) + TICKET_SECONDS });
    return toApp({ ticket }, clearFlow);
  }

  const headers = new Headers({ location: new URL(next, url.origin).toString() });
  headers.append('set-cookie', await makeSessionCookie(env, row.id, Date.now(), row.created_at)); // 방금 받은 가입 시각을 넘겨 users를 다시 읽지 않는다
  headers.append('set-cookie', clearFlow);
  return new Response(null, { status: 302, headers });
}

/** 앱으로 돌려보낸다(tachyon://login?ticket=… 또는 ?error=…). 이 브라우저에는 로그인 쿠키를 주지 않는다. */
function toApp(params, clearFlow) {
  return new Response(null, { status: 302, headers: { location: `${APP_RETURN}?${new URLSearchParams(params)}`, 'set-cookie': clearFlow } });
}

/** 앱 화면이 표(t)와 처음 만든 비밀(v)을 낸다 → 로그인 쿠키 */
async function useTicket(request, url, env) {
  if (!openedHere(request, url)) return backToApp(url, '/', 'state');
  const ticket = await readFlow(env, url.searchParams.get('t'));
  const v = url.searchParams.get('v') || '';
  if (!ticket || ticket.uid == null || !ticket.app || (await challenge(v)) !== ticket.app) return backToApp(url, '/', 'state');
  return new Response(null, { status: 302, headers: { location: new URL('/', url.origin).toString(), 'set-cookie': await makeSessionCookie(env, ticket.uid) } });
}

/** 이 사이트 화면에서 연 요청인가(앱의 window.location 이동). 다른 사이트·다른 앱에서 연 링크는 아니다. */
function openedHere(request, url) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  try {
    return new URL(request.headers.get('referer') || '').origin === url.origin; // Sec-Fetch-*가 없는 오래된 브라우저
  } catch {
    return false;
  }
}

/** 받은 code를 구글 토큰 주소에서 ID 토큰으로 바꾸고 내용을 확인한다. */
export async function exchangeCode(env, code, verifier, redirect) {
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    signal: AbortSignal.timeout(10000), // 구글이 늦으면 콜백 화면이 빈 채로 멈추지 않게(던지면 login_error=google)
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirect,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`토큰 주소가 HTTP ${res.status}로 답함`);
  const token = await res.json();
  // 구글 토큰 주소에서 TLS로 직접 받은 ID 토큰이라 서명 대신 발급자·대상·기한을 확인한다(OIDC Core 3.1.3.7).
  const claims = JSON.parse(utf8.decode(fromB64url(String(token.id_token || '').split('.')[1] || '')));
  const issuers = ['https://accounts.google.com', 'accounts.google.com'];
  if (!issuers.includes(claims.iss)) throw new Error('발급자가 구글이 아님');
  if (claims.aud !== env.GOOGLE_CLIENT_ID) throw new Error('다른 앱의 토큰');
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error('기한이 지난 토큰');
  return claims;
}

// ── 첫 설정: 학과·학년 ──────────────────────────────────────────

async function saveProfile(request, env, user) {
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return fail(400, 'JSON 본문이 필요해요: {"dept": "…", "entry": 2025}');
  // 글 · 숫자가 아닌 값(객체 · true 등)은 받지 않는다('[object Object]' · 1로 저장되지 않게)
  const dept = body.dept == null ? user.dept : typeof body.dept === 'string' ? body.dept.trim().slice(0, 60) : '';
  const num = (v) => (['number', 'string'].includes(typeof v) ? Number(v) : NaN);
  const now = new Date();
  if (!dept) return fail(400, '학과를 적어 주세요');
  // 학번(entry, 11-28)을 먼저 받는다. 학년(year)만 보낸 옛 화면이면 이번 학년도로 학번을 거꾸로 센다
  let entry;
  if (body.entry != null) {
    entry = num(body.entry);
    const top = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear(); // 1~2월에는 3월에 들어올 새 학번도 고를 수 있다
    if (!Number.isInteger(entry) || entry < 1950 || entry > top) return fail(400, '학번은 입학 연도(예: 2025)로 적어 주세요');
  } else {
    const year = body.year == null ? gradeOf(user, now) : num(body.year);
    if (!Number.isInteger(year) || year < 1 || year > 8) return fail(400, '학년은 1~8 사이 숫자로 적어 주세요');
    entry = body.year == null && user.entry ? user.entry : schoolYear(now) - year + 1;
  }
  const year = gradeOf({ entry }, now); // year 칸도 같이 둔다(그 칸을 읽는 옛 코드 · 수치 뽑기)
  const row = await env.DB.prepare('UPDATE users SET dept = ?, year = ?, entry = ? WHERE id = ? RETURNING *').bind(dept, year, entry, user.id).first();
  if (!row) return fail(401, '로그인이 필요해요'); // 그 사이 계정을 지웠다
  return json({ ok: true, user: publicUser(row), needsSetup: needsSetup(row) });
}

// ── 도우미 ───────────────────────────────────────────────────────

function redirectUri(url) {
  return `${url.origin}/api/login/callback`;
}

/** 로그인 뒤 돌아갈 곳은 이 사이트 안의 경로만(밖으로 튕기는 데 쓰이지 않게). */
// 글자 앞머리만 보면 안 된다: URL은 탭 · 줄바꿈을 지우고 \를 /로 읽어 '/<탭>/evil.example'이 '//evil.example'(남의 사이트)이 된다 → 풀어 본 결과로 본다.
export function safeNext(next) {
  if (!next || !next.startsWith('/')) return '/';
  let u;
  try {
    u = new URL(next, 'https://x.invalid');
  } catch {
    return '/';
  }
  if (u.origin !== 'https://x.invalid' || u.pathname.startsWith('/api/')) return '/';
  return (u.pathname + u.search + u.hash).slice(0, 2000); // AI 앱 연결(13_mcp.js)의 /oauth/authorize?… 가 길다
}

// ── 계정 지우기 ──────────────────────────────────────────────────

// 이 사람의 줄은 표마다 다 지운다(schema의 ON DELETE CASCADE에 기대지 않고 직접, 한 batch = 한 번에).
// log도 지운다(남는 것은 이름 없는 'account_delete' 한 줄 — 새 가입 번호를 이것으로 세니(finishLogin) 그 줄은 지우지 않는다).
// GitHub 이슈에는 '사용자 #번호'만 있어 그대로 둔다.
// 새 표에 user_id가 생기면 여기에 더한다. 원격 D1에 아직 없는 표는 건너뛴다(없는 표 하나 때문에 batch 전체가 실패하지 않게).
// gcal_gone은 events 뒤(일정을 지우면 트리거가 거기에 줄을 넣는다)
const USER_TABLES = ['feeds', 'events', 'tasks', 'memos', 'briefings', 'etl', 'etl_items', 'log', 'gcal', 'gcal_gone', 'ai_links', 'study'];

async function deleteAccount(request, env, user) {
  const body = await readJson(request);
  if (!body || body.confirm !== true) return fail(400, '정말 지우려면 confirm: true를 보내 주세요');
  if (env.PHOTOS) {
    // 시간표 사진(5_timetable_photo.js가 timetable/<사용자 번호>/… 에 둠) · eTL 새 소식(17_news.js가 news/<사용자 번호>/… 에 둠, 11-27) · 메모 파일(memo/…)
    try {
      for (const prefix of [`timetable/${user.id}/`, `news/${user.id}/`, `memo/${user.id}/`]) { // memo = 메모에 붙은 파일(3_memo_popup.js, 11-29)
        let cursor;
        do {
          const listed = await env.PHOTOS.list({ prefix, cursor });
          if (listed.objects.length) await env.PHOTOS.delete(listed.objects.map((o) => o.key));
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);
      }
    } catch (err) {
      // 여기서 멈춘다: users 줄을 지우면 남은 사진을 지울 길이 없다(다시 하면 남은 것만 지운다)
      console.error('시간표 사진 지우기 실패', err && err.message);
      return fail(503, '시간표 사진을 지우지 못했어요. 잠시 후 다시 시도해 주세요');
    }
  }
  const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const present = new Set(results.map((r) => r.name));
  // 구글 캘린더 연결은 구글 쪽도 정리한다(12_gcal.js 끊기: Tachyon이 넣은 일정 · 알림 채널 · 권한). 실패해도 지우기는 계속한다.
  // gcalLeft = 구글에 Tachyon 일정이 남았을 수 있음 → 화면이 '구글 캘린더에서 직접 지워 주세요'(지운 뒤에는 알릴 길이 없어 답에 싣는다)
  let gcalLeft = false;
  if (present.has('gcal')) {
    try {
      const { disconnect } = await import('./12_gcal.js');
      gcalLeft = (await disconnect(env, user.id)).cleaned === false;
    } catch (err) {
      gcalLeft = true; // 끊다 멈췄으면 구글 쪽이 어떻게 됐는지 모른다
      console.error('계정 지우기: 구글 캘린더 끊기 실패', err && err.message);
    }
  }
  await env.DB.batch([
    // 같이 쓰기(10_together.js): 방장 넘기기·그룹 나가기·친구 끊기·초대 링크를 먼저(표가 다 있을 때만)
    ...(TOGETHER_TABLES.every((table) => present.has(table)) ? togetherCleanup(env, user.id) : []),
    ...USER_TABLES.filter((table) => present.has(table)).map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(user.id)),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
    logStatement(env, null, 'account_delete', null),
  ]);
  return json({ ok: true, ...(gcalLeft && { gcalLeft: true }) }, 200, { 'set-cookie': clearSessionCookie() });
}

function backToApp(url, next, reason, setCookie) {
  // 실패를 AI 앱 연결(/oauth/…, 13_mcp.js)로 돌려보내면 거기서 곧바로 다시 구글로 보낸다 → 첫 화면에서 안내한다
  const to = safeNext(next);
  const target = new URL(reason && to.startsWith('/oauth/') ? '/' : to, url.origin);
  if (reason) target.searchParams.set('login_error', reason);
  const headers = { location: target.toString() };
  if (setCookie) headers['set-cookie'] = setCookie;
  return new Response(null, { status: 302, headers });
}

function randomText(bytes) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function challenge(verifier) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(verifier))));
}

// 로그인 도중에만 쓰는 쿠키: state·PKCE 비밀·돌아갈 곳. 서명해서 브라우저에 맡긴다(10분). 12_gcal(앱에서 구글 캘린더 연결)도 쓴다.
export async function signFlow(env, data) {
  const payload = b64url(utf8.encode(JSON.stringify(data)));
  const key = await deriveKey(env, 'session');
  const sig = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(`flow.${payload}`))));
  return `${payload}.${sig}`;
}

export async function readFlow(env, raw) {
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  try {
    const key = await deriveKey(env, 'session');
    const ok = await crypto.subtle.verify('HMAC', key, fromB64url(sig), utf8.encode(`flow.${payload}`));
    if (!ok) return null;
    const data = JSON.parse(utf8.decode(fromB64url(payload)));
    if (!data.exp || data.exp * 1000 < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}
