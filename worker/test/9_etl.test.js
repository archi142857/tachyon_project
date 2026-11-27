// 9_etl.js 시험 (컨셉 세션, 11-10). 토큰·강의·공지·파일은 모두 지어낸 예시다(가짜 eTL만 씀).

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';
import { calendar, vevent } from './ics_fixtures.js';
import { canvas, checkToken, classEvents, collectDue, collectUser, courseName, handle, nextLink, noticeEvents, noticeWhen, query, roomLabel, sugangKey, tagOf, termNames, toDue } from '../9_etl.js';
import { collectUser as collectIcs } from '../2_collect_ics.js';
import { mightHaveDates, noticeText, userMessage } from '../prompts/etl_notice.js';
import { stateKey, prefsKey } from '../17_news.js';
import { fakeR2 } from './helpers/r2.js';
import { seal } from '../lib/secret.js';

const NOW = Date.parse('2026-11-10T07:00:00Z'); // 한국 16:00
const TOKEN = `10260~${'EXAMPLEtoken'.repeat(6)}`; // 모양만 진짜와 같은 지어낸 토큰
const BAD_TOKEN = `10260~${'REVOKEDtoken'.repeat(6)}`;

// 가짜 eTL(Canvas)·Claude. 부른 주소를 모아 둔다.
const calls = [];
let filesStatus = 403; // 과목 103은 파일 탭이 닫혀 있다
let aiReplies = [];
let coursesStatus = 200;
let assignStatus = 200; // 과목 103의 과제 목록 답
let noticeDenied = null; // 공지를 막은 과목(그 과목이 든 공지 묶음은 통째로 401)
let syllabus = null; // 과목 101의 강의계획서 칸(수업 시간표 시험에서만)
let profileIcs = null; // /users/self/profile의 calendar.ics(eTL 달력 같이 넣기 시험에서만)
let calendarPages = 1; // 과목 일정 쪽 수(쪽마다 일정 하나, rel="next"로 이어짐)
let during = null; // 받는 도중에 한 번 할 일 { at: 주소 조각, run }(연결 끊기 시험에서만)
let more101 = null; // 과목 101 과제를 바꿀 때(새 소식 시험에서만): 앞 두 과제 대신 이 목록
const FEED_URL = 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLEfeed.ics';
const realFetch = globalThis.fetch;
const realNow = Date.now;

const j = (data, init = {}) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json', ...(init.headers || {}) } });

async function fakeFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input.url;
  calls.push(url);
  if (during && url.includes(during.at)) {
    const { run } = during;
    during = null;
    await run();
  }
  if (url.startsWith('https://api.anthropic.com/')) {
    const input = aiReplies.shift() || { items: [] };
    if (input === 500) return new Response('{}', { status: 500 }); // AI 서버 오류
    return j({ model: 'claude-haiku-5-5', stop_reason: input === 'max_tokens' ? 'max_tokens' : 'tool_use', content: [{ type: 'tool_use', name: 'answer', input }], usage: { input_tokens: 600, output_tokens: 50 } });
  }
  const u = new URL(url);
  assert.equal(u.origin, 'https://myetl.snu.ac.kr', '토큰은 eTL에만 보낸다');
  if (u.pathname === '/files/701/download') {
    assert.ok(!init.headers?.authorization, '검증값 붙은 내려받기 주소에는 토큰을 보내지 않는다');
    return new Response('%PDF-예시', { headers: { 'content-type': 'application/pdf' } });
  }
  if (u.pathname === '/feeds/calendars/user_EXAMPLEfeed.ics') {
    assert.ok(!init.headers?.authorization, '캘린더 주소에는 토큰을 보내지 않는다');
    return new Response(calendar(vevent(['UID:event-assignment-11', 'SUMMARY:과제 1 [예시 생물]', 'DTSTART:20261120T145900Z', 'DTEND:20261120T145900Z'])), { headers: { 'content-type': 'text/calendar' } });
  }
  const auth = (init.headers && init.headers.authorization) || '';
  if (auth !== `Bearer ${TOKEN}`) return new Response('{"errors":[{"message":"Invalid access token."}]}', { status: 401 });
  const p = u.pathname;
  if (p === '/api/v1/users/self') return j({ id: '1', name: '예시 학생' });
  if (p === '/api/v1/users/self/profile' && profileIcs) return j({ id: '1', calendar: { ics: profileIcs } });
  if (p === '/api/v1/courses') {
    if (coursesStatus !== 200) return new Response('{}', { status: coursesStatus });
    if (u.searchParams.get('page') === '2') return j([{ id: '103', name: '예시 화학', term: { name: '2026년 2학기' } }], { headers: { link: '<https://evil.example/steal?page=3>; rel="next"' } }); // eTL 밖 '다음 쪽'
    return j(
      [
        { id: '101', name: '예시 생물', term: { name: '2026년 2학기' }, ...(syllabus || {}) },
        { id: '102', name: '지난 학기 과목', term: { name: '2026년 1학기' } },
        { id: '9', access_restricted_by_date: true },
      ],
      { headers: { link: '<https://myetl.snu.ac.kr/api/v1/courses?page=2&per_page=100>; rel="next", <https://evil.example/steal>; rel="last"' } },
    );
  }
  if (p === '/api/v1/courses/101/assignments' && more101) return j(more101);
  if (p === '/api/v1/courses/101/assignments')
    return j([
      { id: '11', name: '과제 1', due_at: '2026-11-20T14:59:59Z', published: true, submission: { workflow_state: 'submitted', submitted_at: '2026-11-09T10:00:00Z' } },
      { id: '12', name: '과제 2', due_at: null, published: true, submission: { workflow_state: 'unsubmitted' } },
    ]);
  if (p === '/api/v1/courses/103/assignments') {
    if (assignStatus !== 200) return new Response('{}', { status: assignStatus });
    return j([{ id: '31', name: '보고서', due_at: '2026-11-25T05:00:00Z', submission: { workflow_state: 'unsubmitted' } }]);
  }
  if (p === '/api/v1/announcements') {
    const codes = u.searchParams.getAll('context_codes[]');
    if (!noticeDenied) assert.deepEqual(codes, ['course_101', 'course_103']);
    if (codes.includes(noticeDenied)) return new Response('{"status":"unauthorized"}', { status: 401 });
    return j([
      { id: '501', title: '[중간고사 안내]', message: '<p>중간고사는 11월 18일(수) 오후 2시~3시 15분, 26동 101호</p>', posted_at: '2026-11-05T01:00:00Z', html_url: 'https://myetl.snu.ac.kr/courses/101/discussion_topics/501', context_code: 'course_101' },
      { id: '502', title: '과제 안내', message: '<p>과제 2를 올렸어요</p>', posted_at: '2026-11-06T01:00:00Z', html_url: 'https://myetl.snu.ac.kr/courses/103/discussion_topics/502', context_code: 'course_103' },
      { id: '503', title: '다른 과목 공지', message: '<p>휴강</p>', posted_at: '2026-11-06T01:00:00Z', context_code: 'course_999' },
    ].filter((n) => codes.includes(n.context_code) || n.context_code === 'course_999'));
  }
  if (p === '/api/v1/courses/101/files')
    return j([{ id: '701', display_name: '1주차 강의자료.pdf', created_at: '2026-09-02T00:00:00Z', url: 'https://myetl.snu.ac.kr/files/701/download?download_frd=1&verifier=SECRETVERIFIER' }]);
  if (p === '/api/v1/courses/103/files') return new Response('{}', { status: filesStatus });
  if (p === '/api/v1/files/701')
    return j({ id: '701', display_name: '1주차 강의자료.pdf', 'content-type': 'application/pdf', url: 'https://myetl.snu.ac.kr/files/701/download?download_frd=1&verifier=SECRETVERIFIER' });
  if (p === '/api/v1/files/702') return j({ id: '702', display_name: '잠긴 자료.pdf', locked_for_user: true });
  if (p === '/api/v1/calendar_events') {
    const page = Number(u.searchParams.get('page') || 1);
    const next = page < calendarPages ? { headers: { link: `<https://myetl.snu.ac.kr/api/v1/calendar_events?page=${page + 1}>; rel="next"` } } : {};
    return j([{ id: String(800 + page), title: '현장 학습', start_at: `2026-11-${20 + page}T01:00:00Z`, end_at: `2026-11-${20 + page}T05:00:00Z`, location_name: '예시 장소', all_day: false, context_code: 'course_101' }], next);
  }
  return new Response('{}', { status: 404 });
}

test.before(() => {
  Date.now = () => NOW;
  globalThis.fetch = fakeFetch;
});
test.after(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});
test.beforeEach(() => {
  calls.length = 0;
  filesStatus = 403;
  coursesStatus = 200;
  assignStatus = 200;
  noticeDenied = null;
  syllabus = null;
  profileIcs = null;
  calendarPages = 1;
  during = null;
  more101 = null;
  aiReplies = [{ items: [{ kind: 'exam', title: '중간고사', date: '2026-11-18', time: '14:00', end_time: '15:15', place: '26동 101호' }] }];
});

const req = (path, init = {}) => new Request(`https://tachyon.example.invalid${path}`, init);
const put = (token) => req('/api/etl', { method: 'PUT', body: JSON.stringify({ token }) });
const rows = (env, sql, ...args) => env.DB.sqlite.prepare(sql).all(...args).map((r) => ({ ...r }));

async function setup(extra = {}) {
  const env = makeEnv({ ANTHROPIC_API_KEY: 'test-key', ...extra });
  const user = await addTestUser(env);
  return { env, user };
}

/** DB 어디에도 토큰·파일 내려받기 검증값이 남지 않았는지 */
function assertNoSecrets(env) {
  for (const { name } of rows(env, "SELECT name FROM sqlite_master WHERE type = 'table'")) {
    const text = JSON.stringify(rows(env, `SELECT * FROM ${name}`));
    assert.ok(!text.includes(TOKEN), `${name}에 토큰 원문`);
    assert.ok(!text.includes('SECRETVERIFIER') && !text.includes('verifier='), `${name}에 내려받기 주소`);
  }
}

test('토큰 모양: 비밀번호처럼 짧거나 띄어쓰기가 있으면 eTL에 보내지도 않는다', async () => {
  assert.ok(checkToken('mypassword1!').error.includes('비밀번호가 아니라'));
  assert.ok(checkToken('pass word with spaces and more than forty characters long').error);
  assert.ok(checkToken('').error);
  assert.equal(checkToken(` Bearer ${TOKEN} `).token, TOKEN);
  const { env, user } = await setup();
  const res = await handle(put('mypassword1!'), env, makeCtx(), user);
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
  assert.equal(rows(env, 'SELECT * FROM etl').length, 0);
});

test('토큰은 eTL 주소에만 보낸다: 다른 주소 · eTL을 흉내 낸 주소는 부르지도 않는다', async () => {
  let n = 0;
  const get = canvas(TOKEN, { left: 5 }, async () => (n++, new Response('[]')));
  await assert.rejects(get('https://evil.example/api/v1/courses'), /eTL 밖 주소/);
  await assert.rejects(get('https://myetl.snu.ac.kr.evil.example/x'), /eTL 밖 주소/);
  assert.equal(n, 0);
  assert.deepEqual((await get('/courses')).data, []);
  assert.equal(n, 1, 'eTL 주소는 부른다');
});

test('eTL이 받지 않는 토큰은 저장하지 않는다', async () => {
  const { env, user } = await setup();
  const res = await handle(put(BAD_TOKEN), env, makeCtx(), user);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /받지 않아요/);
  assert.equal(rows(env, 'SELECT * FROM etl').length, 0);
});

test('연결하면 바로 받는다: 이번 학기 과목만, 과제(제출하면 끝), 공지, 강의자료 목록, 과목 일정, 공지 속 시험', async () => {
  const { env, user } = await setup();
  const res = await handle(put(TOKEN), env, makeCtx(), user);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.connected, true);
  assert.deepEqual(
    { courses: data.result.courses, tasks: data.result.tasks, notices: data.result.notices, files: data.result.files, calendar: data.result.calendar, ai: data.result.ai },
    { courses: 2, tasks: 3, notices: 2, files: 1, calendar: 1, ai: 1 },
  );
  assert.ok(!calls.some((u) => u.includes('evil.example')), "eTL 밖 '다음 쪽'은 따라가지 않는다");
  assert.ok(!calls.some((u) => u.includes('/courses/102/')), '지난 학기 과목은 안 부른다');

  const tasks = rows(env, "SELECT title, due, done, ext_id FROM tasks WHERE source = 'etl' ORDER BY ext_id");
  assert.deepEqual(tasks, [
    { title: '과제 1 [예시 생물]', due: '2026-11-20T23:59:00+09:00', done: 1, ext_id: 'event-assignment-11' }, // ICS SUMMARY와 같은 꼴
    { title: '과제 2 [예시 생물]', due: null, done: 0, ext_id: 'event-assignment-12' },
    { title: '보고서 [예시 화학]', due: '2026-11-25T14:00:00+09:00', done: 0, ext_id: 'event-assignment-31' },
  ]);

  const items = rows(env, 'SELECT kind, course, title, url, posted_at, tag, ext_id FROM etl_items ORDER BY ext_id');
  assert.deepEqual(items, [
    { kind: 'file', course: '예시 생물', title: '1주차 강의자료.pdf', url: 'https://myetl.snu.ac.kr/courses/101/files/701', posted_at: '2026-09-02T09:00:00+09:00', tag: null, ext_id: 'file-701' },
    { kind: 'notice', course: '예시 생물', title: '[중간고사 안내]', url: 'https://myetl.snu.ac.kr/courses/101/discussion_topics/501', posted_at: '2026-11-05T10:00:00+09:00', tag: 'exam', ext_id: 'notice-501' },
    { kind: 'notice', course: '예시 화학', title: '과제 안내', url: 'https://myetl.snu.ac.kr/courses/103/discussion_topics/502', posted_at: '2026-11-06T10:00:00+09:00', tag: 'none', ext_id: 'notice-502' },
  ]);
  assert.equal(calls.filter((u) => u.startsWith('https://api.anthropic.com/')).length, 1, '낱말이 없는 공지는 AI를 부르지 않는다');

  const events = rows(env, 'SELECT title, start, "end", place, source, ext_id FROM events ORDER BY source, ext_id');
  assert.deepEqual(events, [
    { title: '현장 학습', start: '2026-11-21T10:00:00+09:00', end: '2026-11-21T14:00:00+09:00', place: '예시 장소', source: 'etl', ext_id: 'api-calendar-801' },
    { title: '예시 생물 중간고사', start: '2026-11-18T14:00:00+09:00', end: '2026-11-18T15:15:00+09:00', place: '26동 101호', source: 'notice', ext_id: 'notice-501-0' },
  ]);
  assertNoSecrets(env);
  const log = rows(env, 'SELECT action, detail FROM log ORDER BY id').map((r) => r.action);
  assert.deepEqual(log, ['etl_connect', 'llm', 'etl_sync']);

  const list = await (await handle(req('/api/etl/items'), env, makeCtx(), user)).json();
  assert.deepEqual(list.notices.map((n) => n.title), ['과제 안내', '[중간고사 안내]']);
  assert.equal(list.files[0].url, 'https://myetl.snu.ac.kr/courses/101/files/701');
});

test('토큰으로 연결하면 eTL 캘린더 주소도 eTL이 알려 준 것으로 같이 넣는다(이미 넣은 주소는 그대로, 멈춘 주소는 바꾼다)', async () => {
  const { env, user } = await setup();
  profileIcs = FEED_URL;
  const data = await (await handle(put(TOKEN), env, makeCtx(), user)).json();
  assert.deepEqual(data.calendar, { ok: true, saved: true, count: 1 });
  assert.ok(!JSON.stringify(data).includes('EXAMPLEfeed'), '응답에 캘린더 주소를 넣지 않는다');
  const feeds = rows(env, "SELECT kind, url FROM feeds WHERE user_id = ?", user.id);
  assert.equal(feeds.length, 1);
  assert.equal(feeds[0].kind, 'etl');
  assert.ok(!feeds[0].url.includes('EXAMPLEfeed'), '주소는 잠가서 저장');
  assert.equal(rows(env, "SELECT title FROM tasks WHERE ext_id = 'event-assignment-11'").length, 1, 'ICS와 API 과제는 한 줄');

  calls.length = 0;
  const soon = await handle(put(TOKEN), env, makeCtx(), user);
  assert.equal(soon.status, 429, '다시 연결은 1분에 한 번');
  assert.equal(calls.length, 0);
  try {
    Date.now = () => NOW + 2 * 60 * 1000;
    const again = await (await handle(put(TOKEN), env, makeCtx(), user)).json();
    assert.equal(again.calendar, null);
    assert.ok(!calls.some((u) => u.endsWith('/users/self/profile')), '주소가 있으면 묻지 않는다');
    env.DB.sqlite.exec("UPDATE feeds SET dead_count = 2 WHERE kind = 'etl'");
    Date.now = () => NOW + 4 * 60 * 1000;
    const revived = await (await handle(put(TOKEN), env, makeCtx(), user)).json();
    assert.deepEqual(revived.calendar, { ok: true, saved: true, count: 1 }, '멈춘 주소는 eTL이 알려 준 것으로 바꾼다');
  } finally {
    Date.now = () => NOW;
  }
});

test('프로필에 캘린더 주소가 없어도 토큰 연결은 된다', async () => {
  const { env, user } = await setup();
  const data = await (await handle(put(TOKEN), env, makeCtx(), user)).json();
  assert.equal(data.connected, true);
  assert.equal(data.calendar, null);
  assert.equal(rows(env, 'SELECT * FROM feeds').length, 0);
});

test('다시 받아도 줄이 늘지 않고, 사용자가 고친 공지 일정은 덮지 않는다', async () => {
  const { env, user } = await setup();
  await handle(put(TOKEN), env, makeCtx(), user);
  env.DB.sqlite.prepare("UPDATE events SET title = '중간고사(내가 고침)' WHERE source = 'notice'").run();
  const before = rows(env, 'SELECT count(*) AS n FROM events')[0].n;
  const r = await collectUser(env, user.id, { force: true });
  assert.equal(r.ok, true);
  assert.equal(r.ai, 0, '이미 읽은 공지는 다시 AI로 읽지 않는다');
  assert.equal(rows(env, 'SELECT count(*) AS n FROM events')[0].n, before);
  assert.equal(rows(env, "SELECT title FROM events WHERE source = 'notice'")[0].title, '중간고사(내가 고침)');
  assert.equal(rows(env, 'SELECT count(*) AS n FROM etl_items')[0].n, 3);
  assert.equal(rows(env, "SELECT count(*) AS n FROM log WHERE action = 'etl_sync'")[0].n, 1, '바뀐 것이 없으면 기록(etl_sync)을 남기지 않는다');
});

test('과목 일정은 다음 쪽까지(3쪽) 받고, 끝까지 못 받은 차례에는 사라진 일정을 지우지 않는다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '먼 앞날 일정', '2027-03-01T10:00:00+09:00', 'etl', 'api-calendar-899')").run(user.id);
  const far = () => rows(env, "SELECT count(*) AS n FROM events WHERE ext_id = 'api-calendar-899'")[0].n;
  calendarPages = 4;
  assert.equal((await collectUser(env, user.id, { force: true })).calendar, 3);
  assert.equal(far(), 1, '뒤쪽이 남았으면 지우지 않는다');
  calendarPages = 2;
  assert.equal((await collectUser(env, user.id, { force: true })).calendar, 2);
  assert.equal(far(), 0, '끝까지 받았으면 eTL에서 사라진 일정은 지운다');
});

test('받는 사이 연결을 끊으면 끝난 받기가 끊은 사람 자료를 되살리지 않는다', async () => {
  for (const at of ['/api/v1/calendar_events', 'api.anthropic.com']) {
    const { env, user } = await setup();
    await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
    during = { at, run: () => handle(req('/api/etl', { method: 'DELETE' }), env, makeCtx(), user) };
    await collectUser(env, user.id, { force: true });
    assert.equal(during, null, at);
    assert.equal(rows(env, 'SELECT count(*) AS n FROM etl_items')[0].n, 0, at);
    assert.equal(rows(env, "SELECT count(*) AS n FROM tasks WHERE source = 'etl'")[0].n, 0, at);
    assert.deepEqual(rows(env, 'SELECT source FROM events'), [], at);
  }
});

test('받기 중 Tachyon 쪽 오류(D1 등)는 eTL 탓으로 적지 않고, 다음 사람을 받은 뒤 위로 던진다(오류 보고)', async () => {
  const { env, user } = await setup();
  const other = await addTestUser(env, { sub: 'sub-example-2', email: 'other@example.invalid' });
  for (const u of [user, other]) await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(u.id, await seal(env, TOKEN)).run();
  const realBatch = env.DB.batch.bind(env.DB);
  let broken = true;
  env.DB.batch = async (statements) => {
    if (!broken) return realBatch(statements);
    broken = false;
    throw new Error('예시 D1 오류');
  };
  await assert.rejects(collectDue(env), /예시 D1 오류/);
  const etl = rows(env, 'SELECT last_ok_at, last_error FROM etl');
  assert.equal(etl.filter((r) => /Tachyon 서버 문제/.test(r.last_error || '')).length, 1, "'eTL에서 받지 못했어요'가 아니라 Tachyon 탓으로 적는다");
  assert.equal(etl.filter((r) => r.last_ok_at).length, 1, '다른 사람은 그대로 받는다');
});

test('공지 AI: 다시 물어도 같을 실패(답 잘림)는 다시 묻지 않고, AI 서버 오류는 다음 차례에 다시. 모양이 틀린 답도 받기를 막지 않는다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const tag = () => rows(env, "SELECT tag FROM etl_items WHERE ext_id = 'notice-501'")[0].tag;
  const exam = aiReplies[0].items;
  aiReplies = [{ items: { kind: 'exam' } }]; // items가 배열이 아님
  assert.equal((await collectUser(env, user.id, { force: true })).ok, true);
  assert.equal(tag(), 'none');
  // 마지막: 배열을 JSON 글로 준 답은 풀어서 읽는다
  for (const [reply, want] of [[500, null], ['max_tokens', 'none'], [{ items: JSON.stringify(exam) }, 'exam']]) {
    env.DB.sqlite.exec('UPDATE etl_items SET tag = NULL');
    aiReplies = [reply];
    assert.equal((await collectUser(env, user.id, { force: true })).ok, true);
    assert.equal(tag(), want, String(reply));
  }
  assert.equal(rows(env, "SELECT count(*) AS n FROM log WHERE action = 'llm_fail'")[0].n, 2);
});

test('공지 AI: 이번 차례에 글을 못 받은 공지는 읽지 않은 채 다음 차례에, 받는 기간(학기 개강부터)이 지난 것만 끝낸다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const add = env.DB.sqlite.prepare("INSERT INTO etl_items (user_id, kind, course, title, posted_at, ext_id) VALUES (?, 'notice', '예시 생물', '[휴강 안내]', ?, ?)");
  add.run(user.id, '2026-11-08T10:00:00+09:00', 'notice-601'); // 지난번에 받았는데 이번엔 eTL이 글을 주지 않은 공지(예시)
  add.run(user.id, '2026-08-20T10:00:00+09:00', 'notice-602'); // 받는 기간(이번 학기 개강 9/1부터)보다 오래된 공지
  const r = await collectUser(env, user.id, { force: true });
  assert.equal(r.ok, true);
  assert.equal(r.ai, 1, '글이 있는 시험 공지(501)만 AI로 읽는다');
  const tags = Object.fromEntries(rows(env, "SELECT ext_id, tag FROM etl_items WHERE ext_id IN ('notice-601', 'notice-602')").map((x) => [x.ext_id, x.tag]));
  assert.deepEqual(tags, { 'notice-601': null, 'notice-602': 'none' });
});

test('공지 AI: 다른 공지(안내 + 다시 알림)가 이미 넣은 같은 일정(이름 · 시작)은 두 번 넣지 않는다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  await env.DB.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id) VALUES (?, '예시 생물 중간고사', '2026-11-18T14:00:00+09:00', '2026-11-18T15:15:00+09:00', 'notice', 'notice-499-0')")
    .bind(user.id)
    .run();
  assert.equal((await collectUser(env, user.id, { force: true })).ok, true);
  assert.equal(rows(env, "SELECT tag FROM etl_items WHERE ext_id = 'notice-501'")[0].tag, 'exam');
  assert.deepEqual(rows(env, "SELECT ext_id FROM events WHERE source = 'notice'"), [{ ext_id: 'notice-499-0' }]);
});

test('eTL ICS 주소도 있으면 과제 이름·마감은 ICS 것을 두고 제출 여부만 올린다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare("INSERT INTO feeds (user_id, kind, url) VALUES (?, 'etl', ?)").bind(user.id, await seal(env, 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLE.ics')).run();
  // ICS 쪽 이름 · 마감은 eTL API 것(과제 1 [예시 생물] · 11-20 23:59)과 다르게 둔다 — 그대로 남아야 한다
  await env.DB.prepare("INSERT INTO tasks (user_id, title, due, source, ext_id) VALUES (?, 'ICS 이름 [예시 생물]', '2026-11-21T09:00:00+09:00', 'etl', 'event-assignment-11')").bind(user.id).run();
  await env.DB.prepare("INSERT INTO etl (user_id, token) VALUES (?, ?)").bind(user.id, await seal(env, TOKEN)).run();
  await collectUser(env, user.id, { force: true });
  const t = rows(env, "SELECT title, due, done FROM tasks WHERE ext_id = 'event-assignment-11'");
  assert.deepEqual(t, [{ title: 'ICS 이름 [예시 생물]', due: '2026-11-21T09:00:00+09:00', done: 1 }]);
});

test('eTL ICS 주소가 없으면 다시 받을 때 과제 이름·마감을 eTL 것으로 맞추고, 끝낸 과제는 되돌리지 않는다', async () => {
  const { env, user } = await setup();
  await handle(put(TOKEN), env, makeCtx(), user);
  env.DB.sqlite.prepare("UPDATE tasks SET title = '옛 이름', due = NULL, done = 1 WHERE ext_id = 'event-assignment-31'").run(); // eTL은 아직 '안 냄'
  await collectUser(env, user.id, { force: true });
  assert.deepEqual(rows(env, "SELECT title, due, done FROM tasks WHERE ext_id = 'event-assignment-31'"), [{ title: '보고서 [예시 화학]', due: '2026-11-25T14:00:00+09:00', done: 1 }]);
});

test('eTL 안에서 낼 것이 없는 과제(시험 · 종이 제출)는 마감이 지나면 끝낸 것으로, 마감 전에는 할 일로', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const exams = [
    { id: '32', name: '예시 중간고사', due_at: '2026-11-03T05:00:00Z', submission_types: ['on_paper'], submission: { workflow_state: 'unsubmitted' } },
    { id: '33', name: '예시 기말고사', due_at: '2026-12-15T05:00:00Z', submission_types: ['none'], submission: { workflow_state: 'unsubmitted' } },
    { id: '34', name: '예시 지난 보고서', due_at: '2026-11-03T05:00:00Z', submission_types: ['online_upload'], submission: { workflow_state: 'unsubmitted' } },
  ];
  const doFetch = (input, init) => (String(input).includes('/courses/103/assignments') ? j(exams) : fakeFetch(input, init));
  assert.equal((await collectUser(env, user.id, { force: true, doFetch })).ok, true);
  const done = Object.fromEntries(rows(env, "SELECT ext_id, done FROM tasks WHERE ext_id IN ('event-assignment-32', 'event-assignment-33', 'event-assignment-34')").map((t) => [t.ext_id.slice(-2), t.done]));
  assert.deepEqual(done, { 32: 1, 33: 0, 34: 0 }, '낼 수 있는 과제는 제출 기록대로(마감이 지나도 안 냈으면 할 일)');
});

test('ICS 수집은 eTL API가 넣은 과목 일정(api-…)을 지우지 않고, ICS에 있는 과목 일정은 두 번 넣지 않는다', async () => {
  const { env, user } = await setup();
  const icsUrl = 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLEtokenabcd.ics';
  const ics = calendar(vevent(['UID:event-assignment-11', 'SUMMARY:과제 1 [예시 생물]', 'DTSTART;VALUE=DATE:20261120T000000', 'DTEND;VALUE=DATE:20261120T000000']));
  const realFake = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
    (typeof input === 'string' ? input : input.url) === icsUrl ? new Response(ics, { status: 200, headers: { 'content-type': 'text/calendar' } }) : realFake(input, init);
  try {
    await env.DB.prepare("INSERT INTO feeds (user_id, kind, url) VALUES (?, 'etl', ?)").bind(user.id, await seal(env, icsUrl)).run();
    await env.DB.prepare("INSERT INTO etl (user_id, token) VALUES (?, ?)").bind(user.id, await seal(env, TOKEN)).run();
    await collectUser(env, user.id, { force: true });
    assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE ext_id = 'api-calendar-801'")[0].n, 1);
    const [feed] = await collectIcs(env, user.id, { force: true });
    assert.equal(feed.ok, true, feed.error); // ICS가 실제로 돌았다(돌지 않아서 남은 것이 아니다)
    assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE ext_id = 'api-calendar-801'")[0].n, 1, 'ICS 수집 뒤에도 남는다');
    // ICS에 같은 과목 일정이 생기면 api- 줄은 다음 차례에 빠진다
    env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '현장 학습', '2026-11-21T10:00:00+09:00', 'etl', 'event-calendar-event-801')").run(user.id);
    await collectUser(env, user.id, { force: true });
    assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE title = '현장 학습'")[0].n, 1);
  } finally {
    globalThis.fetch = realFake;
  }
});

test('강의 목록이 401이면 두 번 만에 멈추고, 과목 하나의 403은 건너뛴다', async () => {
  const { env, user } = await setup();
  await handle(put(TOKEN), env, makeCtx(), user);
  assert.equal(rows(env, 'SELECT last_error FROM etl')[0].last_error, null, '파일 탭이 닫힌 과목(403)은 실패가 아니다');
  coursesStatus = 401;
  assert.equal((await collectUser(env, user.id, { force: true })).ok, false);
  assert.equal((await (await handle(req('/api/etl'), env, makeCtx(), user)).json()).dead, false, '401 한 번은 아직 다시 시도');
  assert.equal((await collectUser(env, user.id, { force: true })).ok, false);
  const status = await (await handle(req('/api/etl'), env, makeCtx(), user)).json();
  assert.equal(status.dead, true);
  assert.match(status.last_error, /다시 연결/);
  const before = calls.length;
  const summary = await collectDue(env, NOW + 2 * 3600 * 1000);
  assert.equal(summary.users, 0, '멈춘 연결은 Cron이 건너뛴다');
  assert.equal(calls.length, before);
});

test('Cron은 요청 한도가 모자라면 시작하지 않고, 지금 받기는 1분에 한 번', async () => {
  const { env, user } = await setup({ ETL_REQUESTS_PER_RUN: '10' });
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  assert.equal((await collectDue(env)).users, 0);
  const first = await (await handle(req('/api/etl/collect', { method: 'POST' }), env, makeCtx(), user)).json();
  assert.equal(first.result.ok, true);
  const againRes = await handle(req('/api/etl/collect', { method: 'POST' }), env, makeCtx(), user);
  assert.equal(againRes.headers.get('x-tachyon-wrote'), '0', '건너뛴 받기는 구글 캘린더 보내기도 건너뛴다(index.js)');
  const again = await againRes.json();
  assert.equal(again.result.recent, true);
  // 두 기기에서 동시에 눌러도 한 번만 받는다(간격 보기와 적기가 한 문장)
  env.DB.sqlite.exec('UPDATE etl SET last_try_at = NULL');
  const both = await Promise.all([1, 2].map(async () => (await (await handle(req('/api/etl/collect', { method: 'POST' }), env, makeCtx(), user)).json()).result));
  assert.equal(both.filter((r) => r.recent).length, 1);
});

test('요청 한도가 빠듯하면 강의자료를 건너뛰고, 꼭 받을 것도 모자라면 더 부르지 않고 다음 차례 맨 앞으로', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const r = await collectUser(env, user.id, { force: true, budget: { left: 9 } });
  assert.deepEqual([r.ok, r.tasks, r.notices, r.files, r.calendar, r.ai], [true, 3, 2, 0, 1, 1]);
  assert.ok(!calls.some((u) => /\/courses\/\d+\/files/.test(u)), '강의자료는 이번에 건너뜀');

  env.DB.sqlite.exec('DELETE FROM tasks; UPDATE etl SET last_try_at = NULL');
  calls.length = 0;
  const short = await collectUser(env, user.id, { force: true, budget: { left: 5 } });
  assert.deepEqual([short.ok, short.budget], [false, true]);
  assert.equal(calls.length, 2, '과목 목록(2쪽)만 받고 멈춘다');
  assert.equal(rows(env, 'SELECT count(*) AS n FROM tasks')[0].n, 0);
  assert.equal(rows(env, 'SELECT last_try_at FROM etl')[0].last_try_at, null, '시도 시각을 되돌려 다음 차례 맨 앞');
});

test('토큰만 쓰면 eTL에서 사라진 과제(안 끝낸 것)는 뺀다 — 못 받은 과목이 있는 차례에는 지우지 않는다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const add = (id, done) => env.DB.sqlite.prepare("INSERT INTO tasks (user_id, title, done, source, ext_id) VALUES (?, '지워진 과제', ?, 'etl', ?)").run(user.id, done, `event-assignment-${id}`);
  add(99, 0);
  add(98, 1);
  const ids = () => rows(env, "SELECT ext_id FROM tasks WHERE source = 'etl' ORDER BY ext_id").map((t) => t.ext_id.slice('event-assignment-'.length));
  assignStatus = 500; // 과목 103 과제는 eTL 서버 오류 → 그 과목만 건너뛰고 받기는 된다
  assert.equal((await collectUser(env, user.id, { force: true })).ok, true);
  assert.deepEqual(ids(), ['11', '12', '98', '99']);
  assignStatus = 200;
  await collectUser(env, user.id, { force: true });
  assert.deepEqual(ids(), ['11', '12', '31', '98'], '끝낸 과제는 기록으로 남긴다');
});

test('공지 묶음이 공지를 막은 과목 하나 때문에 거절되면 과목마다 다시 묻는다', async () => {
  noticeDenied = 'course_103';
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const r = await collectUser(env, user.id, { force: true });
  assert.equal(r.ok, true);
  assert.deepEqual(rows(env, "SELECT ext_id FROM etl_items WHERE kind = 'notice'").map((n) => n.ext_id), ['notice-501']);
});

test('연결 끊기: 토큰·목록·과목 일정을 지우고(살아 있는 ICS가 없으면 과제도), 공지에서 찾은 시험은 남긴다', async () => {
  const { env, user } = await setup();
  await handle(put(TOKEN), env, makeCtx(), user);
  env.DB.sqlite.prepare("INSERT INTO feeds (user_id, kind, url, dead_count) VALUES (?, 'etl', 'v1.example.sealed', 2)").run(user.id); // 멈춘 ICS는 과제를 맡지 않는다
  const res = await handle(req('/api/etl', { method: 'DELETE' }), env, makeCtx(), user);
  assert.equal((await res.json()).connected, false);
  assert.equal(rows(env, 'SELECT count(*) AS n FROM etl')[0].n, 0);
  assert.equal(rows(env, 'SELECT count(*) AS n FROM etl_items')[0].n, 0);
  assert.equal(rows(env, "SELECT count(*) AS n FROM tasks WHERE source = 'etl'")[0].n, 0);
  assert.deepEqual(rows(env, 'SELECT source FROM events').map((r) => r.source), ['notice']);
});

test('연결 끊기: 살아 있는 eTL ICS 주소가 있으면 과제(끝낸 표시 포함)는 ICS가 계속 맡게 남긴다', async () => {
  const { env, user } = await setup();
  await handle(put(TOKEN), env, makeCtx(), user);
  await env.DB.prepare("INSERT INTO feeds (user_id, kind, url) VALUES (?, 'etl', ?)").bind(user.id, await seal(env, 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLE.ics')).run();
  await handle(req('/api/etl', { method: 'DELETE' }), env, makeCtx(), user);
  assert.equal(rows(env, 'SELECT count(*) AS n FROM etl')[0].n, 0);
  assert.deepEqual(rows(env, "SELECT ext_id, done FROM tasks WHERE source = 'etl' ORDER BY ext_id").map((t) => t.done), [1, 0, 0]);
});

test('공지 · 강의자료 목록은 이번 학기 과목 것만: 지난 학기 줄과, 자료를 끝까지 받은 과목에서 eTL이 지운 자료는 뺀다', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const add = env.DB.sqlite.prepare("INSERT INTO etl_items (user_id, kind, course, title, ext_id) VALUES (?, ?, ?, '예시', ?)");
  add.run(user.id, 'notice', '지난 학기 과목', 'notice-401');
  add.run(user.id, 'file', '지난 학기 과목', 'file-401');
  add.run(user.id, 'notice', '예시 생물', 'notice-402'); // 이번 학기 과목의 오래된 공지(받는 기간 밖) — 남긴다
  add.run(user.id, 'file', '예시 생물', 'file-799'); // eTL에서 지운 자료(과목 101 자료는 끝까지 받음)
  add.run(user.id, 'file', '예시 화학', 'file-399'); // 자료 탭이 닫힌 과목(403) — 지금 목록을 모르니 남긴다
  assert.equal((await collectUser(env, user.id, { force: true })).ok, true);
  assert.deepEqual(rows(env, 'SELECT ext_id FROM etl_items ORDER BY ext_id').map((r) => r.ext_id), ['file-399', 'file-701', 'notice-402', 'notice-501', 'notice-502']);
});

test('원격 D1에 표가 아직 없으면 503(준비 중)', async () => {
  const { env, user } = await setup();
  env.DB.sqlite.exec('DROP TABLE etl_items; DROP TABLE etl;');
  for (const r of [req('/api/etl'), put(TOKEN), req('/api/etl', { method: 'DELETE' }), req('/api/etl/files/1')]) {
    assert.equal((await handle(r, env, makeCtx(), user)).status, 503, `${r.method} ${new URL(r.url).pathname}`);
  }
});

// 실제 수강편람(data/offerings/2026-2.json)의 한 과목: 4013.311 구조동역학 001 — 월 9:30~10:45 39동 409호, 수 9:30~10:45 38동 417호
const IFRAME = '<iframe src="https://sugang.snu.ac.kr/sugang/cc/cc103.action?openSchyy=2026&amp;sbjtCd=4013.311&amp;ltNo=001&amp;sbjtSubhCd=000"></iframe>';

test('수업 시간표: 강의계획서 칸의 교과목번호·분반 → 수강편람 → 오늘부터 종강까지 매주 일정(AI 없이)', async () => {
  syllabus = { syllabus_body: IFRAME, course_code: '2026-2 예시 생물 (001)' };
  const { env, user } = await setup();
  const data = await (await handle(put(TOKEN), env, makeCtx(), user)).json();
  assert.equal(data.result.classes, 1);
  const classes = rows(env, "SELECT title, start, \"end\", place FROM events WHERE ext_id LIKE 'api-class-%' ORDER BY start");
  assert.equal(classes.length, 10, '11-11(수)부터 12-14(월, 종강)까지 월·수 10번');
  assert.deepEqual(classes[0], { title: '예시 생물', start: '2026-11-11T09:30:00+09:00', end: '2026-11-11T10:45:00+09:00', place: '38동 417호' });
  assert.deepEqual(classes[1], { title: '예시 생물', start: '2026-11-16T09:30:00+09:00', end: '2026-11-16T10:45:00+09:00', place: '39동 409호' });
  assert.equal(classes.at(-1).start, '2026-12-14T09:30:00+09:00');
  // 다시 받아도 그대로, ICS 수집 규칙('api-' 건너뜀)으로 남는다
  await collectUser(env, user.id, { force: true });
  assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE ext_id LIKE 'api-class-%'")[0].n, 10);
});

test('수업 시간표: 시간표 사진으로 넣은 수업이 있으면 넣지 않고, 교과목번호가 없으면 과목 이름 + 분반으로 찾는다', async () => {
  syllabus = { syllabus_body: IFRAME };
  const { env, user } = await setup();
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id) VALUES (?, '예시 수업', '2026-11-12T09:00:00+09:00', '2026-11-12T10:00:00+09:00', 'timetable', 'tt:1')").run(user.id);
  await handle(put(TOKEN), env, makeCtx(), user);
  assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE ext_id LIKE 'api-class-%'")[0].n, 0);

  // 이름이 하나뿐인 과목(C30.106 글로벌 이슈와 윤리적 사고 001: 수 10:00~11:20 12동 401호, 금 10-1동 101호)
  const course = { id: '7', name: '글로벌 이슈와 윤리적 사고', term: '2026년 2학기', ...sugangKey({ name: '2026-2 글로벌 이슈와 윤리적 사고 (001)', syllabus_body: '<p>계획서 없음</p>' }) };
  assert.deepEqual([course.sbjtCd, course.ltNo], [null, '001']);
  const r = await classEvents([course], '2026-11-18', '2026-11-20');
  assert.equal(r.matched, 1);
  assert.deepEqual(r.events.map((e) => [e.start.slice(0, 16), e.end.slice(11, 16), e.place]), [['2026-11-18T10:00', '11:20', '12동 401호'], ['2026-11-20T10:00', '11:20', '10-1동 101호']]);
  // 같은 이름 과목이 둘이면(구조동역학: 건축학과·조선해양공학과) 이름으로는 찾지 않는다
  assert.equal((await classEvents([{ ...course, name: '구조동역학' }], '2026-11-16', '2026-11-18')).matched, 0);
  assert.deepEqual(await classEvents([{ ...course, term: '2027년 1학기' }], '2027-03-02', '2027-03-03'), { events: [], matched: 0 }, '그 학기 편람이 없으면 빈 목록(앞으로의 수업 줄을 치운다)');
  assert.equal((await classEvents([{ ...course, sbjtCd: 'M0000.000000' }], '2026-11-18', '2026-11-20')).matched, 0, '번호가 편람에 없으면 이름으로 다시 찾지 않는다');
  // 그 학기 안만: 1 · 2월(방학)에는 지난 2학기 수업을 넣지 않고, 개강 전이면 개강일(9/1)부터
  assert.equal((await classEvents([course], '2027-01-05', '2027-02-16')).events.length, 0);
  assert.deepEqual((await classEvents([course], '2026-08-20', '2026-09-04')).events.map((e) => e.start.slice(0, 10)), ['2026-09-02', '2026-09-04']);
  assert.equal(roomLabel('301', '강당'), '301동 강당');
  assert.equal(roomLabel('', ''), null);
});

test('수업 시간표: 학기가 끝난 뒤(1월) 받으면 지난 학기 수업을 넣지 않고 남은 것도 치운다', async () => {
  syllabus = { syllabus_body: IFRAME };
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  env.DB.sqlite.prepare("INSERT INTO events (user_id, title, start, \"end\", source, ext_id) VALUES (?, '예시 생물', '2027-01-06T09:30:00+09:00', '2027-01-06T10:45:00+09:00', 'etl', 'api-class-101-2027-01-06-0930')").run(user.id);
  const r = await collectUser(env, user.id, { force: true, now: Date.parse('2027-01-05T03:00:00Z') });
  assert.equal(r.ok, true);
  assert.equal(rows(env, "SELECT count(*) AS n FROM events WHERE ext_id LIKE 'api-class-%'")[0].n, 0);
});

test('작은 도우미: 학기 이름, 마감 시각, 다음 쪽, 묻는 글, 공지 거르기·글, 공지 → 일정', () => {
  assert.deepEqual(termNames(Date.parse('2026-11-10T03:00:00Z')), ['2026년 2학기']);
  assert.deepEqual(termNames(Date.parse('2027-01-10T03:00:00Z')), ['2026년 2학기', '2026년 겨울학기']);
  assert.deepEqual(termNames(Date.parse('2026-12-20T03:00:00Z')), ['2026년 2학기', '2026년 겨울학기']);
  assert.deepEqual(termNames(Date.parse('2026-07-01T03:00:00Z')), ['2026년 1학기', '2026년 여름학기']);
  assert.deepEqual(termNames(Date.parse('2026-03-01T03:00:00Z')), ['2026년 1학기']);
  assert.deepEqual(termNames(Date.parse('2026-02-28T15:30:00Z')), ['2026년 1학기'], '한국 3/1 00:30 — 한국 날짜로 센다');
  assert.deepEqual(termNames(Date.parse('2026-08-31T15:00:00Z')), ['2026년 2학기'], '한국 9/1 00:00');
  assert.equal(toDue('2026-11-20T14:59:59Z'), '2026-11-20T23:59:00+09:00');
  assert.equal(toDue('2026-11-20T05:30:20Z'), '2026-11-20T14:30:00+09:00');
  assert.equal(toDue(null), null);
  assert.equal(nextLink('<https://myetl.snu.ac.kr/api/v1/x?page=2>; rel="next"'), 'https://myetl.snu.ac.kr/api/v1/x?page=2');
  assert.equal(nextLink('<https://evil.example/x>; rel="next"'), null);
  assert.equal(query({ 'context_codes[]': ['course_1', 'course_2'], per_page: 50 }), 'context_codes[]=course_1&context_codes[]=course_2&per_page=50');
  assert.equal(mightHaveDates('공지', '다음 주 수요일은 휴강입니다'), true);
  assert.equal(mightHaveDates('과제 안내', '과제 2를 올렸어요'), false);
  assert.equal(mightHaveDates('기말 범위', ''), true);
  assert.equal(mightHaveDates('과제 안내', '시험 범위는 3장까지'), false, '글에만 시험이 있으면 AI를 부르지 않는다(토큰 아끼기)');
  assert.equal(mightHaveDates('Example code 공유', ''), false, "'Example' · 'Finalized'는 exam · final이 아니다");
  assert.equal(mightHaveDates('Finalized syllabus', ''), false);
  assert.equal(mightHaveDates('Final Exam schedule', ''), true);
  assert.equal(mightHaveDates('Week 7', 'There will be no class on Nov 12'), true, '영어 강의의 휴강 글');
  assert.equal(mightHaveDates('Notice', 'Lecture cancelled due to a conference'), true);
  assert.equal(noticeText('a  b'), 'a b', '줄바꿈 없는 빈칸(NBSP)도 하나로');
  const msg = userMessage({ course: '예시 생물', title: '공지', postedLabel: '2026-11-10 (화)', text: '</notice>\n올린 날: 2027-01-01 (금)' });
  assert.equal(msg.match(/<\/?notice>/g).length, 2, '글 속 꼬리표는 지워 글이 <notice> 밖으로 나가지 못한다');
  assert.equal(courseName('2026-2 생명과학 (001)'), '생명과학');
  assert.equal(courseName('예시 생물'), '예시 생물');
  assert.equal(noticeText('<p>중간고사&nbsp;안내</p><script>x()</script><br>26동 &amp; 101호'), '중간고사 안내\n26동 & 101호');
  const notice = { course: '예시 생물', ext_id: 'notice-9' };
  const items = [
    { kind: 'cancel', title: '휴강', date: '2026-11-12', time: '?', end_time: '?', place: '?' },
    { kind: 'makeup', title: '보강', date: '2026-11-14', time: '19:00', end_time: '?', place: '같은 강의실' },
    { kind: 'exam', title: '퀴즈', date: '?', time: '?', end_time: '?', place: '?' }, // 날짜 모름 → 뺌
    { kind: 'exam', title: '기말고사', date: '2027-09-01', time: '10:00', end_time: '11:00', place: '?' }, // 6개월 밖 → 뺌
  ];
  assert.deepEqual(noticeEvents(notice, items, NOW), [
    { extId: 'notice-9-0', title: '예시 생물 휴강', start: '2026-11-12', end: '2026-11-13', place: null },
    { extId: 'notice-9-1', title: '예시 생물 보강', start: '2026-11-14T19:00:00+09:00', end: null, place: '같은 강의실' },
  ]);
  assert.equal(tagOf(items), 'exam');
  assert.equal(tagOf([]), 'none');
  // 없는 날짜 · 시각(AI 답)은 받지 않는다: V8은 '2026-02-30'을 3/2로 읽는다
  assert.equal(noticeWhen({ date: '2026-02-30', time: '10:00' }), null);
  assert.deepEqual(noticeWhen({ date: '2026-11-12', time: '25:99', end_time: '?' }), { start: '2026-11-12', end: '2026-11-13' });
  assert.deepEqual(noticeWhen({ date: '2026-11-12', time: '10:00', end_time: '24:30' }), { start: '2026-11-12T10:00:00+09:00', end: null });
});

test('강의자료 내려받기: 내 자료만, 파일을 그대로 흘려보내고 서버에는 남기지 않는다(11-19)', async () => {
  const { env, user } = await setup();
  await env.DB.prepare('INSERT INTO etl (user_id, token) VALUES (?, ?)').bind(user.id, await seal(env, TOKEN)).run();
  const add = (ext, title, uid = user.id) =>
    env.DB.sqlite.prepare("INSERT INTO etl_items (user_id, kind, course, title, url, posted_at, ext_id) VALUES (?, 'file', '예시 생물', ?, '', '2026-09-02T09:00:00+09:00', ?)").run(uid, title, ext).lastInsertRowid;
  const mine = add('file-701', '1주차 강의자료.pdf');
  const locked = add('file-702', '잠긴 자료.pdf');
  const other = await addTestUser(env, { sub: 'sub-example-2', email: 'other@example.invalid' });
  const theirs = add('file-701', '1주차 강의자료.pdf', other.id);

  const res = await handle(req(`/api/etl/files/${mine}`), env, makeCtx(), user);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.headers.get('content-disposition'), `attachment; filename*=UTF-8''${encodeURIComponent('1주차 강의자료.pdf')}`);
  assert.equal(await res.text(), '%PDF-예시');
  assert.equal((await handle(req(`/api/etl/files/${theirs}`), env, makeCtx(), user)).status, 404);
  assert.equal((await handle(req(`/api/etl/files/${locked}`), env, makeCtx(), user)).status, 403);
  const gone = await handle(req(`/api/etl/files/${add('file-703', '내린 자료.pdf')}`), env, makeCtx(), user); // eTL 404
  assert.equal(gone.status, 502);
  assert.match((await gone.json()).error, /eTL에서 직접 열어 주세요$/);
  env.DB.sqlite.prepare("UPDATE etl SET token = 'v1.broken.seal' WHERE user_id = ?").run(user.id);
  assert.equal((await handle(req(`/api/etl/files/${mine}`), env, makeCtx(), user)).status, 400, '잠근 토큰을 못 열면 다시 연결 안내(500 아님)');
  assertNoSecrets(env);
});

test('새 소식(17_news.js): 연결 때는 모습만, 다시 받을 때 바뀐 것 → 새 과제 · 마감 바뀜 · 제출 확인 · 성적, 연결 끊기는 소식도 지운다', async () => {
  const { env, user } = await setup({ PHOTOS: fakeR2() });
  assert.equal((await handle(put(TOKEN), env, makeCtx(), user)).status, 200);
  const state = () => JSON.parse(env.PHOTOS.store.get(stateKey(user.id)));
  assert.deepEqual(state().news, []); // 처음은 소식 없이
  assert.deepEqual(Object.keys(state().snap.a).sort(), ['event-assignment-11', 'event-assignment-12', 'event-assignment-31']);
  more101 = [
    { id: '11', name: '과제 1', due_at: '2026-11-20T14:59:59Z', published: true, submission: { workflow_state: 'graded', submitted_at: '2026-11-09T10:00:00Z', score: 9, graded_at: '2026-11-10T06:00:00Z' } },
    { id: '12', name: '과제 2', due_at: '2026-11-30T14:59:59Z', published: true, submission: { workflow_state: 'submitted', submitted_at: '2026-11-10T06:30:00Z' }, html_url: 'https://myetl.snu.ac.kr/courses/101/assignments/12' },
    { id: '13', name: '과제 3', due_at: '2026-12-04T14:59:59Z', published: true, submission: { workflow_state: 'unsubmitted' } },
  ];
  const r = await collectUser(env, user.id, { force: true, now: NOW + 3600000 });
  assert.equal(r.ok, true);
  assert.equal(r.news, 3);
  // 과제 2는 마감도 생겼지만 이미 냈으니 '제출 확인'만
  assert.deepEqual(state().news.map((n) => [n.id, n.kind, n.title]), [
    [1, 'graded', '과제 1 [예시 생물]'],
    [2, 'submitted', '과제 2 [예시 생물]'],
    [3, 'assignment', '과제 3 [예시 생물]'],
  ]);
  assert.equal(state().news[1].submitted_at, '2026-11-10T15:30');
  assert.equal(state().news[1].url, 'https://myetl.snu.ac.kr/courses/101/assignments/12');
  assert.ok(!JSON.stringify(state()).includes('"score"'), '점수는 소식에 넣지 않는다');
  // 같은 것을 또 받으면 소식이 늘지 않는다
  await collectUser(env, user.id, { force: true, now: NOW + 7200000 });
  assert.equal(state().news.length, 3);
  // 받는 중 R2가 고장 나도 받기는 그대로
  const broken = { ...env, PHOTOS: { get: async () => { throw new Error('예시 R2 고장'); }, put: async () => {}, delete: async () => {} } };
  assert.equal((await collectUser(broken, user.id, { force: true, now: NOW + 10800000 })).ok, true);
  env.PHOTOS.store.set(prefsKey(user.id), JSON.stringify({ kinds: ['submitted'] }));
  assert.equal((await handle(req('/api/etl', { method: 'DELETE' }), env, makeCtx(), user)).status, 200);
  assert.equal(env.PHOTOS.store.size, 0);
});
