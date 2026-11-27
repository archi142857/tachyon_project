// 10_together.js 시험 (담당: 서버 세션). 사람·일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { TOGETHER_TABLES, availability, bestTimes, slotStarts } from '../10_together.js';
import { makeSessionCookie } from '../lib/auth.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';

const ORIGIN = 'https://tachyon.example.invalid';
const NOW = Date.parse('2026-11-12T03:00:00Z'); // 한국 11/12(목) 12:00
const realNow = Date.now;
test.before(() => {
  Date.now = () => NOW;
});
test.after(() => {
  Date.now = realNow;
});

async function setup({ tables = true } = {}) {
  const env = makeEnv();
  // 표는 schema.sql에 있다. '원격 D1에 아직 없음'을 볼 때만 지운다(자식 표부터).
  if (!tables) for (const name of [...TOGETHER_TABLES].reverse()) env.DB.sqlite.exec(`DROP TABLE ${name}`);
  const people = {};
  for (const [key, name] of [['a', '예시 가'], ['b', '예시 나'], ['c', '예시 다'], ['d', '예시 라']]) {
    const user = await addTestUser(env, { sub: `sub-${key}`, email: `${key}@example.invalid`, name });
    const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
    people[key] = { ...user, cookie };
  }
  return { env, ...people };
}

async function call(env, who, path, { method = 'GET', body } = {}) {
  const headers = { origin: ORIGIN };
  if (who) headers.cookie = who.cookie;
  const res = await worker.fetch(new Request(`${ORIGIN}/api/together${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, makeCtx());
  return { status: res.status, data: await res.json() };
}

const addEvent = (env, user, title, start, end, extra = {}) =>
  env.DB.sqlite
    .prepare('INSERT INTO events (user_id, title, start, "end", place, source, ext_id, moved_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, title, start, end, extra.place ?? null, extra.source ?? 'memo', extra.extId ?? `${title}-${start}`, extra.movedTo ?? null);

async function befriend(env, from, to) {
  const inv = await call(env, from, '/invite', { method: 'POST' });
  return call(env, to, '/join', { method: 'POST', body: { code: inv.data.code } });
}

const logs = (env, action) => env.DB.sqlite.prepare('SELECT count(*) n FROM log WHERE action = ?').get(action).n;

test('표가 원격 D1에 아직 없으면 503, 로그인 안 하면 401', async () => {
  const { env, a } = await setup({ tables: false });
  assert.equal((await call(env, a, '')).status, 503);
  assert.equal((await call(env, null, '')).status, 401);
});

test('친구: 링크 만들기 → 미리 보기 → 친구 되기(둘 다에게 보임) → 끊기. 내 링크·없는 링크·지난 링크', async () => {
  const { env, a, b } = await setup();
  const inv = await call(env, a, '/invite', { method: 'POST' });
  assert.equal(inv.status, 200);
  assert.match(inv.data.code, /^[\w-]{22}$/);
  assert.equal(inv.data.url, `${ORIGIN}/?join=${inv.data.code}`);
  assert.equal(inv.data.expiresAt, '2026-11-19T12:00:00+09:00');
  assert.equal((await call(env, a, '/invite', { method: 'POST' })).data.code, inv.data.code); // 살아 있는 링크를 다시 준다(초대 한도에 막히지 않게)

  assert.deepEqual((await call(env, b, `/join/${inv.data.code}`)).data, { ok: true, kind: 'friend', from: { name: '예시 가' }, mine: false });
  assert.equal((await call(env, a, '/join', { method: 'POST', body: { code: inv.data.code } })).status, 400); // 내 링크
  const joined = await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } });
  assert.deepEqual(joined.data, { ok: true, kind: 'friend', friend: { id: a.id, name: '예시 가' } });
  const again = await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } }); // 두 번 눌러도 그대로, 이미 친구라고
  assert.deepEqual(again.data, { ok: true, kind: 'friend', friend: { id: a.id, name: '예시 가' }, already: true });
  assert.equal(logs(env, 'friend_add'), 1);

  assert.deepEqual((await call(env, a, '')).data.friends, [{ id: b.id, name: '예시 나' }]);
  assert.deepEqual((await call(env, b, '')).data.friends, [{ id: a.id, name: '예시 가' }]);
  const overview = JSON.stringify((await call(env, b, '')).data);
  assert.ok(!overview.includes('@example.invalid'), '이메일은 남에게 안 보낸다');

  assert.equal((await call(env, b, '/join/nothing-like-this-code')).status, 404);
  env.DB.sqlite.prepare("UPDATE invites SET expires_at = '2026-11-12T11:59:59+09:00'").run();
  assert.equal((await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } })).status, 410);

  assert.equal((await call(env, b, `/friends/${a.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual((await call(env, a, '')).data.friends, []);
  assert.equal((await call(env, b, `/friends/${a.id}`, { method: 'DELETE' })).status, 404);
  assert.equal(logs(env, 'friend_remove'), 1); // 404는 기록하지 않는다

  // 끊은 사람의 친구 링크는 거둔다: 끊긴 쪽이 옛 링크로 동의 없이 다시 친구가 되지 않게
  const link = await call(env, a, '/invite', { method: 'POST' });
  await call(env, b, '/join', { method: 'POST', body: { code: link.data.code } });
  assert.equal((await call(env, a, `/friends/${b.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, b, '/join', { method: 'POST', body: { code: link.data.code } })).status, 404);
  assert.deepEqual((await call(env, b, '')).data.friends, []);
});

test('그룹: 만들기·링크로 들어오기·친구 바로 넣기·이름(방장만)·내보내기·남은 못 봄', async () => {
  const { env, a, b, c, d } = await setup();
  await befriend(env, a, c);
  const made = await call(env, a, '/groups', { method: 'POST', body: { name: '  예시   스터디  ' } });
  assert.deepEqual(made.data.group, { id: made.data.group.id, name: '예시 스터디', owner: true, members: 1 });
  const g = made.data.group.id;
  assert.equal((await call(env, a, '/groups', { method: 'POST', body: { name: '' } })).status, 400);
  // 글 방향을 뒤집는 글자 · 안 보이는 글자는 지운다(초대 미리 보기에서 이름을 꾸며 속이지 않게)
  assert.equal((await call(env, d, '/groups', { method: 'POST', body: { name: '예시‮ 그룹⁦​' } })).data.group.name, '예시 그룹');

  const inv = await call(env, a, `/groups/${g}/invite`, { method: 'POST' });
  assert.deepEqual((await call(env, b, `/join/${inv.data.code}`)).data, { ok: true, kind: 'group', from: { name: '예시 가' }, mine: false, group: { name: '예시 스터디', members: 1 } });
  assert.deepEqual((await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } })).data, { ok: true, kind: 'group', group: { id: g, name: '예시 스터디' } });
  assert.equal((await call(env, a, `/groups/${g}/members`, { method: 'POST', body: { friendId: c.id } })).status, 200);
  assert.equal((await call(env, a, `/groups/${g}/members`, { method: 'POST', body: { friendId: d.id } })).status, 404); // 친구 아님

  const shown = await call(env, b, `/groups/${g}`);
  assert.deepEqual(shown.data.group, { id: g, name: '예시 스터디', owner: false });
  assert.deepEqual(shown.data.members.map((m) => [m.name, m.owner, m.me]), [['예시 가', true, false], ['예시 나', false, true], ['예시 다', false, false]]);
  assert.equal((await call(env, d, `/groups/${g}`)).status, 404); // 멤버가 아니면 없는 것처럼
  assert.equal((await call(env, d, `/groups/${g}/invite`, { method: 'POST' })).status, 404);

  assert.equal((await call(env, b, `/groups/${g}`, { method: 'PATCH', body: { name: '바꿈' } })).status, 403);
  assert.equal((await call(env, a, `/groups/${g}`, { method: 'PATCH', body: { name: '예시 모임' } })).data.group.name, '예시 모임');
  assert.equal(logs(env, 'group_rename'), 1);
  assert.equal((await call(env, b, `/groups/${g}/members/me/x`, { method: 'DELETE' })).status, 404); // 덧붙은 조각이 있으면 없는 주소(나가지 않음)
  assert.equal((await call(env, b, `/groups/${g}/members/${c.id}`, { method: 'DELETE' })).status, 403);
  assert.equal((await call(env, a, `/groups/${g}/members/${c.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, c, '/join', { method: 'POST', body: { code: inv.data.code } })).status, 404); // 내보내면 그 그룹 링크를 모두 거둔다(바로 다시 들어오지 않게)
  assert.deepEqual((await call(env, a, '')).data.groups, [{ id: g, name: '예시 모임', owner: true, members: 2 }]);

  // 친구가 이미 그룹 20개면 바로 넣지 못하고, 넣는 사람의 한도로 읽히지 않게 그 친구 이야기로 알린다
  for (let i = 0; i < 20; i += 1) {
    const { id } = env.DB.sqlite.prepare('INSERT INTO groups (name, owner_id) VALUES (?, ?) RETURNING id').get(`예시 다의 그룹 ${i}`, c.id);
    env.DB.sqlite.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').run(id, c.id);
  }
  const full = await call(env, a, `/groups/${g}/members`, { method: 'POST', body: { friendId: c.id } });
  assert.deepEqual([full.status, full.data.error], [409, '그 친구는 이미 그룹 20개에 들어가 있어서 더 넣을 수 없어요']);
});

test('초대 링크 한도: 살아 있는 링크가 20개면 새로 만들지 않는다(429)', async () => {
  const { env, a } = await setup();
  // 하루 안에 끝나는 링크는 다시 주지 않으니 새로 만들어야 하는데, 살아 있는 것이 20개면 막는다
  for (let i = 0; i < 20; i += 1) {
    env.DB.sqlite.prepare("INSERT INTO invites (code, kind, user_id, expires_at) VALUES (?, 'friend', ?, '2026-11-12T20:00:00+09:00')").run(`example-live-link-${String(i).padStart(4, '0')}`, a.id);
  }
  const res = await call(env, a, '/invite', { method: 'POST' });
  assert.deepEqual([res.status, res.data.error], [429, '초대 링크는 한 번에 20개까지예요. 며칠 뒤에 다시 만들어 주세요']);
});

test('나가기: 방장이 나가면 다음 멤버가 방장, 마지막 사람이 나가면 그룹이 지워진다', async () => {
  const { env, a, b, c } = await setup();
  const g = (await call(env, a, '/groups', { method: 'POST', body: { name: '예시 그룹' } })).data.group.id;
  const inv = await call(env, a, `/groups/${g}/invite`, { method: 'POST' });
  await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } });
  assert.equal((await call(env, a, `/groups/${g}/members/me`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, b, `/groups/${g}`)).data.group.owner, true);
  assert.equal((await call(env, c, `/join/${inv.data.code}`)).status, 404); // 나간 사람의 링크는 거둔다
  // 전에 남은 옛 줄도: 만든 사람이 멤버가 아니면 없는 링크
  env.DB.sqlite.prepare("INSERT INTO invites (code, kind, user_id, group_id, expires_at) VALUES ('example-old-link-0001', 'group', ?, ?, '2026-11-19T12:00:00+09:00')").run(a.id, g);
  assert.equal((await call(env, c, '/join/example-old-link-0001')).status, 404);
  assert.equal((await call(env, b, `/groups/${g}/members/me`, { method: 'DELETE' })).status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) n FROM groups').get().n, 0);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) n FROM invites').get().n, 0); // 그룹 링크도 같이
});

/** 가·나·다가 든 그룹 + 11/16(월)~11/17(화) 09:00~12:00, 30분 칸, 모임 1시간 */
async function meetSetup() {
  const s = await setup();
  const { env, a, b, c } = s;
  const g = (await call(env, a, '/groups', { method: 'POST', body: { name: '예시 그룹' } })).data.group.id;
  const inv = await call(env, a, `/groups/${g}/invite`, { method: 'POST' });
  await call(env, b, '/join', { method: 'POST', body: { code: inv.data.code } });
  await call(env, c, '/join', { method: 'POST', body: { code: inv.data.code } });
  const made = await call(env, a, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시 회의', from: '2026-11-16', to: '2026-11-17', dayStart: '09:00', dayEnd: '12:00', slot: 30, length: 60 } });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  return { ...s, g, meetId: made.data.meet.id };
}

test('모임 시간표 만들기: 잘못된 값은 알아듣는 문장으로 400', async () => {
  const { env, a, g } = await meetSetup();
  const post = (body) => call(env, a, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시', from: '2026-11-16', to: '2026-11-17', ...body } });
  // 상태 번호와 함께 문장도 본다: 그 까닭으로 막혔는지(다른 검사에 먼저 걸리지 않았는지)
  const bad = async (body, why) => {
    const { status, data } = await post(body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(data.error, why, JSON.stringify(body));
  };
  await bad({ to: '2026-12-01' }, /14일까지/); // 14일 넘음
  await bad({ to: '2026-11-15' }, /시작 날짜보다 앞/); // 끝이 앞
  await bad({ from: '2026-11-01', to: '2026-11-11' }, /이미 지났어요/); // 지난 날짜
  await bad({ from: '2026-11-11', to: '2026-11-13' }, /이미 지났어요/); // 시작일이 지남(멤버들의 지난 일정이 보이면 안 됨)
  await bad({ from: '2026-11-31', to: '2026-12-01' }, /시작 날짜와 끝 날짜를 골라/); // 없는 날(11월 31일)
  await bad({ slot: 20 }, /15분, 30분, 60분/);
  await bad({ dayStart: '09:15' }, /시작 시각과 끝 시각은 30분 단위/); // 30분 단위 아님
  await bad({ length: 45 }, /모임 길이/);
  await bad({ title: '' }, /60자/);
  const made = await post({}); // 나머지는 기본값(09:00~22:00, 30분, 1시간)
  assert.deepEqual([made.status, made.data.meet.dayStart, made.data.meet.dayEnd, made.data.meet.slot, made.data.meet.length], [200, '09:00', '22:00', 30, 60]);
});

test('모임 시간표: 달력으로 바쁨을 세고(종일·옮긴 일정 빼고), 남에게는 빈/바쁨만, 달력 없는 사람은 모름', async () => {
  const { env, a, b, c, meetId } = await meetSetup();
  addEvent(env, a, '예시 비밀 수업', '2026-11-16T10:00:00+09:00', '2026-11-16T11:15:00+09:00', { place: '예시 비밀 강의실', source: 'google' });
  addEvent(env, a, '예시 종일 행사', '2026-11-17', '2026-11-18'); // 종일은 바쁨 아님
  addEvent(env, a, '예시 옮긴 일정', '2026-11-17T09:00:00+09:00', '2026-11-17T10:00:00+09:00', { movedTo: 999 });
  addEvent(env, b, '예시 지난주 일정', '2026-11-05T09:00:00+09:00', '2026-11-05T10:00:00+09:00'); // 달력은 있음, 이 기간엔 빔
  // 다(c)는 달력도 칠한 칸도 없음 → 모름

  const { status, data } = await call(env, b, `/meets/${meetId}`);
  assert.equal(status, 200);
  assert.equal(data.slots.length, 12); // 이틀 × 6칸
  assert.equal(data.known, 2);
  assert.equal(data.unknown, 1);
  assert.deepEqual(data.members.map((m) => [m.name, m.known, m.me]), [['예시 가', true, false], ['예시 나', true, true], ['예시 다', false, false]]);
  const at = (iso) => data.slots.find((x) => x.start === iso);
  assert.deepEqual(at('2026-11-16T09:30:00+09:00'), { start: '2026-11-16T09:30:00+09:00', free: 2, who: [a.id, b.id], me: 'free', mark: null });
  for (const t of ['10:00', '10:30', '11:00']) assert.deepEqual(at(`2026-11-16T${t}:00+09:00`).who, [b.id], t); // 가는 수업(10:00~11:15)
  assert.equal(at('2026-11-17T09:00:00+09:00').free, 2); // 옮긴 일정·종일은 바쁨 아님
  const text = JSON.stringify(data);
  for (const secret of ['비밀', 'google', '@example.invalid']) assert.ok(!text.includes(secret), `${secret}이 새면 안 됨`);

  // 후보: 1시간(두 칸) 이어서 되는 사람이 많은 순, 겹치지 않게 3개, 시간 순
  assert.deepEqual(data.best.map((x) => [x.start.slice(5, 16), x.end.slice(11, 16), x.free]), [
    ['11-16T09:00', '10:00', 2],
    ['11-17T09:00', '10:00', 2],
    ['11-17T10:00', '11:00', 2],
  ]);
  assert.equal(data.meet.canDelete, false);
  assert.equal((await call(env, c, `/meets/${meetId}`)).data.slots[0].me, 'busy'); // 달력 없는 사람은 칠하기 전엔 다 안 됨(when2meet처럼)
});

test('다 같이 빈 시간(내 달력에 겹쳐 그리기): 30분 칸마다 빈 사람 수와 모두 빈 구간, 사람 수만, 끝 없는 일정은 1시간', async () => {
  const { env, a, b, d, g } = await meetSetup();
  addEvent(env, a, '예시 비밀 수업', '2026-11-16T10:00:00+09:00', '2026-11-16T11:15:00+09:00', { place: '예시 비밀 강의실', source: 'google' });
  addEvent(env, a, '예시 끝 없는 일정', '2026-11-16T13:00:00+09:00', null);
  addEvent(env, a, '예시 이른 끝 없는 일정', '2026-11-16T07:30:00+09:00', null); // 기간 앞 30분에 시작해도 1시간 → 첫 칸(08:00)은 바쁨
  addEvent(env, b, '예시 긴 일정', '2026-11-14T20:00:00+09:00', '2026-11-16T09:00:00+09:00'); // 기간 앞에 시작했어도 겹치면 바쁨
  // 다(c)는 달력이 없어 셀 수 없음(known에서 빠짐)
  const { status, data } = await call(env, b, `/groups/${g}/free?from=2026-11-16&days=1&start=08:00&end=15:00`);
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual([data.members, data.known, data.slot, data.slots.length], [3, 2, 30, 14]);
  assert.deepEqual(
    data.slots.map((x) => `${x.start.slice(11, 16)} ${x.free}`).join(', '),
    '08:00 0, 08:30 1, 09:00 2, 09:30 2, 10:00 1, 10:30 1, 11:00 1, 11:30 2, 12:00 2, 12:30 2, 13:00 1, 13:30 1, 14:00 2, 14:30 2',
  );
  assert.deepEqual(data.together, [
    { start: '2026-11-16T09:00:00+09:00', end: '2026-11-16T10:00:00+09:00' },
    { start: '2026-11-16T11:30:00+09:00', end: '2026-11-16T13:00:00+09:00' },
    { start: '2026-11-16T14:00:00+09:00', end: '2026-11-16T15:00:00+09:00' },
  ]);
  const text = JSON.stringify(data);
  for (const secret of ['비밀', 'google', '예시 가', '예시 다', '@example.invalid']) assert.ok(!text.includes(secret), `${secret}이 새면 안 됨`);

  // 기본값: 오늘부터 7일, 08:00~24:00. 멤버가 아니면 404, 잘못된 값은 400
  const week = await call(env, a, `/groups/${g}/free`);
  assert.deepEqual([week.status, week.data.from, week.data.days, week.data.slots.length], [200, '2026-11-12', 7, 7 * 32]);
  // 끝난 칸(지금 12:00 전)은 0, together에도 없다: 지난 빈/바쁨은 보내지 않는다(두 사람 그룹이면 상대의 지난 일정이 보인다)
  assert.deepEqual(week.data.slots.slice(6, 9).map((x) => `${x.start.slice(11, 16)} ${x.free}`), ['11:00 0', '11:30 0', '12:00 2']);
  assert.equal(week.data.together[0].start, '2026-11-12T12:00:00+09:00');
  assert.equal((await call(env, d, `/groups/${g}/free`)).status, 404);
  for (const bad of ['days=15', 'days=0', 'start=08:15', 'start=15:00&end=09:00', 'from=11월16일', 'from=2026-11-31']) {
    assert.equal((await call(env, a, `/groups/${g}/free?${bad}`)).status, 400, bad);
  }
});

test('내 칸 칠하기: free·busy는 달력보다 먼저, null이면 달력대로. 없는 칸은 400', async () => {
  const { env, a, c, d, meetId } = await meetSetup();
  addEvent(env, a, '예시 수업', '2026-11-16T09:00:00+09:00', '2026-11-16T10:00:00+09:00');
  const put = (who, marks) => call(env, who, `/meets/${meetId}/marks`, { method: 'PUT', body: { marks } });

  // 다: 달력이 없어도 칠하면 셈에 들어간다
  let res = await put(c, [{ start: '2026-11-16T09:00:00+09:00', state: 'free' }, { start: '2026-11-16T09:30:00+09:00', state: 'free' }, { start: '2026-11-16T10:00:00+09:00', state: 'busy' }]);
  assert.equal(res.status, 200);
  assert.equal(res.data.known, 2); // 가(달력)·다(칠함), 나는 아직 모름
  const slot = (data, iso) => data.slots.find((x) => x.start === iso);
  assert.deepEqual(slot(res.data, '2026-11-16T09:00:00+09:00'), { start: '2026-11-16T09:00:00+09:00', free: 1, who: [c.id], me: 'free', mark: 'free' });
  assert.equal(slot(res.data, '2026-11-16T10:00:00+09:00').who.includes(c.id), false);
  assert.equal(slot(res.data, '2026-11-16T11:00:00+09:00').who.includes(c.id), false); // 달력 없는 사람은 칠한 '된다' 칸만
  assert.equal(slot(res.data, '2026-11-16T11:00:00+09:00').who.includes(a.id), true); // 달력 있는 사람의 안 칠한 칸은 달력대로(비어 있음)

  // 가: 수업 시간을 '된다'로 칠하면 달력보다 먼저
  res = await put(a, [{ start: '2026-11-16T09:00:00+09:00', state: 'free' }]);
  assert.deepEqual(slot(res.data, '2026-11-16T09:00:00+09:00').who, [a.id, c.id]);
  res = await put(a, [{ start: '2026-11-16T09:00:00+09:00', state: null }]);
  assert.deepEqual(slot(res.data, '2026-11-16T09:00:00+09:00').who, [c.id]);
  assert.equal(slot(res.data, '2026-11-16T09:00:00+09:00').mark, null);

  const marked = logs(env, 'meet_mark');
  assert.equal((await put(c, [])).status, 200);
  assert.equal(logs(env, 'meet_mark'), marked); // 바꿀 칸이 없으면 쓰지 않는다(기록도)

  assert.equal((await put(c, [{ start: '2026-11-16T12:00:00+09:00', state: 'free' }])).status, 400); // 하루 끝 밖
  assert.equal((await put(c, [{ start: '2026-11-16T09:00:00+09:00', state: 'maybe' }])).status, 400);
  assert.equal((await put(d, [{ start: '2026-11-16T09:00:00+09:00', state: 'free' }])).status, 404); // 그룹 밖
});

test('모임 지우기는 만든 사람이나 방장만', async () => {
  const { env, a, b, c, g } = await meetSetup();
  const mine = (await call(env, b, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시 나의 모임', from: '2026-11-20', to: '2026-11-20' } })).data.meet.id;
  const other = (await call(env, b, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시 나의 둘째 모임', from: '2026-11-21', to: '2026-11-21' } })).data.meet.id;
  const aMeet = (await call(env, a, `/groups/${g}`)).data.meets.find((m) => m.title === '예시 회의').id;
  assert.equal((await call(env, b, `/meets/${aMeet}`, { method: 'DELETE' })).status, 403);
  assert.equal((await call(env, b, `/meets/${mine}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, a, `/meets/${aMeet}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, c, `/meets/${other}`, { method: 'DELETE' })).status, 403); // 그냥 멤버는 남이 만든 것을 못 지운다
  assert.equal((await call(env, a, `/meets/${other}`, { method: 'DELETE' })).status, 200); // 방장은 남이 만든 것도
  assert.deepEqual((await call(env, a, `/groups/${g}`)).data.meets, []);
});

test('그룹 한도: 30명 · 모임 시간표 30개 · 내 그룹 20개를 넘으면 409(30명은 사람을 32비트 마스크 하나에 담는 셈을 지키는 선)', async () => {
  const { env, a, d, g } = await meetSetup(); // 가·나·다 셋, 모임 하나
  const inv = await call(env, a, `/groups/${g}/invite`, { method: 'POST' });
  for (let i = 0; i < 27; i += 1) {
    const extra = await addTestUser(env, { sub: `sub-extra-${i}`, email: `extra${i}@example.invalid`, name: `예시 멤버 ${i}` });
    env.DB.sqlite.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').run(g, extra.id);
  }
  const full = await call(env, d, '/join', { method: 'POST', body: { code: inv.data.code } });
  assert.deepEqual([full.status, full.data.error], [409, '한 그룹은 30명까지예요. 자리가 나면 다시 해 주세요']);

  for (let i = 0; i < 29; i += 1) {
    env.DB.sqlite.prepare("INSERT INTO meets (group_id, title, from_date, to_date, day_start, day_end) VALUES (?, ?, '2026-11-16', '2026-11-16', 540, 720)").run(g, `예시 모임 ${i}`);
  }
  const meet = await call(env, a, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시 서른한째', from: '2026-11-16', to: '2026-11-16' } });
  assert.deepEqual([meet.status, meet.data.error], [409, '한 그룹의 모임 시간표는 30개까지예요. 지난 시간표를 삭제해 주세요']);

  for (let i = 0; i < 19; i += 1) {
    const { id } = env.DB.sqlite.prepare('INSERT INTO groups (name, owner_id) VALUES (?, ?) RETURNING id').get(`예시 가의 그룹 ${i}`, a.id);
    env.DB.sqlite.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').run(id, a.id);
  }
  const made = await call(env, a, '/groups', { method: 'POST', body: { name: '예시 스물한째' } });
  assert.deepEqual([made.status, made.data.error], [409, '그룹은 20개까지 들어갈 수 있어요. 안 쓰는 그룹에서 나간 뒤 다시 만들어 주세요']);
  const dGroup = (await call(env, d, '/groups', { method: 'POST', body: { name: '예시 라의 그룹' } })).data.group.id;
  const dInv = await call(env, d, `/groups/${dGroup}/invite`, { method: 'POST' });
  const joined = await call(env, a, '/join', { method: 'POST', body: { code: dInv.data.code } });
  assert.deepEqual([joined.status, joined.data.error], [409, '그룹은 20개까지 들어갈 수 있어요. 안 쓰는 그룹에서 나간 뒤 다시 해 주세요']);
});

test('계정 지우기: 방장은 넘기고, 친구·초대 링크·칠한 칸은 지우고, 다른 사람 모임은 남긴다', async () => {
  const { env, a, b, c, meetId, g } = await meetSetup();
  await befriend(env, a, b);
  await call(env, a, `/meets/${meetId}/marks`, { method: 'PUT', body: { marks: [{ start: '2026-11-16T09:00:00+09:00', state: 'free' }] } });
  const res = await worker.fetch(
    new Request(`${ORIGIN}/api/login/me`, { method: 'DELETE', headers: { origin: ORIGIN, cookie: a.cookie }, body: JSON.stringify({ confirm: true }) }),
    env,
    makeCtx(),
  );
  assert.equal(res.status, 200);
  const one = (sql) => env.DB.sqlite.prepare(sql).get();
  assert.equal(one(`SELECT owner_id FROM groups WHERE id = ${g}`).owner_id, b.id);
  assert.equal(one(`SELECT count(*) n FROM friends WHERE user_id = ${a.id} OR friend_id = ${a.id}`).n, 0);
  assert.equal(one(`SELECT count(*) n FROM invites WHERE user_id = ${a.id}`).n, 0);
  assert.equal(one(`SELECT count(*) n FROM meet_marks WHERE user_id = ${a.id}`).n, 0);
  assert.equal(one(`SELECT created_by FROM meets WHERE id = ${meetId}`).created_by, null);
  const left = await call(env, b, `/meets/${meetId}`);
  assert.deepEqual(left.data.members.map((m) => m.name), ['예시 나', '예시 다']);
  assert.equal((await call(env, c, `/meets/${meetId}`)).data.meet.canDelete, false);
});

test('셈 도우미: 이어진 칸만 후보(날이 바뀌면 끊김), 사람이 많은 순, 겹치지 않게', () => {
  const meet = { from_date: '2026-11-16', to_date: '2026-11-17', day_start: 600, day_end: 660, slot_min: 30 }; // 10:00~11:00
  const starts = slotStarts(meet);
  assert.equal(starts.length, 4);
  const members = [{ id: 1, has_calendar: 1 }, { id: 2, has_calendar: 1 }];
  const events = [{ user_id: 2, start: '2026-11-16T10:30:00+09:00', end: null }]; // 끝 없으면 1시간 → 10:30~11:30
  const grid = availability({ starts, slotMs: 30 * 60000, members, marks: [], events });
  assert.deepEqual(grid.free, [0b11, 0b01, 0b11, 0b11]);
  const best = bestTimes({ starts, slotMs: 30 * 60000, free: grid.free, length: 2, members });
  // 16일 10:00~11:00은 1명, 16일 10:30 + 17일 10:00은 이어진 칸이 아니라 후보가 아님, 17일 10:00~11:00은 2명
  assert.deepEqual(best.map((x) => [x.start, x.free, x.who]), [['2026-11-16T10:00:00+09:00', 1, [1]], ['2026-11-17T10:00:00+09:00', 2, [1, 2]]]);
});

test('후보는 지금 뒤에 시작하는 시각만(오늘 아침 칸은 빠짐), 표의 칸은 지난 것도 그대로', async () => {
  const { env, a, b, g } = await meetSetup();
  const made = await call(env, a, `/groups/${g}/meets`, { method: 'POST', body: { title: '예시 오늘 모임', from: '2026-11-12', to: '2026-11-12', dayStart: '09:00', dayEnd: '14:00', length: 60 } });
  addEvent(env, b, '예시 지난주', '2026-11-05T09:00:00+09:00', '2026-11-05T10:00:00+09:00'); // 나도 달력 있음 → 다 빔
  addEvent(env, a, '예시 지난주', '2026-11-05T09:00:00+09:00', '2026-11-05T10:00:00+09:00');
  const { data } = await call(env, a, `/meets/${made.data.meet.id}`);
  assert.equal(data.slots[0].start, '2026-11-12T09:00:00+09:00'); // 지난 칸도 표에는 있음
  assert.deepEqual(data.best.map((x) => x.start.slice(11, 16)), ['12:00', '13:00']); // 지금 12:00 → 12:00~13:00, 13:00~14:00만
  const unit = bestTimes({ starts: [0, 1, 2, 3], slotMs: 1, free: [1, 1, 1, 1], length: 2, members: [{ id: 7 }], now: 1 });
  assert.deepEqual(unit.map((x) => x.free), [1]); // 0에서 시작하는 창은 빠지고 1~3 사이 겹치지 않는 하나
});
