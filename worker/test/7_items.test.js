// 7_items.js 시험 (담당: 서버 세션). 사람·일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { makeSessionCookie } from '../lib/auth.js';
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

async function setup() {
  const env = makeEnv();
  const a = await addTestUser(env, { sub: 'sub-a', email: 'a@example.invalid' });
  const b = await addTestUser(env, { sub: 'sub-b', email: 'b@example.invalid' });
  const add = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const task = (user, title, due, extra = {}) =>
    add(
      'INSERT INTO tasks (user_id, title, due, minutes, done, source, ext_id) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
      user.id, title, due, extra.minutes ?? null, extra.done ?? 0, extra.source ?? 'memo', extra.ext ?? `memo:${title}`,
    );
  const event = (user, title, start, end, source = 'memo') =>
    add('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', user.id, title, start, end, source, `x:${title}`);
  const ids = {
    report: (await task(a, '예시 보고서', '2026-11-13T23:59:00+09:00', { minutes: 600 })).id,
    quiz: (await task(a, '예시 퀴즈', '2026-11-10T09:00:00+09:00', { minutes: 30 })).id,
    later: (await task(a, '예시 먼 과제', '2026-12-20T23:59:00+09:00')).id,
    noDue: (await task(a, '예시 언젠가', null)).id,
    doneOne: (await task(a, '예시 끝낸 것', '2026-11-05T23:59:00+09:00', { done: 1 })).id,
    etlTask: (await task(a, '예시 과제 [예시 과목]', '2026-11-12T23:59:00+09:00', { source: 'etl', ext: 'event-assignment-1' })).id,
    bTask: (await task(b, '예시 남의 할 일', '2026-11-11T23:59:00+09:00', { minutes: 1300 })).id, // 남의 것이 섞이면 A에게 몰린 주 경고가 뜰 만큼 길게
    class: (await event(a, '예시 수업', '2026-11-09T10:00:00+09:00', '2026-11-09T11:15:00+09:00', 'google')).id,
    fest: (await event(a, '예시 축제', '2026-11-12', '2026-11-14')).id,
    nextWeek: (await event(a, '예시 다음 주', '2026-11-16T10:00:00+09:00', '2026-11-16T11:00:00+09:00')).id,
    lastSun: (await event(a, '예시 지난 일요일 종일', '2026-11-08', '2026-11-09')).id,
    bEvent: (await event(b, '예시 남의 일정', '2026-11-10T10:00:00+09:00', '2026-11-10T11:00:00+09:00')).id,
  };
  const cookieOf = async (user) => (await makeSessionCookie(env, user.id)).split(';')[0];
  return { env, a, b, ids, cookieA: await cookieOf(a), cookieB: await cookieOf(b) };
}

function call(env, cookie, path, { method = 'GET', body } = {}) {
  const headers = { origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, makeCtx());
}
const read = async (res) => ({ status: res.status, data: await res.json() });

test('할 일 3개: 안 끝낸 내 것만, 여유 적은 순(rankTasks), 몰린 주 경고', async () => {
  const { env, cookieA, ids } = await setup();
  const { status, data } = await read(await call(env, cookieA, '/api/tasks?limit=3'));
  assert.equal(status, 200);
  // 내일 아침 퀴즈(여유 0.8일) → 600분짜리 보고서(1.2일) → eTL 과제(3.5일). 순서 계산은 4_night.js rankTasks 그대로
  assert.deepEqual(
    data.tasks.map((t) => [t.id, t.slack_days]),
    [[ids.quiz, 0.8], [ids.report, 1.2], [ids.etlTask, 3.5]],
  );
  assert.ok(data.tasks.every((t) => t.done === 0 && 'slack_days' in t && !('user_id' in t)));
  assert.equal(data.warning, null); // 이 예시 자료로는 몰린 주가 없다(crowdedWarning). B의 1300분짜리가 섞였으면 경고가 뜬다

  const all = (await read(await call(env, cookieA, '/api/tasks'))).data.tasks;
  assert.equal(all.length, 5); // 끝낸 것·남의 것 빼고
  assert.equal(all.at(-1).id, ids.noDue); // 마감 없는 것은 맨 뒤

  const done = (await read(await call(env, cookieA, '/api/tasks?done=1'))).data.tasks;
  assert.deepEqual(done.map((t) => t.id), [ids.doneOne]);
  assert.equal((await call(env, cookieA, '/api/tasks?done=maybe')).status, 400);
  assert.equal((await call(env, cookieA, '/api/tasks?done=1&limit=2.5')).status, 200); // 소수 limit은 정수로

  env.DAILY_TASK_MIN = '60'; // 하루 할 일 시간은 env에서 읽는다: 하루 1시간이면 금요일 보고서(600분)까지 모자란다
  assert.match((await read(await call(env, cookieA, '/api/tasks?limit=3'))).data.warning, /하루 1시간으로는 \d+시간쯤 모자라요/);
});

test('할 일 순서는 일정도 넣어 센다(오늘 브리핑과 같게): 오늘 남은 시간이 일정으로 차면 여유가 준다', async () => {
  const { env, a, cookieA, ids } = await setup();
  await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?)').bind(a.id, '예시 긴 행사', '2026-11-09T12:00:00+09:00', '2026-11-09T23:30:00+09:00', 'memo', 'x:long').run();
  const { data } = await read(await call(env, cookieA, '/api/tasks?limit=1'));
  assert.deepEqual(data.tasks.map((t) => [t.id, t.slack_days]), [[ids.quiz, 0]]); // 오늘 남은 30분뿐이라 내일 아침 퀴즈(30분) 여유 0일(일정을 안 세면 0.8)
});

test('주간 달력: 기간과 겹치는 내 일정만(종일·시각 섞여도 맞게)', async () => {
  const { env, a, cookieA, ids } = await setup();
  const { status, data } = await read(await call(env, cookieA, '/api/events?from=2026-11-09&to=2026-11-16'));
  assert.equal(status, 200);
  assert.deepEqual(data.events.map((e) => e.id), [ids.class, ids.fest]); // 지난 일요일 종일(end=11-09)·다음 주·남의 것 빠짐
  assert.deepEqual(data.events[1], { id: ids.fest, title: '예시 축제', start: '2026-11-12', end: '2026-11-14', place: null, source: 'memo', important: 0, remind: null, edited: 0, lecture: 0 });
  const dflt = (await read(await call(env, cookieA, '/api/events'))).data.events; // 기본: 오늘부터 7일
  assert.deepEqual(dflt.map((e) => e.id), [ids.class, ids.fest]);
  for (const q of ['from=2026-11-16&to=2026-11-09', 'from=2026-11-01&to=2027-03-01', 'from=11/9&to=11/16', 'from=11/9', 'from=2026-02-30', 'from=2026-13-01']) {
    assert.equal((await call(env, cookieA, `/api/events?${q}`)).status, 400, q);
  }
  // 지난 일정은 반년 앞까지만 읽어도(D1 읽기) 한 학기짜리 종일 일정은 보인다
  const term = (await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id').bind(a.id, '예시 2학기', '2026-09-01', '2026-12-22', 'google', 'x:term').first()).id;
  assert.ok((await read(await call(env, cookieA, '/api/events?from=2026-11-09&to=2026-11-16'))).data.events.some((e) => e.id === term));
  // eTL API로 넣은 수업만 lecture 1(화면의 과목 이름 후보) — 같은 eTL이라도 다른 일정은 0
  const insert = (title, start, ext) => env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, NULL, ?, ?) RETURNING id').bind(a.id, title, start, 'etl', ext).first();
  const lecture = (await insert('예시 과목', '2026-11-10T10:00:00+09:00', 'api-class-1-2026-11-10-1000')).id;
  const notice = (await insert('예시 공지', '2026-11-11T10:00:00+09:00', 'event-notice-1')).id;
  const week = (await read(await call(env, cookieA, '/api/events?from=2026-11-09&to=2026-11-16'))).data.events;
  assert.deepEqual([lecture, notice].map((id) => week.find((e) => e.id === id)?.lecture), [1, 0]);
});

test('남의 것은 읽히지도 고쳐지지도 지워지지도 않는다(404)', async () => {
  const { env, cookieB, ids } = await setup();
  assert.equal((await call(env, cookieB, `/api/tasks/${ids.report}`, { method: 'PATCH', body: { done: true } })).status, 404);
  assert.equal((await call(env, cookieB, `/api/tasks/${ids.report}`, { method: 'DELETE' })).status, 404);
  assert.equal((await call(env, cookieB, `/api/events/${ids.fest}`, { method: 'PATCH', body: { title: '예시 가로채기' } })).status, 404);
  assert.equal((await call(env, cookieB, `/api/events/${ids.fest}`, { method: 'DELETE' })).status, 404);
  const mine = (await read(await call(env, cookieB, '/api/tasks'))).data.tasks;
  assert.deepEqual(mine.map((t) => t.title), ['예시 남의 할 일']);
  const row = await env.DB.prepare('SELECT done FROM tasks WHERE id = ?').bind(ids.report).first();
  assert.equal(row.done, 0);
  assert.equal((await call(env, null, '/api/tasks')).status, 401);
});

test('체크하면 끝(task_done 기록), 내 메모 할 일은 제목·마감도 고친다', async () => {
  const { env, cookieA, ids } = await setup();
  const { status, data } = await read(await call(env, cookieA, `/api/tasks/${ids.quiz}`, { method: 'PATCH', body: { done: true } }));
  assert.equal(status, 200);
  assert.equal(data.task.done, 1);
  const log = await env.DB.prepare("SELECT user_id, action, detail FROM log WHERE action = 'task_done'").first();
  assert.equal(JSON.parse(log.detail).id, ids.quiz);
  // 끝낸 일 목록: 방금 끝낸 것이 맨 위(done_at = 끝낸 시각), 기록 없이 끝나 있던 것은 뒤
  const done = (await read(await call(env, cookieA, '/api/tasks?done=1'))).data.tasks;
  assert.deepEqual(done.map((t) => t.id), [ids.quiz, ids.doneOne]);
  assert.match(done[0].done_at, /^2026-11-09T12:00/);
  assert.equal(done[1].done_at, null);

  const edited = await read(await call(env, cookieA, `/api/tasks/${ids.report}`, { method: 'PATCH', body: { title: '  예시 보고서   초안 ', due: '2026-11-14', minutes: 240 } }));
  assert.deepEqual([edited.data.task.title, edited.data.task.due, edited.data.task.minutes], ['예시 보고서 초안', '2026-11-14', 240]);
  for (const body of [{ minutes: 0 }, { due: '11월 14일' }, { due: '2026-02-30' }, { due: '2026-11-14T25:00:00+09:00' }, { title: '' }, { done: 'yes' }, { nothing: 1 }]) {
    assert.equal((await call(env, cookieA, `/api/tasks/${ids.report}`, { method: 'PATCH', body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(env, cookieA, '/api/tasks', { method: 'POST', body: { title: '예시 없는 날', due: '2026-11-31' } })).status, 400); // 11월 31일
  // 같은 값만 보내면 쓰지 않는다(기록도): 할 일 고치는 창은 저장마다 걸리는 시간·준비·알림을 늘 보낸다
  const logged = env.DB.sqlite.prepare('SELECT count(*) n FROM log').get().n;
  const same = await read(await call(env, cookieA, `/api/tasks/${ids.report}`, { method: 'PATCH', body: { minutes: 240, ready: true, remind: null } }));
  assert.deepEqual([same.status, same.data.task.id, same.data.task.minutes], [200, ids.report, 240]);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) n FROM log').get().n, logged);
  assert.equal((await call(env, cookieA, `/api/tasks/${ids.noDue}`, { method: 'DELETE' })).status, 200);
  assert.equal(await env.DB.prepare('SELECT id FROM tasks WHERE id = ?').bind(ids.noDue).first(), null);
});

test('캘린더에서 온 것: 체크·중요 표시는 되고, 할 일 제목 고치기와 지우기는 막는다(409)', async () => {
  const { env, cookieA, ids } = await setup();
  assert.equal((await call(env, cookieA, `/api/tasks/${ids.etlTask}`, { method: 'PATCH', body: { done: true, minutes: 90 } })).status, 200);
  const blocked = await read(await call(env, cookieA, `/api/tasks/${ids.etlTask}`, { method: 'PATCH', body: { title: '예시 바꾼 제목' } }));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, 'eTL에서 온 할 일은 이름과 마감을 바꿀 수 없어요. 걸리는 시간과 알림은 고칠 수 있어요');
  assert.equal((await call(env, cookieA, `/api/tasks/${ids.etlTask}`, { method: 'DELETE' })).status, 409);

  const star = await read(await call(env, cookieA, `/api/events/${ids.class}`, { method: 'PATCH', body: { important: true } }));
  assert.equal(star.data.event.important, 1);
  // 일정 지우기는 12-04부터 막지 않고 Tachyon에서만 가린다(lib/series.js — 시험은 series.test.js)
  const hid = await read(await call(env, cookieA, `/api/events/${ids.class}`, { method: 'DELETE' }));
  assert.deepEqual([hid.status, hid.data.hidden], [200, [ids.class]]);
});

test('캘린더에서 온 일정 고치기: 사본을 넣고 원본은 가린다. 사본을 지우면 원본이 다시 보인다', async () => {
  const { env, cookieA, ids } = await setup();
  const week = async () => (await read(await call(env, cookieA, '/api/events?from=2026-11-09&to=2026-11-16'))).data.events;
  const patch = async (id, body) => read(await call(env, cookieA, `/api/events/${id}`, { method: 'PATCH', body }));
  const original = (await week()).find((e) => e.id === ids.class);
  const count = (await week()).length;

  // 같은 값 + 중요: 사본 없이 원본의 중요만 바뀐다
  const same = await patch(ids.class, { title: original.title, start: original.start, end: original.end, place: original.place, important: true });
  assert.equal(same.data.event.id, ids.class);
  assert.equal((await week()).length, count);

  // 시각·장소를 고침: 새 줄(edited)이 보이고 원본은 가려진다. 원본 줄은 그대로라 다음 수집이 되돌리지 않는다
  const moved = await patch(ids.class, { start: '2026-11-09T13:00:00+09:00', end: '2026-11-09T14:15:00+09:00', place: '예시 302동' });
  assert.equal(moved.status, 200);
  const copy = moved.data.event;
  assert.deepEqual([copy.title, copy.start, copy.place, copy.source, copy.important, copy.edited], ['예시 수업', '2026-11-09T13:00:00+09:00', '예시 302동', 'memo', 1, 1]);
  assert.notEqual(copy.id, ids.class);
  let list = await week();
  assert.deepEqual([list.length, list.some((e) => e.id === ids.class), list.find((e) => e.id === copy.id).edited], [count, false, 1]);
  assert.equal(env.DB.sqlite.prepare('SELECT start FROM events WHERE id = ?').get(ids.class).start, '2026-11-09T10:00:00+09:00');
  // 가려진 원본을 옛 목록으로 고치면 막는다(사본의 시각·장소를 원본 값으로 덮지 않게)
  assert.equal((await patch(ids.class, { title: '예시 옛 목록에서 고침' })).status, 409);
  assert.equal((await week()).find((e) => e.id === copy.id).place, '예시 302동');

  // 사본은 내 일정이라 그 줄을 바로 고친다(새 사본 없음)
  const again = await patch(copy.id, { place: '예시 301동' });
  assert.deepEqual([again.data.event.id, again.data.event.place, again.data.event.edited], [copy.id, '예시 301동', 1]); // 고치기 응답에도 edited

  // 사본을 지우면 원본이 다시 보인다(restored — 화면은 그때 되살리는 '되돌리기'를 빼서 둘 다 보이지 않게)
  const gone = await read(await call(env, cookieA, `/api/events/${copy.id}`, { method: 'DELETE' }));
  assert.deepEqual([gone.status, gone.data.restored], [200, true]);
  list = await week();
  assert.deepEqual([list.length, list.some((e) => e.id === ids.class)], [count, true]);
  assert.equal((await read(await call(env, cookieA, `/api/events/${ids.fest}`, { method: 'DELETE' }))).data.restored, false); // 가린 것이 없는 일정

  // 틀린 시각은 사본도 안 만든다
  assert.equal((await patch(ids.class, { end: '2026-11-09T09:00:00+09:00' })).status, 400);
  assert.equal((await week()).some((e) => e.edited), false);
});

test('끝 없는 시각 일정은 1시간: 끝을 안 보냈거나 null이거나 옛 끝이 안 맞으면 시작 + 1시간, 캘린더 원본은 시각을 고칠 때만', async () => {
  const { env, a, cookieA, ids } = await setup();
  const patch = async (id, body) => read(await call(env, cookieA, `/api/events/${id}`, { method: 'PATCH', body }));
  const times = (r) => [r.status, r.data.event && r.data.event.start, r.data.event && r.data.event.end];
  // 내 일정(10:00~11:00): 끝을 null로 → 1시간, 시작을 옛 끝 뒤로만 옮김 → 1시간, 앞으로만 옮김 → 옛 끝 그대로
  assert.deepEqual(times(await patch(ids.nextWeek, { start: '2026-11-16T09:00:00+09:00', end: null })), [200, '2026-11-16T09:00:00+09:00', '2026-11-16T10:00:00+09:00']);
  assert.deepEqual(times(await patch(ids.nextWeek, { start: '2026-11-16T20:30:00+09:00' })), [200, '2026-11-16T20:30:00+09:00', '2026-11-16T21:30:00+09:00']);
  assert.deepEqual(times(await patch(ids.nextWeek, { start: '2026-11-16T20:00:00+09:00' })), [200, '2026-11-16T20:00:00+09:00', '2026-11-16T21:30:00+09:00']);
  // 종일(11-12~11-14)을 시작만 보내 시각 일정으로 → 옛 날짜 끝은 버리고 1시간
  assert.deepEqual(times(await patch(ids.fest, { start: '2026-11-12T15:00:00+09:00' })), [200, '2026-11-12T15:00:00+09:00', '2026-11-12T16:00:00+09:00']);
  // 보낸 끝이 틀리면 지금처럼 400(실수는 알려 준다)
  assert.equal((await patch(ids.nextWeek, { end: '2026-11-16T19:00:00+09:00' })).status, 400);

  // 구글에서 온 끝 없는 일정: 중요만 바꾸면 사본 없이 끝도 그대로, 시각을 옮기면 사본에 1시간
  const open = (await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, NULL, ?, ?) RETURNING id')
    .bind(a.id, '예시 끝 없는 구글 일정', '2026-11-18T09:00:00+09:00', 'google', 'g-open').first()).id;
  const star = await patch(open, { important: true });
  assert.deepEqual([star.data.event.id, star.data.event.end], [open, null]);
  const dragged = await patch(open, { start: '2026-11-18T13:00:00+09:00' });
  assert.deepEqual([dragged.data.event.edited, dragged.data.event.start, dragged.data.event.end], [1, '2026-11-18T13:00:00+09:00', '2026-11-18T14:00:00+09:00']);
  assert.equal(env.DB.sqlite.prepare('SELECT "end" FROM events WHERE id = ?').get(open).end, null); // 원본은 그대로
});

test('내 일정 고치기: 시각 모양·순서 확인', async () => {
  const { env, cookieA, ids } = await setup();
  const ok = await read(await call(env, cookieA, `/api/events/${ids.nextWeek}`, { method: 'PATCH', body: { start: '2026-11-17T14:00:00+09:00', end: '2026-11-17T15:30:00+09:00', place: '예시 301동' } }));
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.data.event.start, ok.data.event.end, ok.data.event.place], ['2026-11-17T14:00:00+09:00', '2026-11-17T15:30:00+09:00', '예시 301동']);
  for (const body of [
    { end: '2026-11-17T13:00:00+09:00' }, // start보다 앞
    { start: '2026-11-17', end: '2026-11-17T15:00:00+09:00' }, // 종일·시각 섞임
    { start: '2026-11-17 14:00' },
    { start: null },
  ]) {
    assert.equal((await call(env, cookieA, `/api/events/${ids.nextWeek}`, { method: 'PATCH', body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(env, cookieA, `/api/events/${ids.fest}`, { method: 'PATCH', body: { end: '2026-11-13' } })).status, 200); // 종일 하루로 줄이기
  assert.equal((await call(env, cookieA, '/api/events/abc', { method: 'PATCH', body: {} })).status, 404);
  assert.equal((await call(env, cookieA, `/api/events/${ids.fest}/x`)).status, 404);
});

test('달력 빈 칸에서 바로 넣기(POST /api/events): 끝이 없으면 1시간, 모양이 틀리면 400, 로그인 필요', async () => {
  const { env, cookieA } = await setup();
  const ok = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: ' 예시  합주 ', start: '2026-11-18T19:00:00+09:00' } }));
  assert.equal(ok.status, 201);
  assert.deepEqual([ok.data.event.title, ok.data.event.end, ok.data.event.source, ok.data.event.edited], ['예시 합주', '2026-11-18T20:00:00+09:00', 'memo', 0]); // ext_id가 없어도 edited는 0(null 아님)
  const two = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: '예시 둘째', start: '2026-11-18T09:00:00+09:00', end: '2026-11-18T10:30:00+09:00', place: '예시 301동' } }));
  assert.equal(two.status, 201); // 같은 사람이 여러 개 넣어도 UNIQUE에 안 걸린다(ext_id 없음)
  const week = await read(await call(env, cookieA, '/api/events?from=2026-11-18&to=2026-11-19'));
  assert.deepEqual(week.data.events.map((e) => e.title), ['예시 둘째', '예시 합주']);
  // 제어 문자(줄바꿈 등)는 공백으로, 공백만 든 장소는 없음(null)
  const tidy = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: '예시\u0007 셋째\n줄', start: '2026-11-19T12:00:00+09:00', place: ' \t ' } }));
  assert.deepEqual([tidy.status, tidy.data.event.title, tidy.data.event.place], [201, '예시 셋째 줄', null]);
  for (const body of [{ start: '2026-11-18T09:00:00+09:00' }, { title: '예시', start: '2026-11-18 9시' }, { title: '예시', start: '2026-11-18T09:00:00+09:00', end: '2026-11-18T08:00:00+09:00' }, { title: '예시', start: '2026-11-18T25:00:00+09:00' }]) {
    assert.equal((await call(env, cookieA, '/api/events', { method: 'POST', body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(env, null, '/api/events', { method: 'POST', body: { title: '예시', start: '2026-11-18T09:00:00+09:00' } })).status, 401);
});

test('일정 넣기 매주 반복(POST /api/events repeat: true): 학기 끝(12/14)까지 같은 요일 · 시각, 종일도, 반복 아니면 한 줄', async () => {
  const { env, cookieA } = await setup();
  const r = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: '예시 스터디', start: '2026-11-25T19:00:00+09:00', end: '2026-11-25T21:00:00+09:00', repeat: true } }));
  assert.equal(r.status, 201);
  assert.equal(r.data.repeat, 3); // 11/25 · 12/2 · 12/9 (12/16은 종강 12/14 뒤)
  assert.equal(r.data.ids.length, 3);
  const all = await read(await call(env, cookieA, '/api/events?from=2026-11-20&to=2026-12-20'));
  assert.deepEqual(all.data.events.filter((e) => e.title === '예시 스터디').map((e) => [e.start, e.end]), [
    ['2026-11-25T19:00:00+09:00', '2026-11-25T21:00:00+09:00'],
    ['2026-12-02T19:00:00+09:00', '2026-12-02T21:00:00+09:00'],
    ['2026-12-09T19:00:00+09:00', '2026-12-09T21:00:00+09:00'],
  ]);
  const day = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: '예시 종일', start: '2026-12-01', end: '2026-12-02', repeat: true } }));
  assert.deepEqual([day.data.repeat, day.data.event.start], [2, '2026-12-01']); // 12/1 · 12/8
  const one = await read(await call(env, cookieA, '/api/events', { method: 'POST', body: { title: '예시 한 번', start: '2026-11-25T09:00:00+09:00', repeat: 'yes' } }));
  assert.equal(one.data.repeat, undefined); // true만 반복
});

test('할 일 바로 넣기(POST /api/tasks): 넣은 줄 · item_add 기록, 모양이 틀리면 400, 로그인 필요', async () => {
  const { env, a, cookieA } = await setup();
  const ok = await read(await call(env, cookieA, '/api/tasks', { method: 'POST', body: { title: ' 예시  과제 ', due: '2026-11-20T23:59:00+09:00', minutes: 30 } }));
  assert.equal(ok.status, 201);
  const { id, ...task } = ok.data.task; // 화면이 바로 목록에 넣는 칸
  assert.deepEqual(task, { title: '예시 과제', due: '2026-11-20T23:59:00+09:00', minutes: 30, ready: 1, done: 0, source: 'memo', remind: null });
  assert.equal(env.DB.sqlite.prepare('SELECT user_id FROM tasks WHERE id = ?').get(id).user_id, a.id);
  assert.deepEqual(env.DB.sqlite.prepare("SELECT user_id, detail FROM log WHERE action = 'item_add'").all().map((r) => [r.user_id, r.detail]), [[a.id, '{"table":"tasks"}']]);
  for (const body of [{ title: '' }, [], { title: '예시', minutes: 0 }]) {
    assert.equal((await call(env, cookieA, '/api/tasks', { method: 'POST', body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(env, null, '/api/tasks', { method: 'POST', body: { title: '예시' } })).status, 401);
});

// 11-16 사람 "리마인드는 모든 일정에 넣지는 말고 하고 싶은 일정에만 … 할 일이나 일정 모두"
test('리마인드: 고치기 remind로 켜고 끄기(캘린더에서 온 것도 사본 없이), 목록은 앞으로 14일·내 것·안 끝낸 것만', async () => {
  const { env, cookieA, cookieB, ids } = await setup();
  const patch = async (table, id, remind, cookie = cookieA) => call(env, cookie, `/api/${table}/${id}`, { method: 'PATCH', body: { remind } });
  for (const [table, id, m] of [['events', ids.nextWeek, 30], ['events', ids.fest, 1440], ['events', ids.class, 10], ['tasks', ids.quiz, 60], ['tasks', ids.later, 60], ['tasks', ids.etlTask, 0], ['tasks', ids.doneOne, 30]]) {
    assert.equal((await patch(table, id, m)).status, 200, `${table} ${id}`);
  }
  const copy = await read(await patch('events', ids.class, 10));
  assert.equal(copy.data.event.id, ids.class); // 구글에서 온 일정: 사본 없이 그 줄에
  for (const bad of [2000, -1, 1.5, '30']) assert.equal((await patch('events', ids.fest, bad)).status, 400, String(bad));
  assert.equal((await patch('tasks', ids.bTask, 30)).status, 404); // 남의 것

  const { status, data } = await read(await call(env, cookieA, '/api/reminders'));
  assert.equal(status, 200);
  assert.deepEqual(data.reminders, [
    { id: 10001 + 2 * ids.quiz, title: '예시 퀴즈 · 1시간 뒤 마감', body: '마감 09:00 · 30분쯤 걸려요', at: '2026-11-10T08:00:00+09:00', kind: 'task', ref: ids.quiz },
    { id: 10000 + 2 * ids.fest, title: '예시 축제', body: '내일 종일 일정', at: '2026-11-11T09:00:00+09:00', kind: 'event', ref: ids.fest },
    { id: 10001 + 2 * ids.etlTask, title: '예시 과제 [예시 과목] · 지금 마감', body: '마감 23:59', at: '2026-11-12T23:59:00+09:00', kind: 'task', ref: ids.etlTask },
    { id: 10000 + 2 * ids.nextWeek, title: '예시 다음 주 · 30분 뒤', body: '10:00~11:00', at: '2026-11-16T09:30:00+09:00', kind: 'event', ref: ids.nextWeek },
  ]); // 오늘 10:00 수업은 지남, 12-20 과제는 14일 뒤, 끝낸 할 일은 뺌

  // 11-21 마감 임박(auto) · 아침 브리핑(morning): 리마인드를 안 건 할 일도 마감 3시간 전(걸리는 시간 두 배가 길면 그만큼)에 한 번
  const rich = (await read(await call(env, cookieA, '/api/reminders?auto=1&morning=1&wake=7'))).data;
  assert.deepEqual(rich.reminders.filter((r) => r.auto), [
    // 보고서(10시간): 마감 20시간 전 = 새벽 03:59 → 조용한 시간이라 그 전 저녁 21:00으로
    { id: 10001 + 2 * ids.report, kind: 'task', ref: ids.report, auto: true, title: '예시 보고서 · 내일 23:59 마감', body: '27시간 남음 · 10시간쯤 걸려요', at: '2026-11-12T21:00:00+09:00' },
  ]);
  assert.equal(rich.reminders.length, 5); // 손으로 건 넷 + 자동 하나(퀴즈 · eTL 과제는 건 것이 있어 자동은 없음)
  assert.deepEqual(rich.mornings.map((m) => [m.date, m.title, m.body]), [
    ['2026-11-09', '오늘 · 일정 1', '10:00 예시 수업'],
    ['2026-11-10', '오늘 · 마감 1', '마감 예시 퀴즈 09:00'],
    ['2026-11-11', '오늘 · 밀린 일 1개', ''],
    ['2026-11-12', '오늘 · 일정 1 · 마감 1', '종일 예시 축제 · 마감 예시 과제 [예시 과목] 23:59 · 밀린 일 1개'],
    ['2026-11-13', '오늘 · 일정 1 · 마감 1', '종일 예시 축제 · 마감 예시 보고서 23:59 · 밀린 일 2개'],
    ['2026-11-14', '오늘 · 밀린 일 3개', ''],
    ['2026-11-15', '오늘 · 밀린 일 3개', ''],
    ['2026-11-16', '오늘 · 일정 1', '10:00 예시 다음 주 · 밀린 일 3개'],
  ]); // 밀린 일 = 그날 전에 마감인데 아직 안 끝낸 것(날마다 따로 센다: 11-10 퀴즈는 11-11부터 밀린 일)
  assert.equal((await patch('tasks', ids.quiz, null)).status, 200); // 끄기
  assert.equal((await read(await call(env, cookieA, '/api/reminders'))).data.reminders.length, 3);
  assert.deepEqual((await read(await call(env, cookieB, '/api/reminders'))).data.reminders, []);
  assert.equal((await call(env, null, '/api/reminders')).status, 401);
  const listed = await read(await call(env, cookieA, '/api/tasks?done=all'));
  assert.equal(listed.data.tasks.find((t) => t.id === ids.etlTask).remind, 0); // 목록에도 remind 칸
});

// 11-21 사람 "귀찮지 않으면서, 필요한 알림": 날짜만 있는 마감 · 조용한 시간 · 하루 2번까지
test('마감 임박 알림: 날짜만 있으면 그날 9시 "오늘까지", 하루 둘을 넘으면 하나로 묶는다', async () => {
  const { dueSoonOf, capAuto, reminderOf } = await import('../7_items.js');
  assert.deepEqual(dueSoonOf({ id: 3, title: '예시 독후감', due: '2026-11-12', minutes: null }), { id: 10007, kind: 'task', ref: 3, auto: true, title: '예시 독후감 · 오늘까지', body: '', at: Date.parse('2026-11-12T09:00:00+09:00') });
  assert.equal(dueSoonOf({ id: 3, title: '예시 독후감', due: '2026-11-12', minutes: null }, 10).at, Date.parse('2026-11-12T10:00:00+09:00')); // 10시에 일어나면 10시
  const noon = dueSoonOf({ id: 4, title: '예시 실습', due: '2026-11-12T18:00:00+09:00', minutes: 30 });
  assert.deepEqual([noon.title, noon.body, noon.at], ['예시 실습 · 오늘 18:00 마감', '3시간 남음 · 30분쯤 걸려요', Date.parse('2026-11-12T15:00:00+09:00')]);
  // 날짜만 있는 마감에 건 리마인드(1시간 전)는 없는 시각을 말하지 않는다
  assert.equal(reminderOf('task', { id: 5, title: '예시 신청', due: '2026-11-12', remind: 60, minutes: null }).title, '예시 신청 · 오늘까지');
  const now = Date.parse('2026-11-12T08:00:00+09:00');
  const four = [1, 2, 3, 4].map((i) => dueSoonOf({ id: i, title: i === 2 ? '예시 보고서 · 2장' : `예시 ${i}`, due: `2026-11-12T2${i - 1}:00:00+09:00`, minutes: null }));
  const capped = capAuto(four, now);
  assert.deepEqual(capped.map((r) => [r.id, r.title]), [[10003, '예시 1 · 오늘 20:00 마감'], [9001, '마감이 가까운 할 일 3개']]); // 이름 먼저(손으로 건 리마인드와 같게)
  assert.equal(capped[1].body, '예시 보고서 · 2장, 예시 3, 예시 4'); // 제목 안의 ' · '는 그대로

  // 당긴 21시가 지난 뒤에 넣은 할 일: 넣고 1분 뒤, 그때가 조용한 시간이면 마감 날 일어나는 시각(마감 전일 때만)
  const lateAt = (made, due) => dueSoonOf({ id: 6, title: '예시 아침 마감', due, minutes: null, created_at: made }, 7, Date.parse(made) + 1000)?.at;
  assert.equal(lateAt('2026-11-12T21:30:00+09:00', '2026-11-13T06:00:00+09:00'), Date.parse('2026-11-12T21:31:00+09:00'));
  assert.equal(lateAt('2026-11-12T23:30:00+09:00', '2026-11-13T09:00:00+09:00'), Date.parse('2026-11-13T07:00:00+09:00'));
  assert.equal(lateAt('2026-11-13T02:00:00+09:00', '2026-11-13T06:00:00+09:00'), undefined); // 깨어 있는 때가 마감 전에 없음 → 없음(null)
  // 그 전부터 있던 할 일은 21시에 이미 울렸으니 다시 잡지 않는다
  assert.equal(dueSoonOf({ id: 6, title: '예시', due: '2026-11-13T09:00:00+09:00', minutes: null, created_at: '2026-11-12T10:00:00+09:00' }, 7, Date.parse('2026-11-12T22:00:00+09:00')).at, Date.parse('2026-11-12T21:00:00+09:00'));
});

test('마감 임박 하루 2번: 오늘 이미 울렸을 것도 센다(목록을 다시 받아도 세 번째가 따로 울리지 않게)', async () => {
  const { env, a, cookieA } = await setup();
  const add = (title, due, made) => env.DB.prepare("INSERT INTO tasks (user_id, title, due, source, ext_id, created_at) VALUES (?, ?, ?, 'memo', ?, ?)").bind(a.id, title, due, `memo:${title}`, made).run();
  await add('예시 첫째', '2026-11-09T13:00:00+09:00', '2026-11-09T08:00:00+09:00'); // 10:00에 울렸다
  await add('예시 늦게 넣음', '2026-11-09T13:30:00+09:00', '2026-11-09T11:00:00+09:00'); // 울릴 10:30에는 없었다 → 세지 않는다
  await add('예시 둘째', '2026-11-09T16:00:00+09:00', '2026-11-09T08:00:00+09:00');
  await add('예시 셋째', '2026-11-09T19:00:00+09:00', '2026-11-09T08:00:00+09:00');
  // 12:00에 다시 받음: 10:00 것이 이미 하나라 남은 것(13:00 · 16:00 · 퀴즈 21:00)은 한 알림으로
  const today = (await read(await call(env, cookieA, '/api/reminders?auto=1'))).data.reminders.filter((r) => r.at.startsWith('2026-11-09'));
  assert.deepEqual(today.map((r) => [r.id, r.title, r.body, r.at]), [[9001, '마감이 가까운 할 일 3개', '예시 둘째, 예시 셋째, 예시 퀴즈', '2026-11-09T13:00:00+09:00']]);
});

test('알림 목록: 시각을 읽을 수 없는 옛 줄은 건너뛰고 나머지는 그대로 준다(500이 아님)', async () => {
  const { env, a, cookieA, ids } = await setup();
  await env.DB.prepare("INSERT INTO tasks (user_id, title, due, source, ext_id) VALUES (?, '예시 깨진 마감', '2026-11-13T25:00:00+09:00', 'memo', 'memo:broken')").bind(a.id).run();
  await env.DB.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id, remind) VALUES (?, '예시 깨진 끝', '2026-11-10T23:00:00+09:00', '2026-11-10T23:60:00+09:00', 'memo', 'x:broken', 10)").bind(a.id).run();
  const res = await read(await call(env, cookieA, '/api/reminders?auto=1&morning=1'));
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.reminders.map((r) => r.ref), [ids.quiz, ids.etlTask, ids.report]); // 마감 임박 셋은 그대로, 깨진 둘은 빠짐
});

// 11-19 겹친 일정 합치기(lib/twins.js): 합쳐 보이는 일정의 중요·알림은 묶음이 같이 바뀌고, 알림은 한 번만
test('합쳐 보이는 일정: 알림·중요를 끄면 묶음의 다른 줄도 꺼지고, 리마인드는 한 번만 울린다', async () => {
  const { env, a, cookieA } = await setup();
  const add = async (source, remind, important) =>
    (await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id, remind, important) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(a.id, '예시 겹친 수업', '2026-11-11T10:00:00+09:00', '2026-11-11T11:15:00+09:00', source, `twin:${source}`, remind, important)
      .first()).id;
  const etl = await add('etl', 10, 1);
  const mine = await add('memo', null, 0); // 여기서 고칠 수 있는 쪽이 합친 것으로 남는다
  const day = async () => (await read(await call(env, cookieA, '/api/events?from=2026-11-11&to=2026-11-12'))).data.events.map((e) => [e.id, e.remind, e.important]);
  const rings = async () => (await read(await call(env, cookieA, '/api/reminders'))).data.reminders.map((r) => [r.ref, r.at]);
  const patch = (body) => call(env, cookieA, `/api/events/${mine}`, { method: 'PATCH', body });
  assert.deepEqual(await day(), [[mine, 10, 1]]); // 하나로 보이고 값은 eTL 쪽
  assert.deepEqual(await rings(), [[mine, '2026-11-11T09:50:00+09:00']]); // 알림이 가려지는 줄(eTL)에만 있어도 보이는 줄 번호로(누르면 그 일정이 열리게)
  assert.equal((await patch({ remind: 30 })).status, 200);
  assert.deepEqual(env.DB.sqlite.prepare('SELECT remind FROM events WHERE id IN (?, ?) ORDER BY id').all(etl, mine).map((r) => r.remind), [30, 30]);
  assert.deepEqual(await rings(), [[mine, '2026-11-11T09:30:00+09:00']]); // 두 줄 다 켜져도 한 번
  // 보이는 줄은 이미 중요 0이어도 다른 줄이 켜져 있으면 바뀐 것으로 본다
  assert.equal((await patch({ remind: null, important: false })).status, 200);
  assert.deepEqual(await day(), [[mine, null, 0]]);
  assert.deepEqual(await rings(), []);
});

test('달력에서 빼는 일정(11-28 수집 감사): 구글 연동 + 폰을 3일 넘게 못 받음 → 폰 사본, 종강 뒤 eTL 과목 이름의 바깥 반복 → 뺀다', async () => {
  const { env, a, cookieA } = await setup();
  const add = (title, start, source, ext, extra = '') =>
    env.DB.prepare(`INSERT INTO events (user_id, title, start, source, ext_id${extra ? ', remind' : ''}) VALUES (?, ?, ?, ?, ?${extra ? ', ?' : ''}) RETURNING id`)
      .bind(a.id, title, start, source, ext, ...(extra ? [extra] : []))
      .first()
      .then((r) => r.id);
  const phone = await add('예시 폰 약속', '2026-11-10T10:00:00+09:00', 'device', 'p1@1');
  const phoneMarked = await add('예시 폰 알림', '2026-11-10T12:00:00+09:00', 'device', 'p2@1', '2026-11-10T11:50:00+09:00');
  const ids = async (from, to) => (await read(await call(env, cookieA, `/api/events?from=${from}&to=${to}`))).data.events.map((e) => e.id);
  assert.ok((await ids('2026-11-10', '2026-11-11')).includes(phone), '구글을 잇지 않았으면 폰 사본도 보인다');
  await env.DB.prepare("INSERT INTO gcal (user_id, refresh, hook) VALUES (?, 'x', 'https://example.invalid')").bind(a.id).run();
  assert.deepEqual(await ids('2026-11-10', '2026-11-11'), [phoneMarked], '폰을 못 받은 지 3일 넘음 → 리마인드를 단 줄만 남는다');
  await env.DB.prepare("INSERT INTO log (user_id, action, detail, at) VALUES (?, 'device_sync', '{}', '2026-11-08T12:00:00+09:00')").bind(a.id).run();
  assert.deepEqual(await ids('2026-11-10', '2026-11-11'), [phone, phoneMarked], '3일 안에 받았으면 그대로');

  // eTL 수업(api-class)이 12/14(월)에 끝나는 과목 · 같은 이름의 구글 매주 반복 · 다른 이름 일정
  await add('예시 과목', '2026-12-14T10:00:00+09:00', 'etl', 'api-class-1-20261214');
  const before = await add('예시 과목', '2026-12-10T10:00:00+09:00', 'google', 'g-1');
  const after = await add('예시 과목', '2026-12-17T10:00:00+09:00', 'google', 'g-2');
  const other = await add('예시 동아리', '2026-12-17T19:00:00+09:00', 'google', 'g-3');
  const got = await ids('2026-12-08', '2026-12-20');
  assert.ok(got.includes(before) && got.includes(other), '종강 전 수업 · 다른 일정은 보인다');
  assert.ok(!got.includes(after), '종강(12/14) 뒤 같은 이름의 바깥 반복은 뺀다');
});
