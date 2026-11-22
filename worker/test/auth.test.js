// lib/auth.js · lib/secret.js · lib/time.js 시험 (담당: 서버 세션)

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSessionCookie, clearSessionCookie, readSession, getUser, getCookie, SESSION_COOKIE } from '../lib/auth.js';
import { seal, unseal } from '../lib/secret.js';
import { kstIso, kstDate, kstMidnight } from '../lib/time.js';
import { makeEnv, addTestUser } from './helpers/server.js';

const withCookie = (setCookie) => new Request('https://tachyon.example.invalid/', { headers: { cookie: setCookie.split(';')[0] } });
const OTHER = { APP_SECRET: 'another-secret-0123456789' };

test('주소 잠그기: 다시 열면 같고, 키가 다르면 못 연다', async () => {
  const env = makeEnv();
  const url = 'https://calendar.example.invalid/private-EXAMPLE/basic.ics';
  const sealed = await seal(env, url);
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+$/);
  assert.ok(!sealed.includes('EXAMPLE'));
  assert.notEqual(await seal(env, url), sealed); // 매번 다른 글(같은 주소인지도 안 보이게)
  assert.equal(await unseal(env, sealed), url);
  await assert.rejects(unseal(OTHER, sealed));
  await assert.rejects(seal({ APP_SECRET: 'short' }, 'x'), /APP_SECRET/);
});

test('로그인 쿠키: 맞으면 uid, 고치거나 기한이 지나거나 키가 다르면 null', async () => {
  const env = makeEnv();
  const now = Date.parse('2026-11-09T00:00:00Z');
  const set = await makeSessionCookie(env, 7, now);
  assert.match(set, /^tachyon_session=.+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal((await readSession(withCookie(set), env, now + 1000)).uid, 7);

  const [payload, sig] = set.split(';')[0].split('=')[1].split('.');
  const forged = Buffer.from(JSON.stringify({ uid: 8, exp: 9999999999 })).toString('base64url');
  assert.equal(await readSession(withCookie(`${SESSION_COOKIE}=${forged}.${sig}`), env, now), null);
  assert.equal(await readSession(withCookie(`${SESSION_COOKIE}=${payload}.${sig}x`), env, now), null);
  assert.equal(await readSession(withCookie(set), env, now + 31 * 86400000), null);
  assert.equal(await readSession(withCookie(set), OTHER, now), null);
  assert.match(clearSessionCookie(), /Max-Age=0/);
});

test('getUser: 쿠키의 uid로 users 행을 찾는다', async () => {
  const env = makeEnv();
  const user = await addTestUser(env);
  const found = await getUser(withCookie(await makeSessionCookie(env, user.id)), env);
  assert.equal(found.email, 'student@example.invalid');
  assert.equal(await getUser(new Request('https://tachyon.example.invalid/'), env), null);
});

test('getUser: 계정을 지운 뒤 같은 id로 새로 가입한 사람에게 옛 쿠키가 열리지 않는다', async () => {
  const env = makeEnv();
  const setCreated = (id, at) => env.DB.prepare('UPDATE users SET created_at = ? WHERE id = ?').bind(at, id).run();
  const old = await addTestUser(env);
  await setCreated(old.id, '2026-11-01T09:00:00+09:00');
  const oldCookie = withCookie(await makeSessionCookie(env, old.id));
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(old.id).run();
  const next = await addTestUser(env, { sub: 'sub-example-2', email: 'next@example.invalid' });
  await setCreated(next.id, '2026-11-20T09:00:00+09:00');
  assert.equal(next.id, old.id); // 시험 도우미는 1_login.js 번호 규칙을 거치지 않아, 그 규칙 전처럼 같은 번호를 다시 받는다
  assert.equal(await getUser(oldCookie, env), null);
  assert.equal((await getUser(withCookie(await makeSessionCookie(env, next.id)), env)).email, 'next@example.invalid');
});

test('getUser: c 없는 쿠키(c를 넣기 전 것 · 가입 시각을 못 읽은 것)는 만든 때(exp − 30일)와 가입 시각을 견준다', async () => {
  const env = makeEnv();
  const old = await addTestUser(env);
  await env.DB.prepare('UPDATE users SET created_at = ? WHERE id = ?').bind(kstIso(Date.now() - 3600000), old.id).run(); // 한 시간 전 가입
  const realPrepare = env.DB.prepare;
  env.DB.prepare = () => {
    throw new Error('예시 D1 고장'); // 가입 시각을 못 읽으면 c 없이 만든다
  };
  let set;
  let given;
  try {
    set = await makeSessionCookie(env, old.id, Date.now() - 600000); // 10분 전에 만든 쿠키
    given = await makeSessionCookie(env, old.id, Date.now(), old.created_at); // 받은 가입 시각을 넘기면 D1을 안 읽는다
  } finally {
    env.DB.prepare = realPrepare;
  }
  const oldCookie = withCookie(set);
  assert.equal((await readSession(oldCookie, env)).c, null);
  assert.equal((await readSession(withCookie(given), env)).c, old.created_at);
  assert.equal((await getUser(oldCookie, env)).id, old.id); // 가입한 뒤에 만든 쿠키라 열린다
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(old.id).run();
  const next = await addTestUser(env, { sub: 'sub-example-2', email: 'next@example.invalid' }); // 쿠키보다 늦게(지금) 같은 번호로 가입
  assert.equal(next.id, old.id);
  assert.equal(await getUser(oldCookie, env), null);
});

test('쿠키 읽기', () => {
  const r = new Request('https://x.invalid/', { headers: { cookie: 'a=1; tachyon_session=abc.def; b=2' } });
  assert.equal(getCookie(r, 'tachyon_session'), 'abc.def');
  assert.equal(getCookie(r, 'none'), null);
});

test('시각 글자는 schema.sql 모양(+09:00, 종일은 날짜만)', () => {
  const ms = Date.parse('2026-11-09T15:30:05.123Z'); // 한국 11/10 00:30
  assert.equal(kstIso(ms), '2026-11-10T00:30:05+09:00');
  assert.equal(kstDate(ms), '2026-11-10');
  assert.equal(new Date(kstMidnight(ms)).toISOString(), '2026-11-09T15:00:00.000Z');
});
