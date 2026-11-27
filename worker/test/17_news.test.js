// worker/17_news.js 시험(eTL 새 소식 · 제출 확인). 과제 · 공지 · 과목은 모두 지어낸 예시다. R2는 가짜(Map).
// 실행: node --test "worker/test/*.test.js"

import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, NEWS_KEEP, PUSH_MAX, assignmentSnap, cleanKinds, diffEtl, forgetNews, handle, nextSnap, prefsKey, pushHostOk, pushNews, recordEtl, stateKey, vapidHeader } from '../17_news.js';
import { makeEnv, addTestUser } from './helpers/server.js';
import { fakeR2 } from './helpers/r2.js';

const NOW = Date.parse('2026-11-27T05:30:00Z'); // 한국 14:30
const DAY = 86400000;

const A = (id, o = {}) => ({ extId: `event-assignment-${id}`, title: `예시 과제 ${id} [예시 과목]`, course: '예시 과목', due: '2026-12-02T23:59:00+09:00', submitted: false, submittedAt: null, graded: null, missing: false, url: null, ...o });
const I = (kind, id, o = {}) => ({ kind, course: '예시 과목', title: `예시 ${kind} ${id}`, url: null, posted: '2026-11-27T10:00:00+09:00', extId: `${kind}-${id}`, ...o });
const snapOf = (cur) => nextSnap(null, cur);

test('diffEtl: 새 과제 · 마감 바뀜 · 제출 확인 · 안 냄 · 성적 · 새 공지 · 새 자료', () => {
  const prev = snapOf({ assignments: [A(1), A(2), A(3), A(4), A(5, { due: null })], items: [I('notice', 1), I('file', 1)] });
  const cur = {
    assignments: [
      A(1), // 그대로
      A(2, { due: '2026-12-04T23:59:00+09:00' }), // 마감 바뀜
      A(3, { submitted: true, submittedAt: '2026-11-27T14:03' }), // 냈다
      A(4, { missing: true, due: '2026-11-26T23:59:00+09:00' }), // 마감 지남 · 안 냄(마감도 바뀐 것으로 보임)
      A(5, { due: '2026-12-10T23:59:00+09:00' }), // 마감이 생김
      A(6), // 새 과제
      A(7, { due: '2026-11-20T23:59:00+09:00' }), // 새로 보이지만 마감이 지남 → 소식 아님
      A(8, { submitted: true }), // 새로 보이지만 이미 냄 → 소식 아님
    ],
    items: [I('notice', 1), I('notice', 2), I('file', 2), I('file', 3, { posted: '2026-11-10T10:00:00+09:00' })], // file-3은 올린 지 오래
  };
  const news = diffEtl(prev, cur, NOW);
  assert.deepEqual(
    news.map((n) => [n.kind, n.ref]),
    [
      ['due', 'event-assignment-2'],
      ['submitted', 'event-assignment-3'],
      ['due', 'event-assignment-4'],
      ['missing', 'event-assignment-4'],
      ['due', 'event-assignment-5'],
      ['assignment', 'event-assignment-6'],
      ['notice', 'notice-2'],
      ['file', 'file-2'],
    ],
  );
  assert.equal(news[0].prev_due, '2026-12-02T23:59:00+09:00');
  assert.equal(news[0].due, '2026-12-04T23:59:00+09:00');
  assert.equal(news[1].submitted_at, '2026-11-27T14:03');
  assert.equal(news[4].prev_due, null);
  assert.equal(news[6].course, '예시 과목');
});

test('diffEtl: 성적은 보이게 될 때 · 다시 매길 때 한 번씩, 낸 과제의 마감이 바뀌어도 소식 아님', () => {
  const prev = snapOf({ assignments: [A(1, { submitted: true }), A(2, { submitted: true, graded: '2026-11-20T00:00:00Z' })], items: [] });
  const cur = { assignments: [A(1, { submitted: true, graded: '2026-11-27T01:00:00Z', due: '2026-12-09T23:59:00+09:00' }), A(2, { submitted: true, graded: '2026-11-20T00:00:00Z' })], items: [] };
  assert.deepEqual(diffEtl(prev, cur, NOW).map((n) => [n.kind, n.ref]), [['graded', 'event-assignment-1']]);
  const again = { assignments: [A(2, { submitted: true, graded: '2026-11-27T02:00:00Z' })], items: [] };
  assert.deepEqual(diffEtl(nextSnap(prev, cur), again, NOW).map((n) => n.kind), ['graded']);
});

test('nextSnap: 이번에 못 받은 과제 · 공지는 남겨서 다음에 새 것으로 울리지 않는다', () => {
  const first = snapOf({ assignments: [A(1), A(2)], items: [I('file', 1), I('notice', 1)] });
  const partial = nextSnap(first, { assignments: [A(2, { submitted: true })], items: [I('notice', 1)] }); // 과제 1 · 자료 1을 못 받은 차례
  assert.deepEqual(Object.keys(partial.a), ['event-assignment-1', 'event-assignment-2']);
  assert.deepEqual(partial.a['event-assignment-2'], ['2026-12-02T23:59:00+09:00', 1, null, 0]);
  assert.deepEqual(partial.i, ['file-1', 'notice-1']);
  assert.deepEqual(diffEtl(partial, { assignments: [A(1)], items: [I('file', 1)] }, NOW), []);
});

test('recordEtl: 처음은 모습만 적고(소식 없음), 다음부터 번호를 붙여 적는다 · 바뀐 것이 없으면 쓰지 않는다', async () => {
  const env = { PHOTOS: fakeR2() };
  assert.deepEqual(await recordEtl(env, 7, { assignments: [A(1)], items: [I('notice', 1)] }, NOW), []);
  assert.equal(env.PHOTOS.puts, 1);
  const made = await recordEtl(env, 7, { assignments: [A(1, { submitted: true, submittedAt: '2026-11-27T14:03' }), A(2)], items: [I('notice', 1), I('file', 9)] }, NOW + 60000);
  assert.deepEqual(made.map((n) => [n.id, n.kind]), [[1, 'submitted'], [2, 'assignment'], [3, 'file']]);
  assert.equal(made[0].at, '2026-11-27T14:31:00+09:00');
  await recordEtl(env, 7, { assignments: [A(1, { submitted: true, submittedAt: '2026-11-27T14:03' }), A(2)], items: [I('notice', 1), I('file', 9)] }, NOW + 120000);
  assert.equal(env.PHOTOS.puts, 2); // 그대로면 쓰지 않는다
  const state = JSON.parse(env.PHOTOS.store.get(stateKey(7)));
  assert.equal(state.next, 4);
  assert.equal(state.news.length, 3);
  // 다른 사람 것과 섞이지 않는다
  assert.deepEqual(await recordEtl(env, 8, { assignments: [A(1)], items: [] }, NOW), []);
  // 소식은 최근 NEWS_KEEP개만
  for (let k = 0; k < NEWS_KEEP + 5; k++) await recordEtl(env, 7, { assignments: [A(100 + k)], items: [] }, NOW + k * 1000);
  const kept = JSON.parse(env.PHOTOS.store.get(stateKey(7))).news;
  assert.equal(kept.length, NEWS_KEEP);
  assert.equal(kept.at(-1).id, 3 + NEWS_KEEP + 5);
  // R2가 없으면 조용히 빈 목록
  assert.deepEqual(await recordEtl({}, 7, { assignments: [A(1)], items: [] }, NOW), []);
});

test('assignmentSnap: 제출 · 면제 · 보이는 성적 · 안 냄 · eTL 주소만', () => {
  const base = { extId: 'event-assignment-1', title: '예시 과제', due: '2026-12-02T23:59:00+09:00', course: '예시 과목' };
  const s = (submission, extra = {}) => assignmentSnap({ id: 1, submission, ...extra }, base);
  assert.equal(s({ workflow_state: 'unsubmitted' }).submitted, false);
  assert.equal(s({ workflow_state: 'submitted', submitted_at: '2026-11-27T05:03:00Z' }).submittedAt, '2026-11-27T14:03');
  assert.equal(s({ excused: true }).submitted, true);
  assert.equal(s({ excused: true, score: 0 }).graded, null); // 면제는 성적 소식 아님
  assert.equal(s({ workflow_state: 'graded', score: 9, graded_at: '2026-11-27T01:00:00Z' }).graded, '2026-11-27T01:00:00Z');
  assert.equal(s({ workflow_state: 'graded', score: null, grade: null, graded_at: '2026-11-27T01:00:00Z' }).graded, null); // 아직 학생에게 안 보임
  assert.equal(s({ missing: true }).missing, true);
  assert.equal(s({}, { html_url: 'https://myetl.snu.ac.kr/courses/1/assignments/1' }).url, 'https://myetl.snu.ac.kr/courses/1/assignments/1');
  assert.equal(s({}, { html_url: 'https://evil.example/x' }).url, null);
  assert.equal(s({ submitted_at: '이상한 값' }).submittedAt, null);
});

const call = (env, user, path, init = {}) => handle(new Request(`https://tachyon.example.invalid${path}`, init), env, {}, user);

test('주소: 새 소식 읽기(after 뒤만) · 알림 종류 저장(모르는 것은 버림) · 로그인 · 준비 전', async () => {
  const env = makeEnv({ PHOTOS: fakeR2() });
  const user = await addTestUser(env);
  assert.equal((await call(env, null, '/api/news')).status, 401);
  assert.equal((await call({ ...env, PHOTOS: undefined }, user, '/api/news')).status, 503);
  assert.equal((await call(env, user, '/api/news/other')).status, 404);
  assert.equal((await call(env, user, '/api/news/prefs/x', { method: 'PUT' })).status, 404);
  let body = await (await call(env, user, '/api/news')).json();
  assert.deepEqual(body, { news: [], last: 0, kinds: [], etl: false });

  await recordEtl(env, user.id, { assignments: [A(1)], items: [] }, NOW);
  await recordEtl(env, user.id, { assignments: [A(1), A(2), A(3)], items: [] }, NOW);
  env.DB.sqlite.prepare("INSERT INTO etl (user_id, token) VALUES (?, 'v1.example.sealed')").run(user.id);
  body = await (await call(env, user, '/api/news?after=1')).json();
  assert.deepEqual(body.news.map((n) => n.id), [2]);
  assert.equal(body.last, 2);
  assert.equal(body.etl, true);

  assert.equal((await call(env, user, '/api/news/prefs', { method: 'PUT', body: '{}' })).status, 400);
  const saved = await (await call(env, user, '/api/news/prefs', { method: 'PUT', body: JSON.stringify({ kinds: ['submitted', 'zzz', 'due', 'due'] }) })).json();
  assert.deepEqual(saved.kinds, ['due', 'submitted']); // KINDS 순서 · 겹침 없이
  assert.deepEqual((await (await call(env, user, '/api/news')).json()).kinds, ['due', 'submitted']);

  await forgetNews(env, user.id);
  assert.equal(env.PHOTOS.store.has(stateKey(user.id)), false);
  assert.equal(env.PHOTOS.store.has(prefsKey(user.id)), false);
});

test('cleanKinds: 배열이 아니면 빈 것, 순서는 KINDS', () => {
  assert.deepEqual(cleanKinds(null), []);
  assert.deepEqual(cleanKinds(['file', 'assignment']), ['assignment', 'file']);
  assert.equal(KINDS.length, 7);
});

// ── 웹 푸시 ──

/** 시험용 VAPID 열쇠 한 쌍(이 시험 안에서만 만들고 버림) → { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, verify } */
async function testVapid() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const b64 = (u8) => Buffer.from(u8).toString('base64url');
  return { VAPID_PUBLIC_KEY: b64(raw), VAPID_PRIVATE_KEY: jwk.d, publicKey: pair.publicKey };
}

test('pushHostOk: 알려진 푸시 서버 주소만', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/QK', 'https://wns2-par02p.notify.windows.com/w/?token=x'])
    assert.equal(pushHostOk(ok), true, ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://user:pw@fcm.googleapis.com/x', '이상한 값', 'https://127.0.0.1/x'])
    assert.equal(pushHostOk(bad), false, bad);
});

test('vapidHeader: 푸시 서버마다 ES256 서명(공개 키로 맞는지 확인) · aud = 그 서버 · 12시간', async () => {
  const v = await testVapid();
  const header = await vapidHeader(v, 'https://fcm.googleapis.com/fcm/send/abc', NOW);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.equal(k, v.VAPID_PUBLIC_KEY);
  const [h, c, sig] = t.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { typ: 'JWT', alg: 'ES256' });
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.exp, Math.floor(NOW / 1000) + 12 * 3600);
  assert.match(claims.sub, /^https:\/\//);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, v.publicKey, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${h}.${c}`));
  assert.equal(ok, true);
});

test('푸시 주소: 준비 전 ready false · 받기 · 그만 · 이상한 주소 400 · 한 사람 PUSH_MAX개', async () => {
  const env = makeEnv({ PHOTOS: fakeR2() });
  const user = await addTestUser(env);
  assert.deepEqual(await (await call(env, user, '/api/news/push')).json(), { ready: false, key: null });
  const v = await testVapid();
  Object.assign(env, { VAPID_PUBLIC_KEY: v.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: v.VAPID_PRIVATE_KEY });
  assert.deepEqual(await (await call(env, user, '/api/news/push')).json(), { ready: true, key: v.VAPID_PUBLIC_KEY });
  const sub = (n) => ({ subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/example-${n}`, keys: { p256dh: 'x', auth: 'y' } } });
  assert.equal((await call(env, user, '/api/news/push', { method: 'PUT', body: JSON.stringify({ subscription: { endpoint: 'https://evil.example/x' } }) })).status, 400);
  for (let n = 1; n <= PUSH_MAX + 2; n++) assert.equal((await call(env, user, '/api/news/push', { method: 'PUT', body: JSON.stringify(sub(n)) })).status, 200);
  await call(env, user, '/api/news/push', { method: 'PUT', body: JSON.stringify(sub(7)) }); // 같은 주소는 하나로(맨 뒤로)
  let prefs = JSON.parse(env.PHOTOS.store.get(prefsKey(user.id)));
  assert.deepEqual(prefs.push.map((p) => p.endpoint.slice(-1)), ['3', '4', '5', '6', '7']);
  assert.ok(!JSON.stringify(prefs).includes('p256dh'), '내용 없는 깨우기만 보내니 브라우저 암호 키는 적지 않는다');
  await call(env, user, '/api/news/prefs', { method: 'PUT', body: JSON.stringify({ kinds: ['submitted'] }) }); // 종류를 바꿔도 받는 주소는 그대로
  await call(env, user, '/api/news/push', { method: 'DELETE', body: JSON.stringify({ endpoint: sub(5).subscription.endpoint }) });
  prefs = JSON.parse(env.PHOTOS.store.get(prefsKey(user.id)));
  assert.deepEqual(prefs.kinds, ['submitted']);
  assert.deepEqual(prefs.push.map((p) => p.endpoint.slice(-1)), ['3', '4', '6', '7']);
});

test('pushNews: 켠 종류가 있을 때만, 요청 한도 안에서, 내용 없이 보내고 · 그만둔 브라우저(410)는 지운다', async () => {
  const v = await testVapid();
  const env = { PHOTOS: fakeR2(), VAPID_PUBLIC_KEY: v.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: v.VAPID_PRIVATE_KEY };
  env.PHOTOS.store.set(prefsKey(3), JSON.stringify({ kinds: ['submitted'], push: [1, 2, 3].map((n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/ex-${n}` })) }));
  const sentTo = [];
  const doFetch = async (url, init) => {
    sentTo.push([url.slice(-4), init.method, init.body ?? null, /^vapid t=/.test(init.headers.authorization)]);
    return new Response('', { status: url.endsWith('ex-2') ? 410 : 201 });
  };
  assert.equal(await pushNews(env, 3, [{ kind: 'file' }], { doFetch }), 0); // 켠 종류가 아님
  assert.equal(sentTo.length, 0);
  const budget = { left: 2 };
  assert.equal(await pushNews(env, 3, [{ kind: 'submitted' }], { doFetch, budget, now: NOW }), 1);
  assert.deepEqual(sentTo, [['ex-1', 'POST', null, true], ['ex-2', 'POST', null, true]]); // 한도 2 → 둘만
  assert.equal(budget.left, 0);
  assert.deepEqual(JSON.parse(env.PHOTOS.store.get(prefsKey(3))).push.map((p) => p.endpoint.slice(-4)), ['ex-1', 'ex-3']);
  assert.equal(await pushNews({ ...env, VAPID_PRIVATE_KEY: undefined }, 3, [{ kind: 'submitted' }], { doFetch }), 0); // 비밀값이 없으면 안 보냄
});
