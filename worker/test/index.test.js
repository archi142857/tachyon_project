// worker/index.js 시험 (담당: 서버 세션)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { routeFor, loadModule, moduleMissing, CRONS, ROUTES } from '../index.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';
import { makeSessionCookie } from '../lib/auth.js';
import { forgetLimit } from '../lib/dberror.js';
import { readJson } from '../lib/http.js';

const req = (path, init) => new Request(`https://tachyon.example.invalid${path}`, init);

test('주소 → 번호 파일', () => {
  assert.equal(routeFor('/api/login'), '1_login');
  assert.equal(routeFor('/api/login/callback'), '1_login');
  assert.equal(routeFor('/api/feeds/collect'), '2_collect_ics');
  assert.equal(routeFor('/api/memo/3/save'), '3_memo_popup');
  assert.equal(routeFor('/api/briefing/today'), '4_night');
  assert.equal(routeFor('/api/timetable'), '5_timetable_photo');
  assert.equal(routeFor('/api/feedback'), '6_feedback');
  assert.equal(routeFor('/api/tasks/12'), '7_items');
  assert.equal(routeFor('/api/events'), '7_items');
  assert.equal(routeFor('/api/calendar/1.abc.ics'), '8_calendar_feed');
  assert.equal(routeFor('/api/reminders'), '7_items');
  assert.equal(routeFor('/api/etl/collect'), '9_etl');
  assert.equal(routeFor('/api/together/groups'), '10_together');
  assert.equal(routeFor('/api/admin'), '11_admin');
  assert.equal(routeFor('/api/gcal/sync'), '12_gcal');
  for (const path of ['/mcp', '/oauth/token', '/.well-known/oauth-authorization-server', '/api/ai']) assert.equal(routeFor(path), '13_mcp', path);
  assert.equal(routeFor('/api/activities'), '15_activities');
  assert.equal(routeFor('/api/chat/find'), '16_chat');
  assert.equal(routeFor('/api/loginx'), null);
  assert.equal(routeFor('/'), null);
});

test('번호 파일: 있으면 불러오고, 아직 없으면 null', async () => {
  assert.equal(await loadModule('9_nothing'), null);
  assert.equal(await loadModule('5_does_not_exist_yet'), null);
  for (const name of new Set(ROUTES.map(([, n]) => n))) {
    assert.equal(typeof (await loadModule(name))?.handle, 'function', name); // ROUTES의 번호를 잘못 적으면 여기서 걸린다
  }
  // 있는 번호 파일이 없는 lib을 부르면 '아직 없음'(501)으로 숨기지 않는다(Node 글 모양, 지어낸 경로)
  const notFound = (file, from) => Object.assign(new Error(`Cannot find module '${file}' imported from ${from}`), { code: 'ERR_MODULE_NOT_FOUND' });
  assert.equal(moduleMissing(notFound('/w/5_does_not_exist_yet.js', '/w/index.js'), '5_does_not_exist_yet'), true);
  assert.equal(moduleMissing(notFound('/w/lib/nope.js', '/w/5_timetable_photo.js'), '5_timetable_photo'), false);
  assert.equal(moduleMissing(new Error('예시 오류'), '5_timetable_photo'), false);
});

test('/api/health는 DB 표 수, 모르는 주소는 404', async () => {
  const env = makeEnv();
  const health = await (await worker.fetch(req('/api/health'), env, makeCtx())).json();
  assert.equal(health.ok, true);
  assert.equal(health.tables, readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').match(/^CREATE TABLE/gm).length); // 가짜 D1은 schema.sql 그대로
  assert.equal((await worker.fetch(req('/api/nothing'), env, makeCtx())).status, 404);
  assert.equal((await worker.fetch(req('/week'), env, makeCtx())).status, 404); // 화면 파일은 web/(assets)이 먼저 낸다
  // APP_SECRET이 16자보다 짧으면 lib/secret.js가 받지 않는다 → 넣지 않은 것으로 보인다(값은 안 보임)
  const short = await (await worker.fetch(req('/api/health'), makeEnv({ APP_SECRET: 'short-예시' }), makeCtx())).json();
  assert.ok(short.missing.includes('APP_SECRET'));
  assert.ok(!health.missing.includes('APP_SECRET'));
});

test('/api/health는 아직 안 넣은 비밀값 이름만 알려 준다(값은 안 보임)', async () => {
  const data = await (await worker.fetch(req('/api/health'), makeEnv({ GOOGLE_CLIENT_ID: 'example-id' }), makeCtx())).json();
  assert.deepEqual(data.missing, ['GOOGLE_CLIENT_SECRET', 'ANTHROPIC_API_KEY', 'GITHUB_TOKEN']);
  assert.ok(!JSON.stringify(data).includes('example-id'));
  assert.equal(data.ai_keys, 0);
  // 둘째 키(팀원끼리 API 나눠 쓰기, 11-17): 개수만 보이고 값은 안 보인다
  const two = await (await worker.fetch(req('/api/health'), makeEnv({ ANTHROPIC_API_KEY: 'example-key-one', ANTHROPIC_API_KEY_2: 'example-key-two' }), makeCtx())).json();
  assert.equal(two.ai_keys, 2);
  assert.ok(!JSON.stringify(two).includes('example-key'));
});

test('번호 파일이 없으면 501, 다른 사이트의 쓰기 요청은 403, 로그인 없으면 user = null', async () => {
  const env = makeEnv();
  ROUTES.push(['/api/zz-example', '9_nothing']); // 아직 없는 번호 파일로 가는 주소(지어낸 예시)
  try {
    assert.equal((await worker.fetch(req('/api/zz-example'), env, makeCtx())).status, 501);
  } finally {
    ROUTES.pop();
  }
  const evil = await worker.fetch(req('/api/feeds', { method: 'PUT', headers: { origin: 'https://evil.example' }, body: '{}' }), env, makeCtx());
  assert.equal(evil.status, 403);
  assert.equal((await worker.fetch(req('/api/feeds'), env, makeCtx())).status, 401);
  assert.equal((await worker.fetch(req('/api/memo'), env, makeCtx())).status, 401); // AI 세션 파일도 user = null을 받는다
});

test('번호 파일이 던진 오류는 500 JSON으로 감싼다', async () => {
  const env = makeEnv();
  const user = await addTestUser(env);
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/FROM users/.test(sql)) return realPrepare(sql); // 로그인 확인은 되고, 번호 파일의 DB 일에서 던진다
    throw new Error('예시 DB 고장');
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const res = await worker.fetch(req('/api/feeds', { headers: { cookie } }), env, makeCtx());
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: '서버에서 오류가 났어요. 잠시 후 다시 시도해 주세요' });
    // 주소창으로 연 흐름(구글 캘린더 연결 등)이면 JSON 글자 대신 짧은 안내 화면
    const page = await worker.fetch(req('/api/feeds', { headers: { cookie, 'sec-fetch-mode': 'navigate' } }), env, makeCtx());
    assert.equal(page.status, 500);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(await page.text(), /서버에서 오류가 났어요/);
  } finally {
    console.error = realError;
  }
});

test('로그인 확인(users 읽기)이 D1 한도에 걸리면 401(로그인이 풀림) 대신 503과 안내 글', async () => {
  const env = makeEnv();
  const user = await addTestUser(env);
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/FROM users/.test(sql)) throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit. 예시");
    return realPrepare(sql);
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const me = await worker.fetch(req('/api/login/me', { headers: { cookie } }), env, makeCtx());
    assert.equal(me.status, 503);
    assert.equal((await me.json()).code, 'db_limit');
    assert.equal(me.headers.get('access-control-allow-origin'), null); // Tachyon 화면 주소에는 CORS를 붙이지 않는다
    assert.equal((await worker.fetch(req('/api/login/me'), env, makeCtx())).status, 401); // 쿠키가 없으면 그대로 401
    // 개발자 보기도: 로그인한 사람은 '없는 주소'(404) 대신 503, 쿠키가 없으면 그대로 404로 숨긴다
    assert.equal((await worker.fetch(req('/api/admin/summary', { headers: { cookie } }), env, makeCtx())).status, 503);
    assert.equal((await worker.fetch(req('/api/admin/summary'), env, makeCtx())).status, 404);
    // AI 앱이 다른 곳에서 부르는 주소(/mcp)는 이 안내에도 CORS 머리글이 붙는다(브라우저에서 도는 AI 앱도 글을 읽게)
    const mcp = await worker.fetch(req('/mcp', { method: 'POST', headers: { cookie, origin: 'https://ai.example.invalid' }, body: '{}' }), env, makeCtx());
    assert.equal(mcp.status, 503);
    assert.equal(mcp.headers.get('access-control-allow-origin'), '*');
  } finally {
    forgetLimit();
    console.error = realError;
  }
});

test('쓰기 뒤 구글 캘린더 보내기: 일정 쓰기만 부르고, 할 일 · 메모 · 폰 캘린더 쓰기는 안 부른다(gcal 표를 안 읽음)', async () => {
  const env = makeEnv();
  const user = await addTestUser(env);
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  const sqls = [];
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => (sqls.push(sql), realPrepare(sql));
  const post = async (path, body) => {
    const ctx = makeCtx();
    const res = await worker.fetch(req(path, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) }), env, ctx);
    await ctx.settle();
    return res.status;
  };
  assert.equal(await post('/api/tasks', { title: '예시 할 일' }), 201);
  assert.equal(await post('/api/memo', { text: '예시 메모' }), 200); // 메모 쓰기는 memos만 바꾼다(저장 /save만 일정을 넣음)
  assert.equal(await post('/api/feeds/device', { events: [] }), 200); // 폰 캘린더 일정은 구글에 보내지 않는다
  assert.ok(!sqls.some((s) => /FROM gcal\b/.test(s)));
  assert.equal(await post('/api/events', { title: '예시 일정', start: '2026-11-25T10:00:00+09:00' }), 201);
  assert.ok(sqls.some((s) => /FROM gcal\b/.test(s)));
});

test('readJson: 한도보다 큰 본문은 끝까지 받지 않고 null', async () => {
  const post = (body, headers) => new Request('https://tachyon.example.invalid/api/x', { method: 'POST', body, headers });
  assert.deepEqual(await readJson(post('{"title":"예시"}')), { title: '예시' });
  assert.equal(await readJson(post('{"title":"예시"}', { 'content-length': String(64 * 1024 * 3 + 1) })), null); // 길이만 보고 거른다
  assert.equal(await readJson(post(JSON.stringify('가'.repeat(70 * 1024)))), null); // 길이를 안 밝혀도 한도에서 멈춘다
  assert.deepEqual(await readJson(post(JSON.stringify('가'.repeat(60 * 1024)))), '가'.repeat(60 * 1024)); // 한도 안이면 한국어도 그대로
  assert.equal(await readJson(post('{망가진')), null);
});

test('D1 쪽 사정(무료 하루 한도·바쁨)은 503과 안내 글, 오류 보고는 주소와 상관없이 \'서버 D1\' 하나로', async () => {
  const env = makeEnv({ GITHUB_TOKEN: '예시-토큰', GITHUB_REPO: 'example/tachyon-예시' }); // 지어낸 값, 아래 fetch가 GitHub 대신 받는다
  const user = await addTestUser(env);
  const cookie = (await makeSessionCookie(env, user.id)).split(';')[0];
  const realPrepare = env.DB.prepare.bind(env.DB);
  let message = '';
  env.DB.prepare = (sql) => {
    if (/FROM users/.test(sql)) return realPrepare(sql);
    throw new Error(message);
  };
  const jobs = [];
  const ctx = { ...makeCtx(), waitUntil: (p) => jobs.push(p) };
  const realError = console.error;
  console.error = () => {};
  const titles = []; // 오류 보고(6_feedback)가 만들려던 GitHub 이슈 제목
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init = {}) => {
    if (init.method !== 'POST') return Response.json([]); // 열린 이슈 찾기: 없음
    titles.push(JSON.parse(init.body).title);
    return Response.json({ number: 1 }, { status: 201 });
  };
  try {
    message = "D1_ERROR: Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan 예시";
    const res = await worker.fetch(req('/api/feeds', { headers: { cookie } }), env, ctx);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'db_limit');
    message = 'D1_ERROR: Network connection lost. 예시';
    const busy = await worker.fetch(req('/api/feeds', { headers: { cookie } }), env, ctx);
    assert.equal(busy.status, 503);
    assert.equal((await busy.json()).code, 'db_busy');
    await Promise.all(jobs);
    assert.ok(titles.length > 0 && titles.every((t) => t.includes('서버 D1') && !t.includes('/api/feeds')), titles.join(' | '));
    const health = await (await worker.fetch(req('/api/health'), { ...env, DB: { prepare: () => { throw new Error(message); } } }, makeCtx())).json();
    assert.equal(health.problem, 'busy');
    // 한도에 걸린 날엔 health의 작은 읽기가 지나가도: 이 Worker가 10분 안에 본 한도 오류를 같이 알린다
    const fine = { ...env, DB: { prepare: realPrepare } };
    const seen = await worker.fetch(req('/api/health'), fine, makeCtx());
    assert.equal(seen.status, 503);
    const body = await seen.json();
    assert.deepEqual([body.ok, body.problem, typeof body.tables], [false, 'limit', 'number']);
    assert.match(body.seen, /\+09:00$/);
    forgetLimit();
    assert.equal((await worker.fetch(req('/api/health'), fine, makeCtx())).status, 200);
  } finally {
    forgetLimit();
    console.error = realError;
    globalThis.fetch = realFetch;
  }
});

test('/api/health: D1이 답하지 않으면 503과 오류 글 첫 줄(긴 숫자는 지움)', async () => {
  const env = makeEnv();
  env.DB.prepare = () => {
    throw new Error('D1_ERROR: 예시 한도 초과 1234567890\n두 번째 줄');
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const res = await worker.fetch(req('/api/health'), env, makeCtx());
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.db, 'D1_ERROR: 예시 한도 초과 #');
    assert.ok(Array.isArray(data.missing));
  } finally {
    console.error = realError;
  }
});

test('Cron: wrangler.toml과 같은 목록, 처리할 파일이 없으면 건너뛴다', async () => {
  const toml = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  const crons = JSON.parse(/crons\s*=\s*(\[[^\]]*\])/.exec(toml)[1]);
  assert.deepEqual(crons.sort(), Object.keys(CRONS).sort());
  const realLog = console.log;
  const logs = [];
  console.log = (...args) => logs.push(args.join(' '));
  CRONS['1 1 1 1 *'] = '9_nothing'; // 처리할 번호 파일이 아직 없는 Cron(지어낸 예시)
  try {
    await worker.scheduled({ cron: '0 0 1 1 *' }, makeEnv(), makeCtx()); // 모르는 Cron: 오류 없이 끝
    await worker.scheduled({ cron: '1 1 1 1 *' }, makeEnv(), makeCtx());
    assert.ok(logs.some((l) => l.includes('9_nothing')), logs.join(' | ')); // 오류 없이 건너뛰었다고 남김
  } finally {
    delete CRONS['1 1 1 1 *'];
    console.log = realLog;
  }
});

test('Cron: 번호 파일의 scheduled가 던지면 오류 보고(cron …)를 보내고 다시 던진다(Cloudflare가 실패로 적게)', async () => {
  const env = makeEnv();
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/\blog\b/.test(sql)) return realPrepare(sql); // 오류 보고(6_feedback)의 log 읽기 · 쓰기는 된다
    throw new Error('예시 고장');
  };
  const ctx = makeCtx();
  const realError = console.error;
  console.error = () => {};
  CRONS['2 2 2 2 *'] = '4_night'; // 지어낸 Cron
  try {
    await assert.rejects(worker.scheduled({ cron: '2 2 2 2 *' }, env, ctx), /예시 고장/);
    await ctx.settle();
    const reports = env.DB.sqlite.prepare("SELECT detail FROM log WHERE action = 'error_report'").all().map((r) => r.detail);
    assert.ok(reports.some((d) => d.includes('"where":"cron 2 2 2 2 *"')), reports.join(' | '));
  } finally {
    delete CRONS['2 2 2 2 *'];
    console.error = realError;
  }
});

test('앱 링크(11-28): assetlinks.json은 wrangler 지문을 싣고, /j/<코드>는 웹 받기 화면으로', async () => {
  const env = makeEnv({ ANDROID_CERT_SHA256: 'AA:BB, CC:DD' });
  const links = await (await worker.fetch(req('/.well-known/assetlinks.json'), env, makeCtx())).json();
  assert.equal(links[0].target.package_name, 'com.tachyonproject.app');
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, ['AA:BB', 'CC:DD']);
  const toml = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /ANDROID_CERT_SHA256 = "([0-9A-F]{2}:){31}[0-9A-F]{2}/); // 지문이 빠지면 폰이 링크를 앱에 안 준다
  assert.match(toml, /"\/j\/\*"/); // 정적 파일보다 워커가 먼저 받게
  const res = await worker.fetch(req('/j/abcd1234'), env, makeCtx());
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://tachyon.example.invalid/?join=abcd1234');
  assert.equal((await worker.fetch(req('/j/x'), env, makeCtx())).status, 404); // 짧거나 이상한 코드는 그냥 없는 주소
  const app = await worker.fetch(req('/app'), makeEnv({ GITHUB_REPO: 'team/repo' }), makeCtx());
  assert.equal(app.headers.get('location'), 'https://github.com/team/repo/releases/download/%EC%95%B1-%EC%8B%9C%ED%97%98%ED%8C%90/tachyon.apk'); // 앱 받기 한 주소
  assert.match(toml, /"\/app"\]/);
});
