// 2. ICS 수집 (담당: 서버 세션)
//
// eTL·구글·애플 캘린더 주소(ICS)와 네이버 캘린더(CalDAV)를 받아 eTL 과제는 tasks, 나머지는 events에 넣는다.
// 안드로이드 앱이 읽어 올린 폰 캘린더도 events에 넣는다(아래 '폰 캘린더').
//
//   GET  /api/feeds          내 칸 넷(etl·google·apple·naver)의 상태. 주소 원문은 돌려주지 않는다.
//   PUT  /api/feeds          {"etl": "https://…", "google": "", "apple": null, "naver": {"id": "…", "password": "…"}}
//                            글 = 저장(바꾸기), "" 또는 null = 지우기, 칸이 없으면 그대로.
//                            붙이자마자 한 번 받아 보고 칸마다 결과를 돌려준다:
//                            results[] = {kind, ok, saved, removed, same, tasks, events, count, changes, note, linked, error}
//                            모양이 틀리거나 이미 안 열리는 주소는 저장하지 않는다(saved: false).
//   POST /api/feeds/collect  내 주소를 지금 다시 받는다(멈춘 주소도 한 번 더 시도). 1분 안에 받은 주소는 건너뜀(recent: true).
//   POST /api/feeds/device   앱이 폰 캘린더 일정을 올린다(아래 '폰 캘린더').
//   Cron */15 * * * *        오래 안 받은 주소부터 FEEDS_PER_RUN개를 받는다(바깥 요청 한도 REQUESTS_PER_RUN 안에서).
//
// 주소 규칙(docs/tachyon/캘린더_주소_찾기.md '서버 규칙')
// - 다듬기: 앞뒤 공백, webcal:// → https://. 1단계에는 아는 모양만 받는다(서버가 아무 주소나 대신 받아 오지 않게):
//   eTL = https://myetl.snu.ac.kr/….ics, 구글 = https://calendar.google.com/calendar/ical/…/private-…/….ics,
//   애플 = https://p…-caldav.icloud.com/published/…
// - 화면에는 주소 끝 4자만(urlHint). 주소가 401·403·404·410이나 ICS가 아닌 글, 5MB 넘는 글로 두 번 이어서 답하면
//   그 주소 수집을 멈추고 '다시 붙여 주세요'를 보인다(feeds.dead_count).
//
// 규칙
// - 같은 일정은 (user_id, source, ext_id)로 하나만. source = 칸 이름(etl·google·apple·naver, 폰 캘린더는 device),
//   ext_id = ICS의 UID, 반복 일정은 'UID#몇 번째'(UTC 시각 또는 날짜).
// - 구글 캘린더를 API로 연동한 사람(12_gcal.js)의 구글 주소는 저장만 하고(붙일 때 열리는지만 본다) 일정은 넣지 않는다.
//   연동으로 받은 일정(ext_id = gcal_id)은 주소 칸이 지우지 않는다 — 지우면 트리거가 구글에서도 지운다.
// - 기간은 이번 학기 개강(지난 30일이 더 이르면 그때) ~ 앞으로 6개월(11-28 넓힘, 계획 1단계는 지난 30일). 이 기간과 겹치는 일정 가운데 주소에서 사라진 것은 지운다. 기간 밖은 그대로 둔다.
// - 바뀐 줄만 쓴다(D1 무료 한도: 하루 쓰기 10만 줄): 거른 내용의 지문이 지난번과 같으면 건너뛰고,
//   다를 때도 값이 바뀐 줄만 고친다. 지문에 기간 첫날 · 끝날을 넣어 하루 한 번은 다시 펼친다(반복 일정 기간이 움직이므로).
// - 할 일의 done·minutes·ready, 일정의 important는 사용자·AI 값이라 덮어쓰지 않는다.
// - 주소는 APP_SECRET으로 잠가 feeds.url에만 둔다. 응답·로그·오류 문장에 주소를 넣지 않는다.
//
// 표(schema.sql): feeds(칸 하나 = 한 줄, url은 잠근 주소), events, tasks, log(ics_sync · ics_fail · device_sync)

import { prefilter, expandCalendar, fingerprint, isAssignment, assertIcs, IcsError, clean } from './lib/ics.js';
import { seal, unseal } from './lib/secret.js';
import { json, fail, readJson, UserError } from './lib/http.js';
import { kstIso, kstDate, kstMidnight, pastFrom, DAY_MS } from './lib/time.js';
import { logStatement, logAction } from './lib/log.js';
import { dbProblem, DB_PROBLEM_REPLY } from './lib/dberror.js';
import { fetchCalDav, CalDavError, TOO_BIG as NAVER_TOO_BIG } from './lib/caldav.js';
import { isLinked } from './12_gcal.js';
import { HIDE_ON } from './lib/series.js';

// naver = 네이버 캘린더(11-13 컨셉, 사람 요청). 구독 주소가 없어 CalDAV로 읽는다(lib/caldav.js):
// PUT {"naver": {"id": "네이버 아이디", "password": "애플리케이션 비밀번호"}}. 둘을 JSON으로 묶어 주소처럼 잠가 feeds.url에 둔다.
export const KINDS = ['etl', 'google', 'apple', 'naver'];


const PAST_DAYS = 30;
const FUTURE_DAYS = 183;
const STALE_MS = 14 * 60 * 1000; // 15분 Cron이 매번 다시 받게
const STUCK_MS = 3 * 60 * 1000; // 시도 뒤 이만큼 지나도 결과가 없으면 '멈춤'
const DEAD_AFTER = 2; // 주소가 안 열린 답이 이만큼 이어지면 Cron이 그 주소를 멈춘다
const FETCH_TIMEOUT_MS = 15000;
const MAX_CHARS = 5_000_000; // 캘린더 크기 한도(바이트): 받기 전에는 content-length로, 받는 동안에는 받은 바이트를 세어 본다
const TOO_BIG = '캘린더가 너무 커요(5MB 넘음). 일정이 적은 캘린더의 주소를 넣어 주세요';
const MAX_HOPS = 3; // 주소가 다른 곳으로 넘길 때(3xx) 따라가는 수
const MANUAL_GAP_MS = 60 * 1000; // '지금 받기'를 거듭 눌러도 같은 주소는 1분에 한 번만(eTL·구글에 요청이 몰리지 않게)
const FEEDS_PER_RUN = 15; // Cron 한 번에 받는 주소 수 상한(주소마다 DB 질의 최대 3번: 쓰기 전 확인 · 쓰기 · 기록 → 15개 47번, 한 번 50개 안). wrangler.toml FEEDS_PER_RUN으로 줄인다
const REQUESTS_PER_RUN = 45; // Cron 한 번의 바깥 요청 수(무료 요금제는 한 번에 50개까지, wrangler.toml)
const NAVER_REQUESTS = 30; // 네이버 칸 하나를 받을 때 쓰는 요청 수 한도(lib/caldav.js budget). 주소 칸은 1개

// ── 길 나누기 ────────────────────────────────────────────────────

export async function handle(request, env, ctx, user) {
  if (!user) return fail(401, '로그인이 필요해요');
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (pathname === '/api/feeds' && method === 'GET') return json({ ok: true, feeds: await listFeeds(env, user.id) });
  if (pathname === '/api/feeds' && method === 'PUT') return saveFeeds(request, env, user.id);
  if (pathname === '/api/feeds/collect' && method === 'POST') {
    const results = await collectUser(env, user.id, { force: true, minGapMs: MANUAL_GAP_MS });
    return json({ ok: true, results, feeds: await listFeeds(env, user.id) });
  }
  if (pathname === '/api/feeds/device' && method === 'POST') return saveDeviceEvents(request, env, user.id);
  if (pathname === '/api/feeds' || pathname === '/api/feeds/collect' || pathname === '/api/feeds/device') return fail(405, '그 방법으로는 안 받아요');
  return fail(404, '없는 주소예요');
}

export async function scheduled(event, env, ctx) {
  const summary = await collectDue(env);
  console.log('ICS 수집(Cron)', JSON.stringify(summary));
}

// ── 폰 캘린더(안드로이드 앱이 읽어 올림) ─────────────────────────
//
//   POST /api/feeds/device  {"events": [{ "id": "12", "title": "…", "start": 1794528000000, "end": …, "allDay": false, "place": "…" }]}
//   → { ok: true, count: 넣은 수, same: 다른 캘린더와 겹쳐 뺀 수, unchanged: 지난번(6시간 안)과 같은 목록이라 넣지 않았으면 true,
//       cut: DEVICE_MAX를 넘어 못 넣은 수(넘을 때만) }
// 앱(web/src/native.js)이 열릴 때마다 폰 캘린더의 수집 기간 일정을 통째로 보낸다. source = 'device', ext_id = '<폰 일정 id>@<시작>'
// (되풀이 일정은 id가 같아서 시작을 붙인다). 보낸 목록에 없는 device 일정은 지운다(폰에서 지운 것).
// 주소로 이미 받는 캘린더(구글 등)와 이름·시작이 같은 것은 넣지 않는다(같은 일정이 두 번 보이지 않게).
// 지난번(6시간 안)과 똑같은 목록이면 DB에 다시 넣지 않고 지난 결과를 준다 — 앱을 열 때마다 오는데 대개 그대로라서.
// 기간 안 일정이 DEVICE_MAX개를 넘으면 시작이 이른 것부터 그만큼만 넣는다(늘 같은 것이 남아 넣었다 지우기를 되풀이하지 않게).
// (11-12 무료 D1 하루 읽기 500만 줄을 넘긴 주범이 이 요청이었다: 색인 없이 한 번에 83만 줄 → 색인 뒤 6천 줄 → 같으면 수십 줄)
const DEVICE_MAX = 3000;
const DEVICE_BODY_CHARS = 1024 * 1024;
const DEVICE_SAME_MS = 6 * 60 * 60 * 1000;

async function saveDeviceEvents(request, env, userId, now = Date.now()) {
  const body = await readJson(request, DEVICE_BODY_CHARS);
  // 이 길이를 넘는 본문은 readJson이 null을 준다 → 형식이 아니라 일정이 너무 많은 것
  if (!body && Number(request.headers.get('content-length')) > DEVICE_BODY_CHARS) {
    return fail(413, '폰 캘린더 일정이 너무 많아 받지 못했어요. 폰 캘린더 앱에서 쓰지 않는 캘린더를 끄고 다시 시도해 주세요');
  }
  if (!body || !Array.isArray(body.events)) return fail(400, 'JSON 본문이 필요해요: {"events": [...]}');
  const { from, to } = syncWindow(now);
  const range = [kstDate(from.getTime()), kstDate(to.getTime())];
  const skip = await mirroredCalendars(env, userId, body.events, range, now);
  const seen = new Set(); // 같은 이름 · 시작이 두 캘린더에(공휴일 캘린더 둘 등) → 하나만
  const inWindow = body.events
    .filter((e) => e && Number.isFinite(e.start) && e.start >= from.getTime() && e.start < to.getTime() && !skip.has(String(e.cal ?? '')))
    .sort((a, b) => a.start - b.start)
    .filter((e) => {
      const k = `${clean(e.title)}\n${e.allDay ? kstDate(e.start) : e.start}`;
      return !seen.has(k) && seen.add(k);
    });
  const cut = Math.max(0, inWindow.length - DEVICE_MAX);
  const events = inWindow.slice(0, DEVICE_MAX).map((e) => {
    // 종일 일정 → 한국 날짜만. 폰은 UTC 0시(한국 9시)로도, 그 지역 자정(한국 0시 = UTC 전날 15시)으로도 준다(web/src/native.js ALL_DAY_SLACK)
    const day = (ms) => kstDate(ms);
    // 끝이 1년보다 먼 일정은 끝을 버린다(터무니없는 값은 날짜로 못 바꿔 요청 전체가 500이 된다)
    const end = Number.isFinite(e.end) && e.end > e.start && e.end - e.start <= 366 * DAY_MS ? e.end : null;
    return {
      extId: `${String(e.id).slice(0, 80)}@${e.start}`,
      title: clean(e.title) || '(제목 없음)', // 주소 일정(lib/ics.js)과 같게 다듬어야 겹침 확인(이름·시작)이 맞는다
      start: e.allDay ? day(e.start) : kstIso(e.start),
      end: end ? (e.allDay ? day(end) : kstIso(end)) : null,
      place: clean(e.place) || null,
    };
  });
  // 주소 칸 목록도 지문에 넣는다: 칸을 붙이거나 지우면 겹쳐서 뺐던 폰 일정을 다음에 다시 맞춘다
  const { results: feeds } = await env.DB.prepare('SELECT kind FROM feeds WHERE user_id = ? ORDER BY kind').bind(userId).all();
  const hash = (await fingerprint(JSON.stringify({ events, feeds: feeds.map((f) => f.kind) }))).slice(0, 32);
  const extra = cut ? { cut } : {};
  const last = await lastDeviceSync(env, userId, now);
  if (last && last.hash === hash && Number.isInteger(last.count)) {
    await logAction(env, userId, 'device_sync', { sent: events.length, hash, count: last.count, skipped: true });
    return json({ ok: true, count: last.count, same: events.length - last.count, unchanged: true, ...extra });
  }
  // 날짜 글자로 자른다(range, 위): 기간 첫날의 하루 종일 일정('2026-10-10')도 시각 일정과 함께 기간에 든다(syncFeed와 같게)
  // 폰에서 시각을 옮기면 ext_id(시작이 들어 있음)가 바뀌어 새 줄로 들어가고 옛 줄은 지워진다 → 옛 줄의 리마인드 · 중요를 새 줄에 넣는다
  // (주소 일정은 UID가 그대로라 남는다). 되풀이 일정은 id가 같으니 그 id가 이번 목록에 하나일 때만
  const { results: marked } = await env.DB.prepare(
    "SELECT ext_id, remind, important FROM events WHERE user_id = ? AND source = 'device' AND start >= ? AND start < ? AND (remind IS NOT NULL OR important = 1)",
  )
    .bind(userId, ...range)
    .all();
  const phoneId = (extId) => extId.slice(0, extId.lastIndexOf('@'));
  const once = new Map(); // 폰 일정 id → 이번 목록의 그 일정(둘 이상이면 null)
  for (const e of events) once.set(phoneId(e.extId), once.has(phoneId(e.extId)) ? null : e);
  for (const m of marked) {
    const e = once.get(phoneId(m.ext_id));
    if (e && e.extId !== m.ext_id) Object.assign(e, { remind: m.remind, important: m.important });
  }
  const results = await env.DB.batch([
    ...eventStatements(env, userId, 'device', events, range, true, { skipTwins: true }),
    deviceTwinCleanup(env, userId),
    env.DB.prepare("SELECT count(*) AS n FROM events WHERE user_id = ? AND source = 'device' AND start >= ? AND start < ?").bind(userId, ...range),
  ]);
  const count = results.at(-1).results[0].n;
  await logAction(env, userId, 'device_sync', { sent: events.length, hash, count });
  return json({ ok: true, count, same: events.length - count, ...extra });
}

/**
 * 구글 연동(12_gcal.js)이 이미 받는 구글 캘린더의 폰 사본 → 폰 캘린더 id 모음(통째로 받지 않는다).
 * 11-28 감사: 같은 구글 캘린더가 연동 · 폰 두 길로 와서 한 계정에 693줄이 겹쳤고, 폰이 며칠 안 올리면 구글에서 옮기거나 지운 일정이
 * 폰 사본으로 남았다(362줄). 일정이 3개 넘고 그 가운데 60 % 넘게가 구글 줄과 이름 · 시작이 같은 캘린더를 사본으로 본다.
 * 화면이 캘린더 id(cal)를 안 보내면(옛 앱) 빈 모음 — 그때는 일정마다 겹침만 뺀다(skipTwins).
 * 구글 줄이 새것일 때만 뺀다: 연동이 살아 있거나, 11-28부터는 구글 주소(iCal)가 이틀 안에 탈 없이 받아졌을 때도
 * (사람 "다 적용해" — 주소로 붙인 구글도 폰 사본이 겹쳤다). 주소가 고장 나 구글 줄이 낡았으면 폰 사본을 그대로 받는다
 */
async function mirroredCalendars(env, userId, list, [from, to], now = Date.now()) {
  const cals = new Map();
  for (const e of list) if (e && e.cal != null) cals.set(String(e.cal), [...(cals.get(String(e.cal)) ?? []), e]);
  if (!cals.size || !(await googleFresh(env, userId, now))) return new Set();
  const { results } = await env.DB.prepare("SELECT title, start FROM events WHERE user_id = ? AND source = 'google' AND start >= ? AND start < ?").bind(userId, from, to).all();
  const google = new Set(results.map((r) => `${r.title}\n${r.start}`));
  const out = new Set();
  for (const [cal, evs] of cals) {
    const same = evs.filter((e) => Number.isFinite(e.start) && google.has(`${clean(e.title) || '(제목 없음)'}\n${e.allDay ? kstDate(e.start) : kstIso(e.start)}`)).length;
    if (evs.length > 3 && same / evs.length > 0.6) out.add(cal);
  }
  return out;
}

async function googleFresh(env, userId, now) {
  const feed = await env.DB.prepare("SELECT 1 FROM feeds WHERE user_id = ? AND kind = 'google' AND last_error IS NULL AND last_ok_at >= ?")
    .bind(userId, kstIso(now - 2 * DAY_MS))
    .first();
  return !!feed || isLinked(env, userId);
}

/**
 * 다른 칸(구글 등)에 이름·시작이 같은 일정이 있는 폰 일정을 지운다. 폰 캘린더를 받을 때와 주소 수집으로 일정이 바뀔 때.
 * 앱에서 고쳐 가린 원본(moved_to — 사본을 지우면 다시 보여야 한다)과 사람이 고른 리마인드 · 중요가 있는 줄은 남긴다
 * (달력 · 브리핑 · 알림 목록에서는 lib/twins.js가 하나로 합쳐 보인다).
 */
export function deviceTwinCleanup(env, userId) {
  return env.DB.prepare(
    `DELETE FROM events WHERE user_id = ? AND source = 'device' AND moved_to IS NULL AND remind IS NULL AND important = 0
       AND EXISTS (SELECT 1 FROM events x WHERE x.user_id = events.user_id AND x.source != 'device' AND x.title = events.title AND x.start = events.start)`,
  ).bind(userId);
}

/**
 * 이 사람이 마지막으로 폰 캘린더를 넣은 기록(6시간 안) { hash, count } 또는 null. 건너뛴 기록(skipped)은 기준으로 삼지 않는다 —
 * 삼으면 앱을 6시간 안에 한 번씩만 열어도 다시 맞추기가 끝없이 미뤄진다.
 * log_action_at 색인으로 그 시간의 device_sync 줄(모든 사람 것)을 읽어 이 사람 것을 찾는다.
 */
async function lastDeviceSync(env, userId, now) {
  const row = await env.DB.prepare(
    "SELECT detail FROM log WHERE action = 'device_sync' AND at >= ? AND user_id = ? AND json_extract(detail, '$.skipped') IS NULL ORDER BY at DESC, id DESC LIMIT 1",
  )
    .bind(kstIso(now - DEVICE_SAME_MS), userId)
    .first();
  try {
    return row && row.detail ? JSON.parse(row.detail) : null;
  } catch {
    return null;
  }
}

// ── 기간 ─────────────────────────────────────────────────────────

/** 이번 학기 개강(지난 30일이 더 이르면 그때) ~ 앞으로 6개월. 한국 0시에 맞춰 하루 동안은 같은 값이다(lib/time.js pastFrom) */
export function syncWindow(now = Date.now()) {
  return { from: new Date(pastFrom(now, PAST_DAYS)), to: new Date(kstMidnight(now) + FUTURE_DAYS * DAY_MS) };
}

// ── 주소 저장·목록 ───────────────────────────────────────────────

const SHAPES = {
  etl: {
    ok: (u) => u.host === 'myetl.snu.ac.kr' && u.pathname.endsWith('.ics'),
    help: 'eTL 캘린더 피드 주소가 아니에요. eTL 캘린더에서 https://myetl.snu.ac.kr/로 시작하고 .ics로 끝나는 주소를 복사해 붙여 주세요',
  },
  google: {
    ok: (u) => u.host === 'calendar.google.com' && u.pathname.startsWith('/calendar/ical/') && u.pathname.includes('/private-') && u.pathname.endsWith('.ics'),
    help: "구글 캘린더 비공개 주소가 아니에요. 구글 캘린더 설정의 ‘iCal 형식의 비공개 주소’를 복사해 붙여 주세요",
  },
  apple: {
    ok: (u) => /^p\d+-caldav\.icloud\.com$/.test(u.host) && u.pathname.startsWith('/published/'),
    help: "애플 캘린더 공개 링크가 아니에요. 아이폰 캘린더 앱에서 ‘공개 캘린더’ 링크(webcal://p…-caldav.icloud.com/published/…)를 복사해 붙여 주세요",
  },
};

/** 붙인 주소를 다듬고 칸에 맞는 모양인지 본다. webcal://은 https://로. 틀리면 UserError(화면에 그대로 보임). */
export function normalizeUrl(raw, kind) {
  let s = String(raw).trim();
  if (s.length > 2048) throw new UserError('주소가 너무 길어요. 캘린더 설정에서 주소만 다시 복사해 붙여 주세요');
  s = s.replace(/^webcals?:\/\//i, 'https://');
  let url;
  try {
    url = new URL(s);
  } catch {
    throw new UserError('주소 형식이 아니에요. 캘린더 설정에서 복사한 주소를 그대로 붙여 넣어 주세요');
  }
  if (url.protocol !== 'https:') throw new UserError('https 주소가 아니에요. https://로 시작하는 주소를 붙여 넣어 주세요');
  const shape = SHAPES[kind];
  if (!shape) throw new UserError('이 칸에는 주소를 넣을 수 없어요'); // 모양을 모르는 칸은 막는다(서버가 아무 주소나 대신 받아 오지 않게)
  if (!shape.ok(url)) {
    if (kind === 'google' && url.pathname.includes('/public/')) throw new UserError("공개 주소예요. 구글 캘린더 설정의 ‘iCal 형식의 비공개 주소’를 복사해 붙여 주세요");
    throw new UserError(shape.help);
  }
  return url.toString();
}

/**
 * 네이버 캘린더 칸: { id, password } → 다듬은 값. 아이디는 '…@naver.com'으로 넣어도 앞부분만 쓴다.
 * 틀리면 UserError(화면에 그대로 보임). 비밀번호는 오류 문장에 넣지 않는다.
 */
export function normalizeNaver(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UserError('네이버 아이디와 애플리케이션 비밀번호를 넣어 주세요');
  const id = String(raw.id ?? '')
    .trim()
    .toLowerCase()
    .replace(/@naver\.com$/, '');
  const password = String(raw.password ?? '').replace(/\s+/g, '');
  if (!id) throw new UserError('네이버 아이디를 넣어 주세요. @naver.com 앞부분이에요');
  if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(id)) throw new UserError('네이버 아이디 모양이 아니에요. @naver.com 앞부분만 넣어 주세요'); // web/src/setup.js checkNaver와 같은 글
  // 네이버 애플리케이션 비밀번호는 12자리(사람 11-15 16:45 캡처 'The password is 12 digits'). 로그인 비밀번호를 잘못 넣어 잠가 두지 않게 12자만 받는다
  if (password.length !== 12) throw new UserError('네이버에서 만든 ‘애플리케이션 비밀번호’ 12자리를 넣어 주세요. 네이버 로그인 비밀번호가 아니에요');
  return { id, password };
}

/** 잠가 둘 글(주소 칸이면 주소, 네이버면 아이디·비밀번호 JSON) → 화면 힌트 */
function secretHint(kind, secret) {
  if (kind !== 'naver') return urlHint(secret);
  try {
    const { id } = JSON.parse(secret);
    return `네이버 · ${id.slice(0, 2)}${'*'.repeat(Math.max(2, Math.min(6, id.length - 2)))}`;
  } catch {
    return '?';
  }
}

/**
 * 칸 하나의 ICS 글을 받는다: 주소 칸은 주소에서, 네이버는 CalDAV로. 실패는 FeedError(permanent = 다시 넣어야 함).
 * diag = 네이버일 때 개수·상태 번호만 담은 진단 한 줄(주소·아이디·제목 없음). 일정이 0개이거나 요청 수 한도로 일부만 받으면 결과 note로 화면에 보인다.
 * partial = 네이버 캘린더 가운데 못 받은 것이 있음(lib/caldav.js는 그 캘린더만 건너뛴다) → 이번엔 사라진 일정을 지우지 않는다.
 */
async function fetchSource(kind, secret, now) {
  if (kind !== 'naver') return { text: await fetchIcs(secret, kind), diag: null, partial: false };
  let cred;
  try {
    cred = JSON.parse(secret);
  } catch {
    throw new FeedError('저장된 네이버 연결을 열 수 없어요. 다시 넣어 주세요', true);
  }
  const window = syncWindow(now);
  try {
    const r = await fetchCalDav({ user: cred.id, password: cred.password, from: window.from, to: window.to, timeoutMs: FETCH_TIMEOUT_MS, maxChars: MAX_CHARS, budget: NAVER_REQUESTS });
    return { text: r.text, diag: `캘린더 ${r.calendars}개 · 일정 글 ${r.events}개 · ${r.trace}`, partial: r.read != null && r.read < r.calendars };
  } catch (err) {
    if (err instanceof CalDavError) throw new FeedError(err.message, err.permanent);
    throw err;
  }
}

/** 화면에 보여 줄 주소 힌트: 'myetl.snu.ac.kr/…a1b2' (주소 전체는 비밀이라 끝 4자만) */
export function urlHint(url) {
  try {
    const u = new URL(url);
    const tail = u.pathname.replace(/\.ics$/, '').replace(/\/basic$/, '').replace(/\W/g, '').slice(-4);
    return `${u.host}/…${tail}`;
  } catch {
    return '?';
  }
}

export async function listFeeds(env, userId, now = Date.now()) {
  const { results } = await env.DB.prepare('SELECT * FROM feeds WHERE user_id = ?').bind(userId).all();
  const byKind = new Map(results.map((row) => [row.kind, row]));
  // 구글 캘린더를 API로 연동했으면 구글 주소는 받지 않으니(collectUser·collectDue) 그 칸의 받기 상태·오류는 보이지 않는다
  const linked = byKind.has('google') && (await isLinked(env, userId));
  const out = [];
  for (const kind of KINDS) {
    const row = byKind.get(kind);
    if (!row) {
      out.push({ kind, set: false });
      continue;
    }
    let hint;
    try {
      hint = secretHint(kind, await unseal(env, row.url));
    } catch {
      hint = '(다시 넣어 주세요)';
    }
    const off = kind === 'google' && linked; // 연동으로 받는 중
    const waiting = row.last_try_at && (!row.last_ok_at || row.last_try_at > row.last_ok_at) && !row.last_error;
    const stuck = !off && waiting && now - Date.parse(row.last_try_at) > STUCK_MS;
    const stopped = !off && (row.dead_count || 0) >= DEAD_AFTER;
    out.push({
      kind,
      set: true,
      hint,
      count: row.item_count ?? null,
      okAt: row.last_ok_at || null,
      triedAt: row.last_try_at || null,
      stopped, // true면 '이 주소가 더 이상 열리지 않아요 → 다시 붙이기'
      ...(off && { linked: true }),
      error: stopped
        ? kind === 'naver'
          ? row.last_error === NAVER_TOO_BIG // 너무 커서 멈춤: 비밀번호 탓이 아니니 크기 글을 그대로
            ? NAVER_TOO_BIG
            : '네이버 캘린더 연결이 끊겼어요. 네이버에서 애플리케이션 비밀번호를 새로 만들어 다시 넣어 주세요'
          : row.last_error === TOO_BIG // 너무 커서 멈춤: 주소는 열리니 크기 글을 그대로
            ? TOO_BIG
            : '이 캘린더 주소가 더 이상 열리지 않아요. 캘린더에서 주소를 다시 복사해 붙여 주세요'
        : (!off && row.last_error) || (stuck ? '일정을 다 불러오지 못했어요. ‘지금 다시 불러오기’를 눌러 주세요' : null),
    });
  }
  return out;
}

async function saveFeeds(request, env, userId, now = Date.now()) {
  const body = await readJson(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'JSON 본문이 필요해요: {"etl": "주소"}');
  const kinds = KINDS.filter((kind) => kind in body);
  if (!kinds.length) return fail(400, 'etl·google·apple·naver 가운데 한 칸 이상 보내 주세요');

  const results = [];
  for (const kind of kinds) {
    const raw = body[kind];
    try {
      if (raw === null || raw === '') {
        await env.DB.batch(removeFeedStatements(env, userId, kind));
        results.push({ kind, ok: true, saved: false, removed: true });
        continue;
      }
      results.push(await addFeed(env, userId, kind, raw, now));
    } catch (err) {
      // 칸마다 따로: 앞 칸은 이미 저장됐으니 500 하나로 끝내지 않고 이 칸만 실패로 알린다. D1 한도·바쁨은 index.js의 503 안내로
      if (dbProblem(err)) throw err;
      console.error('주소 저장 오류', kind, err && err.stack);
      results.push({ kind, ok: false, saved: false, error: '저장하지 못했어요. 잠시 후 다시 시도해 주세요' });
    }
  }
  return json({ ok: true, results, feeds: await listFeeds(env, userId, now) });
}

/** 주소 한 칸: 모양 확인 → 한 번 받아 보기 → (이미 죽은 주소가 아니면) 잠가서 저장 → 받은 글로 바로 반영. 9_etl(토큰으로 찾은 eTL 주소)도 부른다 */
export async function addFeed(env, userId, kind, raw, now) {
  let url; // 잠가 둘 글: 주소, 네이버는 아이디·비밀번호 JSON
  let text = null;
  let diag = null;
  let partial = false;
  let transient = null;
  try {
    if (kind === 'naver') {
      const cred = normalizeNaver(raw);
      url = JSON.stringify({ caldav: 'naver', id: cred.id, password: cred.password });
    } else {
      if (typeof raw !== 'string') throw new UserError('주소를 글로 넣어 주세요');
      url = normalizeUrl(raw, kind);
    }
    ({ text, diag, partial } = await fetchSource(kind, url, now));
    assertIcs(text); // BEGIN:VCALENDAR가 없으면 IcsError
  } catch (err) {
    if (err instanceof UserError || (err instanceof FeedError && err.permanent) || err instanceof IcsError) {
      return { kind, ok: false, saved: false, error: err.message };
    }
    if (!(err instanceof FeedError)) throw err;
    transient = err.message; // 잠깐의 오류(시간 초과·5xx)면 저장해 두고 Cron이 다시 받는다
  }

  // 저장과 시도 시각·잠깐의 오류를 한 번에 쓰고 그 줄을 돌려받는다(D1에 한 번)
  const feed = await env.DB.prepare(
    `INSERT INTO feeds (user_id, kind, url, last_try_at, last_error) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (user_id, kind) DO UPDATE SET
       url = excluded.url, last_hash = NULL, last_try_at = excluded.last_try_at, last_ok_at = NULL, last_error = excluded.last_error,
       item_count = NULL, dead_count = 0
     RETURNING *`,
  )
    .bind(userId, kind, await seal(env, url), kstIso(now), transient)
    .first();
  // 구글 캘린더를 API로 연동했으면 주소는 저장만 하고 반영하지 않는다(collectUser와 같은 규칙). 반영하면 ICS 일정이
  // 연동 일정과 두 줄이 된다. 연동을 끊으면(12_gcal.js) 다음 수집부터 이 주소로 받는다
  if (kind === 'google' && (await isLinked(env, userId))) return { kind, ok: true, saved: true, linked: true };
  if (transient) {
    // 글이 이미 '…받아요'(다시 받는다는 말)로 끝나면 저장했다는 말만 붙인다
    return { kind, ok: false, saved: true, error: `${transient} — ${/불러와요$/.test(transient) ? '연결은 저장했어요' : '연결은 저장했어요. 잠시 뒤 자동으로 다시 불러와요'}` };
  }
  return { ...(await syncFeed(env, feed, { force: true, now, text, diag, partial })), saved: true };
}

function removeFeedStatements(env, userId, kind) {
  const list = [
    env.DB.prepare('DELETE FROM feeds WHERE user_id = ? AND kind = ?').bind(userId, kind),
    // eTL API 일정은 9_etl.js가 맡음. 구글 연동으로 받은 일정(ext_id = gcal_id, 12_gcal.js)은 남긴다 — 지우면 트리거가 구글에서도 지운다
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND source = ? AND ext_id NOT LIKE 'api-%' AND (gcal_id IS NULL OR ext_id IS NOT gcal_id)").bind(userId, kind),
  ];
  // 과제는 eTL 토큰(9_etl.js)을 연결했으면 남긴다 — 토큰이 같은 줄(ext_id 'event-assignment-…')을 계속 맡는다(9_etl 끊기와 짝)
  if (kind === 'etl') list.push(env.DB.prepare('DELETE FROM tasks WHERE user_id = ?1 AND source = ?2 AND NOT EXISTS (SELECT 1 FROM etl WHERE etl.user_id = ?1)').bind(userId, kind));
  return list;
}

// ── 받기 ─────────────────────────────────────────────────────────

/** 한 사용자의 주소를 받는다(지금 받기). minGapMs 안에 이미 시도한 주소는 건너뛴다. */
export async function collectUser(env, userId, { force = false, kinds = KINDS, now = Date.now(), minGapMs = 0 } = {}) {
  const { results } = await env.DB.prepare('SELECT * FROM feeds WHERE user_id = ?').bind(userId).all();
  // 구글 캘린더를 API로 연동했으면(12_gcal.js) 구글 ICS 주소는 건너뛴다 — 같은 일정이 두 번 들어오지 않게
  const linked = results.some((row) => row.kind === 'google') && (await isLinked(env, userId));
  const out = [];
  for (const feed of results.filter((row) => kinds.includes(row.kind) && !(row.kind === 'google' && linked))) {
    // 시도 시각 적기와 1분 확인을 한 문장으로: 두 번 누르거나 두 기기에서 같이 와도 한쪽만 받는다
    const claimed = await env.DB.prepare('UPDATE feeds SET last_try_at = ?1 WHERE id = ?2 AND (?3 IS NULL OR last_try_at IS NULL OR last_try_at <= ?3) RETURNING id')
      .bind(kstIso(now), feed.id, minGapMs > 0 ? kstIso(now - minGapMs) : null)
      .first();
    if (!claimed) {
      // 방금 받은 주소는 지난 결과를 그대로(실패했으면 그 오류를)
      out.push({ kind: feed.kind, ok: !feed.last_error, same: true, recent: true, count: feed.item_count ?? null, ...(feed.last_error && { error: feed.last_error }) });
      continue;
    }
    out.push(await syncFeed(env, feed, { force, now }));
  }
  return out;
}

/**
 * Cron: 오래 안 받은 주소부터 받는다. 받기 전에 시도 시각을 먼저 적어 두어,
 * 한 주소에서 멈춰도(처리 시간 한도 등) 다음 차례에는 다른 주소가 먼저 받힌다.
 */
export async function collectDue(env, now = Date.now()) {
  const limit = Math.max(1, Math.min(FEEDS_PER_RUN, Number(env.FEEDS_PER_RUN) || FEEDS_PER_RUN));
  // 구글 캘린더를 API로 연동한 사람(12_gcal.js gcal 표)의 구글 ICS 주소는 받지 않으니 고르지도 않는다(자리만 차지하지 않게)
  const pick = (skipLinked) =>
    env.DB.prepare(
      `SELECT * FROM feeds WHERE dead_count < ? AND (last_try_at IS NULL OR last_try_at < ?)
         ${skipLinked ? "AND NOT (kind = 'google' AND user_id IN (SELECT user_id FROM gcal))" : ''} ORDER BY last_try_at LIMIT ?`,
    )
      .bind(DEAD_AFTER, kstIso(now - STALE_MS), limit)
      .all();
  let results;
  try {
    ({ results } = await pick(true).catch((err) => {
      if (/no such table: gcal\b/i.test(String(err && err.message))) return pick(false); // gcal 표를 넣기 전 = 아무도 연동 안 함
      throw err;
    }));
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) return { feeds: 0, note: 'feeds 표가 아직 없음' };
    throw err;
  }
  if (!results.length) return { feeds: 0 };
  // 바깥 요청 한도 안에서만(네이버 칸 하나 = 최대 NAVER_REQUESTS개, 주소 칸 = 1개). 한도를 넘긴 뒤의 요청은 실패해
  // 멀쩡한 주소에 '연결하지 못했어요'가 남는다. 못 받을 칸은 시도 시각을 적지 않아 다음 차례 맨 앞에 남는다.
  let left = REQUESTS_PER_RUN;
  results = results.filter((f) => {
    const cost = f.kind === 'naver' ? NAVER_REQUESTS : 1;
    if (cost > left) return false;
    left -= cost;
    return true;
  });
  await env.DB.prepare('UPDATE feeds SET last_try_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))')
    .bind(kstIso(now), JSON.stringify(results.map((f) => f.id)))
    .run();

  // 작은 캘린더부터(지난번 개수 순, 모르면 맨 뒤). 무료 요금제(CPU 10ms)에서 큰 캘린더가 한도에 걸려
  // 이번 차례가 끊겨도 그 앞의 작은 캘린더는 받히고, 끊긴 큰 캘린더 때문에 다른 주소가 계속 밀리지 않는다.
  results.sort((a, b) => (a.item_count ?? Infinity) - (b.item_count ?? Infinity) || a.id - b.id);
  const summary = { feeds: results.length, changed: 0, same: 0, failed: 0 };
  for (const feed of results) {
    const r = await syncFeed(env, feed, { now });
    if (!r.ok) summary.failed++;
    else if (r.same) summary.same++;
    else summary.changed++;
  }
  return summary;
}

/**
 * 주소 하나를 받아 DB에 반영한다. 오류는 feeds.last_error와 log에 남기고 결과로 돌려준다(던지지 않음).
 * text를 주면(방금 받아 본 글) 다시 받지 않는다(diag·partial도 그때 받은 것).
 */
export async function syncFeed(env, feed, { force = false, now = Date.now(), text: given = null, diag: givenDiag = null, partial: givenPartial = false } = {}) {
  const { user_id: userId, kind } = feed;
  try {
    let text = given;
    let diag = givenDiag;
    let partial = givenPartial;
    if (text == null) {
      const url = await unseal(env, feed.url).catch(() => {
        throw new FeedError(kind === 'naver' ? '저장된 네이버 연결을 열 수 없어요. 다시 넣어 주세요' : '저장된 주소를 열 수 없어요. 캘린더에서 주소를 다시 복사해 붙여 주세요', true);
      });
      ({ text, diag, partial } = await fetchSource(kind, url, now));
    }
    const window = syncWindow(now);
    const pre = prefilter(text, window.from.getTime(), window.to.getTime());
    const hash = await fingerprint(`${kstDate(window.from.getTime())}~${kstDate(window.to.getTime())}\n${pre.calendar}`); // 끝도 넣는다: 앞 끝은 학기 내내 같아서
    if (!force && hash === feed.last_hash) {
      await env.DB.prepare('UPDATE feeds SET last_ok_at = ?, last_error = NULL, dead_count = 0 WHERE id = ?').bind(kstIso(now), feed.id).run();
      return { kind, ok: true, same: true, count: feed.item_count ?? null };
    }

    const { items } = expandCalendar(pre, window);
    const { tasks, events } = splitItems(kind, items);
    const range = [kstDate(window.from.getTime()), kstDate(window.to.getTime())];
    // 일정이 하나도 없는 캘린더는 잠깐의 오류일 수 있어 지우지 않는다. 네이버 캘린더를 일부만 받았을 때도(partial).
    const allowDelete = pre.blocks > 0 && !partial;

    const statements = [];
    if (kind === 'etl') statements.push(...taskStatements(env, userId, kind, tasks, range, allowDelete, kstIso(now)));
    statements.push(...eventStatements(env, userId, kind, events, range, allowDelete));
    statements.push(deviceTwinCleanup(env, userId)); // 새로 온 일정과 겹치게 된 폰 일정(폰 쪽은 같은 목록이면 다시 안 넣음)
    statements.push(
      env.DB.prepare('UPDATE feeds SET last_hash = ?, last_ok_at = ?, last_error = NULL, item_count = ?, dead_count = 0 WHERE id = ?').bind(
        hash,
        kstIso(now),
        items.length,
        feed.id,
      ),
    );
    // 받는 사이(최대 15초) 칸을 지우거나 주소를 바꿨으면 쓰지 않는다 — 쓰면 지운 일정이 주인 없이 되살아나거나 새 주소 일정을 옛 글로 덮는다
    const cur = await env.DB.prepare('SELECT url FROM feeds WHERE id = ?').bind(feed.id).first();
    if (!cur || cur.url !== feed.url) return { kind, ok: false, error: '그사이 연결이 바뀌어 이번에 불러온 일정은 넣지 않았어요. 잠시 후 다시 불러와 주세요' };
    const res = await env.DB.batch(statements);
    const changes = res.slice(0, -1).reduce((sum, r) => sum + ((r.meta && r.meta.changes) || 0), 0);
    if (changes > 0) await logAction(env, userId, 'ics_sync', { kind, tasks: tasks.length, events: events.length, changes }); // 기록이 안 돼도 반영은 됐다

    // 네이버에서 일정이 0개면 왜 그런지 볼 수 있게 진단 한 줄(개수·상태 번호만). 요청 수 한도에서 멈췄으면(lib/caldav.js 진단 'n:한도',
    // 앞 캘린더까지만 받음) 일부만 받았다고 — 0개 글이 먼저
    const note =
      kind !== 'naver' || !diag
        ? undefined
        : events.length === 0
          ? `네이버에서 불러온 일정이 없어요(진단: ${diag})`
          : diag.includes(':한도')
            ? `네이버 캘린더가 많아 일부만 불러왔어요. 네이버에서 쓰지 않는 캘린더를 정리해 주세요(진단: ${diag})`
            : undefined;
    return { kind, ok: true, same: false, tasks: tasks.length, events: events.length, count: items.length, changes, ...(note ? { note } : {}) };
  } catch (err) {
    // D1 한도·바쁨은 주소 탓이 아니라 칸에 적지 않고 정해 둔 안내만(한도면 적기도 같은 까닭으로 실패한다)
    const problem = dbProblem(err);
    if (problem) return { kind, ok: false, error: DB_PROBLEM_REPLY[problem].error };
    const known = err instanceof FeedError || err instanceof IcsError;
    const message = known ? err.message : '불러온 일정을 정리하지 못했어요. 잠시 후 ‘지금 다시 불러오기’를 눌러 주세요';
    const dead = known && err.permanent; // 주소가 안 열림·캘린더가 아닌 글·5MB 넘는 글(저절로 안 돌아옴). 해석 실패·잠깐 오류는 세지 않는다
    if (!known) console.error('ICS 처리 오류', kind, err && err.stack);
    try {
      await env.DB.batch([
        env.DB.prepare('UPDATE feeds SET last_error = ?, dead_count = dead_count + ? WHERE id = ?').bind(message, dead ? 1 : 0, feed.id),
        logStatement(env, userId, 'ics_fail', { kind, error: message, ...(err && err.status && { status: err.status }) }), // 상태 번호는 기록에만
      ]);
    } catch (dbErr) {
      console.error('ICS 실패 기록도 실패', dbErr && dbErr.message);
    }
    return { kind, ok: false, error: message };
  }
}

/** 주소 받기 실패. permanent = 주소가 죽음(401·403·404·410, 저장된 주소를 못 엶)·5MB 넘음 → 다시 붙여야 함. status = 상태 번호(기록용) */
class FeedError extends Error {
  constructor(message, permanent = false, status = 0) {
    super(message);
    this.permanent = permanent;
    this.status = status;
  }
}

/**
 * 주소를 받는다. 다른 곳으로 넘기면(3xx) 넘어간 주소도 그 칸 모양(SHAPES)일 때만 따라간다(서버가 아무 주소나 대신 받아 오지 않게).
 * 오류 문장에 주소를 넣지 않는다.
 */
export async function fetchIcs(url, kind) {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS); // 넘어가기·본문 받기까지 합쳐서
  const drop = (res) => res.body?.cancel().catch(() => {}); // 읽지 않을 본문은 닫는다(연결이 쌓이지 않게)
  try {
    let res;
    for (let hops = 0; ; hops++) {
      res = await fetch(url, {
        headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'user-agent': 'Tachyon-calendar-sync/0.1' },
        redirect: 'manual',
        signal,
      });
      const moved = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!moved) break;
      await drop(res);
      let target = null;
      try {
        target = normalizeUrl(new URL(moved, url).toString(), kind);
      } catch {
        // 칸 모양이 아닌 주소(UserError)·읽을 수 없는 주소
      }
      if (!target || hops >= MAX_HOPS) throw new FeedError('캘린더 주소가 다른 주소로 넘겨서 받지 않았어요. 캘린더에서 주소를 다시 복사해 붙여 주세요', true);
      url = target;
    }
    if (!res.ok) {
      await drop(res);
      const dead = [401, 403, 404, 410].includes(res.status);
      const next = dead ? '주소가 바뀌었거나 공개가 꺼졌어요. 캘린더에서 주소를 다시 복사해 붙여 주세요' : '잠시 뒤 자동으로 다시 불러와요';
      throw new FeedError(`캘린더 주소가 오류로 답했어요. ${next}`, dead, res.status);
    }
    if (Number(res.headers.get('content-length')) > MAX_CHARS) {
      await drop(res);
      throw new FeedError(TOO_BIG, true);
    }
    // content-length가 없거나(나눠 보냄) 압축된 응답: 받은 바이트를 세다가 넘으면 그 자리에서 그만 받는다(통째로 메모리에 올리지 않게)
    if (!res.body) return '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read(); // 15초는 본문을 받는 동안에도 걸린다
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_CHARS) {
        await reader.cancel().catch(() => {});
        throw new FeedError(TOO_BIG, true);
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (err) {
    if (err instanceof FeedError) throw err;
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new FeedError(`캘린더가 ${FETCH_TIMEOUT_MS / 1000}초 안에 답하지 않았어요. 잠시 뒤 자동으로 다시 불러와요`);
    }
    throw new FeedError('캘린더 주소에 연결하지 못했어요. 잠시 뒤 자동으로 다시 불러와요'); // 연결 실패·받다가 끊김
  }
}

// ── DB에 쓰기 ────────────────────────────────────────────────────

/** eTL 주소의 과제는 할 일로, 나머지는 일정으로. 하루 종일 과제(eTL은 23:59 마감을 이렇게 준다)는 그날 23:59. */
export function splitItems(kind, items) {
  if (kind !== 'etl') return { tasks: [], events: items };
  const tasks = [];
  const events = [];
  for (const it of items) {
    if (!isAssignment(it.uid)) events.push(it);
    else tasks.push({ extId: it.extId, title: it.title, due: it.allDay ? `${it.start}T23:59:00+09:00` : it.start });
  }
  return { tasks, events };
}

// skipTwins: 다른 source에 이름·시작이 같은 일정이 있으면 넣지 않는다(폰 캘린더). 넣었다가 지우면 보낼 때마다
// 겹치는 일정 수 × 2번 쓰기가 되어(무료 D1 하루 10만 줄) 처음부터 뺀다.
function eventStatements(env, userId, source, events, [from, to], allowDelete, { skipTwins = false } = {}) {
  // remind · important = 폰에서 옮긴 일정이 옛 줄에서 이어받은 값(saveDeviceEvents). 새로 넣는 줄에만 쓰고, 있는 줄은 건드리지 않는다
  const rows = events.map((e) => ({ extId: e.extId, title: e.title, start: e.start, end: e.end, place: e.place, remind: e.remind, important: e.important }));
  const list = [];
  if (rows.length) {
    const twin = skipTwins
      ? `AND NOT EXISTS (SELECT 1 FROM events x WHERE x.user_id = ?1 AND x.source != ?2
           AND x.title = j.value ->> 'title' AND x.start = j.value ->> 'start')`
      : '';
    list.push(
      env.DB.prepare(
        `INSERT INTO events (user_id, title, start, "end", place, source, ext_id, remind, important)
         SELECT ?1, j.value ->> 'title', j.value ->> 'start', j.value ->> 'end', j.value ->> 'place', ?2, j.value ->> 'extId',
                j.value ->> 'remind', coalesce(j.value ->> 'important', 0)
         FROM json_each(?3) AS j WHERE true ${twin}
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET
           title = excluded.title, start = excluded.start, "end" = excluded."end", place = excluded.place
         WHERE events.title IS NOT excluded.title OR events.start IS NOT excluded.start
            OR events."end" IS NOT excluded."end" OR events.place IS NOT excluded.place`,
      ).bind(userId, source, JSON.stringify(rows)),
    );
    // 반복 일정을 '그 뒤 · 모두' 지웠으면(lib/series.js HIDE_ON, 12-04) 기간이 밀려 새로 들어온 같은 묶음의 줄도 가린다.
    // 묶음 = 같은 이름 · 같은 열쇠(폰 일정 id = '@' 앞, ICS UID = '#' 앞 — series.js seriesKey와 같게), 가린 첫 줄보다 뒤.
    // 가린 묶음을 먼저 한 번 모아(MATERIALIZED) 줄마다 다시 훑지 않는다 — 읽기 ≈ 그 사람 그 출처 일정 수 × 2
    const sep = source === 'device' ? '@' : '#';
    const key = (t) => `substr(${t}ext_id, 1, instr(${t}ext_id || '${sep}', '${sep}') - 1)`;
    list.push(
      env.DB.prepare(
        `WITH hid AS MATERIALIZED (SELECT title, ${key('')} AS k, min(start) AS s FROM events
           WHERE user_id = ?1 AND source = ?2 AND moved_to = ${HIDE_ON} AND start >= date(?3, '-1 year') GROUP BY 1, 2)
         UPDATE events SET moved_to = ${HIDE_ON}
          WHERE user_id = ?1 AND source = ?2 AND moved_to IS NULL AND start >= ?3
            AND EXISTS (SELECT 1 FROM hid WHERE hid.title = events.title AND hid.k = ${key('events.')} AND hid.s <= events.start)`,
      ).bind(userId, source, from),
    );
  }
  if (allowDelete) {
    // 주소 칸은 기간과 겹치는 일정을 넣으니(lib/ics.js emitTimes) 기간 앞에 시작해 기간 안까지 이어지는 긴 일정도 사라지면 지운다.
    // 1년보다 앞에 시작한 것은 보지 않는다((user_id, start) 색인으로 그 사람의 옛 일정 전체를 훑지 않게).
    // 폰 캘린더는 기간 안에서 시작한 일정만 받으니(saveDeviceEvents) 그것만 본다
    const scope = source === 'device' ? 'start >= ?3' : `start >= date(?3, '-1 year') AND (start >= ?3 OR "end" > (?3 || 'T00:00:00+09:00'))`;
    list.push(
      env.DB.prepare(
        `DELETE FROM events WHERE user_id = ?1 AND source = ?2 AND ${scope} AND start < ?4
           AND ext_id NOT IN (SELECT value FROM json_each(?5)) AND ext_id NOT LIKE 'api-%'
           AND (gcal_id IS NULL OR ext_id IS NOT gcal_id)`, // 'api-…'는 eTL API(9_etl.js)가 넣은 과목 일정, ext_id = gcal_id는 구글 연동(12_gcal.js)이 받은 일정
      ).bind(userId, source, from, to, JSON.stringify(rows.map((r) => r.extId))),
    );
  }
  return list;
}

// 처음 들어오는 과제 가운데 받는 순간 이미 마감이 지난 것은 끝낸 것으로 넣는다(nowIso가 있을 때). ICS에는 제출 여부가 없어서,
// eTL 주소를 처음 붙인 날 지난 30일 과제가 모두 '마감 지남'으로 할 일 맨 위를 차지했다(AI 세션 11-11 19:44 쪽지).
// 있는 줄의 done은 건드리지 않는다. eTL 토큰(9_etl)을 연결한 사람은 제출 여부를 API가 넣으니 그대로 0으로 넣는다.
// 토큰이 멈췄으면(dead_count 2, 9_etl DEAD_AFTER와 같게) API가 넣지 않으니 토큰이 없을 때처럼 본다.
function taskStatements(env, userId, source, tasks, [from, to], allowDelete, nowIso = null) {
  const list = [];
  if (tasks.length) {
    list.push(
      env.DB.prepare(
        `INSERT INTO tasks (user_id, title, due, source, ext_id, done)
         SELECT ?1, j.value ->> 'title', j.value ->> 'due', ?2, j.value ->> 'extId',
                CASE WHEN ?4 IS NOT NULL AND j.value ->> 'due' < ?4 AND NOT EXISTS (SELECT 1 FROM etl WHERE etl.user_id = ?1 AND etl.dead_count < 2) THEN 1 ELSE 0 END
         FROM json_each(?3) AS j WHERE true
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, due = excluded.due
         WHERE tasks.title IS NOT excluded.title OR tasks.due IS NOT excluded.due`,
      ).bind(userId, source, JSON.stringify(tasks), nowIso),
    );
  }
  if (allowDelete) {
    list.push(
      env.DB.prepare(
        `DELETE FROM tasks WHERE user_id = ?1 AND source = ?2 AND due >= ?3 AND due < ?4
           AND ext_id NOT IN (SELECT value FROM json_each(?5))`,
      ).bind(userId, source, from, to, JSON.stringify(tasks.map((t) => t.extId))),
    );
  }
  return list;
}
