// 17. eTL 새 소식 · 제출 확인 (11-27 사람 B-27 "알림 · 제출 확인")
//
// 9_etl.js collectUser가 eTL을 받을 때마다 recordEtl(env, userId, snap, now)을 부른다 → R2의 지난 모습과 견줘 새 소식을 만든다:
//   assignment 새 과제 · due 마감 바뀜(생김 · 없어짐 포함) · submitted 제출 확인(eTL에 제출 기록이 생김) · missing 마감 지남 · 제출 기록 없음
//   graded 성적 나옴(학생에게 보이게 된 때 · 다시 매김. 점수는 소식에 넣지 않는다) · notice 새 공지 · file 새 강의자료(올린 지 7일 안)
//   처음 받을 때(지난 모습 없음)는 소식 없이 모습만 적는다 — 연결하자마자 수십 개가 울리지 않게.
//   이번에 못 받은 과목(요청 한도 · 그 과목만 오류)의 것은 지난 모습에서 지우지 않는다(다음에 받았을 때 '새 것'으로 울리지 않게).
//
// 주소 (worker/index.js가 /api/news* 를 여기로)
//   GET /api/news?after=<번호>  → { news: [after보다 큰 것, 오래된 것부터], last, kinds, etl }
//        화면(앱을 열 때 '새 소식 N개') · 안드로이드 앱(news/NewsJob.kt, 30분쯤마다 → 켠 종류만 폰 알림)이 부른다. etl = eTL 연결됨
//   PUT /api/news/prefs { kinds } → { kinds }   알림으로 받을 종류(기본 없음 — 알림은 사람이 켠 것만, 11-16). 모르는 종류는 버린다
//   GET /api/news/push → { ready, key }           브라우저 알림(웹 푸시) 준비됐나 · 공개 키(VAPID_PUBLIC_KEY — 비밀 아님)
//   PUT /api/news/push { subscription } → { ok }  이 브라우저 받기(알려진 푸시 서버 주소만, 한 사람 PUSH_MAX개)
//   DELETE /api/news/push { endpoint } → { ok }   그 브라우저 그만
// 웹 푸시(PC · 안드로이드 크롬 · 아이폰 홈 화면 앱): 9_etl.js가 새 소식을 적은 뒤 pushNews로 그 사람 브라우저에 '깨우기'만 보낸다(내용 없음 —
//   암호화가 필요 없고 서버에 글이 실리지 않는다). 서비스 워커(web/public/sw.js)가 깨면 GET /api/news로 읽어 켠 종류만 알림.
//   비밀값 VAPID_PRIVATE_KEY(+ VAPID_PUBLIC_KEY)가 Cloudflare에 있을 때만 돈다(없으면 ready: false — 화면은 '준비 중'). 보낼 때마다 eTL 요청 한도(budget)를 하나씩 쓴다.
//
// 저장(DB 표 바꿈 없음): R2(PHOTOS) news/<사용자 번호>/state.json = { v, snap: { a: { extId: [마감, 제출, 성적 열쇠, 안 냄] }, i: [extId …] }, news: [최근 NEWS_KEEP개], next }
//                              news/<사용자 번호>/prefs.json = { kinds, push: [{ endpoint, at }] }
//   소식에는 과제 · 공지 · 자료 이름 · 과목 · 마감 · eTL 화면 주소만(공지 글 · 점수 · 내려받기 주소는 없음). 지우기: eTL 연결 끊기(9_etl.js) · 계정 지우기(1_login.js)가 news/<번호>/를 통째로.

import { json, fail, readJson } from './lib/http.js';
import { DAY_MS, kstIso } from './lib/time.js';

export const KINDS = ['assignment', 'due', 'submitted', 'missing', 'graded', 'notice', 'file'];
export const NEWS_KEEP = 60;
const RECENT_MS = 7 * DAY_MS; // 공지 · 자료는 올린 지 이만큼 안의 것만 '새 것'
const SNAP_A_MAX = 800; // 지난 모습에 두는 과제 수(한 학기 몇백 개 안)
const SNAP_I_MAX = 1500; // 공지 · 자료 수

export const stateKey = (userId) => `news/${userId}/state.json`;
export const prefsKey = (userId) => `news/${userId}/prefs.json`;

export async function handle(request, env, ctx, user) {
  if (!user) return fail(401, '로그인이 필요해요');
  if (!env.PHOTOS) return fail(503, '새 소식은 아직 준비 중이에요. 나중에 다시 시도해 주세요');
  const url = new URL(request.url);
  const [, , action, extra] = url.pathname.split('/').filter(Boolean); // api / news / :action
  if (extra !== undefined) return fail(404, '없는 주소예요');
  if (!action && request.method === 'GET') return list(env, user.id, url);
  if (action === 'prefs' && request.method === 'PUT') return savePrefs(request, env, user.id);
  if (action === 'push' && request.method === 'GET') return json({ ready: pushReady(env), key: pushReady(env) ? env.VAPID_PUBLIC_KEY : null });
  if (action === 'push' && request.method === 'PUT') return addPush(request, env, user.id);
  if (action === 'push' && request.method === 'DELETE') return dropPush(request, env, user.id);
  return fail(404, '없는 주소예요');
}

async function list(env, userId, url) {
  const after = Number(url.searchParams.get('after')) || 0;
  const [state, prefs, etl] = await Promise.all([
    readJsonObject(env, stateKey(userId)),
    readJsonObject(env, prefsKey(userId)),
    env.DB.prepare('SELECT 1 FROM etl WHERE user_id = ?').bind(userId).first(),
  ]);
  const news = (state?.news ?? []).filter((n) => n.id > after);
  return json({ news, last: (state?.next ?? 1) - 1, kinds: cleanKinds(prefs?.kinds), etl: Boolean(etl) });
}

async function savePrefs(request, env, userId) {
  const body = await readJson(request);
  if (!body || !Array.isArray(body.kinds)) return fail(400, 'kinds가 없어요');
  const kinds = cleanKinds(body.kinds);
  const prefs = (await readJsonObject(env, prefsKey(userId))) ?? {};
  await writePrefs(env, userId, { ...prefs, kinds });
  return json({ kinds });
}

const writePrefs = (env, userId, prefs) => env.PHOTOS.put(prefsKey(userId), JSON.stringify(prefs), { httpMetadata: { contentType: 'application/json' } });

// ── 웹 푸시 ──

export const PUSH_MAX = 5;
export const pushReady = (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

/** 브라우저가 준 푸시 주소가 알려진 푸시 서버인가(서버가 그 주소로 요청을 보내므로 아무 주소나 받지 않는다) */
export function pushHostOk(endpoint) {
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  const h = u.hostname;
  return h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' || h === 'web.push.apple.com' || h.endsWith('.notify.windows.com') || h.endsWith('.push.apple.com');
}

async function addPush(request, env, userId) {
  const body = await readJson(request);
  const endpoint = body?.subscription?.endpoint;
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !pushHostOk(endpoint)) return fail(400, '알림 주소를 읽지 못했어요. 알림을 다시 켜 주세요');
  const prefs = (await readJsonObject(env, prefsKey(userId))) ?? {};
  const push = [...(prefs.push ?? []).filter((p) => p.endpoint !== endpoint), { endpoint, at: kstIso() }].slice(-PUSH_MAX);
  await writePrefs(env, userId, { ...prefs, push });
  return json({ ok: true });
}

async function dropPush(request, env, userId) {
  const body = await readJson(request);
  const prefs = (await readJsonObject(env, prefsKey(userId))) ?? {};
  const push = (prefs.push ?? []).filter((p) => p.endpoint !== body?.endpoint);
  if (push.length !== (prefs.push ?? []).length) await writePrefs(env, userId, { ...prefs, push });
  return json({ ok: true });
}

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** VAPID 'Authorization' 머리(RFC 8292): 푸시 서버 주소마다 12시간짜리 ES256 서명 */
export async function vapidHeader(env, endpoint, now = Date.now()) {
  const pub = fromB64url(env.VAPID_PUBLIC_KEY);
  const jwk = { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)) };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://tachyon.tachyon-project.workers.dev' })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

/**
 * 새로 생긴 소식(made) 중 그 사람이 켠 종류가 있으면 그 사람 브라우저들에 깨우기를 보낸다 → 보낸 수.
 * budget = 9_etl.js의 요청 한도(무료 요금제 한 번 바깥 요청 50개) — 하나씩 쓰고, 모자라면 보내지 않는다(앱을 열면 화면이 보여 준다).
 * 푸시 서버가 404 · 410(그 브라우저가 그만둠)이면 그 주소를 지운다.
 */
export async function pushNews(env, userId, made, { budget = { left: PUSH_MAX }, now = Date.now(), doFetch = (...a) => fetch(...a) } = {}) {
  if (!made.length || !env.PHOTOS || !pushReady(env)) return 0;
  const prefs = await readJsonObject(env, prefsKey(userId));
  const kinds = cleanKinds(prefs?.kinds);
  if (!prefs?.push?.length || !made.some((n) => kinds.includes(n.kind))) return 0;
  let sent = 0;
  const gone = new Set();
  for (const { endpoint } of prefs.push) {
    if (budget.left < 1) break;
    budget.left -= 1;
    try {
      const res = await doFetch(endpoint, { method: 'POST', headers: { authorization: await vapidHeader(env, endpoint, now), ttl: '86400', urgency: 'normal', 'content-length': '0' } });
      if (res.status === 404 || res.status === 410) gone.add(endpoint);
      else if (res.ok) sent++;
    } catch (err) {
      console.error('웹 푸시 실패', err && err.message);
    }
  }
  if (gone.size) await writePrefs(env, userId, { ...prefs, push: prefs.push.filter((p) => !gone.has(p.endpoint)) });
  return sent;
}

export const cleanKinds = (kinds) => (Array.isArray(kinds) ? KINDS.filter((k) => kinds.includes(k)) : []);

async function readJsonObject(env, key) {
  const obj = await env.PHOTOS.get(key);
  if (!obj) return null;
  try {
    return JSON.parse(await obj.text());
  } catch {
    return null; // 깨진 파일은 없는 것으로(다음 받기가 새로 쓴다)
  }
}

/**
 * eTL 과제(Canvas assignment, include[]=submission) → 견줄 모습 한 칸. 9_etl.js가 받은 그대로 넘긴다.
 * submitted = 제출 기록이 있음(9_etl.js done과 같은 셈 — 면제도), graded = 학생에게 보이는 성적의 열쇠(때가 바뀌면 다시 매김), missing = eTL이 '안 냄'으로 표시
 */
export function assignmentSnap(a, { extId, title, due, course }) {
  const s = a.submission || {};
  const submitted = Boolean(s.excused || ['submitted', 'graded', 'pending_review'].includes(s.workflow_state) || s.submitted_at);
  const visible = s.grade != null || s.score != null;
  return {
    extId,
    title,
    course,
    due: due ?? null,
    submitted,
    submittedAt: Number.isFinite(Date.parse(s.submitted_at || '')) ? kstIso(Date.parse(s.submitted_at)).slice(0, 16) : null,
    graded: visible && !s.excused ? String(s.posted_at || s.graded_at || s.score) : null,
    missing: s.missing === true,
    url: typeof a.html_url === 'string' && a.html_url.startsWith('https://myetl.snu.ac.kr/') ? a.html_url : null,
  };
}

/**
 * 지난 모습(prev.snap) · 이번에 받은 것(cur: { assignments, items }) → 새 소식(번호 · 시각 없이). 순수 함수(시험이 바로 본다)
 * items = 9_etl.js의 공지 · 자료 줄({ kind: 'notice' | 'file', course, title, url, posted, extId })
 */
export function diffEtl(prev, cur, now = Date.now()) {
  const out = [];
  for (const a of cur.assignments) {
    const base = { title: a.title, course: a.course ?? null, url: a.url ?? null, ref: a.extId };
    const p = prev.a[a.extId];
    if (!p) {
      // 새 과제: 아직 낼 수 있는 것만(이미 냈거나 마감이 지난 과제가 새로 보이는 것은 학기 중간에 과목이 더해진 때)
      if (!a.submitted && (!a.due || Date.parse(a.due) > now)) out.push({ kind: 'assignment', ...base, due: a.due });
      continue;
    }
    const [pDue, pSubmitted, pGraded, pMissing] = p;
    if (a.submitted && !pSubmitted) out.push({ kind: 'submitted', ...base, due: a.due, submitted_at: a.submittedAt });
    else if (!a.submitted && (a.due ?? null) !== (pDue ?? null)) out.push({ kind: 'due', ...base, due: a.due, prev_due: pDue ?? null });
    if (a.missing && !pMissing && !a.submitted) out.push({ kind: 'missing', ...base, due: a.due });
    if (a.graded && a.graded !== pGraded) out.push({ kind: 'graded', ...base });
  }
  const seen = new Set(prev.i);
  for (const it of cur.items) {
    if (seen.has(it.extId)) continue;
    const posted = Date.parse(it.posted || '');
    if (Number.isFinite(posted) && now - posted < RECENT_MS) out.push({ kind: it.kind, title: it.title, course: it.course, url: it.url ?? null, ref: it.extId, posted: it.posted });
  }
  return out;
}

/** 다음 지난 모습: 이번에 받은 것을 덮어 적고, 이번에 못 받은 것은 그대로 둔다(수는 끝에서 자름) */
export function nextSnap(prev, cur) {
  const a = { ...(prev?.a ?? {}) };
  for (const x of cur.assignments) {
    delete a[x.extId]; // 다시 넣어 맨 뒤로(자를 때 최근 것이 남게)
    a[x.extId] = [x.due ?? null, x.submitted ? 1 : 0, x.graded ?? null, x.missing ? 1 : 0];
  }
  const keys = Object.keys(a);
  for (const k of keys.slice(0, Math.max(0, keys.length - SNAP_A_MAX))) delete a[k];
  const now = cur.items.map((x) => x.extId);
  const fresh = new Set(now);
  const i = [...(prev?.i ?? []).filter((x) => !fresh.has(x)), ...now].slice(-SNAP_I_MAX);
  return { a, i };
}

/**
 * 9_etl.js collectUser가 받기를 마친 뒤 부른다. 소식이 생기면 번호를 붙여 R2에 적고 새로 생긴 소식을 돌려준다.
 * R2가 없거나(시험 · 준비 전) 실패하면 조용히 [] — eTL 받기는 멈추지 않는다(부르는 쪽이 catch).
 */
export async function recordEtl(env, userId, cur, now = Date.now()) {
  if (!env.PHOTOS) return [];
  const state = await readJsonObject(env, stateKey(userId));
  const found = state?.snap ? diffEtl(state.snap, cur, now) : [];
  const snap = nextSnap(state?.snap, cur);
  let next = state?.next ?? 1;
  const at = kstIso(now);
  const made = found.map((n) => ({ id: next++, at, ...n }));
  const same = state?.snap && !made.length && JSON.stringify(snap) === JSON.stringify(state.snap);
  if (!same) {
    const news = [...(state?.news ?? []), ...made].slice(-NEWS_KEEP);
    await env.PHOTOS.put(stateKey(userId), JSON.stringify({ v: 1, snap, news, next }), { httpMetadata: { contentType: 'application/json' } });
  }
  return made;
}

/** eTL 연결 끊기 · 계정 지우기: 그 사람의 소식 · 지난 모습 · 알림 설정을 지운다 */
export async function forgetNews(env, userId) {
  if (!env.PHOTOS) return;
  await env.PHOTOS.delete([stateKey(userId), prefsKey(userId)]);
}
