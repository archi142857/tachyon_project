// 6_feedback.js 시험 (담당: 서버 세션). 사람·글·저장소·토큰은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { reportServerError, scrub, device } from '../6_feedback.js';
import { packDetail } from '../lib/log.js';
import { makeSessionCookie } from '../lib/auth.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';

const ORIGIN = 'https://tachyon.example.invalid';
const NOW = Date.parse('2026-11-09T03:00:00Z'); // 한국 11/9(월) 12:00
const GITHUB = { GITHUB_TOKEN: 'test-token-example', GITHUB_REPO: 'example/tachyon-example' };
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const realNow = Date.now;
const realFetch = globalThis.fetch;
test.before(() => {
  Date.now = () => NOW;
});
test.after(() => {
  Date.now = realNow;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

/** GitHub 가짜: 이슈 만들기(POST)를 모으고, statuses 순서대로 답한다(다 쓰면 201). 이슈가 열려 있는지 묻기(GET)는 '열림' */
function mockGithub(statuses = []) {
  const calls = [];
  let next = 1;
  globalThis.fetch = async (url, init = {}) => {
    if (!init.method) return Response.json({ state: 'open' });
    const status = statuses[calls.length] ?? 201;
    calls.push({ url: String(url), method: init.method, headers: init.headers, payload: JSON.parse(init.body) });
    if (status !== 201) return new Response(JSON.stringify({ message: '예시 실패' }), { status });
    const number = next++;
    return Response.json({ number, html_url: `https://github.com/example/tachyon-example/issues/${number}` }, { status: 201 });
  };
  return calls;
}

async function setup(extra = GITHUB) {
  const env = makeEnv(extra);
  const user = await addTestUser(env, { sub: 'sub-fb', email: 'feedback-user@example.invalid', name: '예시 이름' });
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  return { env, user, cookie };
}

function call(env, cookie, path, { method = 'POST', body, ua = ANDROID, ip } = {}) {
  const headers = { origin: ORIGIN, 'user-agent': ua };
  if (cookie) headers.cookie = cookie;
  if (ip) headers['cf-connecting-ip'] = ip; // Cloudflare가 붙이는 보낸 곳(예시 주소)
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, makeCtx());
}
const read = async (res) => ({ status: res.status, data: await res.json() });
const logRows = (env, action) =>
  env.DB.sqlite.prepare('SELECT user_id, detail, at FROM log WHERE action = ? ORDER BY id').all(action).map((r) => ({ ...r, detail: JSON.parse(r.detail) }));
const addLog = (env, userId, action, detail, at) =>
  env.DB.sqlite.prepare('INSERT INTO log (user_id, action, detail, at) VALUES (?, ?, ?, ?)').run(userId, action, typeof detail === 'string' ? detail : JSON.stringify(detail), at);

test('의견 → GitHub 이슈: 제목·라벨·본문, 개인 정보는 지우고, log에도 남김', async () => {
  const { env, user, cookie } = await setup();
  const calls = mockGithub();
  const text = '예시: 저장 버튼이 안 눌려요\n연락은 someone@example.invalid 나 010-1234-5678, 학번 2026-12345';
  const { status, data } = await read(await call(env, cookie, '/api/feedback', { body: { kind: 'bug', text, screen: '오늘' } }));

  assert.equal(status, 200);
  assert.deepEqual(data, { ok: true, issue: 1, url: 'https://github.com/example/tachyon-example/issues/1' });
  assert.equal(calls.length, 1);
  const [c] = calls;
  assert.equal(c.url, 'https://api.github.com/repos/example/tachyon-example/issues');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.authorization, 'Bearer test-token-example');
  assert.equal(c.headers['user-agent'], 'Tachyon-feedback');
  assert.equal(c.payload.title, '[버그] 예시: 저장 버튼이 안 눌려요');
  assert.deepEqual(c.payload.labels, ['의견', '버그']);
  const body = c.payload.body;
  for (const line of ['- 종류: 버그', '- 화면: 오늘', '- 시각: 2026-11-09T12:00:00+09:00', '- 기기: Android · Chrome 131', `- 보낸 사람: 사용자 #​${user.id}`]) { // #번호가 이슈 참조로 풀리지 않게 끊김
    assert.ok(body.includes(line), line);
  }
  assert.ok(body.includes('연락은 [이메일] 나 [전화], 학번 [번호]'));
  for (const secret of ['someone@example.invalid', '010-1234-5678', '2026-12345', 'feedback-user@example.invalid', '예시 이름']) {
    assert.ok(!body.includes(secret) && !c.payload.title.includes(secret), secret);
  }

  const [row] = logRows(env, 'feedback');
  assert.equal(row.user_id, user.id);
  assert.equal(row.at, '2026-11-09T12:00:00+09:00');
  assert.deepEqual(row.detail, { kind: 'bug', screen: '오늘', issue: 1, text: '예시: 저장 버튼이 안 눌려요\n연락은 [이메일] 나 [전화], 학번 [번호]' });
});

test('의견: 로그인·종류·빈 글 확인, POST만', async () => {
  const { env, cookie } = await setup();
  const calls = mockGithub();
  assert.equal((await call(env, null, '/api/feedback', { body: { kind: 'idea', text: '예시' } })).status, 401);
  assert.equal((await call(env, cookie, '/api/feedback', { body: { kind: 'love', text: '예시' } })).status, 400);
  assert.equal((await call(env, cookie, '/api/feedback', { body: { kind: 'pain', text: '   ' } })).status, 400);
  assert.equal((await call(env, cookie, '/api/feedback', { body: 'JSON 아님' })).status, 400);
  for (const kind of ['constructor', '__proto__', 'toString']) assert.equal((await call(env, cookie, '/api/feedback', { body: { kind, text: '예시' } })).status, 400, kind); // 객체 기본 이름
  assert.equal((await call(env, cookie, '/api/feedback', { body: { kind: 'idea', text: { a: 1 } } })).status, 400); // 글이 아님
  const get = await call(env, cookie, '/api/feedback', { method: 'GET' });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  assert.equal((await call(env, cookie, '/api/feedback/nothing', { body: {} })).status, 404);
  assert.equal((await call(env, cookie, '/api/feedback/nothing', { method: 'GET' })).status, 404); // 없는 주소는 방법과 상관없이 404
  assert.equal(calls.length, 0);
  assert.equal(logRows(env, 'feedback').length, 0);
});

test('의견: GitHub 토큰이 아직 없으면 이슈 없이 log에만 남기고 ok', async () => {
  const { env, cookie } = await setup({});
  const calls = mockGithub();
  const { status, data } = await read(await call(env, cookie, '/api/feedback', { body: { kind: 'idea', text: '예시: 다크 모드가 있으면 좋겠어요', screen: '설정' } }));
  assert.equal(status, 200);
  assert.deepEqual(data, { ok: true, issue: null, url: null });
  assert.equal(calls.length, 0);
  assert.equal(logRows(env, 'feedback')[0].detail.issue, null);
});

test('의견: GitHub이 라벨을 거절(422)하면 라벨 없이 한 번 더, 실패(500)해도 의견은 log에', async () => {
  const { env, cookie } = await setup();
  const calls = mockGithub([422, 201, 500]);
  const first = await read(await call(env, cookie, '/api/feedback', { body: { kind: 'pain', text: '예시: 글씨가 작아요' } }));
  assert.equal(first.data.issue, 1);
  assert.deepEqual(calls[0].payload.labels, ['의견', '불편']);
  assert.equal(calls[1].payload.labels, undefined);
  assert.equal(calls[1].payload.title, '[불편] 예시: 글씨가 작아요');

  const second = await read(await call(env, cookie, '/api/feedback', { body: { kind: 'pain', text: '예시: 또 작아요' } }));
  assert.equal(second.status, 200);
  assert.equal(second.data.issue, null);
  assert.deepEqual(logRows(env, 'feedback').map((r) => r.detail.issue), [1, null]);
});

test('의견: 한 사람 하루 20개까지(어제 것은 안 셈, 남의 것도 안 셈)', async () => {
  const { env, user, cookie } = await setup();
  mockGithub();
  const other = await addTestUser(env, { sub: 'sub-other', email: 'other@example.invalid' });
  for (let i = 0; i < 20; i++) addLog(env, user.id, 'feedback', { kind: 'idea' }, '2026-11-08T23:00:00+09:00'); // 어제
  for (let i = 0; i < 20; i++) addLog(env, other.id, 'feedback', { kind: 'idea' }, '2026-11-09T09:00:00+09:00'); // 남
  for (let i = 0; i < 19; i++) addLog(env, user.id, 'feedback', { kind: 'idea' }, '2026-11-09T00:00:00+09:00');
  assert.equal((await call(env, cookie, '/api/feedback', { body: { kind: 'idea', text: '예시 20번째' } })).status, 200);
  const over = await read(await call(env, cookie, '/api/feedback', { body: { kind: 'idea', text: '예시 21번째' } }));
  assert.equal(over.status, 429);
  assert.match(over.data.error, /하루 20개.*내일 다시/);
  assert.equal(logRows(env, 'feedback').filter((r) => r.user_id === user.id && r.at >= '2026-11-09').length, 20); // 넘친 의견은 기록도 안 늘어남
});

test('의견 · 오류: 글 속 @멘션 · #번호 참조는 끊고(코드 울타리 안은 그대로), ``` 가 든 오류는 더 긴 울타리로 감싼다', async () => {
  const { env, cookie } = await setup();
  const calls = mockGithub();
  await call(env, cookie, '/api/feedback', { body: { kind: 'idea', text: '예시: @octocat 님, example/other#12 와 #3 도 봐 주세요' } });
  assert.equal(calls[0].payload.title, '[추가] 예시: @​octocat 님, example/other#​12 와 #​3 도 봐 주세요');
  assert.ok(calls[0].payload.body.startsWith('예시: @​octocat 님'));

  await call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 ```\n@octocat', stack: 'at 예시 (/assets/a.js:1:2)', screen: '오늘' } });
  const body = calls[1].payload.body;
  assert.ok(body.startsWith('````\nError: 예시 ```\n@octocat\nat 예시 (/assets/a.js:1:2)\n````\n'), body); // 울타리 안은 끊지 않는다(GitHub이 코드 안은 안 풀고, 복사해도 그대로)
  assert.ok(!body.includes('\u200b'));
});

test('화면 오류 자동 보고: 로그인 없어도, 같은 오류는 이슈 하나, 이 앱 주소는 경로만 남김', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const report = (message, line, screen = '주간') =>
    call(env, null, '/api/feedback/error', {
      body: {
        message,
        stack: `TypeError: 예시\n    at render (${ORIGIN}/assets/app-1a2b3c.js:${line}:20)\n    at load (https://cdn.example.invalid/lib.js?key=예시)`,
        screen,
      },
    }).then(read);

  const first = await report("TypeError: Cannot read properties of undefined (reading 'title')", 10);
  assert.deepEqual(first.data, { ok: true, issue: 1, duplicate: false });
  const [c] = calls;
  assert.equal(c.payload.title, "[오류] 화면 주간: TypeError: Cannot read properties of undefined (reading 'title')");
  assert.deepEqual(c.payload.labels, ['오류', '자동']);
  assert.ok(c.payload.body.includes('at render (/assets/app-1a2b3c.js:10:20)'));
  assert.ok(c.payload.body.includes('at load ([주소 example.invalid])')); // 다른 주소는 등록 도메인만
  assert.ok(c.payload.body.includes('- 사용자: 로그인 전'));
  assert.ok(c.payload.body.includes('- 기기: Android · Chrome 131'));

  // 줄 번호만 다른 같은 오류 → 새 이슈 없음, log 줄도 더 안 늘어남
  const again = await report("TypeError: Cannot read properties of undefined (reading 'title')", 11);
  assert.deepEqual(again.data, { ok: true, issue: 1, duplicate: true });
  assert.equal(calls.length, 1);
  assert.equal(logRows(env, 'error_report').length, 1);

  // 다른 화면이나 다른 메시지는 새 이슈
  assert.equal((await report("TypeError: Cannot read properties of undefined (reading 'title')", 10, '오늘')).data.issue, 2);
  assert.equal((await report('RangeError: 예시 범위', 10)).data.issue, 3);
  assert.equal((await call(env, null, '/api/feedback/error', { body: { stack: '예시' } })).status, 400);
});

test('오류: GitHub 연결 전에 난 오류는 연결 뒤 처음 다시 날 때 이슈가 된다', async () => {
  const { env } = await setup({});
  const calls = mockGithub();
  const report = () => call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 고장', screen: '오늘' } }).then(read);

  assert.deepEqual((await report()).data, { ok: true, issue: null, duplicate: false });
  assert.deepEqual((await report()).data, { ok: true, issue: null, duplicate: true });
  assert.equal(logRows(env, 'error_report').length, 1);

  Object.assign(env, GITHUB);
  assert.deepEqual((await report()).data, { ok: true, issue: 1, duplicate: false });
  assert.deepEqual((await report()).data, { ok: true, issue: 1, duplicate: true });
  assert.equal(calls.length, 1);
});

test('오류: 새 오류 이슈는 전체 하루 30개까지(로그인한 보고 — 로그인 없는 보고는 아래 10개 한도에 먼저 걸린다)', async () => {
  const { env, cookie } = await setup();
  const calls = mockGithub();
  for (let i = 0; i < 29; i++) addLog(env, null, 'error_report', { fp: `예시${i}`, where: '화면 예시', issue: i + 100 }, '2026-11-09T08:00:00+09:00');
  addLog(env, null, 'memo_note', '예시: JSON 아닌 기록도 섞여 있다', '2026-11-09T08:00:00+09:00'); // 다른 기능이 남긴 글자 detail
  const report = (message) => call(env, cookie, '/api/feedback/error', { body: { message } }).then(read);
  // 숫자만 다른 메시지는 같은 오류로 치므로 글로 다르게
  assert.deepEqual((await report('Error: 예시 마지막 자리')).data, { ok: true, issue: 1, duplicate: false });
  assert.deepEqual((await report('Error: 예시 넘친 오류')).data, { ok: true, issue: null, duplicate: false, capped: true });
  assert.equal(calls.length, 1);
});

test('오류: 로그인 없는 화면 오류는 그날 새 오류 10개 안에서만 이슈로(로그인하면 30개까지), 기록에는 사람 번호 없이', async () => {
  const { env, user, cookie } = await setup();
  const calls = mockGithub();
  for (let i = 0; i < 10; i++) addLog(env, null, 'error_report', { fp: `예시${i}`, where: '화면 예시', issue: i + 100 }, '2026-11-09T08:00:00+09:00');
  const anon = await read(await call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 로그인 전' } }));
  assert.deepEqual(anon.data, { ok: true, issue: null, duplicate: false, capped: true });
  const signed = await read(await call(env, cookie, '/api/feedback/error', { body: { message: 'Error: 예시 로그인 뒤' } }));
  assert.deepEqual(signed.data, { ok: true, issue: 1, duplicate: false });
  assert.ok(calls[0].payload.body.includes(`- 사용자: #​${user.id}`));
  assert.equal(logRows(env, 'error_report').at(-1).user_id, null); // 계정을 지워도 '같은 오류 → 이슈' 기억이 남게
});

test('오류: 로그인 없는 보고는 보내는 곳(IP)마다 1분에 10개까지(로그인한 보고는 안 막음)', async () => {
  const { env, cookie } = await setup({});
  mockGithub();
  const report = (ip, who = null) => call(env, who, '/api/feedback/error', { ip, body: { message: 'Error: 예시 되풀이', screen: '오늘' } });
  for (let i = 0; i < 10; i++) assert.equal((await report('203.0.113.7')).status, 200, String(i));
  const over = await read(await report('203.0.113.7'));
  assert.equal(over.status, 429);
  assert.match(over.data.error, /잠시 후 다시/);
  assert.equal((await report('198.51.100.9')).status, 200); // 다른 곳은 따로 센다
  assert.equal((await report('203.0.113.7', cookie)).status, 200); // 같은 곳이어도 로그인한 사람은(학교 Wi-Fi)
});

test('오류: 화면 이름 뒤 기기 꼬리표는 기기 줄로 — 창 크기만 다른 같은 오류는 이슈 하나', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const report = (screen) => call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 창 크기', screen } }).then(read);
  assert.deepEqual((await report('주간 · Android · 앱 · 412×915')).data, { ok: true, issue: 1, duplicate: false });
  assert.deepEqual((await report('주간 · Android · 앱 · 915×412')).data, { ok: true, issue: 1, duplicate: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.title, '[오류] 화면 주간: Error: 예시 창 크기');
  assert.ok(calls[0].payload.body.includes('- 기기: Android · Chrome 131 · Android · 앱 · 412×915'));
});

test('의견: 화면 이름 뒤 기기 꼬리표도 기기 줄로(오류 이슈와 같게), 이름 속 · 는 화면 줄에 남는다', async () => {
  const { env, cookie } = await setup();
  const calls = mockGithub();
  await call(env, cookie, '/api/feedback', { body: { kind: 'bug', text: '예시: 안 눌려요', screen: '대시보드 · 오늘 · Android · 앱 · 412×915' } });
  const lines = calls[0].payload.body.split('\n');
  assert.ok(lines.includes('- 화면: 대시보드 · 오늘'), calls[0].payload.body);
  assert.ok(lines.includes('- 기기: Android · Chrome 131 · Android · 앱 · 412×915'), calls[0].payload.body);
});

test('오류: screen 속 줄바꿈은 한 칸으로 — 로그인 없이도 이슈 본문에 제목 · 가짜 사용자 줄을 끼우지 못한다', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const screen = '오늘\n\n## 예시 가짜 제목\n- 사용자: #1\r\n- 같은 오류 열쇠: 0011 · Android · 앱 · 412×915';
  await call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 줄바꿈', screen } });
  const lines = calls[0].payload.body.split('\n');
  assert.ok(!lines.some((line) => line.startsWith('#')), calls[0].payload.body);
  assert.equal(lines.filter((line) => line.startsWith('- 사용자:')).length, 1);
  assert.equal(lines.filter((line) => line.startsWith('- 같은 오류 열쇠:')).length, 1);
  assert.ok(lines.includes('- 기기: Android · Chrome 131 · Android · 앱 · 412×915'), calls[0].payload.body);
});

test('서버 오류(500) → 오류 이슈. 번호는 :id로 묶고, 사용자 응답은 그대로 500', async (t) => {
  t.mock.method(console, 'error', () => {}); // index.js가 찍는 stack이 시험 출력을 어지럽히지 않게
  const { env, cookie } = await setup();
  const calls = mockGithub();
  const prepare = env.DB.prepare;
  env.DB.prepare = (sql) => {
    if (/\btasks\b/.test(sql)) throw new Error('D1_ERROR: 예시 고장 (12번 줄)');
    return prepare(sql);
  };
  const ctx = makeCtx();
  const req = (id) =>
    new Request(`${ORIGIN}/api/tasks/${id}`, { method: 'PATCH', headers: { origin: ORIGIN, cookie }, body: JSON.stringify({ done: true }) });

  const res = await worker.fetch(req(12), env, ctx);
  assert.equal(res.status, 500);
  assert.equal(typeof (await res.json()).error, 'string'); // 사람에게 보이는 글은 index 시험이 본다
  await ctx.settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.title, '[오류] 서버 PATCH /api/tasks/:id: Error: D1_ERROR: 예시 고장 (12번 줄)');
  assert.ok(calls[0].payload.body.includes('- 기기: Cloudflare Worker'));
  assert.ok(calls[0].payload.body.includes('- 사용자: 모름(서버 오류)')); // 로그인한 사람의 요청일 수도 있다
  assert.equal(calls[0].payload.body.split('Error: D1_ERROR').length - 1, 1); // stack 첫 줄(메시지)은 한 번만

  // 다른 번호에서 같은 고장 → 같은 이슈
  await worker.fetch(req(34), env, ctx);
  await ctx.settle();
  assert.equal(calls.length, 1);
});

test('reportServerError: 구독 주소의 서명은 가리고, DB가 고장 나도 던지지 않는다', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const request = new Request(`${ORIGIN}/api/calendar/7.abcdefabcdef0123456789ab.ics`);
  const result = await reportServerError(env, new TypeError('예시 실패'), { request });
  assert.equal(result.issue, 1);
  assert.equal(calls[0].payload.title, '[오류] 서버 GET /api/calendar/….ics: TypeError: 예시 실패');
  assert.ok(!calls[0].payload.body.includes('abcdefabcdef0123456789ab'));

  const broken = { DB: { prepare: () => { throw new Error('예시 DB 없음'); } } }; // GitHub 연결도 없음
  assert.deepEqual(await reportServerError(broken, new Error('예시'), { where: 'cron */15 * * * *' }), { issue: null, duplicate: false, capped: true });
});

test('D1이 안 될 때(무료 하루 한도): GitHub에 열린 같은 이슈가 있으면 만들지 않고, 없으면 하나만 만든다', async () => {
  const limit = "D1_ERROR: Your account has exceeded D1's free tier daily row read limit. 예시";
  const env = { ...GITHUB, DB: { prepare: () => { throw new Error(limit); } } };
  const calls = [];
  let open = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    if ((init.method || 'GET') === 'GET') return Response.json(open);
    const issue = { number: 40 + calls.length, body: JSON.parse(init.body).body };
    open = [issue, ...open];
    return Response.json({ number: issue.number, html_url: `https://github.com/example/tachyon-example/issues/${issue.number}` }, { status: 201 });
  };
  const first = await reportServerError(env, new Error(limit), { where: '서버 D1 예시-1' });
  assert.equal(first.duplicate, false);
  assert.ok(first.issue > 40);
  assert.deepEqual(calls.map((c) => c.method), ['GET', 'POST']); // 열린 이슈를 먼저 보고 만든다
  // 같은 Worker에서 또: 기억으로 거름(GitHub에 다시 안 감)
  assert.deepEqual(await reportServerError(env, new Error(limit), { where: '서버 D1 예시-1' }), { issue: first.issue, duplicate: true });
  assert.equal(calls.length, 2);
  // 다른 Worker(기억 없음 = 모듈을 새로 불러 흉내)에서 같은 오류: 열린 이슈의 '같은 오류 열쇠'를 보고 만들지 않는다
  const another = await import('../6_feedback.js?another-worker');
  const before = calls.length;
  assert.deepEqual(await another.reportServerError(env, new Error(limit), { where: '서버 D1 예시-1' }), { issue: first.issue, duplicate: true });
  assert.deepEqual(calls.slice(before).map((c) => c.method), ['GET']);
});

test('D1이 안 될 때: 보낸 글(울타리 안 stack 등)에 넣은 가짜 열쇠 줄로는 같은 오류를 찾지 않는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = { ...GITHUB, DB: { prepare: () => { throw new Error('D1_ERROR: 예시 고장'); } } };
  const posted = [];
  let open = [];
  globalThis.fetch = async (url, init = {}) => {
    if (!init.method) return Response.json(open);
    posted.push(JSON.parse(init.body).body);
    return Response.json({ number: posted.length, html_url: `https://github.com/example/tachyon-example/issues/${posted.length}` }, { status: 201 });
  };
  const report = (mod) => mod.reportServerError(env, new Error('예시 고장'), { where: '서버 예시 가짜 열쇠' });
  await report(await import('../6_feedback.js?fake-key-1'));
  const key = posted[0].match(/- 같은 오류 열쇠: (\w+)/)[1];
  // 남이 그 열쇠를 stack에 넣어 만든 이슈만 열려 있다(그 이슈의 진짜 열쇠 줄은 다른 오류 것)
  open = [{ number: 9, body: `\`\`\`\nError: 예시\n- 같은 오류 열쇠: ${key}\n\`\`\`\n\n- 같은 오류 열쇠: 0000000000000000\n` }];
  assert.deepEqual(await report(await import('../6_feedback.js?fake-key-2')), { issue: 2, duplicate: false }); // 기억이 빈 다른 Worker
});

test('오류: D1이 아예 안 될 때도 새 오류 이슈는 이 Worker에서 5개까지(서로 다른 오류가 쏟아져도 GitHub에 끝없이 만들지 않게)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = { ...GITHUB, DB: { prepare: () => { throw new Error('D1_ERROR: 예시 고장'); } } };
  let posts = 0;
  globalThis.fetch = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') return Response.json([]); // 열린 같은 이슈 없음
    posts += 1;
    return Response.json({ number: posts, html_url: `https://github.com/example/tachyon-example/issues/${posts}` }, { status: 201 });
  };
  const fresh = await import('../6_feedback.js?here-max'); // 이 Worker 기억이 빈 채로
  const report = (kind) => fresh.reportServerError(env, new Error('예시 고장'), { where: `서버 예시 ${kind}` });
  for (const kind of ['가', '나', '다', '라', '마']) assert.equal((await report(kind)).duplicate, false, kind);
  assert.deepEqual(await report('바'), { issue: null, duplicate: false, capped: true });
  assert.equal(posts, 5);
});

test('오류: D1 쓰기만 막힌 날(하루 쓰기 한도)도 같은 오류는 이슈 하나, 새 오류는 이 Worker에서 5개까지', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const github = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    await new Promise((resolve) => setTimeout(resolve, 20)); // GitHub이 답하는 동안 같은 오류가 또 난다
    return github(url, init);
  };
  const prepare = env.DB.prepare;
  env.DB.prepare = (sql) =>
    sql.startsWith('INSERT INTO log') ? { bind: () => ({ run: async () => { throw new Error('D1_ERROR: 예시 하루 쓰기 한도'); } }) } : prepare(sql);
  const fresh = await import('../6_feedback.js?write-blocked'); // 이 Worker 기억이 빈 채로
  const report = (kind) => fresh.reportServerError(env, new Error('예시 고장'), { where: `서버 예시 ${kind}` });

  const both = await Promise.all([report('가'), report('가')]);
  assert.equal(calls.length, 1);
  assert.deepEqual(both.map((r) => r.issue), [1, 1]);
  assert.equal(both.filter((r) => r.duplicate).length, 1);
  assert.deepEqual(await report('가'), { issue: 1, duplicate: true }); // log에 못 남겼어도 기억으로 거른다
  for (const kind of ['나', '다', '라', '마']) assert.equal((await report(kind)).duplicate, false, kind);
  assert.deepEqual(await report('바'), { issue: null, duplicate: false, capped: true }); // log가 늘지 않아 하루 한도 대신
  assert.equal(calls.length, 5);
});

test('오류: 이 앱 경로 속 초대 코드 같은 조각은 서버 · 화면 오류 모두 가린다', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const code = 'Ab1cDeFgHiJkLmNoPqRsTu'; // 지어낸 초대 코드
  await reportServerError(env, new TypeError('예시 실패'), { request: new Request(`${ORIGIN}/api/together/join/${code}`) });
  assert.equal(calls[0].payload.title, '[오류] 서버 GET /api/together/join/…: TypeError: 예시 실패');
  await call(env, null, '/api/feedback/error', { body: { message: `Error: 예시 ${ORIGIN}/api/together/join/${code} 실패`, screen: '오늘' } });
  assert.equal(calls[1].payload.title, '[오류] 화면 오늘: Error: 예시 /api/together/join/… 실패');
  assert.ok(!JSON.stringify([calls, logRows(env, 'error_report')]).includes(code));
});

test('오류: stack 첫 줄이 메시지면 한 번만 — 긴 메시지도, 화면 메시지 앞 Uncaught도', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  await reportServerError(env, new Error(`예시 긴 메시지 ${'가'.repeat(400)}`), { where: '서버 예시 긴 메시지' });
  assert.equal(calls[0].payload.body.split('Error: 예시 긴 메시지').length - 1, 1);
  await call(env, null, '/api/feedback/error', {
    body: { message: 'Uncaught TypeError: 예시 화면 고장', stack: 'TypeError: 예시 화면 고장\n    at a (/assets/a.js:1:2)', screen: '오늘' },
  });
  const body = calls[1].payload.body;
  assert.equal(body.split('TypeError: 예시 화면 고장').length - 1, 1);
  assert.ok(body.includes('Uncaught TypeError: 예시 화면 고장\n    at a (/assets/a.js:1:2)'), body);
});

test('오류: GitHub이 못 만든 오류(토큰 기한 등)는 그날 다시 부르지 않고, 다음 날 다시 해 본다', async () => {
  const { env } = await setup();
  const calls = mockGithub([401]);
  const report = () => call(env, null, '/api/feedback/error', { body: { message: 'Error: 예시 토큰 기한', screen: '오늘' } }).then(read);
  assert.deepEqual((await report()).data, { ok: true, issue: null, duplicate: false });
  assert.deepEqual((await report()).data, { ok: true, issue: null, duplicate: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(logRows(env, 'error_report').map((r) => r.detail.failed), [true]);
  env.DB.sqlite.prepare("UPDATE log SET at = '2026-11-08T12:00:00+09:00' WHERE action = 'error_report'").run(); // 어제 일로
  assert.deepEqual((await report()).data, { ok: true, issue: 1, duplicate: false });
  assert.equal(calls.length, 2);
});

test('오류: 완료로 닫은 이슈의 오류가 다시 나면 새 이슈(열렸는지는 하루 한 번만 묻는다), 30일 넘은 오류도 새 이슈', async () => {
  const { env } = await setup();
  const calls = mockGithub();
  const github = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init = {}) => {
    if (init.method) return github(url, init);
    asked.push(String(url).split(`${GITHUB.GITHUB_REPO}/`)[1]);
    return Response.json(String(url).endsWith('/issues/1') ? { state: 'closed', state_reason: 'completed' } : { state: 'open' });
  };
  const report = (message) => call(env, null, '/api/feedback/error', { body: { message, screen: '오늘' } }).then(read);
  assert.equal((await report('Error: 예시 되돌아온 버그')).data.issue, 1);
  assert.deepEqual((await report('Error: 예시 되돌아온 버그')).data, { ok: true, issue: 2, duplicate: false }); // 1번은 완료로 닫힘
  assert.deepEqual((await report('Error: 예시 되돌아온 버그')).data, { ok: true, issue: 2, duplicate: true });
  assert.deepEqual((await report('Error: 예시 되돌아온 버그')).data, { ok: true, issue: 2, duplicate: true });
  assert.deepEqual(asked, ['issues/1', 'issues/2']); // 2번이 열린 것을 본 뒤로는 그날 다시 묻지 않는다

  assert.equal((await report('Error: 예시 오래된 오류')).data.issue, 3);
  env.DB.sqlite.prepare("UPDATE log SET at = '2026-10-01T12:00:00+09:00' WHERE id = (SELECT max(id) FROM log WHERE action = 'error_report')").run();
  assert.deepEqual((await report('Error: 예시 오래된 오류')).data, { ok: true, issue: 4, duplicate: false });
  assert.equal(calls.length, 4);
});

test('scrub: 개인 정보 모양은 지우고 보통 글은 그대로', () => {
  assert.equal(scrub('메일 kim.example+1@example.ac.kr 로'), '메일 [이메일] 로');
  assert.equal(scrub('전화01012345678요 / 010 1234 5678 / 02-123-4567'), '전화[전화]요 / [전화] / [전화]');
  assert.equal(scrub('학번 2026-12345, 번호 123456789'), '학번 [번호], 번호 [번호]');
  // 지어낸 번호 꼴: 국가 번호 · 띄어 쓴 학번 · 끊어 쓴 긴 번호(주민등록 · 카드 · 계좌)
  assert.equal(scrub('+82 10-1234-5678, +82-10-9876-5432, +82 2-123-4567'), '[전화], [전화], [전화]');
  assert.equal(scrub('학번 2026 12345'), '학번 [번호]');
  assert.equal(
    scrub('900101-1234567 / 1234-5678-9012-3456 / 1234 5678 9012 3456 / 110-123-456789 / 010 - 1234 - 5678'),
    '[번호] / [번호] / [번호] / [번호] / [번호]',
  );
  assert.equal(scrub('2026-11-22 10:30:15, 2026-11-22T10:30, at line 1234 col 56'), '2026-11-22 10:30:15, 2026-11-22T10:30, at line 1234 col 56');
  // 날짜 둘 · 금액은 번호가 아니다(날짜 꼴이 든 긴 번호는 날짜를 빼고 센다)
  const dates = '예시 2026.11.24 - 2026.11.28 수업, 2026-11-24 2026-11-28, 2026.11.24 13:00 - 2026.11.28 15:00, 가격 1000 25000원';
  assert.equal(scrub(dates), dates);
  assert.equal(scrub('3333-01-1234567 / 2026-11-24 1234 5678 9012'), '[번호] / [번호]');
  assert.equal(
    scrub('webcal://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLE.ics 와 https://example.invalid/a?b=c'),
    '[주소 snu.ac.kr] 와 [주소 example.invalid]', // 주소는 등록 도메인만(맨 앞 이름은 사람 아이디일 수 있다)
  );
  assert.equal(scrub('https://hong-example.tistory.com/12 · https://192.0.2.1:8080/a · https://a.example.co.uk/b'), '[주소 tistory.com] · [주소 IP] · [주소 example.co.uk]');
  assert.equal(scrub('www.example.com/a?token=abc 와 example.invalid/path'), '[주소 example.com] 와 [주소 example.invalid]'); // scheme 없는 주소
  assert.equal(scrub('내 블로그 www.myblog.example 봐 주세요.'), '내 블로그 [주소 myblog.example] 봐 주세요.'); // 경로 없는 www.
  assert.equal(scrub('예시: Node.js/React 공부, Vue.js/Nuxt, index.ts/a'), '예시: Node.js/React 공부, Vue.js/Nuxt, index.ts/a'); // 파일 확장자 뒤 /는 주소가 아님
  assert.equal(scrub(`${ORIGIN}/assets/a.js:1:2`, 'tachyon.example.invalid'), '/assets/a.js:1:2');
  assert.equal(scrub(`at x (${ORIGIN}/assets/FeedbackSheet-B1x2Y3zQ.js:1:2345)`, 'tachyon.example.invalid'), 'at x (/assets/FeedbackSheet-B1x2Y3zQ.js:1:2345)'); // 나눈 화면 파일 이름은 토큰이 아님
  assert.equal(scrub('토큰 a1b2c3d4e5f6a7b8c9d0e1f2 끝'), '토큰 [토큰] 끝');
  assert.equal(scrub('내일 3시 301동 스터디, convertV4MiniflareOptions 오류'), '내일 3시 301동 스터디, convertV4MiniflareOptions 오류');
  assert.equal(scrub('줄\u0000바꿈\u0007\n다음 줄\t탭'), '줄바꿈\n다음 줄\t탭');
  assert.equal(scrub(null), '');
});

test('scrub: 긴 글도 빨리 끝난다(이메일 모양 찾기가 글 길이의 제곱으로 늘지 않게)', () => {
  const started = performance.now();
  scrub(`${'a'.repeat(30000)}@${'b'.repeat(30000)}`);
  assert.ok(performance.now() - started < 500); // 예전 식은 2초쯤
});

test('device: User-Agent를 짧은 이름으로', () => {
  const ua = (value) => device(new Request(ORIGIN, { headers: { 'user-agent': value } }));
  assert.equal(ua(ANDROID), 'Android · Chrome 131');
  assert.equal(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'iOS · Safari 18');
  assert.equal(ua('Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36'), 'Android · 삼성 인터넷 26');
  assert.equal(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Windows · Edge 131');
  // 앱 안 브라우저(인앱) · 웨일 · Chromebook: UA에 Chrome이 들어도 가려 적는다
  assert.equal(ua(`${ANDROID.replace(') AppleWebKit', '; wv) AppleWebKit')};KAKAOTALK 2410560`), 'Android · 카카오톡 2410560');
  assert.equal(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.9.4)'), 'iOS · 네이버 앱 12');
  assert.equal(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Whale/3.28.266.14 Safari/537.36'), 'Windows · 웨일 3');
  assert.equal(ua('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'ChromeOS · Chrome 131');
  assert.equal(ua('curl/8.0'), '? · ?');
});

test('log detail: 길어도 1000자 안의 올바른 JSON', () => {
  const short = packDetail({ kind: 'idea', text: '가'.repeat(5000), n: 3 });
  assert.ok(short.length <= 1000);
  assert.deepEqual(JSON.parse(short), { kind: 'idea', text: '가'.repeat(200), n: 3 });
  const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i]));
  const cut = JSON.parse(packDetail(many));
  assert.equal(cut.cut, true);
  assert.equal(cut.keys.length, 20);
});
