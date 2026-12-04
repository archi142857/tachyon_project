// 2_collect_ics.js 시험 (담당: 서버 세션). 주소·일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';
import { withFetch } from './helpers/d1.js'; // 바깥 응답을 이 시험 동안만 바꾼다(본문 스트림 · 머리 · 다른 주소로 넘기기)
import { calendar, vevent } from './ics_fixtures.js';
import { handle, scheduled, collectDue, collectUser, syncFeed, fetchIcs, normalizeUrl, syncWindow, urlHint } from '../2_collect_ics.js';
import { seal } from '../lib/secret.js';
import { forgetLimit, DB_PROBLEM_REPLY } from '../lib/dberror.js';
import { TOO_BIG as NAVER_TOO_BIG } from '../lib/caldav.js';

const NOW = Date.parse('2026-11-09T08:00:00Z'); // 한국 17:00
const MIN = 60 * 1000;
// 모양은 진짜와 같지만 값은 지어낸 주소(가짜 인터넷만 씀)
const ETL_URL = 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLEtokenabcd.ics';
const GOOGLE_URL = 'https://calendar.google.com/calendar/ical/exampleuser/private-EXAMPLEsecret1234/basic.ics';

// 가짜 인터넷: 주소 → ICS 글(또는 상태 번호). 시계도 멈춰 날짜가 지나도 같은 결과가 나오게 한다.
const web = new Map();
const realFetch = globalThis.fetch;
const realNow = Date.now;
let clock = NOW;
test.before(() => {
  Date.now = () => clock;
  globalThis.fetch = async (input) => {
    const body = web.get(typeof input === 'string' ? input : input.url);
    if (body === undefined) return new Response('not found', { status: 404 });
    if (typeof body === 'number') return new Response('error', { status: body });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/calendar' } });
  };
});
test.after(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});
test.beforeEach(() => {
  clock = NOW;
});

function etlCalendar({ title101 = '예시 과제 1 [예시 과목]', drop102 = false } = {}) {
  return calendar(
    vevent(['UID:event-assignment-101', `SUMMARY:${title101}`, 'DTSTART;VALUE=DATE:20261112T000000', 'DTEND;VALUE=DATE:20261112T000000']),
    drop102 ? [] : vevent(['UID:event-assignment-102', 'SUMMARY:예시 과제 2 [예시 과목]', 'DTSTART:20261120T145900Z', 'DTEND:20261120T145900Z']),
    vevent(['UID:event-calendar-event-7', 'SUMMARY:예시 지난 시험', 'DTSTART:20260920T010000Z', 'DTEND:20260920T030000Z']), // 기간(지난 30일) 밖
    vevent(['UID:event-calendar-event-8', 'SUMMARY:예시 보강', 'DTSTART:20261125T010000Z', 'DTEND:20261125T030000Z']),
  );
}

function googleCalendar({ withParty = true } = {}) {
  return calendar(
    vevent(['UID:class@example', 'SUMMARY:예시 수업', 'LOCATION:예시 301동', 'DTSTART;TZID=Asia/Seoul:20261102T100000', 'DTEND;TZID=Asia/Seoul:20261102T111500', 'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261207T145959Z']),
    withParty ? vevent(['UID:party@example', 'SUMMARY:예시 모임', 'DTSTART;TZID=Asia/Seoul:20261128T180000', 'DTEND;TZID=Asia/Seoul:20261128T200000']) : [],
  );
}

async function setup() {
  web.clear();
  web.set(ETL_URL, etlCalendar());
  web.set(GOOGLE_URL, googleCalendar());
  const env = makeEnv();
  const user = await addTestUser(env);
  return { env, user };
}

const req = (path, init = {}) => new Request(`https://tachyon.example.invalid${path}`, init);
const count = async (env, table, where = '1') => (await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).first()).n;

async function saveBoth(env, user) {
  const body = JSON.stringify({ etl: ETL_URL.replace('https://', 'webcal://'), google: GOOGLE_URL });
  const res = await handle(req('/api/feeds', { method: 'PUT', body }), env, makeCtx(), user);
  return { res, data: await res.json() };
}

test('주소 저장 → 바로 받기: eTL 과제는 tasks, 나머지는 events', async () => {
  const { env, user } = await setup();
  const { res, data } = await saveBoth(env, user);
  assert.equal(res.status, 200);
  assert.equal(data.results.length, 2);
  assert.ok(data.results.every((r) => r.ok && r.saved), JSON.stringify(data.results));
  assert.deepEqual(data.results.map((r) => [r.kind, r.tasks, r.events]), [['etl', 2, 2], ['google', 0, 7]]); // 화면: '과제 2개를 찾았어요'

  assert.equal(await count(env, 'tasks', "source = 'etl'"), 2);
  assert.equal(await count(env, 'events', "source = 'etl'"), 2); // 9/20 지난 시험도 이번 학기(9/1 개강부터)라 기간 안
  assert.equal(await count(env, 'events', "source = 'google'"), 7); // 수업 11/2~12/7 월요일 6번 + 모임 1

  const t101 = await env.DB.prepare("SELECT due FROM tasks WHERE ext_id = 'event-assignment-101'").first();
  assert.equal(t101.due, '2026-11-12T23:59:00+09:00'); // 하루 종일 과제 = 그날 23:59
  const t102 = await env.DB.prepare("SELECT due FROM tasks WHERE ext_id = 'event-assignment-102'").first();
  assert.equal(t102.due, '2026-11-20T23:59:00+09:00');
  const cls = await env.DB.prepare("SELECT start, \"end\", place FROM events WHERE ext_id = 'class@example#20261109T010000Z'").first();
  assert.deepEqual(cls, { start: '2026-11-09T10:00:00+09:00', end: '2026-11-09T11:15:00+09:00', place: '예시 301동' });

  // 응답과 DB 어디에도 주소 원문이 없다
  const dump = JSON.stringify(data) + JSON.stringify((await env.DB.prepare('SELECT * FROM feeds').all()).results);
  assert.ok(!dump.includes('EXAMPLEtoken') && !dump.includes('private-'), '주소가 새면 안 됨');
  assert.equal(data.feeds.find((f) => f.kind === 'etl').hint, 'myetl.snu.ac.kr/…abcd');
  assert.equal(data.feeds.find((f) => f.kind === 'google').hint, 'calendar.google.com/…1234');
  assert.deepEqual(data.feeds.find((f) => f.kind === 'apple'), { kind: 'apple', set: false });
});

test('같은 주소를 두 번 받아도 개수 그대로(중복 없음)', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const before = [await count(env, 'tasks'), await count(env, 'events')];
  const again = await collectUser(env, user.id, { force: true, now: NOW + 60 * MIN });
  assert.ok(again.every((r) => r.ok && r.changes === 0), JSON.stringify(again)); // 쓴 줄도 0
  assert.deepEqual([await count(env, 'tasks'), await count(env, 'events')], before);
});

test('Cron: 15분 안에는 다시 안 받고, 내용이 같으면 쓰지 않는다(same)', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  assert.deepEqual(await collectDue(env, NOW + 5 * MIN), { feeds: 0 });
  assert.deepEqual(await collectDue(env, NOW + 20 * MIN), { feeds: 2, changed: 0, same: 2, failed: 0 });
  assert.equal(await count(env, 'log', "action = 'ics_sync'"), 2); // 처음 받을 때 한 번씩만
  // 다음 날에는 기간이 움직였으니 다시 펼친다(바뀐 줄이 없으면 쓰지는 않음)
  const nextDay = await collectDue(env, NOW + 24 * 60 * MIN);
  assert.equal(nextDay.changed, 2);
  assert.equal(await count(env, 'log', "action = 'ics_sync'"), 2);
});

test('바뀐 내용 반영: 제목은 고치고, 사라진 과제는 지우고, 끝낸 표시·중요 표시는 지킨다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  await env.DB.prepare("UPDATE tasks SET done = 1, minutes = 30 WHERE ext_id = 'event-assignment-101'").run();
  await env.DB.prepare("UPDATE events SET important = 1 WHERE ext_id = 'party@example'").run();

  web.set(ETL_URL, etlCalendar({ title101: '예시 과제 1 (마감 연장) [예시 과목]', drop102: true }));
  const summary = await collectDue(env, NOW + 20 * MIN);
  assert.deepEqual(summary, { feeds: 2, changed: 1, same: 1, failed: 0 });

  const t101 = await env.DB.prepare("SELECT * FROM tasks WHERE ext_id = 'event-assignment-101'").first();
  assert.equal(t101.title, '예시 과제 1 (마감 연장) [예시 과목]');
  assert.equal(t101.done, 1);
  assert.equal(t101.minutes, 30);
  assert.equal(await count(env, 'tasks', "ext_id = 'event-assignment-102'"), 0);
  assert.equal((await env.DB.prepare("SELECT important FROM events WHERE ext_id = 'party@example'").first()).important, 1);
});

test('기간 밖 지난 일정은 지우지 않고, 빈 캘린더(잠깐 오류)일 때는 아무것도 지우지 않는다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user.id, '예시 지난 일정', '2026-08-20T10:00:00+09:00', '2026-08-20T11:00:00+09:00', 'google', 'gone@example')
    .run();
  // 기간(9/1 개강부터) 앞에 시작해 기간 안까지 이어지는 긴 일정, 9/1 0시에 끝난(기간 밖) 하루 종일 일정
  for (const [ext, start, end] of [['long@example', '2026-08-25', '2026-09-10'], ['edge@example', '2026-08-20', '2026-09-01']]) {
    await env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?)').bind(user.id, '예시 긴 일정', start, end, 'google', ext).run();
  }
  web.set(GOOGLE_URL, googleCalendar({ withParty: false }));
  await collectUser(env, user.id, { force: true, now: NOW });
  assert.equal(await count(env, 'events', "ext_id = 'party@example'"), 0); // 기간 안에서 사라짐 → 지움
  assert.equal(await count(env, 'events', "ext_id = 'long@example'"), 0); // 기간과 겹치다 사라짐 → 지움
  assert.equal(await count(env, 'events', "ext_id = 'gone@example'"), 1); // 기간 밖 → 그대로
  assert.equal(await count(env, 'events', "ext_id = 'edge@example'"), 1);

  const before = await count(env, 'events', "source = 'google'");
  web.set(GOOGLE_URL, calendar());
  await collectUser(env, user.id, { force: true, now: NOW });
  assert.equal(await count(env, 'events', "source = 'google'"), before);
});

test('받기 실패: 오류 문장에 주소가 없고 feeds.last_error와 log에 남는다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  web.set(ETL_URL, 401);
  const [etl] = await collectUser(env, user.id, { force: true, kinds: ['etl'], now: NOW });
  assert.equal(etl.ok, false);
  assert.match(etl.error, /오류로 답했어요\. 주소가 바뀌었거나 공개가 꺼졌어요/);
  const lastError = (await env.DB.prepare("SELECT last_error FROM feeds WHERE kind = 'etl'").first()).last_error;
  const logDetail = (await env.DB.prepare("SELECT detail FROM log WHERE action = 'ics_fail'").first()).detail;
  for (const text of [etl.error, lastError, logDetail]) assert.ok(!text.includes('EXAMPLEtoken') && !text.includes('myetl.snu.ac.kr/feeds'), text); // 주소 · 토큰 조각
  assert.match((await env.DB.prepare("SELECT last_error FROM feeds WHERE kind = 'etl'").first()).last_error, /주소가 바뀌었거나 공개가 꺼졌어요/);
  assert.equal(await count(env, 'log', "action = 'ics_fail'"), 1);
  assert.ok(!etl.error.includes('HTTP')); // 상태 번호는 화면 글이 아니라 기록에만
  assert.equal((await env.DB.prepare("SELECT json_extract(detail, '$.status') AS s FROM log WHERE action = 'ics_fail'").first()).s, 401);
  assert.equal(await count(env, 'tasks'), 2); // 실패해도 있던 할 일은 그대로

  web.set(GOOGLE_URL, '<!doctype html><title>로그인</title>');
  const [g] = await collectUser(env, user.id, { force: true, kinds: ['google'], now: NOW });
  assert.match(g.error, /캘린더 주소가 아니에요/);
  assert.ok(!g.error.includes('EXAMPLEsecret1234'));

  const feeds = (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds;
  assert.match(feeds.find((f) => f.kind === 'etl').error, /주소가 바뀌었거나 공개가 꺼졌어요/);
  assert.ok(feeds.every((f) => !String(f.error ?? '').includes('EXAMPLE'))); // 목록의 오류 글에도 주소 · 토큰 조각이 없다
});

test('받다가 멈춘 주소(처리 시간 한도 등)는 목록에 멈춤으로 보인다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  // 시도 시각만 적히고 결과가 안 남은 상태(중간에 끊김)
  await env.DB.prepare("UPDATE feeds SET last_try_at = ?, last_ok_at = ? WHERE kind = 'google'")
    .bind('2026-11-09T17:30:00+09:00', '2026-11-09T17:00:00+09:00')
    .run();
  clock = NOW + 40 * MIN;
  const feeds = (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds;
  assert.match(feeds.find((f) => f.kind === 'google').error, /다 불러오지 못했어요/);
  assert.equal(feeds.find((f) => f.kind === 'etl').error, null);
});

test('주소 지우기: 그 칸의 일정·할 일도 지운다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const res = await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ etl: null }) }), env, makeCtx(), user);
  const data = await res.json();
  assert.equal(data.feeds.find((f) => f.kind === 'etl').set, false);
  assert.equal(await count(env, 'tasks'), 0);
  assert.equal(await count(env, 'events', "source = 'etl'"), 0);
  assert.ok((await count(env, 'events', "source = 'google'")) > 0);
});

test('eTL 토큰을 연결한 채 eTL 주소 칸을 지우면 과제는 남는다(토큰이 맡음, 끝냄 · 리마인드 그대로), 일정은 지운다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  await env.DB.prepare("INSERT INTO etl (user_id, token) VALUES (?, 'v1.example.sealed')").bind(user.id).run();
  await env.DB.prepare("UPDATE tasks SET done = 1, remind = 60 WHERE ext_id = 'event-assignment-101'").run();
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ etl: null }) }), env, makeCtx(), user);
  assert.equal(await count(env, 'tasks'), 2);
  assert.deepEqual({ ...(await env.DB.prepare("SELECT done, remind FROM tasks WHERE ext_id = 'event-assignment-101'").first()) }, { done: 1, remind: 60 });
  assert.equal(await count(env, 'events', "source = 'etl'"), 0);
});

test('모양이 틀린 주소는 저장하지 않고 칸마다 알아듣는 문장, 로그인 안 하면 401', async () => {
  const { env, user } = await setup();
  const put = async (body) => {
    const res = await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user);
    return { status: res.status, data: await res.json() };
  };
  for (const [body, pattern] of [
    [{ etl: 'http://myetl.snu.ac.kr/feeds/calendars/a.ics' }, /https/],
    [{ etl: 'https://evil.example/feeds/calendars/a.ics' }, /myetl\.snu\.ac\.kr/],
    [{ google: '캘린더 주소' }, /주소 형식/],
    [{ google: 'https://calendar.google.com/calendar/ical/exampleuser/public/basic.ics' }, /비공개 주소/],
    [{ google: 'https://calendar.example.invalid/x/private-a/basic.ics' }, /비공개 주소/],
    [{ apple: 'webcal://evil.example/published/2/x' }, /공개 캘린더/],
    [{ apple: 42 }, /글로/],
  ]) {
    const { status, data } = await put(body);
    assert.equal(status, 200);
    const [r] = data.results;
    assert.equal(r.saved, false, JSON.stringify(body));
    assert.match(r.error, pattern, JSON.stringify(body));
  }
  assert.equal(await count(env, 'feeds'), 0);
  assert.equal((await put({})).status, 400);
  assert.equal((await handle(req('/api/feeds'), env, makeCtx(), null)).status, 401);
  assert.equal(normalizeUrl(' webcal://p01-caldav.icloud.com/published/2/abc ', 'apple'), 'https://p01-caldav.icloud.com/published/2/abc');
});

test('붙이자마자 받아 보기: 이미 안 열리는 주소는 저장 안 함, 잠깐 오류면 저장하고 나중에 다시', async () => {
  const { env, user } = await setup();
  const put = async (body) => (await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user)).json()).results[0];

  web.set(ETL_URL, 404);
  let r = await put({ etl: ETL_URL });
  assert.equal(r.saved, false);
  assert.match(r.error, /오류로 답했어요\..*다시 복사/);

  web.set(ETL_URL, '<!doctype html><title>로그인</title>');
  r = await put({ etl: ETL_URL });
  assert.equal(r.saved, false);
  assert.match(r.error, /캘린더 주소가 아니에요/);
  assert.equal(await count(env, 'feeds'), 0);

  web.set(ETL_URL, 503);
  r = await put({ etl: ETL_URL });
  assert.equal(r.saved, true);
  assert.match(r.error, /오류로 답했어요\. 잠시 뒤 자동으로 다시 불러와요 — 연결은 저장했어요$/); // '다시 불러와요'를 두 번 붙이지 않는다
  assert.equal(await count(env, 'feeds'), 1);
  web.set(ETL_URL, etlCalendar());
  assert.equal((await collectDue(env, NOW + 20 * MIN)).changed, 1); // Cron이 다시 받아 채움
  assert.equal(await count(env, 'tasks'), 2);
});

test('주소가 죽으면(404 두 번) Cron이 멈추고 다시 붙이기를 보인다, 지금 받기·다시 붙이기로 살아난다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  web.set(GOOGLE_URL, 404); // 구글에서 '재설정'을 누른 경우
  await collectDue(env, NOW + 20 * MIN);
  await collectDue(env, NOW + 40 * MIN);
  const listed = async () => (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds.find((f) => f.kind === 'google');
  clock = NOW + 41 * MIN;
  let g = await listed();
  assert.equal(g.stopped, true);
  assert.match(g.error, /더 이상 열리지 않아요/);
  assert.deepEqual(await collectDue(env, NOW + 60 * MIN), { feeds: 1, changed: 0, same: 1, failed: 0 }); // 구글은 건너뛰고 eTL만
  assert.ok((await count(env, 'events', "source = 'google'")) > 0); // 있던 일정은 그대로

  web.set(GOOGLE_URL, 503); // 잠깐의 오류는 멈춤 횟수에 안 센다
  const [again] = await collectUser(env, user.id, { force: true, kinds: ['google'], now: NOW + 61 * MIN });
  assert.equal(again.ok, false);
  assert.equal((await env.DB.prepare("SELECT dead_count FROM feeds WHERE kind = 'google'").first()).dead_count, 2);

  web.set(GOOGLE_URL, googleCalendar());
  await collectUser(env, user.id, { force: true, kinds: ['google'], now: NOW + 62 * MIN }); // 화면의 '지금 받기'
  clock = NOW + 63 * MIN;
  g = await listed();
  assert.equal(g.stopped, false);
  assert.equal(g.error, null);
});

test('Cron 입구: 수집 요약을 로그로 남기고, feeds 표가 없으면 조용히 건너뛴다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const logs = [];
  const realLog = console.log;
  console.log = (...args) => logs.push(args.join(' '));
  try {
    clock = NOW + 20 * MIN;
    await scheduled({ cron: '*/15 * * * *' }, env, makeCtx());
    env.DB.sqlite.exec('DROP TABLE feeds');
    await scheduled({ cron: '*/15 * * * *' }, env, makeCtx());
  } finally {
    console.log = realLog;
  }
  assert.ok(logs[0].startsWith('ICS 수집(Cron)') && logs[0].includes('"same":2'), logs[0]);
  assert.ok(logs[1].includes('feeds 표가 아직 없음'), logs[1]);
  assert.ok(!logs.join('\n').includes('EXAMPLEtoken'));
});

test('FEEDS_PER_RUN만큼만, 오래 안 받은 것부터', async () => {
  const env = makeEnv({ FEEDS_PER_RUN: '2' });
  web.clear();
  for (let i = 1; i <= 3; i++) {
    const url = `https://calendar.example.invalid/${i}.ics`;
    web.set(url, googleCalendar());
    const user = await addTestUser(env, { sub: `sub-${i}`, email: `s${i}@example.invalid` });
    await env.DB.prepare("INSERT INTO feeds (user_id, kind, url, last_try_at) VALUES (?, 'google', ?, ?)")
      .bind(user.id, await seal(env, url), `2026-11-0${i}T00:00:00+09:00`)
      .run();
  }
  assert.equal((await collectDue(env, NOW)).feeds, 2);
  const rows = (await env.DB.prepare('SELECT user_id, last_ok_at FROM feeds ORDER BY user_id').all()).results;
  assert.deepEqual(rows.map((r) => Boolean(r.last_ok_at)), [true, true, false]);
});

test('기간·힌트 도우미', () => {
  const w = syncWindow(NOW);
  assert.equal(w.from.toISOString(), '2026-08-31T15:00:00.000Z'); // 한국 9/1 0시(이번 학기 개강이 지난 30일보다 이르다)
  assert.equal(syncWindow(Date.parse('2026-09-15T03:00:00Z')).from.toISOString(), '2026-08-15T15:00:00.000Z'); // 개강 직후엔 지난 30일(8/16)
  assert.equal(syncWindow(Date.parse('2027-01-10T03:00:00Z')).from.toISOString(), '2026-08-31T15:00:00.000Z'); // 1월은 지난해 2학기 개강부터
  assert.equal(w.to.toISOString(), '2027-05-10T15:00:00.000Z'); // 한국 2027-05-11 0시
  assert.equal(urlHint('https://calendar.google.com/calendar/ical/x/private-abcdef/basic.ics'), 'calendar.google.com/…cdef');
  assert.equal(urlHint('https://myetl.snu.ac.kr/feeds/calendars/user_abc123.ics'), 'myetl.snu.ac.kr/…c123');
});

test("'지금 받기'를 거듭 눌러도 같은 주소는 1분에 한 번만 받는다, 없는 방법은 405", async () => {
  const { env, user } = await setup();
  await saveBoth(env, user); // NOW에 두 칸 모두 받음
  const inner = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (input, init) => {
    fetched++;
    return inner(input, init);
  };
  const collect = async () => (await handle(req('/api/feeds/collect', { method: 'POST' }), env, makeCtx(), user)).json();
  try {
    clock = NOW + 30 * 1000;
    const soon = await collect();
    assert.deepEqual(soon.results.map((r) => [r.kind, r.ok, r.recent]).sort(), [['etl', true, true], ['google', true, true]]);
    assert.equal(fetched, 0);
    clock = NOW + 2 * MIN;
    const later = await collect();
    assert.ok(later.results.every((r) => r.ok && !r.recent));
    assert.equal(fetched, 2);

    // 방금 실패한 주소는 1분 안에 또 눌러도 그 오류를 그대로 돌려준다(성공처럼 '바뀐 것 없어요'로 보이지 않게)
    web.set(ETL_URL, 503);
    clock = NOW + 4 * MIN;
    await collect();
    clock = NOW + 4 * MIN + 30 * 1000;
    const failed = (await collect()).results.find((r) => r.kind === 'etl');
    assert.deepEqual([failed.ok, failed.recent], [false, true]);
    assert.match(failed.error, /오류로 답했어요/);

    // 두 번 누르거나 두 기기에서 같이 눌러도 같은 주소는 한 번만 받는다
    web.set(ETL_URL, etlCalendar());
    clock = NOW + 6 * MIN;
    const before = fetched;
    await Promise.all([collect(), collect()]);
    assert.equal(fetched - before, 2); // 칸 둘 × 한 번
  } finally {
    globalThis.fetch = inner;
  }
  assert.equal((await handle(req('/api/feeds/collect'), env, makeCtx(), user)).status, 405);
  assert.equal((await handle(req('/api/feeds', { method: 'DELETE' }), env, makeCtx(), user)).status, 405);
  assert.equal((await handle(req('/api/feeds/device'), env, makeCtx(), user)).status, 405);
  assert.equal((await handle(req('/api/feeds/nothing'), env, makeCtx(), user)).status, 404);
});

test('Cron은 작은 캘린더부터 받는다(큰 캘린더가 처리 시간 한도에 걸려도 앞의 것은 받히게)', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  await env.DB.prepare("UPDATE feeds SET item_count = CASE kind WHEN 'etl' THEN 500 ELSE 3 END").run();
  const inner = globalThis.fetch;
  const order = [];
  globalThis.fetch = (input, init) => {
    order.push(new URL(typeof input === 'string' ? input : input.url).host);
    return inner(input, init);
  };
  try {
    await collectDue(env, NOW + 20 * MIN);
  } finally {
    globalThis.fetch = inner;
  }
  assert.deepEqual(order, ['calendar.google.com', 'myetl.snu.ac.kr']);
});

test('폰 캘린더: 앱이 보낸 일정을 넣고, 빠진 것은 지우고, 다른 캘린더와 같은 것은 뺀다', async () => {
  const { env, user } = await setup();
  const at = (iso) => Date.parse(iso);
  const send = async (events) => {
    const res = await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user);
    return { status: res.status, data: await res.json() };
  };
  // 구글 주소로 이미 받은 일정과 이름·시작이 같은 것
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '예시 모임', '2026-11-12T19:00:00+09:00', 'google', 'g1')").run(user.id);
  const list = [
    { id: '7', title: '예시 약속', start: at('2026-11-11T05:00:00Z'), end: at('2026-11-11T06:00:00Z'), allDay: false, place: '예시 장소' },
    { id: '8', title: '예시 종일', start: at('2026-11-13T00:00:00Z'), end: at('2026-11-14T00:00:00Z'), allDay: true },
    { id: '9', title: '예시 모임', start: at('2026-11-12T10:00:00Z'), end: at('2026-11-12T11:00:00Z') },
    { id: '10', title: '너무 먼 일정', start: at('2028-01-01T00:00:00Z') },
  ];
  assert.deepEqual(await send(list), { status: 200, data: { ok: true, count: 2, same: 1 } });
  const rows = () => env.DB.sqlite.prepare("SELECT title, start, \"end\", place FROM events WHERE source = 'device' ORDER BY start").all().map((r) => ({ ...r }));
  assert.deepEqual(rows(), [
    { title: '예시 약속', start: '2026-11-11T14:00:00+09:00', end: '2026-11-11T15:00:00+09:00', place: '예시 장소' },
    { title: '예시 종일', start: '2026-11-13', end: '2026-11-14', place: null },
  ]);
  // 다시 보내도 그대로(쓰기 0줄: 겹치는 일정은 넣었다 지우지 않고 처음부터 뺀다), 폰에서 지운 것은 사라진다.
  // 6시간이 지나게 해서(같은 날·같은 기간) 건너뛰기가 아닌 쓰기 길을 탄다. 기록(log)은 batch 밖에서 쓴다
  clock = NOW + 6 * 60 * MIN + MIN;
  const batch = env.DB.batch.bind(env.DB);
  let written = 0;
  let batches = 0;
  env.DB.batch = async (list) => {
    const results = await batch(list);
    batches++;
    written += results.reduce((n, r) => n + (r.meta.changes || 0), 0);
    return results;
  };
  assert.equal((await send(list)).data.count, 2);
  assert.deepEqual([batches, written], [1, 0]);
  env.DB.batch = batch;
  assert.equal((await send(list.slice(1))).data.count, 1);
  assert.equal(await count(env, 'events', "source = 'google'"), 1);
  assert.equal((await send('x')).status, 400);
});

test('폰 캘린더: 6시간 안에 같은 목록이 다시 오면 DB에 넣지 않고, 주소 수집으로 겹치게 된 폰 일정은 지운다', async () => {
  const { env, user } = await setup();
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  const party = Date.parse('2026-11-28T09:00:00Z'); // 한국 18:00 — googleCalendar()의 '예시 모임'과 같은 시작
  const list = [
    { id: '1', title: '예시 모임', start: party, end: party + 2 * 60 * MIN },
    { id: '2', title: '예시 혼자', start: Date.parse('2026-11-20T01:00:00Z') },
  ];
  assert.deepEqual(await send(list), { ok: true, count: 2, same: 0 }); // 구글 주소가 아직 없어 둘 다 넣음
  const batch = env.DB.batch.bind(env.DB);
  let batches = 0;
  env.DB.batch = async (statements) => {
    batches++;
    return batch(statements);
  };
  assert.deepEqual(await send(list), { ok: true, count: 2, same: 0, unchanged: true });
  assert.equal(batches, 0);
  env.DB.batch = batch;
  // 구글 주소를 붙이면 '예시 모임'이 구글로 들어오고, 겹친 폰 일정은 그 수집에서 지운다
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ google: GOOGLE_URL }) }), env, makeCtx(), user);
  assert.equal(await count(env, 'events', "source = 'device'"), 1);
  assert.equal(await count(env, 'events', "title = '예시 모임'"), 1);
  // 6시간이 지나면 같은 목록도 다시 넣는다(겹친 것은 빼고), 목록이 바뀌면 바로 넣는다
  clock = NOW + 6 * 60 * MIN + MIN;
  assert.deepEqual(await send(list), { ok: true, count: 1, same: 1 });
  const changed = [list[1], { id: '3', title: '예시 새 일정', start: Date.parse('2026-11-21T01:00:00Z') }];
  assert.deepEqual(await send(changed), { ok: true, count: 2, same: 0 });
  assert.equal(await count(env, 'events', "source = 'device' AND title = '예시 새 일정'"), 1);
});

test('폰 캘린더: 건너뛴 기록은 기준이 되지 않아, 앱을 자주 열어도 넣은 지 6시간이 지나면 다시 맞춘다', async () => {
  const { env, user } = await setup();
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  const list = [{ id: '1', title: '예시 혼자', start: Date.parse('2026-11-20T01:00:00Z') }];
  assert.equal((await send(list)).unchanged, undefined);
  clock = NOW + 3 * 60 * MIN;
  assert.equal((await send(list)).unchanged, true);
  clock = NOW + 6 * 60 * MIN + MIN; // 3시간 전 건너뛴 기록이 아니라 6시간 전 넣은 기록을 본다
  assert.equal((await send(list)).unchanged, undefined);
});

test('폰 캘린더: 주소 칸을 붙이거나 지우면 같은 목록이어도 다시 맞추고, 제목은 주소 일정처럼 다듬어 겹침을 찾는다', async () => {
  const { env, user } = await setup();
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  const put = (body) => handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user);
  const party = Date.parse('2026-11-28T09:00:00Z'); // googleCalendar()의 '예시 모임'과 같은 시작
  const list = [
    { id: '1', title: ' 예시  모임\n', start: party },
    { id: '2', title: '예시 혼자', start: Date.parse('2026-11-20T01:00:00Z') },
  ];
  assert.deepEqual(await send(list), { ok: true, count: 2, same: 0 });
  await put({ google: GOOGLE_URL });
  assert.deepEqual(await send(list), { ok: true, count: 1, same: 1 }); // 구글 칸이 생겨 다시 맞춤: 겹친 '예시 모임'은 뺀다
  await put({ google: '' });
  assert.deepEqual(await send(list), { ok: true, count: 2, same: 0 }); // 구글 칸을 지우면 폰의 '예시 모임'이 돌아온다
  assert.equal(await count(env, 'events', "source = 'device' AND title = '예시 모임'"), 1);
});

test('폰 캘린더: 종일 일정은 UTC 0시로 와도 그 지역(한국) 자정으로 와도 같은 한국 날짜로 넣는다', async () => {
  const { env, user } = await setup();
  const events = [
    { id: '1', title: '예시 종일 UTC', start: Date.parse('2026-11-25T00:00:00Z'), end: Date.parse('2026-11-26T00:00:00Z'), allDay: true },
    { id: '2', title: '예시 종일 한국', start: Date.parse('2026-11-25T00:00:00+09:00'), end: Date.parse('2026-11-26T00:00:00+09:00'), allDay: true },
  ];
  await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user);
  const rows = env.DB.sqlite.prepare("SELECT start, \"end\" FROM events WHERE source = 'device'").all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ start: '2026-11-25', end: '2026-11-26' }, { start: '2026-11-25', end: '2026-11-26' }]);
});

test('폰 캘린더: 리마인드 · 중요는 폰에서 시각을 옮겨도 따라가고(되풀이는 빼고), 겹친 일정 지우기에도 남는다, 앱에서 고쳐 가린 원본도 남는다', async () => {
  const { env, user } = await setup();
  const db = env.DB.sqlite;
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  const at = (iso) => Date.parse(iso);
  const list = [
    { id: '1', title: '예시 모임', start: at('2026-11-28T09:00:00Z') }, // googleCalendar()의 '예시 모임'과 같은 시작
    { id: '2', title: '예시 약속', start: at('2026-11-20T01:00:00Z') },
    { id: '3', title: '예시 동아리', start: at('2026-11-21T01:00:00Z') }, // 되풀이(id가 같은 둘)
    { id: '3', title: '예시 동아리', start: at('2026-11-28T01:00:00Z') },
    { id: '4', title: '예시 고침', start: at('2026-11-22T01:00:00Z') },
  ];
  await send(list);
  db.prepare("UPDATE events SET remind = 30, important = 1 WHERE source = 'device' AND title IN ('예시 모임', '예시 약속', '예시 동아리')").run();
  // '예시 고침'은 앱에서 장소만 고친 것처럼: 이름 · 시작이 같은 사본(memo)을 넣고 원본을 가린다(7_items.js editCopy)
  const copy = db.prepare("INSERT INTO events (user_id, title, start, place, source, ext_id) SELECT user_id, title, start, '예시 새 장소', 'memo', 'edit:' || id FROM events WHERE title = '예시 고침' RETURNING id").get().id;
  db.prepare("UPDATE events SET moved_to = ? WHERE source = 'device' AND title = '예시 고침'").run(copy);
  // 폰에서 '예시 약속'과 되풀이 한 번의 시각을 옮긴다
  await send([list[0], { ...list[1], start: at('2026-11-20T05:00:00Z') }, { ...list[2], start: at('2026-11-21T05:00:00Z') }, list[3], list[4]]);
  const rows = (where) => db.prepare(`SELECT start, remind, important, moved_to FROM events WHERE source = 'device' AND ${where}`).all().map((r) => ({ ...r }));
  assert.deepEqual(rows("title = '예시 약속'"), [{ start: '2026-11-20T14:00:00+09:00', remind: 30, important: 1, moved_to: null }]);
  assert.deepEqual(rows("title = '예시 동아리' ORDER BY start").map((r) => r.remind), [null, 30]); // 되풀이는 어느 것을 옮겼는지 몰라 넘기지 않는다
  assert.equal(rows("title = '예시 고침'")[0].moved_to, copy); // 사본과 이름 · 시작이 같아도 원본은 남는다 → 사본을 지우면 다시 보인다
  // 구글 주소를 붙여 '예시 모임'이 겹쳐도 리마인드가 있는 폰 일정은 남는다(달력 · 알림에서는 lib/twins.js가 하나로 합침)
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ google: GOOGLE_URL }) }), env, makeCtx(), user);
  assert.deepEqual(rows("title = '예시 모임'").map((r) => r.remind), [30]);
  assert.equal(await count(env, 'events', "source = 'google' AND title = '예시 모임'"), 1);
});

test('폰 캘린더: 기간 안 일정이 3000개를 넘으면 시작이 이른 것부터 넣고 cut으로 알린다, 끝이 터무니없으면 끝만 버린다, 본문이 너무 크면 413', async () => {
  const { env, user } = await setup();
  const post = (body, headers = {}) => handle(req('/api/feeds/device', { method: 'POST', body, headers }), env, makeCtx(), user);
  const base = Date.parse('2026-11-10T00:00:00Z');
  // 늦은 것부터 3001개 + 기간 밖 하나(세지 않음). 가장 이른 일정은 끝이 1e20(날짜로 못 바꾸는 값)
  const events = Array.from({ length: 3001 }, (_, i) => ({ id: String(i), title: `예시 일정 ${i}`, start: base + (3000 - i) * MIN }));
  events[3000].end = 1e20;
  events.push({ id: 'far', title: '예시 먼 일정', start: Date.parse('2028-01-01T00:00:00Z') });
  const res = await post(JSON.stringify({ events }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, count: 3000, same: 0, cut: 1 });
  assert.equal(await count(env, 'events', "source = 'device' AND title = '예시 일정 0'"), 0); // 가장 늦은 것이 빠짐
  assert.equal((await env.DB.prepare("SELECT \"end\" FROM events WHERE title = '예시 일정 3000'").first()).end, null);

  const big = JSON.stringify({ events: [{ id: '1', title: 'x'.repeat(1100 * 1000), start: base }] });
  const tooBig = await post(big, { 'content-length': String(big.length) });
  assert.equal(tooBig.status, 413);
  assert.match((await tooBig.json()).error, /너무 많아/);
});

test('폰 캘린더·주소 수집의 겹침 확인은 (user_id, start) 색인으로 찾는다(그 사람 일정 전체를 훑지 않게)', async () => {
  // 11-12: 색인 없이 한 번에 D1 읽기 83만 줄 → 무료 하루 한도 초과. 같은 일이 다시 생기지 않게 실행 계획을 본다.
  const { env, user } = await setup();
  const seen = new Set();
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    seen.add(sql);
    return prepare(sql);
  };
  const one = [{ id: '1', title: '예시 혼자', start: Date.parse('2026-11-20T01:00:00Z') }];
  await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events: one }) }), env, makeCtx(), user);
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ google: GOOGLE_URL }) }), env, makeCtx(), user);
  env.DB.prepare = prepare;
  const correlated = [...seen].filter((sql) => /EXISTS \(SELECT 1 FROM events x/.test(sql));
  assert.ok(correlated.length >= 2, '폰 캘린더 넣기·지우기의 겹침 확인');
  for (const sql of correlated) {
    const plan = env.DB.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail);
    const inner = plan.filter((line) => /^(SEARCH|SCAN) x\b/.test(line));
    assert.ok(inner.length > 0 && inner.every((line) => /^SEARCH x .*start=\?/.test(line)), `${sql}\n${plan.join('\n')}`);
  }
  // 주소에서 사라진 일정 지우기(기간과 겹침)도 시작 범위(기간 첫날 1년 전 ~ 기간 끝)로 찾는다
  const gone = [...seen].find((sql) => /^\s*DELETE/.test(sql) && sql.includes("date(?3, '-1 year')"));
  const plan = env.DB.sqlite.prepare(`EXPLAIN QUERY PLAN ${gone}`).all().map((r) => r.detail).join('\n');
  assert.match(plan, /^SEARCH events USING INDEX events_user_start \(user_id=\? AND start>\? AND start<\?\)/m, plan);
  // 가린 반복 묶음 잇기(12-04, lib/series.js HIDE_ON)도 색인으로, 가린 묶음은 한 번만 모은다(줄마다 다시 훑지 않게)
  const hid = [...seen].find((sql) => sql.includes('WITH hid AS MATERIALIZED'));
  const hidPlan = env.DB.sqlite.prepare(`EXPLAIN QUERY PLAN ${hid}`).all().map((r) => r.detail);
  assert.ok(hidPlan.filter((l) => /^(SEARCH|SCAN) events\b/.test(l)).every((l) => /USING INDEX events_user_start/.test(l)), hidPlan.join('\n'));
  assert.ok(hidPlan.includes('MATERIALIZE hid'), hidPlan.join('\n'));
});

test('eTL 주소를 처음 붙일 때 이미 마감이 지난 과제는 끝낸 것으로 넣는다(eTL 토큰이 없을 때만, 있는 줄은 그대로)', async () => {
  const pastCal = (extra = []) =>
    calendar(
      vevent(['UID:event-assignment-201', 'SUMMARY:예시 지난 과제 [예시 과목]', 'DTSTART;VALUE=DATE:20261108T000000', 'DTEND;VALUE=DATE:20261108T000000']), // 어제 23:59
      vevent(['UID:event-assignment-202', 'SUMMARY:예시 오늘 아침 과제 [예시 과목]', 'DTSTART:20261109T000000Z', 'DTEND:20261109T000000Z']), // 오늘 09:00(지금 17:00)
      vevent(['UID:event-assignment-203', 'SUMMARY:예시 다음 주 과제 [예시 과목]', 'DTSTART;VALUE=DATE:20261116T000000', 'DTEND;VALUE=DATE:20261116T000000']),
      ...extra,
    );
  const doneOf = async (env) =>
    Object.fromEntries((await env.DB.prepare("SELECT ext_id, done FROM tasks WHERE source = 'etl' ORDER BY ext_id").all()).results.map((r) => [r.ext_id.slice(-3), r.done]));

  // 토큰 없음: 지난 둘은 끝냄, 다음 주는 열림 → 할 일 맨 위가 다음 주 과제
  const { env, user } = await setup();
  web.set(ETL_URL, pastCal());
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ etl: ETL_URL }) }), env, makeCtx(), user);
  assert.deepEqual(await doneOf(env), { 201: 1, 202: 1, 203: 0 });
  const { handle: items } = await import('../7_items.js');
  const top = await (await items(req('/api/tasks?limit=3'), env, makeCtx(), user)).json();
  assert.equal(top.tasks[0].title, '예시 다음 주 과제 [예시 과목]');

  // 있는 줄은 건드리지 않는다: 열어 둔 지난 과제는 다음 수집에도 열림, 새로 보인 지난 과제만 끝냄
  await env.DB.prepare("UPDATE tasks SET done = 0 WHERE ext_id = 'event-assignment-201'").run();
  web.set(ETL_URL, pastCal(vevent(['UID:event-assignment-204', 'SUMMARY:예시 늦게 올라온 지난 과제', 'DTSTART;VALUE=DATE:20261107T000000', 'DTEND;VALUE=DATE:20261107T000000'])));
  await collectUser(env, user.id, { force: true });
  assert.deepEqual(await doneOf(env), { 201: 0, 202: 1, 203: 0, 204: 1 });

  // eTL 토큰을 연결한 사람: 제출 여부는 API가 넣으니 모두 열림으로
  const other = await setup();
  web.set(ETL_URL, pastCal());
  await other.env.DB.prepare("INSERT INTO etl (user_id, token) VALUES (?, 'v1.example.sealed')").bind(other.user.id).run();
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ etl: ETL_URL }) }), other.env, makeCtx(), other.user);
  assert.deepEqual(await doneOf(other.env), { 201: 0, 202: 0, 203: 0 });

  // 토큰이 멈췄으면(dead_count 2, 만료 등) API가 제출 여부를 넣지 않으니 토큰이 없을 때처럼 지난 과제는 끝냄
  const dead = await setup();
  web.set(ETL_URL, pastCal());
  await dead.env.DB.prepare("INSERT INTO etl (user_id, token, dead_count) VALUES (?, 'v1.example.sealed', 2)").bind(dead.user.id).run();
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ etl: ETL_URL }) }), dead.env, makeCtx(), dead.user);
  assert.deepEqual(await doneOf(dead.env), { 201: 1, 202: 1, 203: 0 });
});

test('구글 캘린더를 API로 연동한 사람: 구글 주소 칸을 지우거나 다시 넣어도 연동 일정은 남고(구글에서도 안 지움), 주소로는 받지 않는다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user); // 연동 전에 붙인 구글 주소
  env.DB.sqlite.prepare("INSERT INTO gcal (user_id, refresh, hook) VALUES (?, 'v1.example.sealed', 'https://tachyon.example.invalid')").run(user.id);
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id, gcal_id) VALUES (?, '예시 연동 일정', '2026-11-15T10:00:00+09:00', 'google', 'gid1', 'gid1')").run(user.id);
  const put = async (body) => (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user)).json();

  assert.equal((await put({ google: '' })).results[0].removed, true);
  assert.equal(await count(env, 'events', "source = 'google'"), 1); // 주소로 받은 일정만 지우고 연동 일정은 남는다
  const again = await put({ google: GOOGLE_URL });
  assert.deepEqual(again.results, [{ kind: 'google', ok: true, saved: true, linked: true }]); // 저장만, 주소로 받지 않음
  assert.equal(await count(env, 'events', "source = 'google'"), 1);

  // 다른 길로 주소 일정이 반영돼도 연동 일정은 '주소에서 사라진 일정'으로 지우지 않는다
  await syncFeed(env, await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'google'").first(), { force: true, now: NOW });
  assert.equal(await count(env, 'events', "ext_id = 'gid1'"), 1);
  assert.equal(await count(env, 'gcal_gone'), 0); // 구글에서 지울 목록도 비어 있다

  // Cron은 연동한 구글 주소를 고르지도 않고(자리 · 시도 시각 그대로), 목록에는 '다 받지 못했어요' 대신 연동 표시
  assert.equal((await collectDue(env, NOW + 20 * MIN)).feeds, 1); // eTL만
  assert.equal((await env.DB.prepare("SELECT last_try_at FROM feeds WHERE kind = 'google'").first()).last_try_at, '2026-11-09T17:00:00+09:00');
  clock = NOW + 30 * MIN;
  const g = (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds.find((f) => f.kind === 'google');
  assert.equal(g.linked, true);
  assert.equal(g.error, null);
});

test('Cron은 바깥 요청 한도 안에서만 받는다: 네이버 칸(요청 최대 30개)은 한 차례에 하나, 못 받은 칸은 다음 차례 맨 앞', async () => {
  const env = makeEnv();
  web.clear();
  web.set(ETL_URL, etlCalendar());
  const naver = (n) => seal(env, JSON.stringify({ caldav: 'naver', id: `exampleuser${n}`, password: 'EXAMPLEPW123' }));
  const add = async (n, kind, url, at) => {
    const user = await addTestUser(env, { sub: `sub-example-${n}`, email: `student${n}@example.invalid` });
    await env.DB.prepare('INSERT INTO feeds (user_id, kind, url, last_try_at) VALUES (?, ?, ?, ?)').bind(user.id, kind, url, at).run();
  };
  await add(1, 'naver', await naver(1), '2026-11-09T16:00:00+09:00');
  await add(2, 'naver', await naver(2), '2026-11-09T16:01:00+09:00');
  await add(3, 'etl', await seal(env, ETL_URL), '2026-11-09T16:02:00+09:00');
  const tried = async () => (await env.DB.prepare('SELECT last_try_at FROM feeds ORDER BY id').all()).results.map((r) => r.last_try_at);

  assert.equal((await collectDue(env, NOW)).feeds, 2); // 네이버 하나(30) + eTL 하나(1), 둘째 네이버는 한도 밖
  assert.deepEqual(await tried(), ['2026-11-09T17:00:00+09:00', '2026-11-09T16:01:00+09:00', '2026-11-09T17:00:00+09:00']);
  await collectDue(env, NOW + 15 * MIN); // 다음 차례에는 밀린 네이버가 먼저
  assert.equal((await tried())[1], '2026-11-09T17:15:00+09:00');
});

test('여러 칸을 한 번에 저장하다 한 칸에서 뜻밖의 오류가 나도 다른 칸은 저장되고 그 칸만 실패로 알린다, D1 한도는 그대로 던진다(503 안내)', async () => {
  const { env, user } = await setup();
  const prepare = env.DB.prepare.bind(env.DB);
  let failWith = null;
  env.DB.prepare = (sql) => {
    const st = prepare(sql);
    if (!/^\s*INSERT INTO feeds/.test(sql)) return st;
    const bind = (...args) => {
      if (failWith && args[1] === 'google') throw new Error(failWith); // 구글 칸 저장만 실패
      return st.bind(...args);
    };
    return { ...st, bind };
  };
  const realError = console.error;
  console.error = () => {};
  try {
    failWith = '예시 뜻밖의 오류';
    const { res, data } = await saveBoth(env, user);
    assert.equal(res.status, 200);
    assert.deepEqual(data.results.map((r) => [r.kind, r.saved]), [['etl', true], ['google', false]]);
    assert.match(data.results[1].error, /저장하지 못했어요/);
    failWith = "D1_ERROR: Exceeded D1's free tier daily row write limit";
    await assert.rejects(saveBoth(env, user), /free tier/);
  } finally {
    console.error = realError;
    forgetLimit();
  }
});

test('받는 사이 칸을 지우거나 주소를 바꾸면 늦게 끝난 받기는 쓰지 않는다(지운 일정이 주인 없이 되살아나지 않게)', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const google = await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'google'").first();
  await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ google: null }) }), env, makeCtx(), user);
  const late = await syncFeed(env, google, { force: true, now: NOW }); // 지우기 전에 시작한 받기가 이제 끝남
  assert.equal(late.ok, false);
  assert.match(late.error, /그사이 연결이 바뀌어/);
  assert.equal(await count(env, 'events', "source = 'google'"), 0);

  const etl = await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'etl'").first();
  await env.DB.prepare("UPDATE feeds SET url = 'v1.example.other', last_hash = '예시-새-주소' WHERE id = ?").bind(etl.id).run(); // 그사이 다른 주소를 붙임
  assert.equal((await syncFeed(env, etl, { force: true, now: NOW })).ok, false);
  assert.equal((await env.DB.prepare('SELECT last_hash FROM feeds WHERE id = ?').bind(etl.id).first()).last_hash, '예시-새-주소'); // 옛 글로 덮지 않음
});

test('캘린더를 일부만 받았을 때(partial, 네이버 캘린더 하나가 실패)는 빠진 일정을 지우지 않는다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const feed = await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'google'").first();
  const party = () => count(env, 'events', "ext_id = 'party@example'");
  await syncFeed(env, feed, { force: true, now: NOW, text: googleCalendar({ withParty: false }), partial: true });
  assert.equal(await party(), 1);
  await syncFeed(env, feed, { force: true, now: NOW, text: googleCalendar({ withParty: false }) });
  assert.equal(await party(), 0); // 다 받았으면 지운다
});

test('네이버 칸: 요청 수 한도로 일부만 받으면 그렇다고 알리고(0개 글이 먼저), 너무 커서 멈춘 칸은 비밀번호 글 대신 크기 글을 보인다', async () => {
  const env = makeEnv();
  const user = await addTestUser(env);
  const url = await seal(env, JSON.stringify({ caldav: 'naver', id: 'exampleuser', password: 'EXAMPLEPW123' }));
  await env.DB.prepare("INSERT INTO feeds (user_id, kind, url) VALUES (?, 'naver', ?)").bind(user.id, url).run();
  const feed = await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'naver'").first();
  const diag = '캘린더 3개 · 일정 글 2개 · 1:q207/2/2 2:q207/0/0 3:한도'; // 예시: 셋째 캘린더에서 요청 수 한도(lib/caldav.js)
  assert.match((await syncFeed(env, feed, { force: true, now: NOW, text: googleCalendar(), diag, partial: true })).note, /일부만 불러왔어요/);
  assert.match((await syncFeed(env, feed, { force: true, now: NOW, text: calendar(), diag, partial: true })).note, /불러온 일정이 없어요/);

  const errorWhenStopped = async (lastError) => {
    await env.DB.prepare('UPDATE feeds SET dead_count = 2, last_error = ? WHERE id = ?').bind(lastError, feed.id).run();
    return (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds.find((f) => f.kind === 'naver').error;
  };
  assert.equal(await errorWhenStopped(NAVER_TOO_BIG), NAVER_TOO_BIG);
  assert.match(await errorWhenStopped('네이버 아이디나 애플리케이션 비밀번호가 맞지 않아요'), /비밀번호를 새로 만들어/);
});

test('쓰다가 D1 한도에 걸리면 주소 탓으로 적지 않고(오류 칸 · 멈춤 횟수 그대로) 정해 둔 안내만 돌려준다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const feed = await env.DB.prepare("SELECT * FROM feeds WHERE kind = 'google'").first();
  const batch = env.DB.batch;
  env.DB.batch = async () => {
    throw new Error("D1_ERROR: Exceeded D1's free tier daily row write limit");
  };
  try {
    const r = await syncFeed(env, feed, { force: true, now: NOW });
    assert.deepEqual([r.ok, r.error], [false, DB_PROBLEM_REPLY.limit.error]);
  } finally {
    env.DB.batch = batch;
    forgetLimit();
  }
  assert.deepEqual({ ...(await env.DB.prepare("SELECT last_error, dead_count FROM feeds WHERE kind = 'google'").first()) }, { last_error: null, dead_count: 0 });
  assert.equal(await count(env, 'log', "action = 'ics_fail'"), 0);
});

test('글을 해석하지 못하면(깨진 줄) 잠깐 오류처럼: Cron이 멈추지 않고 다음 차례에 다시 받는다', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  web.set(GOOGLE_URL, calendar(vevent(['UID:broken@example', 'SUMMARY예시 깨진 줄', 'DTSTART:20261120T010000Z', 'DTEND:20261120T020000Z'])));
  await collectDue(env, NOW + 20 * MIN);
  await collectDue(env, NOW + 40 * MIN);
  assert.equal((await env.DB.prepare("SELECT dead_count FROM feeds WHERE kind = 'google'").first()).dead_count, 0);
  clock = NOW + 41 * MIN;
  const g = (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds.find((f) => f.kind === 'google');
  assert.equal(g.stopped, false);
  assert.match(g.error, /캘린더 내용을 읽지 못했어요/);
  // 깨진 줄 원문(일정 내용)은 화면 · feeds.last_error · log 어디에도 남기지 않는다
  const lastError = (await env.DB.prepare("SELECT last_error FROM feeds WHERE kind = 'google'").first()).last_error;
  const logDetail = (await env.DB.prepare("SELECT detail FROM log WHERE action = 'ics_fail'").first()).detail;
  for (const text of [g.error, lastError, logDetail]) assert.ok(!text.includes('깨진 줄') && !text.includes('invalid line'), text);
});

test('받기: 본문을 받다가 시간이 다 되면 잠깐 오류(저장하고 다시), 5MB를 넘으면(머리로 알리거나 받는 중에) 저장하지 않고, 안 읽는 본문은 닫는다', async () => {
  const { env, user } = await setup();
  const put = async (body) => (await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user)).json()).results[0];
  let cancelled = 0;
  // 읽으면 바로 끝나고(멈추지 않게), 닫으면 센다
  const body = () =>
    new ReadableStream(
      {
        pull(c) {
          c.enqueue(new TextEncoder().encode(calendar()));
          c.close();
        },
        cancel() {
          cancelled++;
        },
      },
      { highWaterMark: 0 },
    );

  const slow = new ReadableStream({ start: (c) => c.error(new DOMException('예시 시간 초과', 'TimeoutError')) }); // 머리는 왔는데 본문이 15초 안에 다 안 옴
  let r = await withFetch(async () => new Response(slow, { status: 200 }), () => put({ etl: ETL_URL }));
  assert.equal(r.saved, true);
  assert.match(r.error, /초 안에 답하지 않았어요/);

  r = await withFetch(async () => new Response(body(), { status: 200, headers: { 'content-length': '6000000' } }), () => put({ google: GOOGLE_URL }));
  assert.match(r.error, /너무 커요/);
  assert.equal(r.saved, false); // 크기는 저절로 줄지 않으니 저장해 두고 다시 받지 않는다
  assert.equal(cancelled, 1);

  // content-length 없이 나눠 오는 큰 본문: 받은 바이트로 세어 5MB를 넘는 자리에서 끊는다(한글 2백만 자 = 6MB)
  let chunks = 0;
  const chunked = new ReadableStream(
    {
      pull(c) {
        if (chunks++ < 4) c.enqueue(new TextEncoder().encode('가'.repeat(500_000)));
        else c.close();
      },
      cancel() {
        cancelled++;
      },
    },
    { highWaterMark: 0 },
  );
  r = await withFetch(async () => new Response(chunked, { status: 200 }), () => put({ google: GOOGLE_URL }));
  assert.match(r.error, /너무 커요/);
  assert.deepEqual([r.saved, cancelled], [false, 2]);

  await assert.rejects(withFetch(async () => new Response(body(), { status: 503 }), () => fetchIcs(ETL_URL, 'etl')), /오류로 답했어요/);
  assert.equal(cancelled, 3);
});

test('받기: 저장해 둔 캘린더가 5MB를 넘게 커지면 Cron이 두 번 뒤 멈추고 크기 글을 보인다(15분마다 통째로 다시 받지 않게)', async () => {
  const { env, user } = await setup();
  await saveBoth(env, user);
  const big = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === GOOGLE_URL) return new Response('BEGIN:VCALENDAR', { status: 200, headers: { 'content-length': '6000000' } });
    return new Response(web.get(url), { status: 200 });
  };
  await withFetch(big, async () => {
    await collectDue(env, NOW + 20 * MIN);
    await collectDue(env, NOW + 40 * MIN);
  });
  clock = NOW + 41 * MIN;
  const g = (await (await handle(req('/api/feeds'), env, makeCtx(), user)).json()).feeds.find((f) => f.kind === 'google');
  assert.equal(g.stopped, true);
  assert.match(g.error, /너무 커요\(5MB 넘음\)\. 일정이 적은 캘린더의 주소를 넣어 주세요/);
  assert.deepEqual(await withFetch(big, () => collectDue(env, NOW + 60 * MIN)), { feeds: 1, changed: 0, same: 1, failed: 0 }); // 구글은 건너뛰고 eTL만
});

test('받기: 다른 주소로 넘기면 그 칸 모양일 때만 3번까지 따라간다(아이클라우드 p01 → p52), 다른 곳으로는 요청하지 않는다', async () => {
  const { env, user } = await setup();
  const put = async (body) => (await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify(body) }), env, makeCtx(), user)).json()).results[0];
  const from = 'https://p01-caldav.icloud.com/published/2/EXAMPLEapple';
  let moveTo = 'https://p52-caldav.icloud.com/published/2/EXAMPLEapple';
  const asked = [];
  const fake = async (url) => {
    asked.push(url);
    return url === from ? new Response(null, { status: 301, headers: { location: moveTo } }) : new Response(googleCalendar(), { status: 200 });
  };

  let r = await withFetch(fake, () => put({ apple: from }));
  assert.deepEqual([r.ok, r.saved], [true, true]);
  assert.deepEqual(asked, [from, moveTo]);

  for (const [to, tries] of [['https://evil.example/published/2/x.ics', 1], [from, 4]]) {
    moveTo = to;
    asked.length = 0;
    r = await withFetch(fake, () => put({ apple: from }));
    assert.equal(r.saved, false);
    assert.match(r.error, /다른 주소로 넘겨서/);
    assert.equal(asked.length, tries); // 다른 곳: 넘긴 곳에 요청 안 함. 제자리로 넘기기: 처음 1번 + 따라간 3번
    assert.ok(!asked.includes('https://evil.example/published/2/x.ics'));
  }
});

test('폰 캘린더(11-28 감사): 구글 연동이 받는 구글 캘린더의 폰 사본은 캘린더째 빼고, 두 캘린더에 같은 일정(공휴일 둘)은 하나만', async () => {
  const { env, user } = await setup();
  const at = (iso) => Date.parse(iso);
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  env.DB.sqlite.prepare("INSERT INTO gcal (user_id, refresh, hook) VALUES (?, 'x', 'https://example.invalid')").run(user.id);
  const google = env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id, gcal_id) VALUES (?, ?, ?, 'google', ?, ?)");
  for (let d = 10; d <= 14; d++) google.run(user.id, `예시 구글 ${d}`, `2026-11-${d}T09:00:00+09:00`, `g${d}`, `g${d}`);
  const mirror = [10, 11, 12, 13].map((d) => ({ id: `m${d}`, cal: '3', title: `예시 구글 ${d}`, start: at(`2026-11-${d}T00:00:00Z`) }));
  // 구글에서 옮겨 이름 · 시작이 달라진 옛 사본도 같은 캘린더라 같이 빠진다
  mirror.push({ id: 'm-old', cal: '3', title: '예시 구글 옮기기 전', start: at('2026-11-15T00:00:00Z') });
  const mine = [
    { id: 'h1', cal: '7', title: '예시 공휴일', start: at('2026-12-25T00:00:00Z'), allDay: true },
    { id: 'h2', cal: '8', title: '예시 공휴일', start: at('2026-12-25T00:00:00Z'), allDay: true },
    { id: 'x1', cal: '9', title: '예시 폰에만', start: at('2026-11-20T03:00:00Z') },
  ];
  assert.equal((await send([...mirror, ...mine])).count, 2);
  const titles = env.DB.sqlite.prepare("SELECT title FROM events WHERE source = 'device' ORDER BY start").all().map((r) => r.title);
  assert.deepEqual(titles, ['예시 폰에만', '예시 공휴일']);
});

test('폰 캘린더(11-28 다 적용해): 구글을 주소(iCal)로 붙였어도 이틀 안에 탈 없이 받았으면 그 사본 캘린더를 빼고, 주소가 고장이면 받는다', async () => {
  const { env, user } = await setup();
  const at = (iso) => Date.parse(iso);
  const send = async (events) => (await handle(req('/api/feeds/device', { method: 'POST', body: JSON.stringify({ events }) }), env, makeCtx(), user)).json();
  const google = env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, ?, ?, 'google', ?)");
  for (let d = 10; d <= 14; d++) google.run(user.id, `예시 구글 ${d}`, `2026-11-${d}T09:00:00+09:00`, `g${d}`);
  const feed = env.DB.sqlite.prepare("INSERT INTO feeds (user_id, kind, url, last_ok_at, last_error) VALUES (?, 'google', 'x', ?, ?)");
  const okAt = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';
  feed.run(user.id, okAt, null);
  const mirror = [10, 11, 12, 13].map((d) => ({ id: `m${d}`, cal: '3', title: `예시 구글 ${d}`, start: at(`2026-11-${d}T00:00:00Z`) }));
  const mine = { id: 'x1', cal: '9', title: '예시 폰에만', start: at('2026-11-20T03:00:00Z') };
  assert.equal((await send([...mirror, mine])).count, 1);
  env.DB.sqlite.prepare("UPDATE feeds SET last_error = '주소가 바뀌었어요' WHERE user_id = ?").run(user.id);
  // 고장 난 주소: 캘린더째 빼지 않는다(겹치는 줄 하나하나는 그대로 겹침 정리가 맡는다)
  assert.ok((await send([...mirror, mine, { id: 'm-new', cal: '3', title: '예시 구글에 아직 없음', start: at('2026-11-21T03:00:00Z') }])).count >= 2);
  const titles = env.DB.sqlite.prepare("SELECT title FROM events WHERE source = 'device' ORDER BY start").all().map((r) => r.title);
  assert.ok(titles.includes('예시 구글에 아직 없음'));
});
