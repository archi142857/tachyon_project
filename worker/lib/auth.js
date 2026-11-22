// 로그인한 사용자 확인 (담당: 서버 세션)
//
// 로그인 쿠키에는 서명한 { uid(users.id), c(그 줄의 가입 시각), exp }만 담는다. DB에 세션 표를 따로 두지 않는다(30일).
// users.id는 다시 주지 않는다(1_login.js finishLogin). getUser가 가입 시각을 맞춰 보는 것은 그 규칙 전에 다시 준 번호까지 막는 두 번째 확인이다.
// 로그아웃 = 쿠키 지우기. 서명 키는 APP_SECRET에서 만든다(lib/secret.js).
//
// 다른 파일은 getUser(request, env)만 쓰면 된다 → users 행 또는 null.

import { deriveKey, b64url, fromB64url, utf8 } from './secret.js';

export const SESSION_COOKIE = 'tachyon_session';
const SESSION_DAYS = 30;

/** 로그인 쿠키(Set-Cookie 값)를 만든다. created = 그 줄의 가입 시각(방금 받은 users 행이 있으면 넘겨 D1 읽기를 아낀다) */
export async function makeSessionCookie(env, userId, now = Date.now(), created = null) {
  let c = created;
  try {
    c ??= await env.DB.prepare('SELECT created_at FROM users WHERE id = ?').bind(userId).first('created_at');
  } catch {
    // 못 읽으면 c 없이(getUser가 쿠키를 만든 때로 본다)
  }
  const payload = b64url(utf8.encode(JSON.stringify({ uid: userId, c, exp: Math.floor(now / 1000) + SESSION_DAYS * 86400 })));
  const key = await deriveKey(env, 'session');
  const sig = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(payload))));
  return cookie(SESSION_COOKIE, `${payload}.${sig}`, SESSION_DAYS * 86400);
}

export function clearSessionCookie() {
  return cookie(SESSION_COOKIE, '', 0);
}

/** 쿠키가 맞게 서명됐고 기한 안이면 { uid, c, exp }, 아니면 null */
export async function readSession(request, env, now = Date.now()) {
  const raw = getCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  try {
    const key = await deriveKey(env, 'session');
    const ok = await crypto.subtle.verify('HMAC', key, fromB64url(sig), utf8.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(utf8.decode(fromB64url(payload)));
    if (data.uid == null || !data.exp || data.exp * 1000 < now) return null;
    return data;
  } catch {
    return null;
  }
}

/** 로그인한 사용자의 users 행. 로그인 안 했으면 null. */
export async function getUser(request, env) {
  const session = await readSession(request, env);
  if (!session) return null;
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(session.uid).first();
  if (!row) return null;
  // 쿠키를 만든 뒤 같은 id로 새로 가입한 줄(가입 시각이 더 늦음)이면 지운 계정의 쿠키라 열지 않는다.
  // c가 없는 쿠키(c를 넣기 전 것 · 가입 시각을 못 읽은 것)는 만든 때(exp − 30일)와 견준다(D1 · Worker 시계 차 1분 여유)
  const later = session.c ? row.created_at > session.c : Date.parse(row.created_at) > (session.exp - SESSION_DAYS * 86400) * 1000 + 60000;
  return later ? null : row;
}

export function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function cookie(name, value, maxAgeSeconds, { path = '/' } = {}) {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;
}
