// 1_login.js 시험 (담당: 서버 세션). 구글 응답은 가짜, 사람은 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../index.js';
import { safeNext } from '../1_login.js';
import { makeEnv, makeCtx } from './helpers/server.js';
import { forgetLimit } from '../lib/dberror.js';

const ORIGIN = 'https://tachyon.example.invalid';
const CLIENT_ID = 'example-client.apps.googleusercontent.com';

const realFetch = globalThis.fetch;
let tokenReply; // 가짜 구글 토큰 주소가 돌려줄 것
let tokenRequests = [];
test.before(() => {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url !== 'https://oauth2.googleapis.com/token') return new Response('unexpected', { status: 599 });
    tokenRequests.push(Object.fromEntries(new URLSearchParams(String(init.body))));
    return tokenReply();
  };
});
test.after(() => {
  globalThis.fetch = realFetch;
});

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
function idToken(claims) {
  return `${b64({ alg: 'RS256' })}.${b64(claims)}.signature`;
}
function googleSays(claims, status = 200) {
  tokenReply = () =>
    status === 200 ? Response.json({ access_token: 'x', id_token: idToken(claims), token_type: 'Bearer' }) : new Response('bad', { status });
}
const goodClaims = (extra = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  exp: Math.floor(Date.now() / 1000) + 3600,
  sub: '1000000000000000000001',
  email: 'Student@Example.invalid',
  email_verified: true,
  name: '예시 학생',
  ...extra,
});

const env = () => makeEnv({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'example-secret' });
const call = (e, path, init = {}, ctx = makeCtx()) => worker.fetch(new Request(`${ORIGIN}${path}`, { redirect: 'manual', ...init }), e, ctx);
const cookiesOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]);

async function login(e, { next = '/week', claims = goodClaims(), status = 200, tamperState = false, ctx } = {}) {
  const start = await call(e, `/api/login?next=${encodeURIComponent(next)}`);
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get('location'));
  const flowCookie = cookiesOf(start)[0];
  googleSays(claims, status);
  const state = tamperState ? 'wrong' : google.searchParams.get('state');
  const back = await call(e, `/api/login/callback?code=example-code&state=${state}`, { headers: { cookie: flowCookie } }, ctx);
  return { start, google, back };
}

test('로그인 시작: 구글로 보내고, 범위는 이름·이메일만', async () => {
  const e = env();
  const { google, start } = await login(e);
  assert.equal(google.origin + google.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(google.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(google.searchParams.get('scope'), 'openid email profile');
  assert.equal(google.searchParams.get('redirect_uri'), `${ORIGIN}/api/login/callback`);
  assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
  assert.match(start.headers.get('set-cookie'), /^tachyon_oauth=.+; Path=\/api\/login; Max-Age=600; HttpOnly; Secure; SameSite=Lax/);
});

test('구글에서 돌아오면 users 행을 만들고 로그인 쿠키를 주고 next로 보낸다', async () => {
  const e = env();
  tokenRequests = [];
  const ctx = makeCtx();
  const asked = [];
  const realPrepare = e.DB.prepare.bind(e.DB);
  e.DB.prepare = (sql) => (asked.push(sql), realPrepare(sql));
  const { back } = await login(e, { ctx });
  e.DB.prepare = realPrepare;
  assert.ok(!asked.some((sql) => sql.includes('SELECT created_at FROM users')), '쿠키에는 방금 받은 가입 시각을 쓴다(users를 다시 읽지 않음)');
  assert.equal(back.status, 302);
  assert.equal(back.headers.get('location'), `${ORIGIN}/week`);
  const cookies = cookiesOf(back);
  assert.ok(cookies.some((c) => c.startsWith('tachyon_session=') && c.length > 30));
  assert.ok(cookies.includes('tachyon_oauth='));
  assert.equal(tokenRequests[0].grant_type, 'authorization_code');
  assert.equal(tokenRequests[0].code, 'example-code');
  assert.ok(tokenRequests[0].code_verifier.length >= 43);

  const user = await e.DB.prepare('SELECT * FROM users').first();
  assert.equal(user.google_sub, '1000000000000000000001');
  assert.equal(user.email, 'student@example.invalid'); // 소문자로
  assert.equal(user.name, '예시 학생');
  assert.match(user.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/);
  await ctx.settle(); // login 기록은 응답 뒤(waitUntil)에 쓴다
  assert.equal((await e.DB.prepare("SELECT count(*) n FROM log WHERE action = 'login'").first()).n, 1);

  // 내 정보 → 첫 설정 필요
  const session = cookies.find((c) => c.startsWith('tachyon_session='));
  const me = await (await call(e, '/api/login/me', { headers: { cookie: session } })).json();
  assert.deepEqual(me, { ok: true, user: { id: user.id, email: 'student@example.invalid', name: '예시 학생', dept: null, year: null, entry: null }, needsSetup: true });
});

test('다시 로그인하면 같은 사람(google_sub로 찾음), 이메일·이름만 새로', async () => {
  const e = env();
  const { back } = await login(e);
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  const first = await e.DB.prepare('SELECT id FROM users').first();
  const setup = await call(e, '/api/login/me', { method: 'PUT', headers: { cookie: session, origin: ORIGIN }, body: JSON.stringify({ dept: '예시학과', year: 2 }) });
  assert.equal(setup.status, 200);
  e.DB.sqlite.prepare("INSERT INTO memos (user_id, text) VALUES (?, '예시 메모')").run(first.id);
  await login(e, { claims: goodClaims({ name: '예시 학생(바뀐 이름)', email: 'new@example.invalid' }) });
  await login(e, { claims: goodClaims({ sub: '1000000000000000000002', email: 'other@example.invalid' }) });
  const rows = (await e.DB.prepare('SELECT * FROM users ORDER BY id').all()).results;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '예시 학생(바뀐 이름)');
  assert.equal(rows[0].email, 'new@example.invalid');
  // 같은 줄을 고친다: 지우고 새로 넣으면 번호가 바뀌고 학과 · 학년과 그 사람 자료(ON DELETE CASCADE)가 사라진다
  assert.deepEqual([rows[0].id, rows[0].dept, rows[0].year], [first.id, '예시학과', 2]);
  assert.equal(e.DB.sqlite.prepare('SELECT count(*) n FROM memos WHERE user_id = ?').get(first.id).n, 1);
});

test('첫 설정(학과·학년) 저장, 잘못된 값은 400', async () => {
  const e = env();
  const { back } = await login(e);
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  const put = (body) => call(e, '/api/login/me', { method: 'PUT', headers: { cookie: session, origin: ORIGIN }, body: JSON.stringify(body) });

  const bad = await put({ dept: '예시학과', year: 12 });
  assert.equal(bad.status, 400);
  // 글 · 숫자가 아닌 값은 '[object Object]' · 1로 저장하지 않고 400
  for (const body of [{ dept: {}, year: 2 }, { dept: ['예시학과'], year: 2 }, { dept: '예시학과', year: true }, { dept: '예시학과', year: [2] }]) {
    assert.equal((await put(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(e, '/api/login/me', { method: 'POST', headers: { cookie: session, origin: ORIGIN } })).status, 405);
  const ok = await (await put({ dept: '예시학과', year: 2 })).json();
  assert.equal(ok.needsSetup, false);
  assert.equal(ok.user.dept, '예시학과');
  assert.equal(ok.user.year, 2);
  const kst = new Date(Date.now() + 9 * 3600e3);
  const schoolYear = kst.getUTCMonth() < 2 ? kst.getUTCFullYear() - 1 : kst.getUTCFullYear();
  assert.equal(ok.user.entry, schoolYear - 2 + 1); // 옛 화면이 보낸 학년 → 학번을 거꾸로 센다

  // 학번(11-28): 그대로 두고 학년은 부를 때마다 센다 — 해가 바뀌어도 학번이 밀리지 않는다
  assert.equal((await put({ dept: '예시학과', entry: 1949 })).status, 400);
  assert.equal((await put({ dept: '예시학과', entry: '스물다섯' })).status, 400);
  const byEntry = await (await put({ dept: '예시학과', entry: 2025 })).json();
  assert.equal(byEntry.user.entry, 2025);
  const row = await e.DB.prepare('SELECT entry, year FROM users').first();
  assert.equal(row.entry, 2025);
  const { publicUser } = await import('../1_login.js');
  assert.equal(publicUser(row, new Date('2026-11-28T00:00:00+09:00')).year, 2);
  assert.equal(publicUser(row, new Date('2027-02-28T00:00:00+09:00')).year, 2); // 학년도는 3월에 바뀐다
  assert.equal(publicUser(row, new Date('2027-03-02T00:00:00+09:00')).year, 3);
  assert.equal(publicUser({ ...row, entry: 2010 }, new Date('2027-03-02T00:00:00+09:00')).year, 8);
  assert.equal(publicUser({ ...row, entry: null, year: 3 }).year, 3); // 학번이 없는 옛 줄은 저장한 학년 그대로
  const keep = await (await put({ dept: '다른학과' })).json(); // 학과만 바꾸면 학번은 그대로
  assert.equal(keep.user.entry, 2025);
});

test('실패하면 화면으로 돌려보내며 login_error를 붙인다', async () => {
  const cases = [
    [{ tamperState: true }, 'state'],
    [{ status: 400 }, 'google'],
    [{ claims: goodClaims({ email_verified: false }) }, 'email'],
    [{ claims: goodClaims({ sub: undefined }) }, 'email'],
    [{ claims: goodClaims({ aud: 'someone-else' }) }, 'google'],
    [{ claims: goodClaims({ iss: 'https://evil.example' }) }, 'google'],
    [{ claims: goodClaims({ exp: Math.floor(Date.now() / 1000) - 60 }) }, 'google'], // 기한이 지난 ID 토큰
    [{ claims: goodClaims({ exp: undefined }) }, 'google'], // 기한이 없는 ID 토큰
  ];
  for (const [opts, reason] of cases) {
    const e = env();
    const ctx = makeCtx();
    const { back } = await login(e, { ...opts, ctx });
    assert.equal(back.status, 302, reason);
    const target = new URL(back.headers.get('location'));
    assert.equal(target.searchParams.get('login_error'), reason, JSON.stringify(opts));
    assert.equal((await e.DB.prepare('SELECT count(*) n FROM users').first()).n, 0);
    // 구글 토큰 교환 실패(비밀값이 틀어지면 모든 로그인이 여기서 막힌다)는 오류 보고로 남는다(GitHub 토큰이 없어 log에만)
    await ctx.settle();
    const reports = (await e.DB.prepare("SELECT count(*) n FROM log WHERE action = 'error_report'").first()).n;
    assert.equal(reports, reason === 'google' ? 1 : 0, JSON.stringify(opts));
  }

  const e = env();
  const cancelled = await call(e, '/api/login/callback?error=access_denied');
  assert.equal(new URL(cancelled.headers.get('location')).searchParams.get('login_error'), 'denied');
  // 취소가 아닌 구글 오류(잠깐 안 됨 등)는 '취소했어요'가 아니라 google
  const googleDown = await call(e, '/api/login/callback?error=temporarily_unavailable');
  assert.equal(new URL(googleDown.headers.get('location')).searchParams.get('login_error'), 'google');

  const noConfig = await call(makeEnv(), '/api/login');
  assert.equal(new URL(noConfig.headers.get('location')).searchParams.get('login_error'), 'config');
  // APP_SECRET이 없어도 날 JSON 500이 아니라 config 안내
  const noSecret = await call(makeEnv({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'example-secret', APP_SECRET: '' }), '/api/login');
  assert.equal(new URL(noSecret.headers.get('location')).searchParams.get('login_error'), 'config');

  // AI 앱 연결(/oauth/…)로 가던 로그인이 실패하면 거기로 돌아가지 않고(곧바로 다시 구글로 감) 첫 화면에서 안내
  const { back: aiBack } = await login(env(), { next: '/oauth/authorize?client_id=example', status: 400 });
  assert.equal(aiBack.headers.get('location'), `${ORIGIN}/?login_error=google`);
});

test('DB가 실패하면(무료 하루 한도 등) JSON 500 대신 login_error로 돌려보내고 이슈로 보고한다', async () => {
  const limit = "D1_ERROR: Your account has exceeded D1's free tier daily row read limit. 예시";
  for (const [message, reason, title] of [[limit, 'db_limit', '[오류] 서버 D1: '], ['예시 DB 고장', 'server', '[오류] 서버 GET /api/login/callback: ']]) {
    const e = Object.assign(env(), { GITHUB_TOKEN: 'test-token-example', GITHUB_REPO: 'example/tachyon-example' });
    const realPrepare = e.DB.prepare.bind(e.DB);
    e.DB.prepare = (sql) => {
      if (/INSERT INTO users/.test(sql)) throw new Error(message);
      return realPrepare(sql);
    };
    const realError = console.error;
    console.error = () => {};
    const google = globalThis.fetch;
    const issues = []; // 가짜 GitHub에 만든 이슈
    globalThis.fetch = async (input, init = {}) => {
      if (String(input) !== 'https://api.github.com/repos/example/tachyon-example/issues') return google(input, init);
      issues.push(JSON.parse(init.body));
      return Response.json({ number: issues.length, html_url: 'https://github.com/example/tachyon-example/issues/1' }, { status: 201 });
    };
    try {
      const ctx = makeCtx();
      const { back } = await login(e, { ctx });
      assert.equal(back.status, 302, reason);
      assert.equal(new URL(back.headers.get('location')).searchParams.get('login_error'), reason);
      assert.ok(!back.headers.getSetCookie().some((c) => c.startsWith('tachyon_session=')), '로그인 쿠키는 없다');
      await ctx.settle(); // 보고는 응답 뒤(waitUntil)에 간다
      assert.equal(issues.length, 1, reason);
      assert.ok(issues[0].title.startsWith(title), issues[0].title);
    } finally {
      console.error = realError;
      globalThis.fetch = google;
      forgetLimit();
    }
  }
});

test('로그아웃은 쿠키를 지우고, 로그인 없이 내 정보는 401', async () => {
  const e = env();
  const out = await call(e, '/api/login/logout', { method: 'POST', headers: { origin: ORIGIN } });
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie'), /^tachyon_session=; .*Max-Age=0/);
  assert.equal((await call(e, '/api/login/me')).status, 401);
});

test('돌아갈 곳은 이 사이트 안의 경로만', () => {
  assert.equal(safeNext('/week?x=1'), '/week?x=1');
  assert.equal(safeNext('/oauth/authorize?client_id=a&state=b'), '/oauth/authorize?client_id=a&state=b');
  // 탭 · 줄바꿈은 URL이 지워 '//evil.example'(남의 사이트)이 된다
  for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '/\r\n/evil.example', '/api/login', '/./api/login', '/api\\login', 'week']) {
    assert.equal(safeNext(bad), '/', String(bad));
  }
});

test('이미 로그인돼 있으면 콜백이 실패해도(같은 콜백이 두 번 오는 아이폰 홈 화면 앱) 오류 없이 돌아간다', async () => {
  const e = env();
  const { back } = await login(e, { next: '/week' });
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  // 두 번째 콜백: 흐름 쿠키는 이미 지워졌고, 구글은 쓴 code에 invalid_grant
  googleSays(goodClaims(), 400);
  const again = await call(e, '/api/login/callback?code=example-code&state=old', { headers: { cookie: session } });
  assert.equal(again.status, 302);
  const target = new URL(again.headers.get('location'));
  assert.equal(target.pathname, '/');
  assert.equal(target.searchParams.get('login_error'), null);
  assert.ok(!cookiesOf(again).some((c) => c.startsWith('tachyon_session=')), '로그인 쿠키는 그대로 둔다');
  // 로그인 안 된 사람에게는 그대로 오류를 알린다
  const stranger = await call(e, '/api/login/callback?code=example-code&state=old');
  assert.equal(new URL(stranger.headers.get('location')).searchParams.get('login_error'), 'state');
});

test('계정 지우기: confirm이 있어야 하고, 내 줄·시간표 사진·새 소식만 모두 지우고 로그아웃', async () => {
  const photos = new Map([...'abefg'].map((n) => [`timetable/1/${n}.jpg`, 1]).concat([['timetable/2/c.jpg', 1], ['timetable/10/d.jpg', 1], ['news/1/state.json', 1], ['news/1/prefs.json', 1], ['news/2/state.json', 1], ['news/10/state.json', 1]]));
  const PHOTOS = {
    // R2처럼 한 쪽씩(여기선 2개): 남은 것이 있으면 truncated와 cursor(그 쪽 마지막 열쇠)를 준다 → 여러 쪽을 다 지우는지 본다
    list: async ({ prefix, cursor = '' }) => {
      const keys = [...photos.keys()].filter((k) => k.startsWith(prefix) && k > cursor).sort();
      const page = keys.slice(0, 2);
      return { objects: page.map((key) => ({ key })), truncated: keys.length > 2, cursor: keys.length > 2 ? page.at(-1) : undefined };
    },
    delete: async (keys) => [].concat(keys).forEach((k) => photos.delete(k)),
  };
  const e = makeEnv({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'example-secret', PHOTOS });
  const { back } = await login(e); // 사용자 1
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  const other = await e.DB.prepare("INSERT INTO users (google_sub, email) VALUES ('sub-other', 'other@example.invalid') RETURNING id").first();
  assert.equal(other.id, 2);
  // 같이 쓰기: 사용자 1이 방장인 그룹 1(둘 다 멤버)과 그 안의 모임, 서로 친구
  e.DB.sqlite.exec(`INSERT INTO groups (id, name, owner_id) VALUES (1, '예시 그룹', 1);
    INSERT INTO meets (id, group_id, title, from_date, to_date, day_start, day_end, created_by) VALUES (1, 1, '예시 모임', '2026-11-10', '2026-11-12', 9, 18, 1);
    INSERT INTO friends (user_id, friend_id) VALUES (1, 2), (2, 1);
    INSERT INTO friend_requests (from_id, to_id) VALUES (1, 2), (2, 1);`);
  for (const id of [1, 2]) {
    const run = (sql) => e.DB.sqlite.prepare(sql).run(id);
    run("INSERT INTO feeds (user_id, kind, url) VALUES (?, 'etl', 'v1.example.sealed')");
    run("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '예시 일정', '2026-11-10T10:00:00+09:00', 'memo', 'memo:1')");
    run("INSERT INTO tasks (user_id, title, source, ext_id) VALUES (?, '예시 할 일', 'memo', 'memo:2')");
    run("INSERT INTO memos (user_id, text) VALUES (?, '예시 메모')");
    run("INSERT INTO briefings (user_id, date, text) VALUES (?, '2026-11-10', '{}')");
    run("INSERT INTO log (user_id, action) VALUES (?, 'popup_save')");
    run("INSERT INTO etl (user_id, token) VALUES (?, 'v1.example.sealed')");
    run("INSERT INTO etl_items (user_id, kind, course, title, ext_id) VALUES (?, 'notice', '예시 과목', '예시 공지', 'notice-1')");
    run("INSERT INTO gcal (user_id, refresh, hook, error) VALUES (?, 'v1.example.sealed', 'https://tachyon.example.invalid', 'reconnect')"); // reconnect = 구글을 부르지 않고 끊는다
    run("INSERT INTO gcal_gone (user_id, gcal_id) VALUES (?, 'tc-example')");
    run("INSERT INTO ai_links (user_id, client) VALUES (?, '예시 AI 앱')");
    run("INSERT INTO study (user_id, course_id, course) VALUES (?, 'example-course', '예시 과목')");
    run("INSERT INTO profiles (user_id, friend_code, nickname) VALUES (?1, 'EXAMPLE' || ?1, '예시 별명 ' || ?1)"); // 지우는 목록 밖(users ON DELETE CASCADE)
    run('INSERT INTO group_members (group_id, user_id) VALUES (1, ?)');
    run("INSERT INTO invites (code, kind, user_id, group_id, expires_at) VALUES ('example-invite-' || ?1, 'group', ?1, 1, '2026-11-20T00:00:00+09:00')");
    run("INSERT INTO meet_marks (meet_id, user_id, slot, state) VALUES (1, ?, '2026-11-10T09:00', 'free')");
  }
  const del = (body) => call(e, '/api/login/me', { method: 'DELETE', headers: { origin: ORIGIN, cookie: session }, body: body && JSON.stringify(body) });
  assert.equal((await del()).status, 400);
  assert.equal((await del({ confirm: 'yes' })).status, 400);
  const res = await del({ confirm: true });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /^tachyon_session=; .*Max-Age=0/);
  assert.equal((await res.json()).gcalLeft, true); // 'reconnect'라 구글에서 못 지운 Tachyon 일정(gcal_gone)이 남음 → 화면이 직접 지우라고 알린다

  const left = (table) => e.DB.sqlite.prepare(`SELECT user_id, count(*) n FROM ${table} GROUP BY user_id ORDER BY user_id`).all().map((r) => [r.user_id, r.n]);
  const tables = ['feeds', 'events', 'tasks', 'memos', 'briefings', 'etl', 'etl_items', 'gcal', 'gcal_gone', 'ai_links', 'study', 'profiles', 'group_members', 'invites', 'meet_marks'];
  for (const table of tables) assert.deepEqual(left(table), [[2, 1]], table);
  // user_id 칸이 있는 모든 표 + 다른 이름으로 사람을 가리키는 칸: 사용자 1의 줄이 없다(지우는 목록에서 표 하나가 빠져도 알아채게)
  const withUser = e.DB.sqlite.prepare("SELECT name FROM sqlite_master m WHERE type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name = 'user_id')").all();
  const pointers = [...withUser.map((r) => [r.name, 'user_id']), ['friends', 'friend_id'], ['friend_requests', 'from_id'], ['friend_requests', 'to_id'], ['groups', 'owner_id'], ['meets', 'created_by']];
  for (const [table, column] of pointers) assert.equal(e.DB.sqlite.prepare(`SELECT count(*) n FROM "${table}" WHERE ${column} = 1`).get().n, 0, `${table}.${column}`);
  assert.deepEqual(e.DB.sqlite.prepare('SELECT id, owner_id FROM groups').all().map((r) => [r.id, r.owner_id]), [[1, 2]]); // 방장은 남은 멤버에게
  assert.deepEqual(e.DB.sqlite.prepare('SELECT id FROM users').all().map((r) => r.id), [2]);
  assert.deepEqual(e.DB.sqlite.prepare('SELECT user_id, action FROM log ORDER BY id').all().map((r) => [r.user_id, r.action]), [[2, 'popup_save'], [null, 'account_delete']]);
  assert.deepEqual([...photos.keys()], ['timetable/2/c.jpg', 'timetable/10/d.jpg', 'news/2/state.json', 'news/10/state.json']); // eTL 새 소식(17_news.js)도 내 것만
  // 지운 뒤 같은 쿠키는 로그인 안 된 것
  assert.equal((await call(e, '/api/login/me', { headers: { cookie: session } })).status, 401);
});

test('앱 로그인: 브라우저에는 세션을 주지 않고 앱으로 표를 넘긴다. 표는 확인값을 아는 앱만 쓴다', async () => {
  const e = env();
  const v = 'example-app-secret-0123456789';
  const check = createHash('sha256').update(v).digest('base64url');
  const start = await call(e, `/api/login?app=${check}`);
  googleSays(goodClaims());
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const back = await call(e, `/api/login/callback?code=example-code&state=${state}`, { headers: { cookie: cookiesOf(start)[0] } });
  const to = back.headers.get('location');
  assert.match(to, /^tachyon:\/\/login\?ticket=/);
  assert.ok(!cookiesOf(back).some((c) => c.startsWith('tachyon_session=') && c.length > 20));
  const ticket = new URL(to).searchParams.get('ticket');

  const use = (t, secret, headers = { 'sec-fetch-site': 'same-origin' }) => call(e, `/api/login/ticket?t=${encodeURIComponent(t)}&v=${secret}`, { headers });
  const ok = await use(ticket, v);
  assert.equal(ok.headers.get('location'), `${ORIGIN}/`);
  const session = cookiesOf(ok).find((c) => c.startsWith('tachyon_session='));
  assert.equal((await call(e, '/api/login/me', { headers: { cookie: session } })).status, 200);

  // 다른 사이트·다른 앱에서 연 링크로는 못 쓴다(로그인 CSRF): 표와 v가 맞아도
  const elsewhere = [
    await use(ticket, v, { 'sec-fetch-site': 'cross-site' }),
    await use(ticket, v, { 'sec-fetch-site': 'none' }),
    await use(ticket, v, { referer: 'https://evil.example/x' }),
    await use(ticket, v, {}),
  ];
  assert.equal((await use(ticket, v, { referer: `${ORIGIN}/` })).headers.get('location'), `${ORIGIN}/`); // Sec-Fetch가 없는 브라우저
  for (const bad of [...elsewhere, await use(ticket, 'wrong'), await use('garbage', v)]) {
    assert.match(bad.headers.get('location'), /login_error=state/);
    assert.ok(!cookiesOf(bad).some((c) => c.startsWith('tachyon_session=')));
  }

  // 앱 로그인의 실패는 폰 브라우저의 웹 화면이 아니라 앱으로: 시작 단계(확인값 · 설정)와 흐름 쿠키가 끝난 콜백(10분)
  assert.equal((await call(e, '/api/login?app=short')).headers.get('location'), 'tachyon://login?error=state');
  assert.equal((await call(makeEnv(), `/api/login?app=${check}`)).headers.get('location'), 'tachyon://login?error=config');
  const again = await call(e, `/api/login?app=${check}`);
  const appState = new URL(again.headers.get('location')).searchParams.get('state');
  const late = await call(e, `/api/login/callback?code=example-code&state=${appState}`); // 흐름 쿠키 없음
  assert.equal(late.headers.get('location'), 'tachyon://login?error=state');
  // 구글 화면에서 취소하고 돌아와도(흐름 쿠키 있음) 앱으로 알린다
  const cancel = await call(e, `/api/login?app=${check}`);
  const cancelState = new URL(cancel.headers.get('location')).searchParams.get('state');
  const denied = await call(e, `/api/login/callback?error=access_denied&state=${cancelState}`, { headers: { cookie: cookiesOf(cancel)[0] } });
  assert.equal(denied.headers.get('location'), 'tachyon://login?error=denied');
  assert.ok(!cookiesOf(denied).some((c) => c.startsWith('tachyon_session=') && c.length > 20));
});

test('기한: 흐름 쿠키는 10분, 앱 표는 2분이 지나면 받지 않는다', async () => {
  const e = env();
  const realNow = Date.now;
  const after = (seconds) => {
    const at = realNow() + seconds * 1000;
    Date.now = () => at;
  };
  try {
    const start = await call(e, '/api/login?next=/week');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    googleSays(goodClaims());
    after(601);
    const late = await call(e, `/api/login/callback?code=example-code&state=${state}`, { headers: { cookie: cookiesOf(start)[0] } });
    assert.equal(late.headers.get('location'), `${ORIGIN}/?login_error=state`);
    Date.now = realNow;

    const v = 'example-app-secret-0123456789';
    const app = await call(e, `/api/login?app=${createHash('sha256').update(v).digest('base64url')}`);
    const appState = new URL(app.headers.get('location')).searchParams.get('state');
    const back = await call(e, `/api/login/callback?code=example-code&state=${appState}`, { headers: { cookie: cookiesOf(app)[0] } });
    const ticket = new URL(back.headers.get('location')).searchParams.get('ticket');
    const use = () => call(e, `/api/login/ticket?t=${encodeURIComponent(ticket)}&v=${v}`, { headers: { 'sec-fetch-site': 'same-origin' } });
    after(60);
    assert.equal((await use()).headers.get('location'), `${ORIGIN}/`); // 2분 안은 된다
    after(121);
    assert.match((await use()).headers.get('location'), /login_error=state/);
  } finally {
    Date.now = realNow;
  }
});

test('계정을 지운 번호는 다음 가입자가 받지 않는다(옛 쿠키 · 구독 주소가 새 사람 것을 열지 않게)', async () => {
  const e = env();
  const { back } = await login(e); // 사용자 1 = 가장 큰 번호
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  const res = await call(e, '/api/login/me', { method: 'DELETE', headers: { origin: ORIGIN, cookie: session }, body: JSON.stringify({ confirm: true }) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true }); // 구글 캘린더를 잇지 않았으면 gcalLeft 없음
  await login(e, { claims: goodClaims({ sub: '1000000000000000000002', email: 'next@example.invalid' }) });
  assert.deepEqual(e.DB.sqlite.prepare('SELECT id FROM users').all().map((r) => r.id), [2]);
  assert.equal((await call(e, '/api/login/me', { headers: { cookie: session } })).status, 401);
});

test('계정 지우기: 시간표 사진을 못 지우면 503으로 멈추고 계정은 남는다(다시 하면 지운다)', async () => {
  let broken = true;
  const PHOTOS = {
    list: async () => {
      if (broken) throw new Error('예시 R2 고장');
      return { objects: [], truncated: false };
    },
    delete: async () => {},
  };
  const e = makeEnv({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'example-secret', PHOTOS });
  const { back } = await login(e);
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  const del = () => call(e, '/api/login/me', { method: 'DELETE', headers: { origin: ORIGIN, cookie: session }, body: JSON.stringify({ confirm: true }) });
  const res = await del();
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /시간표 사진을 지우지 못했어요/);
  assert.equal(e.DB.sqlite.prepare('SELECT count(*) n FROM users').get().n, 1);
  broken = false;
  assert.equal((await del()).status, 200);
  assert.equal(e.DB.sqlite.prepare('SELECT count(*) n FROM users').get().n, 0);
});

test('계정 지우기: 원격 D1에 아직 없는 표가 있어도 지운다', async () => {
  const e = env();
  const { back } = await login(e);
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  e.DB.sqlite.exec('DROP TABLE etl_items; DROP TABLE etl;');
  const res = await call(e, '/api/login/me', { method: 'DELETE', headers: { origin: ORIGIN, cookie: session }, body: JSON.stringify({ confirm: true }) });
  assert.equal(res.status, 200);
  assert.equal(e.DB.sqlite.prepare('SELECT count(*) n FROM users').get().n, 0);
});

test('계정 지우기: 구글 캘린더 끊기가 멈춰도 지우고(화면이 직접 지우라고 알림), 일정을 지우며 트리거가 넣은 gcal_gone 줄도 남기지 않는다', async () => {
  const e = env();
  const { back } = await login(e);
  const session = cookiesOf(back).find((c) => c.startsWith('tachyon_session='));
  e.DB.sqlite.exec(`INSERT INTO gcal (user_id, refresh, hook) VALUES (1, 'v1.example.sealed', 'https://tachyon.example.invalid');
    INSERT INTO events (user_id, title, start, source, ext_id, gcal_id) VALUES (1, '예시 일정', '2026-11-10T10:00:00+09:00', 'memo', 'memo:1', 'tc-example-1');`);
  const realPrepare = e.DB.prepare.bind(e.DB);
  e.DB.prepare = (sql) => {
    if (sql.startsWith('SELECT * FROM gcal')) throw new Error('예시 D1 고장'); // 12_gcal.js 끊기의 첫 읽기
    return realPrepare(sql);
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const res = await call(e, '/api/login/me', { method: 'DELETE', headers: { origin: ORIGIN, cookie: session }, body: JSON.stringify({ confirm: true }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).gcalLeft, true);
  } finally {
    console.error = realError;
  }
  // gcal_gone은 events 뒤에 지워야 한다(일정을 지우면 트리거가 거기에 줄을 넣는다)
  for (const table of ['users', 'events', 'gcal', 'gcal_gone']) assert.equal(e.DB.sqlite.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0, table);
});
