// 12_gcal.js 시험 (담당: 서버 세션). 구글은 가짜(fetch를 바꿔 끼움)이고 사람·일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../index.js';
import { makeSessionCookie } from '../lib/auth.js';
import { seal } from '../lib/secret.js';
import { sync, batch, seenKey, scheduled, fromGoogle } from '../12_gcal.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';

const ORIGIN = 'https://tachyon.example.invalid';
const NOW = Date.parse('2026-11-18T01:00:00Z'); // 한국 11/18(수) 10:00
const realNow = Date.now;
const realFetch = globalThis.fetch;
test.before(() => {
  Date.now = () => NOW;
});
test.after(() => {
  Date.now = realNow;
  globalThis.fetch = realFetch;
});

// 가짜 구글 캘린더: 기본 캘린더 하나(id → 일정), 토큰·목록·batch·알림 채널
function fakeGoogle() {
  const g = { events: new Map(), calls: [], updated: new Map(), cancelled: new Set(), mins: [] };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const body = typeof init.body === 'string' ? init.body : init.body?.toString();
    g.calls.push(`${init.method || 'GET'} ${url.pathname}`);
    if (url.href.startsWith('https://oauth2.googleapis.com/token')) {
      const p = new URLSearchParams(body);
      if (p.get('grant_type') === 'authorization_code') {
        g.verifier = p.get('code_verifier');
        return Response.json(g.codeToken || { access_token: 'at-예시', refresh_token: 'rt-예시-비밀', scope: 'https://www.googleapis.com/auth/calendar.events' }); // codeToken = 캘린더 칸을 끔 · refresh 없음
      }
      if (g.tokenError) return Response.json({ error: g.tokenError }, { status: 400 }); // 'invalid_grant' = 권한을 거둠 · 토큰이 죽음
      return Response.json({ access_token: 'at-예시' });
    }
    if (url.pathname === '/batch/calendar/v3') {
      if (g.batchStatus) return new Response('', { status: g.batchStatus });
      const boundary = /boundary=(\S+)/.exec(init.headers['content-type'])[1];
      const parts = body.split(`--${boundary}`).slice(1, -1);
      const out = parts.map((part, k) => {
        const [, method, path] = /(POST|PATCH|DELETE) \/calendar\/v3\/calendars\/primary(\S+) HTTP/.exec(part);
        const json = part.includes('{') ? JSON.parse(part.slice(part.indexOf('{'))) : null;
        const id = decodeURIComponent(path.split('/')[2] || json?.id);
        let code = 200;
        if (g.codes?.has(id)) code = g.codes.get(id); // 이 일정만 구글이 거절(403) · 일시 오류(503)
        else if (method === 'POST') {
          if (g.events.has(id)) code = 409;
          else g.events.set(id, { ...json, id, status: 'confirmed' });
        } else if (method === 'PATCH') {
          g.patched = json;
          if (!g.events.has(id)) code = 404;
          else g.events.set(id, { ...g.events.get(id), ...json });
        } else if (!g.events.delete(id)) code = 410;
        else code = 204;
        return `--resp\r\nContent-Type: application/http\r\nContent-ID: <response-op${k}>\r\n\r\nHTTP/1.1 ${code} X\r\nContent-Type: application/json\r\n\r\n{}\r\n`;
      });
      return new Response(`${out.join('')}--resp--`, { headers: { 'content-type': 'multipart/mixed; boundary=resp' } });
    }
    if (url.pathname.endsWith('/events/watch')) {
      if (g.watchStatus) return new Response('', { status: g.watchStatus });
      return Response.json({ resourceId: 'res-example', expiration: String(NOW + 7 * 86400000) });
    }
    if (url.pathname.endsWith('/channels/stop')) return new Response(null, { status: 204 });
    if (url.pathname === '/calendar/v3/calendars/primary/events') {
      const min = url.searchParams.get('updatedMin');
      g.mins.push(min);
      if (min && g.listStatus) return new Response('', { status: g.listStatus }); // 410 = updatedMin이 너무 옛날
      const items = [...g.events.values()].filter((e) => !min || (g.updated.get(e.id) || 0) >= Date.parse(min));
      if (url.searchParams.get('showDeleted') === 'true') for (const id of g.cancelled) items.push({ id, status: 'cancelled' }); // 진짜 구글처럼 지운 것은 showDeleted일 때만
      return Response.json({ items });
    }
    if (url.href.startsWith('https://oauth2.googleapis.com/revoke')) return new Response(null, { status: 200 });
    throw new Error(`가짜 구글이 모르는 주소: ${url.href}`);
  };
  return g;
}

async function setup({ link = true } = {}) {
  const env = makeEnv({ GOOGLE_CLIENT_ID: 'client-예시', GOOGLE_CLIENT_SECRET: 'secret-예시' });
  const a = await addTestUser(env, { sub: 'sub-a', email: 'a@example.invalid' });
  const add = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const event = (title, start, end, source = 'memo', ext = `memo:${title}`) =>
    add('INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', a.id, title, start, end, source, ext);
  if (link) await add('INSERT INTO gcal (user_id, refresh, hook) VALUES (?, ?, ?) RETURNING user_id', a.id, await seal(env, 'rt-예시-비밀'), ORIGIN);
  const cookie = (await makeSessionCookie(env, a.id)).split(';')[0];
  const row = (id) => env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  const all = (sql, ...args) => env.DB.prepare(sql).bind(...args).all().then((r) => r.results);
  return { env, a, event, cookie, row, all };
}

function call(env, cookie, path, { method = 'GET', body, headers = {}, ctx = makeCtx() } = {}) {
  const h = { origin: ORIGIN, ...headers };
  if (cookie) h.cookie = cookie;
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }), env, ctx);
}

test('Tachyon → 구글: 넣기 → 같으면 안 보냄 → 고치기 → 지우기(트리거)', async () => {
  const g = fakeGoogle();
  const { env, a, event, row } = await setup();
  const memo = (await event('예시 합주', '2026-11-20T19:00:00+09:00', '2026-11-20T21:00:00+09:00')).id;
  const day = (await event('예시 축제', '2026-11-25', null)).id;
  await event('예시 폰 일정', '2026-11-21T09:00:00+09:00', null, 'device', 'dev-1'); // 폰 캘린더에서 온 것은 안 보냄
  await event('예시 옛날', '2026-09-01T09:00:00+09:00', null); // 기간(지난 30일) 밖

  await sync(env, a.id, { pull: false });
  const r = await row(memo);
  assert.match(r.gcal_id, /^tc[0-9a-f]{30}$/);
  assert.equal(r.gcal_seen, seenKey(r));
  const sent = g.events.get(r.gcal_id);
  assert.deepEqual([sent.summary, sent.start.dateTime, sent.end.dateTime], ['예시 합주', '2026-11-20T19:00:00+09:00', '2026-11-20T21:00:00+09:00']);
  assert.deepEqual(sent.reminders, { useDefault: false }, '구글 기본 알림을 붙이지 않는다(알림은 Tachyon 것만)');
  assert.deepEqual(g.events.get((await row(day)).gcal_id).end, { date: '2026-11-26', dateTime: null }); // 종일 끝 = 다음 날
  assert.equal(g.events.size, 2);

  g.calls.length = 0;
  await sync(env, a.id, { pull: false });
  assert.deepEqual(g.calls, [], '바뀐 게 없으면 토큰도 안 받는다');

  await env.DB.prepare("UPDATE events SET title = '예시 합주(장소 바뀜)', place = '예시 연습실' WHERE id = ?").bind(memo).run();
  await sync(env, a.id, { pull: false });
  assert.equal(g.events.get(r.gcal_id).summary, '예시 합주(장소 바뀜)');
  assert.equal(g.events.get(r.gcal_id).location, '예시 연습실');

  // 시각만 바꾸면 시작 · 끝만 보낸다(구글에서 바꾼 이름 · 장소를 덮지 않게)
  g.events.get(r.gcal_id).location = '예시 구글에서 바꾼 장소';
  await env.DB.prepare("UPDATE events SET start = '2026-11-20T20:00:00+09:00' WHERE id = ?").bind(memo).run();
  await sync(env, a.id, { pull: false });
  assert.deepEqual(Object.keys(g.patched).sort(), ['end', 'start']);
  assert.equal(g.events.get(r.gcal_id).start.dateTime, '2026-11-20T20:00:00+09:00');
  assert.equal(g.events.get(r.gcal_id).location, '예시 구글에서 바꾼 장소');

  // 기간(앞으로 6개월) 밖으로 옮겨도 구글 일정이 따라가고, 맞춘 뒤에는 다시 안 보낸다
  await env.DB.prepare(`UPDATE events SET start = '2027-07-01T20:00:00+09:00', "end" = '2027-07-01T22:00:00+09:00' WHERE id = ?`).bind(memo).run();
  await sync(env, a.id, { pull: false });
  assert.equal(g.events.get(r.gcal_id).start.dateTime, '2027-07-01T20:00:00+09:00');
  g.calls.length = 0;
  await sync(env, a.id, { pull: false });
  assert.deepEqual(g.calls, []);

  await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(memo).run();
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal_gone').first()).n, 1);
  await sync(env, a.id, { pull: false });
  assert.equal(g.events.has(r.gcal_id), false);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal_gone').first()).n, 0);
});

test('구글 → Tachyon: 전체 받기(옛 ICS 구글 일정 정리) → 바뀐 것만 → 구글에서 지움', async () => {
  const g = fakeGoogle();
  const { env, a, event, row, all } = await setup();
  const old = (await event('예시 옛 ICS 수업', '2026-11-19T10:00:00+09:00', '2026-11-19T11:00:00+09:00', 'google', 'uid-1@google.com')).id;
  const mine = (await event('예시 스터디', '2026-11-22T14:00:00+09:00', '2026-11-22T16:00:00+09:00')).id;
  g.events.set('gev1', { id: 'gev1', status: 'confirmed', summary: '예시 구글 회의', location: '예시 회의실', start: { dateTime: '2026-11-19T01:00:00Z' }, end: { dateTime: '2026-11-19T02:00:00Z' } });

  await sync(env, a.id);
  assert.equal(await row(old), null, '옛 ICS로 받은 구글 일정은 API 것으로 바뀐다');
  const [gr] = await all("SELECT * FROM events WHERE source = 'google'");
  assert.deepEqual([gr.title, gr.start, gr.end, gr.place, gr.gcal_id, gr.ext_id], ['예시 구글 회의', '2026-11-19T10:00:00+09:00', '2026-11-19T11:00:00+09:00', '예시 회의실', 'gev1', 'gev1']);
  const tc = (await row(mine)).gcal_id;
  assert.ok(g.events.has(tc));
  assert.equal((await all("SELECT * FROM events WHERE source = 'google'")).length, 1, 'Tachyon이 넣은 tc 일정은 구글 일정으로 다시 안 들어온다');
  const link = await env.DB.prepare('SELECT * FROM gcal').first();
  assert.equal(link.channel_exp, NOW + 7 * 86400000);
  assert.equal(link.resource, 'res-example');

  // 구글에서 Tachyon 일정을 옮기고, 구글 일정 하나를 지움 → 다음 알림
  g.events.set(tc, { ...g.events.get(tc), start: { dateTime: '2026-11-22T06:00:00Z' }, end: { dateTime: '2026-11-22T08:00:00Z' } });
  g.updated.set(tc, NOW);
  g.events.delete('gev1');
  g.cancelled.add('gev1');
  const ctx = makeCtx();
  const res = await call(env, null, '/api/gcal/push', {
    method: 'POST',
    headers: { origin: '', 'x-goog-channel-id': link.channel, 'x-goog-resource-id': 'res-example', 'x-goog-resource-state': 'exists' },
    ctx,
  });
  assert.equal(res.status, 204);
  await ctx.settle();
  assert.equal((await row(mine)).start, '2026-11-22T15:00:00+09:00');
  assert.equal((await all("SELECT * FROM events WHERE source = 'google'")).length, 0);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal_gone').first()).n, 0, '구글에서 지운 것을 다시 지우라고 남기지 않는다');

  // 모르는 채널은 아무것도 안 한다
  const ctx2 = makeCtx();
  await call(env, null, '/api/gcal/push', { method: 'POST', headers: { origin: '', 'x-goog-channel-id': 'nope', 'x-goog-resource-id': 'x' }, ctx: ctx2 });
  assert.equal((await ctx2.settle()).length, 0);
});

test('구글에서 옮기거나 지운 일정: 폰 캘린더 사본(옛 이름·시작)도 지운다 · 리마인드를 단 사본과 다른 일정은 남긴다', async () => {
  const g = fakeGoogle();
  const { env, a, event, row, all } = await setup();
  const at = (h) => ({ dateTime: `2026-11-20T${String(h).padStart(2, '0')}:00:00Z` });
  g.events.set('gmove', { id: 'gmove', status: 'confirmed', summary: '예시 합주', start: at(9), end: at(10) });
  g.events.set('gdrop', { id: 'gdrop', status: 'confirmed', summary: '예시 모임', start: at(11), end: at(12) });
  g.events.set('gkeep', { id: 'gkeep', status: 'confirmed', summary: '예시 수업', start: at(5), end: at(6) });
  await sync(env, a.id);
  const phone = (title, start) => event(title, start, null, 'device', `p-${title}@1`).then((r) => r.id);
  const moved = await phone('예시 합주', '2026-11-20T18:00:00+09:00');
  const dropped = await phone('예시 모임', '2026-11-20T20:00:00+09:00');
  const kept = await phone('예시 수업', '2026-11-20T14:00:00+09:00');
  const other = await phone('예시 다른 일정', '2026-11-20T18:00:00+09:00');
  const remind = (await event('예시 모임', '2026-11-20T20:00:00+09:00', null, 'device', 'p-예시 모임@2')).id;
  await env.DB.prepare("UPDATE events SET remind = '-10' WHERE id = ?").bind(remind).run();

  g.events.set('gmove', { ...g.events.get('gmove'), start: at(10), end: at(13) });
  g.updated.set('gmove', NOW + 60000);
  g.events.delete('gdrop');
  g.cancelled.add('gdrop');
  await sync(env, a.id, { now: NOW + 60000 });
  assert.equal(await row(moved), null, '옮긴 일정의 옛 사본은 지운다');
  assert.equal(await row(dropped), null, '지운 일정의 사본도 지운다');
  assert.ok(await row(kept), '안 바뀐 일정의 사본은 그대로(화면에서 하나로 합쳐 보인다)');
  assert.ok(await row(other), '이름이 다르면 시각이 같아도 남긴다');
  assert.ok(await row(remind), '사람이 리마인드를 단 사본은 남긴다');
  const [m] = await all("SELECT start FROM events WHERE gcal_id = 'gmove'");
  assert.equal(m.start, '2026-11-20T19:00:00+09:00');
});

test('연동 중: 구글 일정도 고치기·지우기 되고 구글에 바로 간다 · 구독 주소엔 일정이 빠진다', async () => {
  const g = fakeGoogle();
  const { env, a, event, cookie, row } = await setup();
  g.events.set('gev2', { id: 'gev2', status: 'confirmed', summary: '예시 세미나', start: { date: '2026-11-27' }, end: { date: '2026-11-28' } });
  await sync(env, a.id);
  const id = (await env.DB.prepare("SELECT id FROM events WHERE gcal_id = 'gev2'").first()).id;

  const ctx = makeCtx();
  const res = await call(env, cookie, `/api/events/${id}`, { method: 'PATCH', body: { title: '예시 세미나(발표)' }, ctx });
  assert.equal(res.status, 200);
  await ctx.settle();
  assert.equal((await row(id)).source, 'google', '사본을 만들지 않고 그 자리에서');
  assert.equal(g.events.get('gev2').summary, '예시 세미나(발표)');

  const ctx2 = makeCtx();
  assert.equal((await call(env, cookie, `/api/events/${id}`, { method: 'DELETE', ctx: ctx2 })).status, 200);
  await ctx2.settle();
  assert.equal(g.events.has('gev2'), false);

  await event('예시 메모 일정', '2026-11-23T10:00:00+09:00', null);
  const items = await (await call(env, cookie, '/api/calendar/items')).json();
  assert.deepEqual(items.items, []);
});

test('연동 중 구글 반복 일정 모두 지우기: 날마다 줄을 지우고 반복 원본 id도 구글에 지우라고 남긴다(12-04)', async () => {
  const { env, a, cookie, all } = await setup();
  const ins = (gid, start) =>
    env.DB.prepare("INSERT INTO events (user_id, title, start, source, ext_id, gcal_id) VALUES (?, '예시 반복', ?, 'google', ?, ?) RETURNING id").bind(a.id, start, gid, gid).first();
  const first = (await ins('rec1_20261120T010000Z', '2026-11-20T10:00:00+09:00')).id;
  await ins('rec1_20261127T010000Z', '2026-11-27T10:00:00+09:00');
  const r = await (await call(env, cookie, `/api/events/${first}?scope=all`, { method: 'DELETE' })).json();
  assert.deepEqual([r.ids.length, r.hidden, r.deleted], [2, [], 2]);
  const gone = (await all('SELECT gcal_id FROM gcal_gone WHERE user_id = ? ORDER BY gcal_id', a.id)).map((x) => x.gcal_id);
  assert.deepEqual(gone, ['rec1', 'rec1_20261120T010000Z', 'rec1_20261127T010000Z']);
});

test('연동 안 하면 구글에 안 간다: 구글 일정 지우기 = Tachyon에서만 가림(12-04 전에는 409), 상태 linked false', async () => {
  fakeGoogle();
  const { env, event, cookie } = await setup({ link: false });
  const id = (await event('예시 구글', '2026-11-19T10:00:00+09:00', null, 'google', 'uid-2@google.com')).id;
  const hid = await call(env, cookie, `/api/events/${id}`, { method: 'DELETE' });
  assert.deepEqual([hid.status, (await hid.json()).hidden], [200, [id]]);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) n FROM gcal_gone').get().n, 0);
  assert.deepEqual(await (await call(env, cookie, '/api/gcal')).json(), { ok: true, ready: true, linked: false, live: false, error: null, pulled_at: null });
  assert.deepEqual(await (await call(env, cookie, '/api/gcal/sync', { method: 'POST' })).json(), { ok: true, ready: true, linked: false, live: false, error: null, pulled_at: null, prev: null });
});

test('연결: state가 맞아야 하고, refresh 토큰은 잠가 둔다 → 끊으면 Tachyon이 넣은 구글 일정을 지운다', async () => {
  const g = fakeGoogle();
  const { env, a, event, cookie } = await setup({ link: false });
  await event('예시 수업', '2026-11-19T09:00:00+09:00', '2026-11-19T10:15:00+09:00', 'timetable', 'tt-1');

  const start = await call(env, cookie, '/api/gcal/connect');
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get('location'));
  assert.equal(google.searchParams.get('scope'), 'https://www.googleapis.com/auth/calendar.events');
  assert.equal(google.searchParams.get('access_type'), 'offline');
  const state = google.searchParams.get('state');
  const flow = start.headers.get('set-cookie').split(';')[0];

  const bad = await call(env, `${cookie}; ${flow}`, '/api/gcal/callback?code=c&state=다른값');
  assert.equal(bad.headers.get('location'), `${ORIGIN}/?gcal=state`);
  // 사용자가 취소한 것만 denied, 구글 쪽 오류는 google
  assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?error=access_denied&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=denied`);
  assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?error=server_error&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=google`);
  // 토큰 저장(D1)이 실패해도 오류 쪽에 멈추지 않고 화면으로 돌아간다
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => (sql.includes('INSERT INTO gcal') ? { bind: () => ({ run: async () => Promise.reject(new Error('예시 D1 실패')) }) } : prepare(sql));
  assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=server`);
  env.DB.prepare = prepare;
  // 동의 화면에서 캘린더 칸을 껐거나(scope) refresh 토큰이 안 오면 연결하지 않는다(권한 없이 '연결됨'이 되지 않게)
  g.codeToken = { access_token: 'at-예시', refresh_token: 'rt-예시-비밀', scope: 'openid' };
  assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=scope`);
  g.codeToken = { access_token: 'at-예시', scope: 'https://www.googleapis.com/auth/calendar.events' };
  assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=google`);
  delete g.codeToken;
  assert.equal(await env.DB.prepare('SELECT 1 FROM gcal').first(), null);
  // 흐름 쿠키는 10분만
  Date.now = () => NOW + 601_000;
  try {
    assert.equal((await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=state`);
  } finally {
    Date.now = () => NOW;
  }

  const ctx = makeCtx();
  const ok = await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`, { ctx });
  assert.equal(ok.headers.get('location'), `${ORIGIN}/?gcal=ok`);
  await ctx.settle();
  assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(google.searchParams.get('code_challenge'), createHash('sha256').update(g.verifier).digest('base64url'), 'PKCE: 쿠키에 둔 비밀로 code를 바꾼다');
  const link = await env.DB.prepare('SELECT * FROM gcal WHERE user_id = ?').bind(a.id).first();
  assert.ok(link && !link.refresh.includes('rt-예시-비밀'), '토큰 원문은 DB에 없다');
  assert.equal(g.events.size, 1);

  g.calls.length = 0;
  const off = await (await call(env, cookie, '/api/gcal', { method: 'DELETE' })).json();
  assert.equal(off.linked, false);
  assert.equal(off.cleaned, true);
  assert.equal(g.events.size, 0);
  assert.ok(g.calls.includes('POST /calendar/v3/channels/stop') && g.calls.includes('POST /revoke'), '알림 채널을 끄고 권한을 폐기한다');
  assert.equal(await env.DB.prepare('SELECT * FROM gcal').first(), null);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM events WHERE gcal_id IS NOT NULL').first()).n, 0);
});

test('앱에서 연결(11-20): 로그인 쿠키 없는 폰 브라우저도 2분짜리 표로 시작하고, 끝나면 tachyon://gcal로 돌아간다', async () => {
  fakeGoogle();
  const { env, a, cookie } = await setup({ link: false });
  const { url } = await (await call(env, cookie, '/api/gcal/app', { method: 'POST' })).json();
  const t = new URL(url);
  assert.equal(t.pathname, '/api/gcal/connect');
  // 표는 2분만: 로그인 쿠키 없이 그 사람으로 연결을 시작하게 해 주는 표라 기한이 안전장치다
  Date.now = () => NOW + 121_000;
  try {
    assert.equal((await call(env, null, `${t.pathname}${t.search}`)).headers.get('location'), 'tachyon://gcal?r=state');
  } finally {
    Date.now = () => NOW;
  }

  // 폰 브라우저: 로그인 쿠키 없음
  const start = await call(env, null, `${t.pathname}${t.search}`);
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get('location'));
  assert.equal(google.searchParams.get('login_hint'), 'a@example.invalid');
  const flow = start.headers.get('set-cookie').split(';')[0];
  const bad = await call(env, flow, '/api/gcal/callback?code=c&state=다른값');
  assert.equal(bad.headers.get('location'), 'tachyon://gcal?r=state');
  assert.match(google.searchParams.get('state'), /^p\./);
  assert.equal((await call(env, null, '/api/gcal/callback?code=c&state=p.x')).headers.get('location'), 'tachyon://gcal?r=state', '쿠키가 끝나도 앱으로 돌아간다');
  Date.now = () => NOW + 601_000; // 흐름 쿠키는 10분만
  try {
    assert.equal((await call(env, flow, `/api/gcal/callback?code=c&state=${google.searchParams.get('state')}`)).headers.get('location'), 'tachyon://gcal?r=state');
  } finally {
    Date.now = () => NOW;
  }
  const ctx = makeCtx();
  const ok = await call(env, flow, `/api/gcal/callback?code=c&state=${google.searchParams.get('state')}`, { ctx });
  assert.equal(ok.headers.get('location'), 'tachyon://gcal?r=ok');
  await ctx.settle();
  assert.ok(await env.DB.prepare('SELECT 1 FROM gcal WHERE user_id = ?').bind(a.id).first());

  // 틀린 표 · 로그인 표 · 웹 흐름 쿠키를 다른 로그인으로
  assert.equal((await call(env, null, '/api/gcal/connect?t=만든.표')).headers.get('location'), 'tachyon://gcal?r=state');
  assert.equal((await call(env, null, '/api/gcal/connect')).status, 401);
  const web = await call(env, cookie, '/api/gcal/connect');
  const webFlow = web.headers.get('set-cookie').split(';')[0];
  const b = await addTestUser(env, { sub: 'sub-b', email: 'b@example.invalid' });
  const other = (await makeSessionCookie(env, b.id)).split(';')[0];
  const state = new URL(web.headers.get('location')).searchParams.get('state');
  assert.equal((await call(env, `${other}; ${webFlow}`, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=state`, '웹은 시작한 사람만');
  assert.equal((await call(env, webFlow, `/api/gcal/callback?code=c&state=${state}`)).headers.get('location'), `${ORIGIN}/?gcal=state`, '웹은 로그인 쿠키가 있어야');
});

test('지금 맞추기: 바뀐 수(changed)를 주고, 30초 안엔 구글에 다시 안 묻고, 실패해도 500 대신 상태', async () => {
  const g = fakeGoogle();
  const { env, cookie } = await setup();
  g.events.set('gev3', { id: 'gev3', status: 'confirmed', summary: '예시 동아리', start: { date: '2026-11-24' }, end: { date: '2026-11-25' } });
  const first = await (await call(env, cookie, '/api/gcal/sync', { method: 'POST' })).json();
  assert.equal(first.changed, 1);
  assert.equal(first.error, null);
  assert.equal(first.live, true, '맞추며 알림 채널을 연다');
  assert.notEqual(first.prev, first.pulled_at, 'prev = 맞추기 전 받은 시각');

  g.calls.length = 0;
  const again = await (await call(env, cookie, '/api/gcal/sync', { method: 'POST' })).json();
  assert.deepEqual(g.calls, [], '30초 안엔 구글에 다시 안 묻는다');
  assert.equal(again.changed, undefined);
  assert.equal(again.prev, again.pulled_at, '안 받았으면 prev = pulled_at → 그 사이 다른 받기가 없었는지 화면이 이것으로 본다');

  await env.DB.prepare('UPDATE gcal SET pulled_at = ?').bind(NOW - 60000).run();
  globalThis.fetch = async () => new Response('', { status: 503 });
  const res = await call(env, cookie, '/api/gcal/sync', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).error, 'failed', '오류 원문(구글 HTTP 번호)은 내보내지 않는다');

  assert.equal((await call(env, cookie, '/api/gcal/sync')).status, 405, '있는 주소에 다른 방법');
  assert.equal((await (await call(env, cookie, '/api/gcal/없는곳')).json()).error, '없는 주소예요');
});

test('끊기: 아직 못 보낸 지우기도 구글에 보내고, 구글 일정 지우기가 실패해도 권한은 폐기한다(cleaned false)', async () => {
  const g = fakeGoogle();
  const { env, a, event, cookie } = await setup();
  const id = (await event('예시 면담', '2026-11-26T15:00:00+09:00', null)).id;
  await sync(env, a.id, { pull: false });
  const { gcal_id } = await env.DB.prepare('SELECT gcal_id FROM events WHERE id = ?').bind(id).first();
  await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id).run(); // 트리거가 gcal_gone에 남김(아직 안 보냄)
  const off = await (await call(env, cookie, '/api/gcal', { method: 'DELETE' })).json();
  assert.equal(off.cleaned, true);
  assert.equal(g.events.has(gcal_id), false);

  await env.DB.prepare('INSERT INTO gcal (user_id, refresh, hook) VALUES (?, ?, ?)').bind(a.id, await seal(env, 'rt-예시-비밀'), ORIGIN).run();
  await event('예시 발표', '2026-11-27T10:00:00+09:00', null);
  await sync(env, a.id, { pull: false });
  g.batchStatus = 500;
  g.calls.length = 0;
  const off2 = await (await call(env, cookie, '/api/gcal', { method: 'DELETE' })).json();
  assert.equal(off2.cleaned, false, '못 지웠으면 화면이 직접 지우라고 알린다');
  assert.ok(g.calls.includes('POST /revoke'), '그래도 권한은 폐기한다');
  assert.equal(await env.DB.prepare('SELECT * FROM gcal').first(), null);
});

test('계정 지우기도 구글 쪽을 정리한다(1_login.js가 끊기를 부름): Tachyon이 넣은 일정 지우기 · 권한 폐기', async () => {
  const g = fakeGoogle();
  const { env, a, event, cookie } = await setup();
  await event('예시 모임', '2026-11-28T18:00:00+09:00', null);
  await sync(env, a.id, { pull: false });
  assert.equal(g.events.size, 1);
  g.calls.length = 0;
  assert.equal((await call(env, cookie, '/api/login/me', { method: 'DELETE', body: { confirm: true } })).status, 200);
  assert.equal(g.events.size, 0);
  assert.ok(g.calls.includes('POST /revoke'));
});

test('Cron: 계속 실패하는 사람은 뒤로 — 잘 되는 사람도 차례가 온다', async () => {
  fakeGoogle();
  const { env, a } = await setup();
  await env.DB.prepare('UPDATE gcal SET pulled_at = ? WHERE user_id = ?').bind(NOW - 1000, a.id).run();
  for (const n of [1, 2, 3]) {
    const u = await addTestUser(env, { sub: `sub-f${n}`, email: `f${n}@example.invalid` });
    await env.DB.prepare("INSERT INTO gcal (user_id, refresh, hook, error) VALUES (?, ?, ?, '예시 오류')").bind(u.id, await seal(env, 'rt-예시-비밀'), ORIGIN).run();
  }
  await env.DB.prepare("INSERT INTO gcal_gone (user_id, gcal_id) VALUES (999, 'tc-예시')").run(); // 지운 사람에게 남은 지우기(gcal 줄 없음)
  await scheduled({}, env);
  assert.equal((await env.DB.prepare('SELECT pulled_at FROM gcal WHERE user_id = ?').bind(a.id).first()).pulled_at, NOW);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal WHERE pulled_at = ?').bind(NOW).first()).n, 3, '한 번에 3명까지');
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal_gone WHERE user_id = 999').first()).n, 0, '주인 없는 지우기는 치운다');
});

test('다른 구글 계정으로 다시 연결: 새 캘린더에 없는 Tachyon 일정을 다시 넣고 알림 채널도 새로 연다', async () => {
  const g = fakeGoogle();
  const { env, a, event, cookie } = await setup();
  const id = (await event('예시 세미나 준비', '2026-11-24T13:00:00+09:00', null)).id;
  await sync(env, a.id);
  assert.equal(g.events.size, 1, '처음 연결: 한 번만 넣는다');
  const before = await env.DB.prepare('SELECT channel FROM gcal').first();

  await env.DB.prepare("UPDATE gcal SET error = 'reconnect'").run();
  g.events.clear(); // 다른 계정 = 빈 캘린더
  const start = await call(env, cookie, '/api/gcal/connect');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const flow = start.headers.get('set-cookie').split(';')[0];
  const ctx = makeCtx();
  await call(env, `${cookie}; ${flow}`, `/api/gcal/callback?code=c&state=${state}`, { ctx });
  await ctx.settle();
  assert.notEqual((await env.DB.prepare('SELECT channel FROM gcal').first()).channel, before.channel);

  await sync(env, a.id, { pull: false });
  const { gcal_id } = await env.DB.prepare('SELECT gcal_id FROM events WHERE id = ?').bind(id).first();
  assert.ok(g.events.has(gcal_id), '새 캘린더에도 들어간다');
});

test('batch 결과 읽기: 순서가 섞여 와도 Content-ID로, 빠진 것은 다시', async () => {
  globalThis.fetch = async () =>
    new Response(
      '--b\r\nContent-ID: <response-op1>\r\n\r\nHTTP/1.1 404 Not Found\r\n\r\n{}\r\n--b\r\nContent-ID: <response-op0>\r\n\r\nHTTP/1.1 403 Forbidden\r\n\r\n{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}\r\n--b\r\nContent-ID: <response-op3>\r\n\r\nHTTP/1.1 403 Forbidden\r\n\r\n{"error":{"errors":[{"reason":"forbidden"}]}}\r\n--b--',
    );
  const ops = [0, 1, 2, 3].map(() => ({ method: 'DELETE', path: '/events/x' }));
  assert.deepEqual(await batch('t', ops), ['retry', 'gone', 'retry', 'bad']);
});

test('batch: 50개씩 나눠 보내고 결과는 ops 순서대로 잇는다', async () => {
  const g = fakeGoogle();
  g.events.set('x55', { id: 'x55', status: 'confirmed' }); // 둘째 묶음의 하나만 구글에 있음
  const ops = Array.from({ length: 60 }, (_, k) => ({ method: 'DELETE', path: `/events/x${k}` }));
  assert.deepEqual(await batch('t', ops), ops.map((_, k) => (k === 55 ? 'ok' : 'gone')));
  assert.equal(g.calls.filter((c) => c === 'POST /batch/calendar/v3').length, 2);
});

test('보내기 결과: 가려진 Tachyon 일정은 구글에서 지우고, 구글에서 사라진 일정은 새 id로 다시, 이미 있으면(409) 다음에 고치기로', async () => {
  const g = fakeGoogle();
  const { env, a, event, row } = await setup();
  const moved = (await event('예시 옮기기 전', '2026-11-20T10:00:00+09:00', null)).id;
  const lost = (await event('예시 구글에서 지운 일정', '2026-11-21T10:00:00+09:00', null)).id;
  const dup = (await event('예시 보내다 끊긴 일정', '2026-11-22T10:00:00+09:00', null)).id;
  await sync(env, a.id, { pull: false });
  const [m, l] = [await row(moved), await row(lost)];

  const copy = (await event('예시 옮긴 뒤', '2026-11-23T10:00:00+09:00', null)).id;
  await env.DB.prepare('UPDATE events SET moved_to = ? WHERE id = ?').bind(copy, moved).run(); // 메모 '일정 변경'처럼 사본에 가려짐
  g.events.delete(l.gcal_id); // 구글에서 지운 뒤 Tachyon에서 고침 → PATCH 404
  await env.DB.prepare("UPDATE events SET title = '예시 고친 이름' WHERE id = ?").bind(lost).run();
  await env.DB.prepare('UPDATE events SET gcal_seen = NULL WHERE id = ?').bind(dup).run(); // 구글에 넣었는데 표시를 못 남김 → POST 409
  await sync(env, a.id, { pull: false });
  assert.equal(g.events.has(m.gcal_id), false, '가려진 Tachyon 일정은 구글에서 지운다');
  for (const id of [moved, lost]) {
    const r = await row(id);
    assert.deepEqual([r.gcal_id, r.gcal_seen], [null, null]);
  }
  assert.equal((await row(dup)).gcal_seen, '', '이미 있음 → 다음에 고치기로');

  await sync(env, a.id, { pull: false });
  const again = await row(lost);
  assert.notEqual(again.gcal_id, l.gcal_id);
  assert.equal(g.events.get(again.gcal_id).summary, '예시 고친 이름', '구글에서 사라진 Tachyon 일정은 새 id로 다시 넣는다');
  assert.equal(g.patched.summary, '예시 보내다 끊긴 일정', '구글에 있는지 모르면 칸 전부 고친다');
  assert.equal((await row(dup)).gcal_seen, seenKey(await row(dup)));
  assert.equal(g.events.size, 3, '사본 · 새 id · 고친 것 — 가려진 일정은 다시 안 넣고 두 벌도 없다');

  g.calls.length = 0;
  await sync(env, a.id, { pull: false });
  assert.deepEqual(g.calls, [], '다 맞춘 뒤에는 보낼 것이 없다');
});

test('구글에서 지움 · 거절: 전체 받기도 지운 것을 받고, eTL 일정은 줄을 남긴 채 다시 안 보내고, 거절한 초대는 빠진다', async () => {
  const g = fakeGoogle();
  const { env, a, event, row, all } = await setup();
  const memo = (await event('예시 메모 일정', '2026-11-23T10:00:00+09:00', null)).id;
  const etl = (await event('예시 과목 일정', '2026-11-24T10:00:00+09:00', null, 'etl', 'api-calendar-1')).id;
  const me = { email: 'a@example.invalid', self: true };
  const at = { start: { dateTime: '2026-11-25T01:00:00Z' }, end: { dateTime: '2026-11-25T02:00:00Z' } };
  g.events.set('gno', { id: 'gno', status: 'confirmed', summary: '예시 거절한 회의', attendees: [{ ...me, responseStatus: 'declined' }], ...at });
  g.events.set('gyes', { id: 'gyes', status: 'confirmed', summary: '예시 수락한 회의', attendees: [{ ...me, responseStatus: 'accepted' }], ...at });
  await sync(env, a.id);
  assert.deepEqual((await all("SELECT gcal_id FROM events WHERE source = 'google'")).map((r) => r.gcal_id), ['gyes'], '거절한 초대는 받지 않는다');

  // 구글에서 Tachyon 일정 둘을 지우고 받은 초대를 거절로 바꾼 뒤 → 하루 한 번 전체 받기
  for (const id of [memo, etl]) {
    const gid = (await row(id)).gcal_id;
    g.events.delete(gid);
    g.cancelled.add(gid);
  }
  g.events.get('gyes').attendees = [{ ...me, responseStatus: 'declined' }];
  await env.DB.prepare('UPDATE gcal SET full_at = NULL').run();
  await sync(env, a.id);
  assert.equal(await row(memo), null, '전체 받기도 지운 것(showDeleted)을 받는다');
  const kept = await row(etl);
  assert.deepEqual([kept.gcal_id, kept.gcal_seen], [null, 'off'], 'eTL 일정은 수집이 다시 넣으니 줄은 남기고 짝만 끊는다');
  assert.equal((await all("SELECT * FROM events WHERE source = 'google'")).length, 0, '받은 뒤 거절한 초대는 지운다');

  g.calls.length = 0;
  await sync(env, a.id, { pull: false });
  assert.deepEqual(g.calls, [], '구글에서 지운 eTL 일정을 다시 넣지 않는다');
});

test('한 곳이 틀려도 나머지는 맞춘다: 시각이 틀린 일정은 건너뛰고, 알림 채널을 못 열어도 맞추기는 성공', async () => {
  const g = fakeGoogle();
  const { env, a, event, row } = await setup();
  await event('예시 틀린 시각', '2026-11-20T25:00:00+09:00', '2026-11-20T26:00:00+09:00'); // 모양은 맞지만 Date.parse는 NaN
  const ok = (await event('예시 바른 일정', '2026-11-21T10:00:00+09:00', null)).id;
  g.events.set('gev8', { id: 'gev8', status: 'confirmed', summary: '예시 구글 일정', start: { date: '2026-11-26' }, end: { date: '2026-11-27' } });
  g.watchStatus = 400;
  await sync(env, a.id);
  assert.ok(g.events.has((await row(ok)).gcal_id), '다른 일정은 보낸다');
  assert.ok(await env.DB.prepare("SELECT 1 FROM events WHERE gcal_id = 'gev8'").first(), '받기도 돈다');
  const link = await env.DB.prepare('SELECT error, channel FROM gcal').first();
  assert.deepEqual([link.error, link.channel], [null, null], '채널 실패는 맞추기 실패로 적지 않는다(다음 맞추기가 다시 연다)');
});

test('구글이 거절한 고치기(남이 만든 초대 403)는 구글 값으로 되돌리고, 가려진 구글 일정 · 지우는 중인 일정은 그대로 둔다', async () => {
  const g = fakeGoogle();
  const { env, a, event, row, all } = await setup();
  const at = { start: { dateTime: '2026-11-25T01:00:00Z' }, end: { dateTime: '2026-11-25T02:00:00Z' } };
  for (const id of ['ginv', 'gmove', 'gdel']) g.events.set(id, { id, status: 'confirmed', summary: `예시 ${id}`, ...at });
  await sync(env, a.id);
  const idOf = async (gid) => (await env.DB.prepare('SELECT id FROM events WHERE gcal_id = ?').bind(gid).first()).id;
  const [inv, moved, del] = [await idOf('ginv'), await idOf('gmove'), await idOf('gdel')];

  g.codes = new Map([
    ['ginv', 403],
    ['gdel', 503],
  ]);
  await env.DB.prepare("UPDATE events SET title = '예시 바꾼 이름' WHERE id = ?").bind(inv).run(); // 구글이 이름 고치기를 거절
  const copy = (await event('예시 옮긴 사본', '2026-11-26T10:00:00+09:00', null)).id; // 메모 '일정 변경'처럼 사본에 가려짐
  await env.DB.prepare('UPDATE events SET moved_to = ? WHERE id = ?').bind(copy, moved).run();
  await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(del).run(); // 구글이 잠시 안 받음(503)
  await env.DB.prepare('UPDATE gcal SET full_at = NULL').run();
  await sync(env, a.id);
  assert.equal((await row(inv)).title, '예시 ginv', 'Tachyon 줄도 구글 값으로 — 어긋난 채 맞춤으로 남지 않게');
  assert.ok(g.events.has('gmove'), '가려진 구글 일정은 구글에서 지우지 않는다');
  assert.ok(g.events.has((await row(copy)).gcal_id));
  assert.equal((await all("SELECT * FROM events WHERE gcal_id = 'gdel'")).length, 0, '못 보낸 지우기는 받기가 되살리지 않는다');
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM gcal_gone').first()).n, 1, '지우기는 다음에 다시');
});

test("구글 id가 'tc'로 시작해도 구글 일정이다: 받아 오고, 끊을 때 구글에서 지우지 않는다", async () => {
  const g = fakeGoogle();
  const { env, a, cookie } = await setup();
  const gid = 'tcq5o0abcdefghijklmnop1234'; // 구글이 만든 id(base32hex 26자) 예시
  g.events.set(gid, { id: gid, status: 'confirmed', summary: '예시 tc로 시작하는 구글 일정', start: { date: '2026-11-27' }, end: { date: '2026-11-28' } });
  await sync(env, a.id);
  assert.equal((await env.DB.prepare('SELECT source FROM events WHERE gcal_id = ?').bind(gid).first())?.source, 'google');
  await call(env, cookie, '/api/gcal', { method: 'DELETE' });
  assert.ok(g.events.has(gid), '끊기는 Tachyon이 넣은 일정만 구글에서 지운다');
});

test('오류 길: 구글이 410이면 전체 받기 · 채널이 하루 안에 끝나면 새로 열고 옛 채널을 닫음 · 토큰이 죽으면(invalid_grant) 다시 연결로, Cron은 더 안 부름', async () => {
  const g = fakeGoogle();
  const { env, a } = await setup();
  await sync(env, a.id); // 첫 맞추기: 전체 받기 + 채널 열기
  const first = await env.DB.prepare('SELECT * FROM gcal').first();

  // 1분 뒤: 바뀐 것만 받으려는데 410 → 전체로 다시. 채널은 한 시간 뒤 끝남 → 새로 열고 옛 채널을 닫는다
  g.listStatus = 410;
  g.mins.length = 0;
  g.calls.length = 0;
  await env.DB.prepare('UPDATE gcal SET channel_exp = ?').bind(NOW + 3600000).run();
  await sync(env, a.id, { now: NOW + 60000 });
  assert.deepEqual(g.mins.map(Boolean), [true, false]); // updatedMin으로 한 번(410), 전체로 한 번
  const after = await env.DB.prepare('SELECT * FROM gcal').first();
  assert.deepEqual([after.full_at, after.error], [NOW + 60000, null]);
  assert.notEqual(after.channel, first.channel);
  assert.ok(g.calls.includes('POST /calendar/v3/channels/stop'));

  // 토큰이 죽음 → 'reconnect'(오류로 던지지 않음), 그 뒤 Cron은 이 사람 때문에 구글을 부르지 않는다
  g.tokenError = 'invalid_grant';
  await sync(env, a.id, { now: NOW + 120000 });
  assert.equal((await env.DB.prepare('SELECT error FROM gcal').first()).error, 'reconnect');
  g.calls.length = 0;
  await scheduled({}, env);
  assert.deepEqual(g.calls, []);
});

test('잠근 토큰을 못 열면(APP_SECRET을 바꿈) 다시 연결로 · batch 뒤 묶음이 실패해도 앞 묶음 결과는 남긴다', async () => {
  fakeGoogle();
  const { env, a } = await setup();
  env.APP_SECRET = 'other-secret-예시-0123456789'; // 비밀값을 바꾼 뒤
  await sync(env, a.id);
  assert.equal((await env.DB.prepare('SELECT error FROM gcal').first()).error, 'reconnect');

  let n = 0;
  const ok50 = `${Array.from({ length: 50 }, (_, k) => `--b\r\nContent-ID: <response-op${k}>\r\n\r\nHTTP/1.1 200 OK\r\n\r\n{}\r\n`).join('')}--b--`;
  globalThis.fetch = async () => (n++ ? new Response('', { status: 500 }) : new Response(ok50));
  const ops = Array.from({ length: 60 }, () => ({ method: 'DELETE', path: '/events/x' }));
  assert.deepEqual(await batch('t', ops), [...Array(50).fill('ok'), ...Array(10).fill('retry')]);
  await assert.rejects(batch('t', ops), /구글 batch HTTP 500/, '첫 묶음이 실패하면 그대로 실패');
});

test('받을 때 자르기: 구글 일정은 200자(이모지 가운데에서 자르지 않음), Tachyon이 넣은 일정은 500자', () => {
  const day = { start: { date: '2026-11-25' }, end: { date: '2026-11-26' } };
  assert.equal(fromGoogle({ id: 'gev9', summary: `${'가'.repeat(199)}😀`, ...day }).title, '가'.repeat(199));
  const long = '나'.repeat(300);
  const tc = fromGoogle({ id: `tc${'0'.repeat(30)}`, summary: long, location: long, ...day });
  assert.deepEqual([tc.title, tc.place], [long, long]);
});

test('11-28 감사: 새로 받은 구글 일정의 폰 사본은 바로 치우고, 구글에 이미 있는 일정은 Tachyon이 다시 보내지 않는다(보낸 사본은 구글에서 지움)', async () => {
  const g = fakeGoogle();
  const { env, a, event, row } = await setup();
  const copy = (await event('예시 구글 약속', '2026-11-21T10:00:00+09:00', null, 'device', 'p-1@1')).id;
  const lecture = (await event('예시 공학수학 2', '2026-11-23T09:30:00+09:00', '2026-11-23T10:45:00+09:00', 'etl', 'api-class-9-20261123')).id;
  const pushed = (await event('예시 휴강', '2026-11-24', null, 'notice', 'notice-1-0')).id;
  const solo = (await event('예시 혼자 일정', '2026-11-25T10:00:00+09:00', null)).id;
  await env.DB.prepare("UPDATE events SET gcal_id = 'tc0000000000000000000000000001', gcal_seen = 'x' WHERE id = ?").bind(pushed).run();
  g.events.set('tc0000000000000000000000000001', { id: 'tc0000000000000000000000000001', status: 'confirmed', summary: '예시 휴강', start: { date: '2026-11-24' }, end: { date: '2026-11-25' } });
  g.events.set('ga', { id: 'ga', status: 'confirmed', summary: '예시 구글 약속', start: { dateTime: '2026-11-21T01:00:00Z' }, end: { dateTime: '2026-11-21T02:00:00Z' } });
  g.events.set('gb', { id: 'gb', status: 'confirmed', summary: '예시공학수학2', start: { dateTime: '2026-11-23T00:30:00Z' }, end: { dateTime: '2026-11-23T01:45:00Z' } });
  g.events.set('gc', { id: 'gc', status: 'confirmed', summary: '예시 휴강', start: { dateTime: '2026-11-24T00:30:00Z' }, end: { dateTime: '2026-11-24T01:45:00Z' } });

  await sync(env, a.id);
  assert.equal(await row(copy), null, '구글 연동으로 같은 일정이 들어오면 폰 사본은 지운다');
  assert.equal((await row(lecture)).gcal_id, null, '구글에 같은 날 · 같은 이름(띄어쓰기 무시)이 있으면 보내지 않는다');
  assert.equal((await row(pushed)).gcal_id, null, '이미 보낸 사본은 짝을 끊고');
  await sync(env, a.id, { now: NOW + 60000 });
  assert.ok(!g.events.has('tc0000000000000000000000000001'), '구글에서도 지운다(gcal_gone)');
  assert.ok((await row(pushed)), 'Tachyon 쪽 일정은 남는다');
  assert.ok(g.events.has((await row(solo)).gcal_id), '구글에 없는 일정은 그대로 보낸다');
});
