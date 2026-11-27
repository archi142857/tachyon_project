// lib/caldav.js(네이버 캘린더 CalDAV 읽기)와 2_collect_ics.js의 naver 칸 시험 (담당: 컨셉 세션 11-13).
// 아이디·비밀번호·일정은 모두 지어낸 예시이고, 네이버 서버 대신 가짜 CalDAV 서버(아래 fakeNaver)를 쓴다.
// 가짜 서버의 답은 RFC 4791 모양 그대로다(접두어·주소 모양은 서버마다 달라서 일부러 섞었다).

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';
import { calendar, vevent } from './ics_fixtures.js';
import { fetchCalDav, CalDavError, calendarQuery, davTime, calendarsIn, calendarDataIn, mergeCalendars, hrefIn, NAVER_CALDAV } from '../lib/caldav.js';
import { handle, normalizeNaver, collectDue } from '../2_collect_ics.js';
import { expandCalendar, prefilter } from '../lib/ics.js';

const NOW = Date.parse('2026-11-13T05:00:00Z'); // 한국 14:00
const ID = 'exampleuser';
const PW = 'EXAMPLEPW123'; // 네이버 애플리케이션 비밀번호처럼 12자리(지어낸 값)
const FROM = new Date('2026-10-13T15:00:00Z');
const TO = new Date('2027-05-14T15:00:00Z');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function eventsCalendar() {
  return calendar(
    vevent(['UID:naver-lab@example', 'SUMMARY:예시 실험 & 정리', 'LOCATION:예시 500동', 'DTSTART;TZID=Asia/Seoul:20261116T140000', 'DTEND;TZID=Asia/Seoul:20261116T160000']),
    vevent(['UID:naver-club@example', 'SUMMARY:예시 동아리', 'DTSTART;TZID=Asia/Seoul:20261118T190000', 'DTEND;TZID=Asia/Seoul:20261118T210000', 'RRULE:FREQ=WEEKLY;COUNT=3']),
  );
}
function birthdayCalendar() {
  return calendar(vevent(['UID:naver-bday@example', 'SUMMARY:예시 생일', 'DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261202']));
}

/**
 * 가짜 네이버 CalDAV 서버. opts로 실패를 흉내 낸다.
 * calls에 [method, path, depth, auth] 를 쌓는다.
 */
function fakeNaver({ password = PW, noTimeRange = false, calendarsDown = [], downStatus = 500 } = {}) {
  const calls = [];
  const good = `Basic ${btoa(`${ID}:${password}`)}`;
  const xml = (status, body) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, { status, headers: { 'content-type': 'application/xml; charset=utf-8' } });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const headers = new Headers(init.headers);
    calls.push([method, u.pathname, headers.get('depth'), headers.get('authorization') === good ? 'ok' : 'bad', String(init.body || '')]);
    if (headers.get('authorization') !== good) return new Response('Unauthorized', { status: 401 });
    if (method === 'PROPFIND' && u.pathname === '/') {
      return xml(207, `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/principals/users/${ID}/</d:href></d:current-user-principal></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`);
    }
    if (method === 'PROPFIND' && u.pathname === `/principals/users/${ID}/`) {
      return xml(207, `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:response><D:href>/principals/users/${ID}/</D:href><D:propstat><D:prop><C:calendar-home-set><D:href>https://caldav.calendar.naver.com/caldav/${ID}/calendar/</D:href></C:calendar-home-set></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>`);
    }
    if (method === 'PROPFIND' && u.pathname === `/caldav/${ID}/calendar/`) {
      return xml(
        207,
        `<multistatus xmlns="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">` +
          `<response><href>/caldav/${ID}/calendar/</href><propstat><prop><resourcetype><collection/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>` +
          `<response><href>/caldav/${ID}/calendar/1001/</href><propstat><prop><resourcetype><collection/><cal:calendar/></resourcetype><displayname>내 캘린더</displayname>` +
          `<cal:supported-calendar-component-set><cal:comp name="VEVENT"/><cal:comp name="VTODO"/></cal:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>` +
          `<response><href>/caldav/${ID}/calendar/1002/</href><propstat><prop><resourcetype><collection/><cal:calendar/></resourcetype><displayname>기념일</displayname></prop><status>HTTP/1.1 200 OK</status></propstat></response>` +
          `<response><href>/caldav/${ID}/calendar/todo/</href><propstat><prop><resourcetype><collection/><cal:calendar/></resourcetype><displayname>할 일</displayname>` +
          `<cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>` +
          `</multistatus>`,
      );
    }
    if (method === 'REPORT') {
      const id = u.pathname.split('/').filter(Boolean).pop();
      if (calendarsDown.includes(id)) return new Response('oops', { status: downStatus });
      if (noTimeRange && String(init.body).includes('time-range')) return new Response('time-range not supported', { status: 400 });
      const data = id === '1001' ? eventsCalendar() : birthdayCalendar();
      // 하나는 글자 탈출(&lt;)로, 하나는 CDATA로 준다
      const payload = id === '1001' ? esc(data) : `<![CDATA[${data}]]>`;
      return xml(207, `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>${u.pathname}x.ics</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag><c:calendar-data>${payload}</c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`);
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}

test('davTime·calendarQuery: UTC 시각과 기간 거르기', () => {
  assert.equal(davTime(FROM), '20261013T150000Z');
  const q = calendarQuery(FROM, TO);
  assert.match(q, /<c:time-range start="20261013T150000Z" end="20270514T150000Z"\/>/);
  assert.match(q, /comp-filter name="VEVENT"/);
  assert.doesNotMatch(calendarQuery(null, null), /time-range/);
});

test('XML 읽기: 접두어가 달라도 주소·캘린더·일정 글을 찾는다', () => {
  const principal = '<x:multistatus xmlns:x="DAV:"><x:response><x:propstat><x:prop><x:current-user-principal><x:href>/p/me/</x:href></x:current-user-principal></x:prop></x:propstat></x:response></x:multistatus>';
  assert.equal(hrefIn(principal, 'current-user-principal', 'https://dav.example.invalid/'), 'https://dav.example.invalid/p/me/');
  const list = '<multistatus xmlns="DAV:"><response><href>/c/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>' +
    '<response><href>/c/a/</href><propstat><prop><resourcetype><collection/><C:calendar xmlns:C="urn:ietf:params:xml:ns:caldav"/></resourcetype></prop></propstat></response></multistatus>';
  assert.deepEqual(calendarsIn(list, 'https://dav.example.invalid/c/'), ['https://dav.example.invalid/c/a/']);
  const data = `<d:multistatus xmlns:d="DAV:"><d:response><c:calendar-data xmlns:c="urn:ietf:params:xml:ns:caldav">${esc(eventsCalendar())}</c:calendar-data></d:response></d:multistatus>`;
  const [one] = calendarDataIn(data);
  assert.match(one, /SUMMARY:예시 실험 & 정리/); // &amp; → &
  assert.match(one, /^BEGIN:VCALENDAR/);
  const [odd] = calendarDataIn(`<c:calendar-data>${esc(eventsCalendar()).replace('SUMMARY:', 'SUMMARY:&#x110000;&#99999999;')}</c:calendar-data>`);
  assert.match(odd, /SUMMARY:��예시 실험/); // 범위 밖 문자 참조는 대체 문자(RangeError로 받기 전체가 죽지 않게)
});

test('mergeCalendars: VTIMEZONE은 하나만, VEVENT는 모두 → lib/ics가 그대로 펼친다', () => {
  const zone = 'BEGIN:VTIMEZONE\nTZID:Asia/Seoul\nBEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:+0900\nTZOFFSETTO:+0900\nEND:STANDARD\nEND:VTIMEZONE';
  const a = eventsCalendar().replace('BEGIN:VEVENT', `${zone}\r\nBEGIN:VEVENT`);
  const b = birthdayCalendar().replace('BEGIN:VEVENT', `${zone}\r\nBEGIN:VEVENT`);
  const merged = mergeCalendars([a, b]);
  assert.equal(merged.match(/BEGIN:VTIMEZONE/g).length, 1);
  assert.equal(merged.match(/BEGIN:VEVENT/g).length, 3);
  assert.ok(merged.startsWith('BEGIN:VCALENDAR\r\n') && merged.endsWith('END:VCALENDAR\r\n'));
  assert.doesNotMatch(merged, /[^\r]\n/); // 줄 끝은 모두 CRLF
  const window = { from: FROM, to: TO };
  const { items } = expandCalendar(prefilter(merged, FROM.getTime(), TO.getTime()), window);
  assert.deepEqual(items.map((i) => i.title).sort(), ['예시 동아리', '예시 동아리', '예시 동아리', '예시 생일', '예시 실험 & 정리']);
});

test('fetchCalDav: 사람 주소 → 캘린더 집 → 일정 캘린더 둘(할 일 캘린더는 뺌) → 기간 안 일정', async () => {
  const { fetchImpl, calls } = fakeNaver();
  const { text, calendars, read } = await fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl });
  assert.deepEqual([calendars, read], [2, 2]);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 3);
  assert.deepEqual(
    calls.map(([m, p, d]) => `${m} ${p} ${d}`),
    ['PROPFIND / 0', `PROPFIND /principals/users/${ID}/ 0`, `PROPFIND /caldav/${ID}/calendar/ 1`, `REPORT /caldav/${ID}/calendar/1001/ 1`, `REPORT /caldav/${ID}/calendar/1002/ 1`],
  );
  assert.ok(calls.every((c) => c[3] === 'ok'));
  assert.ok(calls.filter((c) => c[0] === 'REPORT').every((c) => c[4].includes('time-range')));
  assert.equal(NAVER_CALDAV, 'https://caldav.calendar.naver.com/');
});

test('fetchCalDav: 비밀번호가 틀리면 auth 오류(다시 넣어야 함), 문장에 아이디·비밀번호가 없다', async () => {
  const { fetchImpl } = fakeNaver({ password: 'OTHERPASSWORD99' });
  await assert.rejects(fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl }), (err) => {
    assert.ok(err instanceof CalDavError);
    assert.equal(err.auth, true);
    assert.equal(err.permanent, true);
    assert.ok(!err.message.includes(ID) && !err.message.includes(PW));
    return true;
  });
});

test('fetchCalDav: 기간 거르기를 못 하는 서버면 거르기 없이 다시, 한 캘린더가 고장 나도(5xx · 403) 나머지는 받는다', async () => {
  const a = fakeNaver({ noTimeRange: true });
  const r1 = await fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl: a.fetchImpl });
  assert.equal(r1.text.match(/BEGIN:VEVENT/g).length, 3);
  assert.equal(a.calls.filter((c) => c[0] === 'REPORT').length, 4); // 캘린더마다 두 번

  const b = fakeNaver({ calendarsDown: ['1002'] });
  const r2 = await fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl: b.fetchImpl });
  assert.equal(r2.text.match(/BEGIN:VEVENT/g).length, 2);
  assert.deepEqual([r2.read, r2.calendars], [1, 2]); // 다 받지 못함 → 2_collect_ics는 사라진 일정을 지우지 않는다

  // 같은 비밀번호로 캘린더를 찾은 뒤의 403은 그 캘린더 하나의 권한이라 비밀번호 오류로 막지 않는다
  const d = fakeNaver({ calendarsDown: ['1002'], downStatus: 403 });
  const r3 = await fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl: d.fetchImpl });
  assert.deepEqual([r3.events, r3.read, r3.calendars], [2, 1, 2]);

  const c = fakeNaver({ calendarsDown: ['1001', '1002'] });
  await assert.rejects(fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl: c.fetchImpl }), /불러오지 못했어요/);
});

test('normalizeNaver: 아이디는 @naver.com 앞부분, 로그인 비밀번호 같은 짧은 글은 받지 않는다', () => {
  assert.deepEqual(normalizeNaver({ id: ' ExampleUser@naver.com ', password: 'EXAM PLEP W123' }), { id: 'exampleuser', password: 'EXAMPLEPW123' });
  assert.throws(() => normalizeNaver({ id: '', password: PW }), /아이디/);
  assert.throws(() => normalizeNaver({ id: 'a b', password: PW }), /아이디/);
  assert.throws(() => normalizeNaver({ id: ID, password: 'short' }), /애플리케이션 비밀번호/);
  assert.throws(() => normalizeNaver({ id: ID, password: 'EXAMPLEAPPPW1234' }), /12자리/); // 12자가 아니면(로그인 비밀번호 등) 안 받는다
  assert.throws(() => normalizeNaver('exampleuser'), /아이디와 애플리케이션 비밀번호/);
});

// ── 2_collect_ics.js의 naver 칸(가짜 네이버 서버를 globalThis.fetch로) ──

const req = (path, init = {}) => new Request(`https://tachyon.example.invalid${path}`, init);
const realFetch = globalThis.fetch;
const realNow = Date.now;

/** 가짜 서버(fakeNaver · fakeServer)를 네이버 주소에 물려 fn을 돌리고, fetch · Date.now를 되돌린다 */
async function withNaver(fake, fn) {
  globalThis.fetch = (url, init) => (String(url).startsWith(NAVER_CALDAV) ? fake.fetchImpl(url, init) : Promise.resolve(new Response('no', { status: 404 })));
  Date.now = () => NOW;
  try {
    return await fn(fake);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
}

test('PUT /api/feeds {naver}: 연결하면 일정이 source naver로 들어오고, 아이디·비밀번호는 잠가 둔다', async () => {
  await withNaver(fakeNaver(), async () => {
    const env = makeEnv();
    const user = await addTestUser(env);
    const res = await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: { id: ID, password: PW } }) }), env, makeCtx(), user);
    const data = await res.json();
    assert.equal(res.status, 200);
    const [r] = data.results;
    assert.equal(r.kind, 'naver');
    assert.equal(r.saved, true);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.events, 5); // 실험 1 + 동아리 3 + 생일 1
    const n = (await env.DB.prepare("SELECT count(*) AS n FROM events WHERE source = 'naver'").first()).n;
    assert.equal(n, 5);
    const lab = await env.DB.prepare("SELECT title, start, place FROM events WHERE source = 'naver' AND ext_id = 'naver-lab@example'").first();
    assert.deepEqual(lab, { title: '예시 실험 & 정리', start: '2026-11-16T14:00:00+09:00', place: '예시 500동' });

    const feed = data.feeds.find((f) => f.kind === 'naver');
    assert.equal(feed.set, true);
    assert.equal(feed.hint, '네이버 · ex******');
    const dump = JSON.stringify(data) + JSON.stringify((await env.DB.prepare('SELECT * FROM feeds').all()).results);
    assert.ok(!dump.includes(PW) && !dump.includes(ID), '아이디·비밀번호가 새면 안 됨');

    // Cron도 같은 길로 받는다(15분 뒤)
    Date.now = () => NOW + 15 * 60 * 1000;
    const summary = await collectDue(env, NOW + 15 * 60 * 1000);
    assert.equal(summary.feeds, 1);
    assert.equal(summary.failed, 0);

    // 연결 끊기: 줄과 일정이 함께 지워진다
    const del = await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: null }) }), env, makeCtx(), user)).json();
    assert.equal(del.results[0].removed, true);
    assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM events WHERE source = 'naver'").first()).n, 0);
    assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM feeds WHERE kind = 'naver'").first()).n, 0);
  });
});

test('PUT /api/feeds {naver}: 비밀번호가 틀리면 저장하지 않고 까닭을 칸 아래에', async () => {
  await withNaver(fakeNaver({ password: 'OTHERPASSWORD99' }), async () => {
    const env = makeEnv();
    const user = await addTestUser(env);
    const data = await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: { id: ID, password: PW } }) }), env, makeCtx(), user)).json();
    const [r] = data.results;
    assert.equal(r.saved, false);
    assert.match(r.error, /애플리케이션 비밀번호/);
    assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM feeds').first()).n, 0);

    const bad = await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: { id: ID, password: 'short' } }) }), env, makeCtx(), user)).json();
    assert.equal(bad.results[0].saved, false);
    assert.match(bad.results[0].error, /애플리케이션 비밀번호/);
  });
});

// ── 질의가 일정 글을 안 줄 때(11-13 17:49 사람 "일정 0개를 받았어요" 뒤에 더함) ──
// 서버마다 calendar-query 답이 달라서: 주소만 주거나, 빈 답을 주거나, multiget을 못 하거나, VEVENT만 주는 경우를 흉내 낸다.

/** 캘린더 하나(/cal/1/)에 일정 셋(a·b·c.ics, many면 n0…n<many-1>.ics). mode로 질의 답을 바꾼다. multiget 'once' = 첫 묶음만 되고 다음은 500 */
function fakeServer({ query = 'data', multiget = true, bare = false, empty = false, many = 0 } = {}) {
  const calls = [];
  const good = `Basic ${btoa(`${ID}:${PW}`)}`;
  const xml = (body) => new Response(`<?xml version="1.0"?>${body}`, { status: 207, headers: { 'content-type': 'application/xml' } });
  const objects = empty || many
    ? {}
    : {
        'a.ics': calendar(vevent(['UID:obj-a@example', 'SUMMARY:예시 가', 'DTSTART;TZID=Asia/Seoul:20261117T100000', 'DTEND;TZID=Asia/Seoul:20261117T110000'])),
        'b.ics': calendar(vevent(['UID:obj-b@example', 'SUMMARY:예시 나', 'DTSTART;TZID=Asia/Seoul:20261119T100000', 'DTEND;TZID=Asia/Seoul:20261119T110000'])),
        'c.ics': calendar(vevent(['UID:obj-c@example', 'SUMMARY:예시 다', 'DTSTART;VALUE=DATE:20261125', 'DTEND;VALUE=DATE:20261126'])),
      };
  for (let i = 0; i < many; i++) objects[`n${i}.ics`] = calendar(vevent([`UID:obj-n${i}@example`, `SUMMARY:예시 ${i}`, 'DTSTART;TZID=Asia/Seoul:20261117T100000', 'DTEND;TZID=Asia/Seoul:20261117T110000']));
  const body = (name) => {
    const data = objects[name];
    return bare ? data.replace(/^[\s\S]*?(BEGIN:VEVENT[\s\S]*END:VEVENT)[\s\S]*$/, '$1') : data;
  };
  const resp = (name, withData) =>
    `<d:response><d:href>/cal/1/${name}</d:href><d:propstat><d:prop><d:getetag>"${name}"</d:getetag>${withData ? `<c:calendar-data>${esc(body(name))}</c:calendar-data>` : ''}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const headers = new Headers(init.headers);
    const reqBody = String(init.body || '');
    const kind = method === 'REPORT' ? (reqBody.includes('calendar-multiget') ? 'multiget' : reqBody.includes('time-range') ? 'query-range' : 'query') : method;
    calls.push(`${kind} ${u.pathname}`);
    if (headers.get('authorization') !== good) return new Response('no', { status: 401 });
    if (method === 'PROPFIND' && u.pathname === '/') {
      return xml(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/p/</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>`);
    }
    if (method === 'PROPFIND' && u.pathname === '/p/') {
      return xml(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/p/</d:href><d:propstat><d:prop><c:calendar-home-set><d:href>/cal/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>`);
    }
    if (method === 'PROPFIND' && u.pathname === '/cal/') {
      return xml(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/cal/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/cal/1/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>`);
    }
    if (method === 'PROPFIND' && u.pathname === '/cal/1/') {
      const members = Object.keys(objects)
        .map((n, i) => `<d:response><d:href>/cal/1/${n}</d:href><d:propstat><d:prop><d:resourcetype/><d:getlastmodified>Fri, 1${i} Nov 2026 01:00:00 GMT</d:getlastmodified></d:prop></d:propstat></d:response>`)
        .join('');
      return xml(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/cal/1/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>${members}</d:multistatus>`);
    }
    if (method === 'REPORT' && u.pathname === '/cal/1/') {
      if (kind === 'multiget') {
        if (!multiget) return new Response('no multiget', { status: 405 });
        if (multiget === 'once' && calls.filter((c) => c.startsWith('multiget')).length > 1) return new Response('busy', { status: 500 });
        const names = [...reqBody.matchAll(/<d:href>\/cal\/1\/([^<]+)<\/d:href>/g)].map((m) => m[1]);
        return xml(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${names.map((n) => resp(n, true)).join('')}</d:multistatus>`);
      }
      if (query === 'empty') return xml('<d:multistatus xmlns:d="DAV:"/>');
      const withData = query === 'data';
      return xml(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${Object.keys(objects).map((n) => resp(n, withData)).join('')}</d:multistatus>`);
    }
    if (method === 'GET' && u.pathname.startsWith('/cal/1/')) return new Response(body(u.pathname.split('/').pop()), { status: 200, headers: { 'content-type': 'text/calendar' } });
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}

const BASE = 'https://dav.example.invalid/';
const run = (f) => fetchCalDav({ base: BASE, user: ID, password: PW, from: FROM, to: TO, fetchImpl: f.fetchImpl });

test('질의가 주소만 주면(일정 글 없이) multiget으로 글을 받는다', async () => {
  const f = fakeServer({ query: 'hrefs' });
  const r = await run(f);
  assert.equal(r.events, 3);
  assert.deepEqual(f.calls.slice(3), ['query-range /cal/1/', 'multiget /cal/1/']);
  assert.equal(r.trace, '1:q207/3/0·m207/3');
});

test('질의가 빈 답이면(기간 거르기를 못 함) 목록을 받아 multiget, 최근에 고친 것부터', async () => {
  const f = fakeServer({ query: 'empty' });
  const r = await run(f);
  assert.equal(r.events, 3);
  assert.deepEqual(f.calls.slice(3), ['query-range /cal/1/', 'query /cal/1/', 'PROPFIND /cal/1/', 'multiget /cal/1/']);
  assert.equal(r.trace, '1:q207/0/0·q207/0/0·l3·m207/3');
  const order = [...r.text.matchAll(/^UID:(obj-\w)@example/gm)].map((m) => m[1]);
  assert.deepEqual(order, ['obj-c', 'obj-b', 'obj-a']); // getlastmodified 늦은 것부터
});

test('multiget을 못 하면 하나씩 GET(조금만), VEVENT만 온 글은 VCALENDAR로 싼다', async () => {
  const f = fakeServer({ query: 'hrefs', multiget: false, bare: true });
  const r = await run(f);
  assert.equal(r.events, 3);
  assert.equal(r.trace, '1:q207/3/0·m405·g3/3');
  assert.ok(f.calls.filter((c) => c.startsWith('GET')).length === 3);
  const window = { from: FROM, to: TO };
  const { items } = expandCalendar(prefilter(r.text, FROM.getTime(), TO.getTime()), window);
  assert.deepEqual(items.map((i) => i.title).sort(), ['예시 가', '예시 나', '예시 다']);

  const g = fakeServer({ query: 'data', bare: true });
  assert.equal((await run(g)).events, 3); // 질의 답의 VEVENT만 온 글도
});

test('multiget이 둘째 묶음에서 실패하면 못 받은 것부터 GET하고, 다 못 받았으면 read에 세지 않는다', async () => {
  const f = fakeServer({ query: 'hrefs', many: 60, multiget: 'once' });
  const r = await run(f);
  assert.equal(r.trace, '1:q207/60/0·m207/50·m500·g8/8');
  assert.deepEqual(f.calls.filter((c) => c.startsWith('GET')), Array.from({ length: 8 }, (_, i) => `GET /cal/1/n${50 + i}.ics`)); // 이미 받은 앞 묶음은 다시 받지 않는다
  assert.deepEqual([r.events, r.read, r.calendars], [58, 0, 1]); // 2개는 못 받음 → 2_collect_ics는 사라진 일정을 지우지 않는다
});

test('정말 빈 캘린더면 오류 없이 0개, 진단에는 개수·상태 번호만(아이디·주소 없음)', async () => {
  const f = fakeServer({ empty: true, query: 'empty' });
  const r = await run(f);
  assert.equal(r.events, 0);
  assert.equal(r.trace, '1:q207/0/0·q207/0/0·l0');
  assert.ok(!r.trace.includes(ID) && !r.trace.includes('/cal/'));
});

test('요청 수 한도에 닿으면 더 보내지 않고, 앞 캘린더까지 받은 것만 돌려준다(Workers 바깥 요청 한도 보호)', async () => {
  const f = fakeServer({ query: 'empty' });
  await assert.rejects(fetchCalDav({ base: BASE, user: ID, password: PW, from: FROM, to: TO, fetchImpl: f.fetchImpl, budget: 4 }), /불러오지 못했어요/);
  assert.equal(f.calls.length, 4);

  const n = fakeNaver();
  const r = await fetchCalDav({ user: ID, password: PW, from: FROM, to: TO, fetchImpl: n.fetchImpl, budget: 4 });
  assert.equal(n.calls.length, 4);
  assert.deepEqual([r.events, r.read, r.calendars, r.trace], [2, 1, 2, '1:q207/1/1 2:한도']); // read < calendars → 지우지 않는다
});

test('본문이 한도를 넘으면(머리의 길이로 · 받는 중에) 크기 글, 받다가 끊기면 연결 글(모두 CalDavError)', async () => {
  const opts = { base: BASE, user: ID, password: PW, from: FROM, to: TO };
  const isError = (re) => (err) => err instanceof CalDavError && re.test(err.message);
  const huge = async () => new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207, headers: { 'content-length': '999999999' } });
  const tooBig = (err) => isError(/일정이 너무 많아/)(err) && err.permanent; // 크기는 저절로 줄지 않아 다시 받지 않는다
  await assert.rejects(fetchCalDav({ ...opts, fetchImpl: huge }), tooBig);
  await assert.rejects(fetchCalDav({ ...opts, fetchImpl: fakeServer().fetchImpl, maxChars: 100 }), tooBig);
  const cut = async () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('끊김')) }), { status: 207 });
  await assert.rejects(fetchCalDav({ ...opts, fetchImpl: cut }), (err) => isError(/연결하지 못했어요\. 잠시 뒤 자동으로 다시 불러와요/)(err) && !err.permanent);
});

test('PUT /api/feeds {naver}: 너무 크면 저장하지 않고 크기 글을 칸 아래에', async () => {
  const huge = async () => new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207, headers: { 'content-length': '999999999' } });
  await withNaver({ fetchImpl: huge }, async () => {
    const env = makeEnv();
    const user = await addTestUser(env);
    const [r] = (await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: { id: ID, password: PW } }) }), env, makeCtx(), user)).json()).results;
    assert.equal(r.saved, false);
    assert.match(r.error, /일정이 너무 많아 불러오지 못했어요\. 네이버에서 쓰지 않는 캘린더를 정리한 뒤 다시 연결해 주세요$/);
    assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM feeds').first()).n, 0);
  });
});

test('PUT /api/feeds {naver}: 일정이 0개면 결과에 진단 한 줄(note)', async () => {
  await withNaver(fakeServer({ empty: true, query: 'empty' }), async () => {
    const env = makeEnv();
    const user = await addTestUser(env);
    const data = await (await handle(req('/api/feeds', { method: 'PUT', body: JSON.stringify({ naver: { id: ID, password: PW } }) }), env, makeCtx(), user)).json();
    const [r] = data.results;
    assert.equal(r.saved, true);
    assert.equal(r.events, 0);
    assert.equal(r.note, '네이버에서 불러온 일정이 없어요(진단: 캘린더 1개 · 일정 글 0개 · 1:q207/0/0·q207/0/0·l0)');
  });
});
