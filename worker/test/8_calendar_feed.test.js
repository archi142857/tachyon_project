// 8_calendar_feed.js 시험 (담당: 서버 세션). 사람·일정은 모두 지어낸 예시다.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { escapeText, fold, calendarItems } from '../8_calendar_feed.js';
import { parseIcs } from '../lib/ics.js';
import { makeSessionCookie } from '../lib/auth.js';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';

const ORIGIN = 'https://tachyon.example.invalid';
const NOW = Date.parse('2026-11-09T03:00:00Z');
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
  const ev = (user, title, start, end, source, place = null) =>
    env.DB.prepare('INSERT INTO events (user_id, title, start, "end", place, source, ext_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, title, start, end, place, source, `x:${title}`)
      .run();
  const task = (user, title, due, done = 0, source = 'etl') =>
    env.DB.prepare('INSERT INTO tasks (user_id, title, due, done, source, ext_id) VALUES (?, ?, ?, ?, ?, ?)').bind(user.id, title, due, done, source, `t:${title}`).run();
  await ev(a, '예시 스터디, 2회차; 복습', '2026-11-10T15:00:00+09:00', '2026-11-10T16:30:00+09:00', 'memo', '예시 301동');
  await ev(a, '예시 수업', '2026-11-11T09:00:00+09:00', '2026-11-11T10:15:00+09:00', 'timetable');
  await ev(a, '예시 축제', '2026-11-12', '2026-11-14', 'memo');
  await ev(a, '예시 시각 모름', '2026-11-13T18:00:00+09:00', null, 'memo');
  await ev(a, '예시 구글 일정', '2026-11-10T12:00:00+09:00', '2026-11-10T13:00:00+09:00', 'google'); // 이미 폰에 있음 → 뺌
  await ev(a, '예시 아주 옛날', '2026-01-01T10:00:00+09:00', '2026-01-01T11:00:00+09:00', 'memo'); // 기간 밖
  await task(a, '예시 보고서 [예시 과목]', '2026-11-13T23:59:00+09:00');
  await task(a, '예시 끝낸 과제', '2026-11-12T23:59:00+09:00', 1);
  await task(a, '예시 언젠가', null, 0, 'memo');
  await ev(b, '예시 남의 일정', '2026-11-10T10:00:00+09:00', '2026-11-10T11:00:00+09:00', 'memo');
  return { env, a, b };
}

const get = (env, path, cookie) => worker.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, makeCtx());
const cookieOf = async (env, user) => (await makeSessionCookie(env, user.id)).split(';')[0];

test('내 구독 주소: 로그인해야 받고, 사람마다 다르다', async () => {
  const { env, a, b } = await setup();
  assert.equal((await get(env, '/api/calendar')).status, 401);
  const mine = await (await get(env, '/api/calendar', await cookieOf(env, a))).json();
  const theirs = await (await get(env, '/api/calendar', await cookieOf(env, b))).json();
  assert.match(mine.url, new RegExp(`^${ORIGIN}/api/calendar/${a.id}\\.[\\w-]{24}\\.ics$`));
  assert.equal(mine.webcal, mine.url.replace('https://', 'webcal://'));
  assert.notEqual(mine.url.split('/').at(-1).split('.')[1], theirs.url.split('/').at(-1).split('.')[1]);
});

test('ICS: 내 메모·시간표 일정과 안 끝낸 마감만, 구글에서 온 것·남의 것·기간 밖은 뺀다', async () => {
  const { env, a } = await setup();
  const { url } = await (await get(env, '/api/calendar', await cookieOf(env, a))).json();
  const res = await get(env, new URL(url).pathname);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/calendar/);
  const text = await res.text();
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n') && text.endsWith('END:VCALENDAR\r\n'));
  for (const line of text.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `75바이트 넘음: ${line}`);

  // 우리 수집기로 다시 읽어 보면(왕복) 시각이 그대로다
  const { items } = parseIcs(text, { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2027-01-01T00:00:00Z') });
  const got = Object.fromEntries(items.map((it) => [it.title, [it.start, it.end, it.place]]));
  assert.deepEqual(got, {
    '예시 스터디, 2회차; 복습': ['2026-11-10T15:00:00+09:00', '2026-11-10T16:30:00+09:00', '예시 301동'],
    '예시 수업': ['2026-11-11T09:00:00+09:00', '2026-11-11T10:15:00+09:00', ''],
    '예시 축제': ['2026-11-12', '2026-11-14', ''],
    '예시 시각 모름': ['2026-11-13T18:00:00+09:00', '2026-11-13T18:00:00+09:00', ''],
    '마감 23:59 · 예시 보고서 [예시 과목]': ['2026-11-13', '2026-11-14', ''],
  });
  assert.ok(text.includes('SUMMARY:예시 스터디\\, 2회차\\; 복습'));
  assert.ok(!text.includes('예시 남의 일정') && !text.includes('예시 구글 일정') && !text.includes('예시 끝낸 과제') && !text.includes('예시 아주 옛날'));
});

test('애플·네이버·폰에서 온 것과 옮긴 것은 뺀다, 구글 연동 중이면 마감만, 연결이 끊긴 동안은 아직 구글에 안 넣은 일정도', async () => {
  const { env, a } = await setup();
  const ev = (title, source, movedTo = null) =>
    env.DB.prepare('INSERT INTO events (user_id, title, start, "end", source, ext_id, moved_to) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(a.id, title, '2026-11-10T09:00:00+09:00', '2026-11-10T10:00:00+09:00', source, `x:${title}`, movedTo)
      .run();
  await ev('예시 애플 일정', 'apple');
  await ev('예시 네이버 일정', 'naver');
  await ev('예시 폰 일정', 'device');
  await ev('예시 옮긴 일정', 'memo', 1);
  const titles = async () => (await calendarItems(env, a.id)).map((it) => it.title).sort();
  const all = ['마감 23:59 · 예시 보고서 [예시 과목]', '예시 수업', '예시 스터디, 2회차; 복습', '예시 시각 모름', '예시 축제'].sort();
  assert.deepEqual(await titles(), all);

  // 연동 중(12_gcal): 일정은 구글에 바로 들어가니 마감만
  await env.DB.prepare("INSERT INTO gcal (user_id, refresh, hook) VALUES (?, 'sealed-예시', ?)").bind(a.id, ORIGIN).run();
  assert.deepEqual(await titles(), ['마감 23:59 · 예시 보고서 [예시 과목]']);

  // 끊긴 동안(reconnect): 구글에 이미 넣은 것(gcal_seen)은 빼고, 아직 안 넣은 일정은 다시 내보낸다(어디에도 안 보이는 일정이 없게)
  await env.DB.prepare("UPDATE gcal SET error = 'reconnect' WHERE user_id = ?").bind(a.id).run();
  await env.DB.prepare("UPDATE events SET gcal_seen = '{}' WHERE user_id = ? AND title = '예시 수업'").bind(a.id).run();
  assert.deepEqual(await titles(), all.filter((t) => t !== '예시 수업'));
});

test('시각을 읽을 수 없는 줄(13월 · 25시)은 빼고 나머지는 내보낸다(구독 주소 전체가 500이 되지 않게)', async () => {
  const { env, a } = await setup();
  const ev = (title, start) =>
    env.DB.prepare('INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, ?, ?, ?, ?)').bind(a.id, title, start, 'memo', `x:${title}`).run();
  await ev('예시 25시', '2026-11-15T25:00:00+09:00');
  await ev('예시 13월', '2026-13-01');
  await env.DB.prepare('INSERT INTO tasks (user_id, title, due, done, source, ext_id) VALUES (?, ?, ?, 0, ?, ?)').bind(a.id, '예시 13월 과제', '2026-13-05T23:59:00+09:00', 'memo', 't:13월').run();
  const { url } = await (await get(env, '/api/calendar', await cookieOf(env, a))).json();
  const res = await get(env, new URL(url).pathname);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(text.includes('SUMMARY:예시 수업') && !text.includes('13월') && !text.includes('25시'));
  const items = await calendarItems(env, a.id);
  assert.equal(items.length, 5);
  assert.ok(items.every((it) => Number.isFinite(it.start) && Number.isFinite(it.end)));
});

test('서명이 틀리거나 남의 번호에 내 서명을 붙이거나 지운 계정의 주소면 404', async () => {
  const { env, a, b } = await setup();
  const { url } = await (await get(env, '/api/calendar', await cookieOf(env, a))).json();
  const sig = new URL(url).pathname.split('.')[1];
  assert.equal((await get(env, `/api/calendar/${a.id}.${'x'.repeat(24)}.ics`)).status, 404);
  assert.equal((await get(env, `/api/calendar/${b.id}.${sig}.ics`)).status, 404);
  assert.equal((await get(env, `/api/calendar/${a.id}.${sig}`)).status, 404);
  // 서명은 맞지만 계정을 지운 사람의 주소(주인 없음)
  const c = await addTestUser(env, { sub: 'sub-c', email: 'c@example.invalid' });
  const { url: gone } = await (await get(env, '/api/calendar', await cookieOf(env, c))).json();
  env.DB.sqlite.prepare('DELETE FROM users WHERE id = ?').run(c.id);
  assert.equal((await get(env, new URL(gone).pathname)).status, 404);
});

test('구독 주소는 GET · HEAD(주소 확인 도구)만, 다른 방법은 405', async () => {
  const { env, a } = await setup();
  const { url } = await (await get(env, '/api/calendar', await cookieOf(env, a))).json();
  const path = new URL(url).pathname;
  assert.equal((await worker.fetch(new Request(`${ORIGIN}${path}`, { method: 'HEAD' }), env, makeCtx())).status, 200);
  const post = await worker.fetch(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { origin: ORIGIN } }), env, makeCtx());
  assert.equal(post.status, 405);
  assert.equal((await post.json()).error, '그 방법으로는 안 받아요');
});

test('글 이스케이프와 75바이트 접기(한글 · 이모지를 자르지 않음)', () => {
  assert.equal(escapeText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  assert.equal(escapeText('a\rURL:x\r\nb\u0007\tc'), 'a\\nURL:x\\nb\tc'); // 홀로 있는 \r도 줄바꿈 표시로(새 속성 줄이 되지 않게), 다른 제어 문자는 뺀다
  for (const long of [`SUMMARY:${'가'.repeat(60)}`, `SUMMARY:${'가a😀é'.repeat(20)}`]) {
    const parts = fold(long).split('\r\n ');
    assert.ok(parts.length > 1);
    assert.equal(parts.join(''), long);
    for (const [i, p] of parts.entries()) {
      assert.ok(new TextEncoder().encode(p).length <= (i ? 74 : 75));
      assert.ok(!/[\ud800-\udbff]$|^[\udc00-\udfff]/.test(p)); // 이모지(서로게이트 쌍)를 가르지 않음
    }
  }
});

test('앱용 목록(/api/calendar/items): ICS와 같은 줄을 ms 시각으로, 로그인해야 받고 내 것만', async () => {
  const { env, a } = await setup();
  assert.equal((await get(env, '/api/calendar/items')).status, 401);
  const { items } = await (await get(env, '/api/calendar/items', await cookieOf(env, a))).json();
  const byTitle = Object.fromEntries(items.map((it) => [it.title, it]));
  assert.deepEqual(Object.keys(byTitle).sort(), ['마감 23:59 · 예시 보고서 [예시 과목]', '예시 수업', '예시 스터디, 2회차; 복습', '예시 시각 모름', '예시 축제'].sort());
  // 시각이 있는 일정: ms 그대로, 끝 시각이 없으면 시작과 같다
  assert.deepEqual(byTitle['예시 스터디, 2회차; 복습'], {
    key: byTitle['예시 스터디, 2회차; 복습'].key,
    title: '예시 스터디, 2회차; 복습',
    start: Date.parse('2026-11-10T15:00:00+09:00'),
    end: Date.parse('2026-11-10T16:30:00+09:00'),
    allDay: false,
    place: '예시 301동',
  });
  assert.match(byTitle['예시 스터디, 2회차; 복습'].key, /^event-\d+$/);
  assert.equal(byTitle['예시 시각 모름'].end, byTitle['예시 시각 모름'].start);
  // 종일: UTC 자정, 끝은 다음 날(여러 날이면 그 끝 날)
  assert.deepEqual([byTitle['예시 축제'].start, byTitle['예시 축제'].end, byTitle['예시 축제'].allDay], [Date.parse('2026-11-12T00:00:00Z'), Date.parse('2026-11-14T00:00:00Z'), true]);
  const due = byTitle['마감 23:59 · 예시 보고서 [예시 과목]'];
  assert.deepEqual([due.start, due.end, due.allDay, due.place], [Date.parse('2026-11-13T00:00:00Z'), Date.parse('2026-11-14T00:00:00Z'), true, null]);
  assert.match(due.key, /^task-\d+$/);
});
