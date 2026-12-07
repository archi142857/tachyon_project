// lib/series.js 시험: 반복 일정 지우기(이 일정만 · 그 뒤 · 모두)와 메모 '…일정에서 지우기'(12-04). 사람 · 일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { makeSessionCookie } from '../lib/auth.js';
import { seriesKey } from '../lib/series.js';
import { suggestEvent } from '../3_memo_popup.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';

const ORIGIN = 'https://tachyon.example.invalid';
const NOW = Date.parse('2026-11-09T03:00:00Z'); // 한국 11/9(월) 12:00
const realNow = Date.now;
test.before(() => {
  Date.now = () => NOW;
});
test.after(() => {
  Date.now = realNow;
});

const at = (day, hh = 8) => Date.parse(`2026-11-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:00:00+09:00`);
// 폰 캘린더의 반복 일정 둘: 아침 모임(월 · 화, 폰 id 901) · 저녁 예배(수, 폰 id 902). 11/2는 지난 것
const PHONE = [
  ...[2, 9, 10, 16, 17].map((d) => ({ id: '901', title: '예시 아침 모임', start: at(d), end: at(d, 9), allDay: false })),
  ...[4, 11, 18].map((d) => ({ id: '902', title: '예시 저녁 예배', start: at(d, 18), end: at(d, 19), allDay: false })),
  { id: '903', title: '예시 동아리', start: at(12, 19), end: at(12, 21), allDay: false },
];

async function setup() {
  const env = makeEnv();
  const user = await addTestUser(env);
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  const call = async (path, { method = 'GET', body } = {}) => {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env, makeCtx());
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call('/api/feeds/device', { method: 'POST', body: { events: PHONE } })).status, 200);
  const rows = () => env.DB.sqlite.prepare('SELECT id, title, start, moved_to FROM events WHERE user_id = ? ORDER BY start').all(user.id);
  const idOf = (title, day) => rows().find((r) => r.title === title && r.start.startsWith(`2026-11-${String(day).padStart(2, '0')}`)).id;
  const visible = async () => (await call('/api/events?from=2026-11-01&to=2026-12-01')).data.events.map((e) => `${e.title} ${e.start.slice(5, 10)}`);
  return { env, user, call, rows, idOf, visible };
}

test('묶음 열쇠: 출처마다 반복 한 줄씩을 하나로 묶는다', () => {
  const s = '2026-11-09T08:00:00+09:00';
  assert.equal(seriesKey({ source: 'device', ext_id: '901@1794528000000', start: s }), '901');
  assert.equal(seriesKey({ source: 'etl', ext_id: 'uid-1@example.invalid#20261109', start: s }), 'uid-1@example.invalid');
  assert.equal(seriesKey({ source: 'google', ext_id: 'abc123_20261109T000000Z', gcal_id: 'abc123_20261109T000000Z', start: s }), 'abc123');
  assert.equal(seriesKey({ source: 'etl', ext_id: 'api-class-77-2026-11-09-0930', start: s }), 'api-class-77');
  assert.equal(seriesKey({ source: 'memo', ext_id: 'memo:12:w3', start: s }), 'memo:12');
  assert.equal(seriesKey({ source: 'memo', ext_id: 'add:k1:w2', start: s }), 'add:k1');
  assert.equal(seriesKey({ source: 'timetable', ext_id: 'tt:예시 수업|1|09:30|2026-11-09', start: s }), 'tt:예시 수업');
  assert.equal(seriesKey({ source: 'memo', ext_id: null, start: s }), seriesKey({ source: 'memo', ext_id: null, start: '2026-11-16T08:00:00+09:00' })); // 같은 요일 · 시각
});

test('폰 캘린더 반복 일정: 묶음 크기, 이 일정만 가리기와 되돌리기, 그 뒤 가리기는 나중에 들어온 줄도', async () => {
  const { env, user, call, rows, idOf, visible } = await setup();
  const tue = idOf('예시 아침 모임', 10);
  assert.deepEqual((await call(`/api/events/${tue}/series`)).data, { count: 5, after: 3, hide: true });

  // 이 일정만: 지우지 않고 가린다(폰 캘린더가 원본이라 지우면 다시 생긴다). 되돌리기 = show
  const one = await call(`/api/events/${tue}`, { method: 'DELETE' });
  assert.deepEqual([one.status, one.data.ids, one.data.hidden, one.data.deleted], [200, [tue], [tue], 0]);
  assert.ok(!(await visible()).includes('예시 아침 모임 11-10'));
  assert.equal((await call('/api/events/show', { method: 'POST', body: { ids: [tue] } })).data.shown, 1);
  assert.ok((await visible()).includes('예시 아침 모임 11-10'));

  // 그 뒤 모두(11/10부터): 지난 11/2 · 11/9는 남는다
  const after = await call(`/api/events/${tue}?scope=after`, { method: 'DELETE' });
  assert.equal(after.data.hidden.length, 3);
  assert.deepEqual((await visible()).filter((t) => t.startsWith('예시 아침 모임')), ['예시 아침 모임 11-02', '예시 아침 모임 11-09']);
  // 폰이 다음 주 것을 더 보내도(기간이 밀림) 같은 묶음이면 가린 채로, 다른 일정은 그대로
  const more = [...PHONE, { id: '901', title: '예시 아침 모임', start: at(23), end: at(23, 9), allDay: false }, { id: '904', title: '예시 아침 모임', start: at(24), end: at(24, 9), allDay: false }];
  assert.equal((await call('/api/feeds/device', { method: 'POST', body: { events: more } })).status, 200);
  const shown = await visible();
  assert.ok(!shown.includes('예시 아침 모임 11-23'), '같은 폰 id의 새 줄은 가림');
  assert.ok(shown.includes('예시 아침 모임 11-24'), '이름이 같아도 다른 폰 일정은 그대로');
  assert.equal(rows().length, 11);
  assert.equal(env.DB.sqlite.prepare("SELECT count(*) n FROM log WHERE action = 'item_delete' AND user_id = ?").get(user.id).n, 2);
});

test('직접 넣은 매주 일정: 그 뒤 · 모두는 줄을 지운다', async () => {
  const { call } = await setup();
  const made = await call('/api/events', { method: 'POST', body: { title: '예시 스터디', start: '2026-11-10T19:00:00+09:00', end: '2026-11-10T20:00:00+09:00', repeat: true } });
  const [first, second, third] = made.data.ids;
  assert.deepEqual((await call(`/api/events/${second}/series`)).data, { count: made.data.repeat, after: made.data.repeat - 1, hide: false });
  const after = await call(`/api/events/${third}?scope=after`, { method: 'DELETE' });
  assert.equal(after.data.deleted, made.data.repeat - 2);
  assert.deepEqual(after.data.hidden, []);
  assert.deepEqual((await call(`/api/events/${first}/series`)).data, { count: 2, after: 2, hide: false });
  const all = await call(`/api/events/${second}?scope=all`, { method: 'DELETE' });
  assert.deepEqual(all.data.ids.sort(), [first, second].sort());
  assert.equal((await call(`/api/events/${first}/series`)).status, 404);
});

test('메모 "…일정에서 지우기": 찾은 반복 일정을 묶음 하나로 묻고, 저장하면 앞으로 것만 지운다', async () => {
  const { env, user, call, visible } = await setup();
  const ask = (text) => suggestEvent(env, text, new Date(NOW), { userId: user.id });

  const popup = await ask('예시 아침 모임, 예시 저녁 예배 일정에서 지우기');
  assert.equal(popup.kind, 'delete');
  assert.equal(popup.date, null);
  // 아침 모임은 오늘(11/9) 8시가 지나 내일 것부터 4번 → 3번(11/10 · 16 · 17), 저녁 예배는 11/11 · 18
  assert.deepEqual(popup.items.map((it) => [it.title, it.start.slice(5, 10), it.count, it.days, it.hide]), [
    ['예시 아침 모임', '11-10', 3, [1, 2], true],
    ['예시 저녁 예배', '11-11', 2, [3], true],
  ]);
  assert.deepEqual(popup.missing, []);

  const memo = env.DB.sqlite.prepare('INSERT INTO memos (user_id, text) VALUES (?, ?) RETURNING id').get(user.id, 'x');
  const saved = await call(`/api/memo/${memo.id}/save`, { method: 'POST', body: { kind: 'delete', items: popup.items.map((it) => ({ id: it.id, scope: 'after' })) } });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.hidden.length, 5);
  const left = await visible();
  assert.deepEqual(left.filter((t) => /아침 모임|저녁 예배/.test(t)), ['예시 아침 모임 11-02', '예시 저녁 예배 11-04', '예시 아침 모임 11-09']);
  assert.equal(env.DB.sqlite.prepare('SELECT handled FROM memos WHERE id = ?').get(memo.id).handled, 1);
});

test('메모 지우기: 날짜를 쓰면 그날 것, 줄임말 · 붙은 토씨, 못 찾으면', async () => {
  const { env, user } = await setup();
  const ask = (text) => suggestEvent(env, text, new Date(NOW), { userId: user.id });

  const one = await ask('다음 주 수요일 예시 저녁 예배 취소');
  assert.deepEqual([one.date, one.items.length, one.items[0].start.slice(5, 10), one.items[0].count], ['2026-11-18', 1, '11-18', 1]);
  assert.equal((await ask('예시동아리랑 예시 저녁 예배 삭제해 줘')).items.length, 2); // '랑'은 떼고 띄어쓰기는 무시
  assert.equal((await ask('예동 빼 줘')).items[0].title, '예시 동아리'); // 줄임말(첫 글자부터 차례로)
  // '일정'이라는 말이 있으면 못 찾은 이름을 알린다. 없으면 여느 메모(할 일 '사진 지우기')
  assert.deepEqual(await ask('예시 축구 일정에서 지우기'), { kind: 'delete', by: 'rule', date: null, items: [], missing: ['예시', '축구'], none: [] });
  assert.notEqual((await ask('폰 사진 지우기'))?.kind, 'delete');
  assert.notEqual((await ask('예시 아침 모임 회의록 파일 삭제'))?.kind, 'delete'); // 일정 이름 말고 다른 낱말이 남으면 지우기가 아니다
});

test('구글 주소 일정(연동 안 함)도 이제 지우기 = 가리기(전에는 409)', async () => {
  const { env, user, call, visible } = await setup();
  const id = env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id) VALUES (?, '예시 수업', '2026-11-12T10:00:00+09:00', '2026-11-12T11:00:00+09:00', 'google', 'u1@example.invalid') RETURNING id").get(user.id).id;
  const r = await call(`/api/events/${id}`, { method: 'DELETE' });
  assert.deepEqual([r.status, r.data.hidden], [200, [id]]);
  assert.ok(!(await visible()).includes('예시 수업 11-12'));
});

test('메모 "…오늘부로 종료" · "다음 주부터 그만" · "이번 주까지만": 그날부터 앞으로 모두, 다른 캘린더의 같은 이름 · 시각도 한 묶음(12-07)', async () => {
  const { env, user, call, visible } = await setup();
  const ask = (text) => suggestEvent(env, text, new Date(NOW), { userId: user.id });
  // 구글 주소 캘린더에도 같은 이름 · 시각의 아침 모임(폰 것이 끝난 뒤 이어지는 것)
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id) VALUES (?, '예시 아침 모임', '2026-11-23T08:00:00+09:00', '2026-11-23T09:00:00+09:00', 'google', 'u2@example.invalid')").run(user.id);

  const stop = await ask('예시 아침 모임, 예시 저녁 예배 오늘부로 종료');
  assert.deepEqual([stop.kind, stop.date, stop.from, stop.missing, stop.none], ['delete', '2026-11-09', true, [], []]);
  assert.deepEqual(stop.items.map((it) => [it.title, it.start.slice(5, 10), it.count]), [
    ['예시 아침 모임', '11-10', 4], // 오늘 8시는 지났다. 폰 3번 + 구글 1번
    ['예시 저녁 예배', '11-11', 2],
  ]);

  const next = await ask('예시 저녁 예배, 예시 동아리 다음 주부터 그만');
  assert.deepEqual([next.date, next.from, next.items.map((it) => [it.title, it.start.slice(5, 10), it.count]), next.none], ['2026-11-16', true, [['예시 저녁 예배', '11-18', 1]], ['예시 동아리(11월 16일부터)']]);
  const until = await ask('예시 저녁 예배 이번 주까지만 하고 종료');
  assert.deepEqual([until.date, until.items.map((it) => it.start.slice(5, 10))], ['2026-11-16', ['11-18']]);

  // 저장하면 다른 캘린더 것까지 가린다. 같은 메모를 또 쓰면 앞으로 남은 것이 없다고 알린다
  const memo = env.DB.sqlite.prepare('INSERT INTO memos (user_id, text) VALUES (?, ?) RETURNING id').get(user.id, 'x');
  const saved = await call(`/api/memo/${memo.id}/save`, { method: 'POST', body: { kind: 'delete', items: [{ id: stop.items[0].id, scope: 'after' }] } });
  assert.equal(saved.data.hidden.length, 4);
  assert.deepEqual((await visible()).filter((t) => t.startsWith('예시 아침 모임')), ['예시 아침 모임 11-02', '예시 아침 모임 11-09']);
  const again = await ask('예시 아침 모임 오늘부로 종료');
  assert.deepEqual([again.items, again.none], [[], ['예시 아침 모임']]);
  assert.notEqual((await ask('예시 아침 모임 회의록 정리 종료'))?.kind, 'delete'); // 일정 이름 말고 다른 낱말이 남으면 여느 메모
});
