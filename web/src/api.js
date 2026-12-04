// 화면이 서버와 주고받는 것은 모두 이 파일을 거친다. 주소와 JSON 모양은 web/API.md에 있다.
// '예시로 둘러보기'(또는 주소 끝 ?example)일 때는 서버 대신 example.js의 지어낸 자료를 쓴다.
// 시각은 schema.sql 머리말대로 '…T15:00:00+09:00', 종일 일정은 날짜만('2026-11-13').
import { exampleAdmin } from './adminExample.js';
import { applyExampleTidy, exampleDelete, examplePopup, exampleTidy, makeExample } from './example.js';
import { ME, groupDetail, groupFree, makeTogether, meetView, summary } from './togetherExample.js';
import { CROWDED, dueThisWeek, topThree } from './tasks.js';
import { clearTaskLocal, forgetTask, keepInMemory } from './taskLocal.js';
import { addDays, dayStartKst, endOrHour, isDateOnly, repeatEnd, toKstIso, weekStart, weeksLater } from './time.js';
import { gradeOf } from './setup.js';

// 웹은 같은 주소(/api/...)로 부른다. 안드로이드 앱도 배포된 사이트를 그대로 띄워(app/capacitor.config.json server.url) 같은 주소다.
// 다른 주소에서 화면을 띄울 때만 VITE_API_BASE에 서버 주소를 넣는다.
const BASE = import.meta.env?.VITE_API_BASE || '';

let ex = null;

export const SIGNED_OUT = 'tachyon:signed-out';

// 서버 저장소 무료 하루 한도(db_limit)일 때 어디서나 같은 글(사람 11-13 00:06이 고른 문구). 로그인 화면·스낵바·창 모두
export const DB_LIMIT_TEXT = '오늘 서버 사용량을 다 썼어요. 09:00부터 다시 이용할 수 있어요';

export const OFFLINE_TEXT = '인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 시도해 주세요';
// 기기는 온라인인데 서버에 닿지 못함(막힌 망 · 서버 문제 · 답 없음) — 요청 실패 글과 처음 화면 '다시 시도'(App.jsx)가 같은 글
export const SERVER_DOWN_TEXT = 'Tachyon 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요';

// 답이 이만큼 안 오면 끊고 연결 실패로 본다(막힌 와이파이 · 끊긴 연결에서 '…하는 중'이 끝없이 남지 않게, 11-22).
// 서버가 바깥(AI · eTL · 캘린더 주소 · 구글)을 여러 번 묻는 길은 LONG_WAIT_MS
const WAIT_MS = 30000;
const LONG_WAIT_MS = 180000;

export function startExample(now = new Date()) {
  ex = makeExample(now);
  gcalOn = false; // 예시는 구글 연동이 없다(앞서 로그인한 계정의 값이 남지 않게)
  keepInMemory(); // 예시에서 누른 맨 앞으로 · 미루기 · 집중은 이 기기에 남기지 않는다(로그인한 뒤의 실제 할 일과 섞이지 않게)
}

export function isExample() {
  return ex !== null;
}

async function call(method, path, body, wait = WAIT_MS) {
  // 인터넷이 끊기면 fetch가 'Failed to fetch'를 던진다 → 사람이 읽을 한 줄로(error.offline, 11-21). 시간이 다 된 것(TimeoutError)도 같다
  // 기기가 오프라인이라고 알 때만 '인터넷' 글, 아니면 서버에 닿지 못한 것(망이 주소를 막음 · DNS 등)
  const res = await fetch(BASE + path, {
    method,
    credentials: BASE ? 'include' : 'same-origin',
    // 파일(Blob · File)은 그대로, 나머지는 JSON(메모 파일, 11-29)
    headers: body === undefined ? undefined : { 'Content-Type': body instanceof Blob ? body.type || 'application/octet-stream' : 'application/json' },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    signal: AbortSignal.timeout?.(wait), // 없는 옛 브라우저는 지금처럼 끝까지 기다린다
  }).catch(() => {
    const text = globalThis.navigator?.onLine === false ? OFFLINE_TEXT : SERVER_DOWN_TEXT;
    throw Object.assign(new Error(text), { offline: true });
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    // 5xx는 서버가 스스로 오류를 보고한다. 화면은 한 줄 안내만(서버 문장은 4xx일 때만 그대로).
    // 502 · 503은 서버가 일부러 보내는 안내라 그 문장을 그대로 쓴다 — 저장소 사정 { error, code: 'db_limit' | 'db_busy' }(11-12),
    // 같이 쓰기·eTL 표 준비 중(503), 지금 정리 실패 · eTL에 닿지 못함(502). code는 error.code로 넘긴다(web/API.md '공통').
    // Cloudflare가 내는 502 화면은 JSON이 아니라 data가 없어 한 줄 안내로 간다.
    const said = (res.status === 502 || res.status === 503) && (data?.code === 'db_limit' ? DB_LIMIT_TEXT : typeof data?.error === 'string' && data.error);
    const text = said || (res.status >= 500 ? '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요' : data?.error || (res.status === 401 ? '로그인이 필요해요' : '문제가 생겼어요. 잠시 후 다시 시도해 주세요'));
    const error = new Error(text);
    error.status = res.status;
    error.code = data?.code ?? null;
    // 쓰는 도중 로그인이 끝나면(쿠키 30일) 화면 전체가 로그인으로 돌아간다(App.jsx가 듣는다).
    // 앱을 열 때의 로그인 확인(GET /api/login/me)만 뺀다 — 학과·학년 저장(PUT) · 계정 지우기(DELETE)는 같은 주소라도 보낸다
    if (res.status === 401 && !(method === 'GET' && path === '/api/login/me')) window.dispatchEvent(new CustomEvent(SIGNED_OUT));
    throw error;
  }
  // 지금 정리의 '정리 보기'(apply 없음) · TT Wizard 살펴보기(save 없음)는 아무것도 안 바꾼다. 폰 캘린더 올리기는 sendDeviceEvents가 바뀌었을 때만
  const looked = (path === '/api/briefing/now' && !body?.apply) || (path === '/api/etl/ttwizard' && !body?.save) || path === '/api/feeds/device';
  if (method !== 'GET' && WIDGET_PATHS.test(path) && !looked) widgetsChanged();
  if (res.status === 204) return null;
  // 200인데 JSON이 아니면(공용 와이파이 로그인 화면 등) 영어 SyntaxError 대신 한 줄 안내
  return res.json().catch(() => {
    throw new Error('서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요');
  });
}

// 안드로이드 앱 홈 화면 위젯(app/android-native, 11-15): 할 일·일정을 바꾸거나 로그인·로그아웃하면 위젯도 다시 받게 한다.
// 리마인드(11-16)도 같은 때 다시 잡는다(native.js planReminders — 서로 불러오는 것을 피해 그때 불러온다).
// 메모는 팝업 저장(…/save)만 — 메모만 남기거나 지우는 것은 위젯 · 리마인드에 안 보인다. 구글 캘린더는 syncGcal · disconnectGcal이 따로 부른다.
// 잇따라 바꾸면 마지막 것 뒤 1.5초에 한 번. 앱 밖(브라우저)에는 둘 다 없어 아무것도 안 한다.
const WIDGET_PATHS = /^\/api\/(tasks|events|memo\/[^/]+\/save|briefing|timetable|feeds|etl|login)/;
let widgetTimer = null;
export function widgetsChanged() {
  const plugins = window.Capacitor?.Plugins;
  if (!plugins?.TachyonWidget && !plugins?.LocalNotifications) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(() => {
    plugins.TachyonWidget?.refresh().catch(() => {});
    import('./native.js').then((m) => m.planReminders()).catch(() => {});
  }, 1500);
}

// 알림 목록(서버 7_items.js): 앞으로 14일 안에 울릴 것 { reminders: [{ id, title, body, at, kind, ref }], mornings: [{ date, title, body, large }] }.
// auto = 마감 임박(자동)도, morning = 아침 브리핑도. 예시 모드는 없음
export function getReminders({ auto = false, morning = false, wake = 7 } = {}) {
  if (ex) return reply({ reminders: [], mornings: [] });
  return call('GET', `/api/reminders?wake=${wake}${auto ? '&auto=1' : ''}${morning ? '&morning=1' : ''}`);
}

// 예시 모드: 서버처럼 잠깐 기다렸다가 복사본을 돌려준다
function reply(value, ms = 120) {
  return new Promise((resolve) => setTimeout(() => resolve(value == null ? value : structuredClone(value)), ms));
}

// 종일 일정(날짜만)은 그날 0시~다음 날 0시로 바꿔서 화면이 한 가지 모양만 다루게 한다.
// 끝도 날짜만이면 그날 0시까지(ICS처럼 끝 날짜는 빼고 센다).
export function normalizeEvent(ev) {
  if (!isDateOnly(ev.start)) return ev;
  const start = dayStartKst(ev.start);
  const end = isDateOnly(ev.end) ? dayStartKst(ev.end) : addDays(start, 1);
  return { ...ev, start: toKstIso(start), end: toKstIso(end > start ? end : addDays(start, 1)), all_day: true };
}

// 팝업 칸(날짜·시각) → 일정의 시작·끝. 서버(3_memo_popup.js toStartEnd)와 같은 규칙
export function popupToEvent(f) {
  const last = isDateOnly(f.end_date) && f.end_date > f.date ? f.end_date : null; // 끝 날짜는 시작보다 뒤일 때만
  if (f.time === '?' || !f.time) {
    // 종일: 끝 날짜가 뒤면 그날까지(ICS처럼 다음 날 0시)
    return { start: f.date, end: last ? toKstIso(addDays(dayStartKst(last), 1)).slice(0, 10) : null };
  }
  const start = `${f.date}T${f.time}:00+09:00`;
  // 끝을 모르면 1시간(11-13, 서버 AI toStartEnd와 같은 규칙). 끝 날짜(end_date)를 따로 줬으면 그날의 끝 시각(11-15, 밤을 넘는 일정)
  const day = last ?? f.date;
  const asked = f.end_time && f.end_time !== '?' ? `${day}T${f.end_time}:00+09:00` : null;
  const end = asked && asked > start ? asked : endOrHour(start, null);
  return { start, end };
}

/* ── 1_login (서버 세션, worker/1_login.js) ── */

export const LOGIN_URL = `${BASE}/api/login?next=/`;

// 실패해서 돌아오면 주소에 ?login_error=denied|state|google|email|config|db_limit|server
// (뒤 둘은 로그인 중 서버 저장소가 실패한 것 — db_limit = 무료 하루 한도, 한국 09:00에 풀림. 서버 쪽지 11-12 1104)
export function loginErrorText(code) {
  if (!code) return null;
  if (code === 'denied') return '구글 로그인을 취소했어요. 다시 로그인해 주세요';
  if (code === 'config') return '지금은 로그인할 수 없어요. 잠시 후 다시 시도해 주세요';
  if (code === 'db_limit') return DB_LIMIT_TEXT;
  if (code === 'server') return '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요';
  if (code === 'email') return '이메일이 확인되지 않은 구글 계정이에요. 다른 계정으로 로그인해 주세요'; // 서버 1_login.js email_verified
  return '로그인하지 못했어요. 다시 시도해 주세요';
}

// 첫 설정을 건너뛰었는지는 이 기기에만 적어 둔다(서버는 학과·학년이 비면 needsSetup = true)
const skipKey = (id) => `tachyon.setup-skipped.${id}`;
const skippedHere = new Set(); // 저장이 막힌 브라우저면 이 창에서만 기억한다
function skipped(id) {
  if (skippedHere.has(id)) return true;
  try {
    return localStorage.getItem(skipKey(id)) === '1';
  } catch {
    return false;
  }
}
export function markSetupSkipped(id) {
  if (ex) {
    ex.user.setup_done = true; // 예시 모드는 기기에 남기지 않는다
    return;
  }
  try {
    localStorage.setItem(skipKey(id), '1');
  } catch {
    skippedHere.add(id); // 못 적으면 곧바로 다시 묻는 getMe가 첫 설정을 또 연다 — 이 창에서는 넘어가고, 다음에 열 때 한 번 더 뜬다
  }
}

// → { id, email, name, dept, year, setup_done }
export async function getMe() {
  if (ex) return reply(ex.user);
  const { user, needsSetup } = await call('GET', '/api/login/me');
  return { ...user, setup_done: !needsSetup || skipped(user.id) };
}

// 로그아웃 · 계정 지우기 때 이 기기에 적어 둔 할 일 기록(taskLocal.js — 집중한 시간 · 미룸 …)도 지운다(다음 사람에게 남지 않게).
// 로그아웃은 끝났을 때(성공 · 이미 풀림 401)만 지운다 — 서버에 닿지 못하면 대시보드에 그대로 남으니(App.jsx onLogout) 오류만 넘긴다
export async function logout() {
  if (ex) {
    ex = null;
    clearTaskLocal();
    return reply(null);
  }
  try {
    await call('POST', '/api/login/logout');
  } catch (err) {
    if (err.status !== 401) throw err;
  }
  clearTaskLocal();
  forgetAdmin();
}

// 계정 지우기(서버 1_login.js): { confirm: true }가 있어야 지운다. 내 자료를 모두 지우고 로그인 쿠키도 지운다.
// 예시 모드는 아무것도 보내지 않고 예시만 끝낸다.
export async function deleteAccount() {
  if (ex) {
    ex = null;
    clearTaskLocal();
    return { ok: true, example: true };
  }
  const res = await call('DELETE', '/api/login/me', { confirm: true }, LONG_WAIT_MS); // 구글 캘린더 정리(12_gcal.js 끊기)까지 한다
  clearTaskLocal();
  forgetAdmin();
  return res;
}

/* ── 11_admin (서버 세션, worker/11_admin.js · 11-13): 개발자 보기 — 사람을 알 수 없는 합계만, 개발자가 아니면 404 ── */

// 개발자 계정으로 합계를 한 번 받은 기기에만 메뉴 '개발자 보기'를 둔다(이 표시). 처음은 숨은 주소 /?admin으로 연다.
// 메뉴를 열 때마다 물어보지 않는 것은 개발자에게는 한 번 받는 데 D1 읽기가 몇천 줄이라서(서버 쪽지 261113-0123 '누를 때만')
const ADMIN_KEY = 'tachyon_admin';
export function adminSeen() {
  try {
    return localStorage.getItem(ADMIN_KEY) === '1';
  } catch {
    return false;
  }
}
function forgetAdmin() {
  try {
    localStorage.removeItem(ADMIN_KEY);
  } catch {
    /* 저장소가 막힌 브라우저면 그대로 */
  }
}
// → { from, to, days, activeUsers, daily, actions, popup, ai, collect, errors, tables, rowsRead }(web/API.md '11_admin'). 404 = 개발자가 아님
export async function getAdminSummary(days = 14) {
  if (ex) return reply(exampleAdmin(days), 300); // 예시는 이 기기에 표시를 남기지 않는다
  try {
    const r = await call('GET', `/api/admin/summary?days=${days}`);
    try {
      localStorage.setItem(ADMIN_KEY, '1');
    } catch {
      /* 표시만 못 남김 */
    }
    return r;
  } catch (err) {
    if (err.status === 404) forgetAdmin();
    throw err;
  }
}

// 학과·학번 저장(entry = 입학 연도, 11-28). 서버가 학번을 두고 학년(year)은 부를 때마다 센다 — 해가 바뀌어도 학번이 밀리지 않게
export async function saveProfile({ dept, entry }) {
  if (ex) {
    Object.assign(ex.user, { dept, entry, year: gradeOf(entry), setup_done: true });
    return reply(ex.user);
  }
  const { user } = await call('PUT', '/api/login/me', { dept, entry });
  return { ...user, setup_done: true };
}

/* ── 2_collect_ics (서버 세션, worker/2_collect_ics.js): 캘린더 주소 ── */

// → [{ kind, set: false } | { kind, set: true, hint: 'myetl.snu.ac.kr/…a1b2', count, okAt, triedAt, error, stopped }]
// 주소 원문은 돌려받지 않는다. stopped면 주소가 죽어서 수집을 멈춘 것(error에 '다시 붙여 주세요' 문장).
export async function getFeeds() {
  if (ex) return reply(ex.feeds);
  return (await call('GET', '/api/feeds')).feeds;
}

// urls: { etl, google, apple, naver } 가운데 바꿀 것만(naver = { id, password }). 값이 null이면 그 주소를 지운다.
// 서버가 붙이자마자 한 번 받아 보고 칸마다 결과를 돌려준다 → { results, feeds }
//   results[] = { kind, ok, saved, removed, same, tasks, events, count, changes, note, linked, error }(칸 뜻은 web/API.md)
//   saved: false면 저장 안 됨(모양이 틀리거나 이미 안 열리는 주소) → error를 칸 아래에 그대로 보인다.
export async function saveFeeds(urls) {
  if (ex) {
    // 예시 모드는 주소를 어디에도 보내거나 남기지 않는다. 붙인 칸도 그대로 두고(결과 줄이 '예시라 저장 안 함'을 알린다) 끊기만 예시 안에서 비운다
    ex.feeds = ex.feeds.map((f) => (f.kind in urls && !urls[f.kind] ? { kind: f.kind, set: false } : f));
    const results = Object.keys(urls).map((kind) => (urls[kind] ? { kind, ok: true, saved: true, example: true } : { kind, ok: true, saved: false, removed: true }));
    return reply({ results, feeds: ex.feeds }, 400);
  }
  const { results, feeds } = await call('PUT', '/api/feeds', urls, LONG_WAIT_MS); // 칸마다 차례로 받아 본다(주소 하나에 15초까지)
  return { results, feeds };
}

// 안드로이드 앱이 읽은 폰 캘린더 일정을 통째로 보낸다(native.js). → { count, same, unchanged?, cut? }
// unchanged = 지난번과 같은 목록이라 서버가 아무것도 안 바꿈 → 위젯 · 리마인드도 다시 잡지 않는다
export async function sendDeviceEvents(events) {
  const out = await call('POST', '/api/feeds/device', { events });
  if (!out?.unchanged) widgetsChanged();
  return out;
}

// 저장된 주소를 지금 다시 받는다(멈춘 주소도 한 번 더). → { results, feeds }
export async function collectFeeds() {
  if (ex) return reply({ results: ex.feeds.filter((f) => f.set).map((f) => ({ kind: f.kind, ok: true, example: true })), feeds: ex.feeds }, 400);
  const { results, feeds } = await call('POST', '/api/feeds/collect', undefined, LONG_WAIT_MS);
  return { results, feeds };
}

/* ── 7_items (서버 세션, worker/7_items.js): 할 일·일정 읽기·고치기 ── */

// eTL·구글·애플·폰 캘린더에서 온 것은 그 캘린더가 원본이다.
// 일정: 고치면 서버가 고친 사본(새 id, edited 1)을 넣고 원본을 가린다(Tachyon에서만 바뀜). 지우면 Tachyon에서만 가린다(12-04, 전에는 409).
// 할 일: 제목·마감 고치기와 지우기는 409, done·minutes·ready·remind는 된다.
const FEED_SOURCES = ['etl', 'google', 'apple', 'naver', 'device']; // device = 앱이 읽은 폰 캘린더, naver = 네이버 캘린더(CalDAV)
export const FEED_NAME = { etl: 'eTL', google: '구글 캘린더', apple: '애플 캘린더', naver: '네이버 캘린더', device: '폰 캘린더' };
// 구글 캘린더를 연동했으면(12_gcal.js) 구글 일정도 Tachyon에서 바로 고치고 지운다(구글에도 그대로 감)
// null = 아직 모름(상태를 받기 전 · 못 받음): 고치기 창이 구글 일정에 '여기서만 바뀜' 안내를 하지 않는다(EditSheets, gcalKnown)
let gcalOn = null;
export const fromFeed = (item) => FEED_SOURCES.includes(item.source) && !(gcalOn && item.source === 'google');
export const gcalKnown = () => gcalOn !== null;

// 아무 기간의 일정(from 0시부터 days일, 서버는 한 번에 62일까지). 달력 월 보기·밀도(오늘부터 6주)가 쓴다(11-11 컨셉)
export async function getEvents(from, days) {
  const to = addDays(from, days);
  if (ex) {
    const start = new Date(from);
    return reply({ events: ex.events.filter((e) => !e.moved_to).map(normalizeEvent).filter((e) => new Date(e.start) < to && new Date(e.end || e.start) >= start) });
  }
  // 서버는 한 번에 62일까지라 길면 나눠 받는다(11-20: 7일 보기는 앞뒤 여유까지 63일이라 컴퓨터 달력이 통째로 비었다).
  // 둘째 조각부터는 그 조각 안에서 시작한 것만 — 앞에서 시작해 걸친 것은 앞 조각에 이미 있다
  const day = (d) => toKstIso(d).slice(0, 10);
  const parts = [];
  for (let i = 0; i < days; i += RANGE_MAX) {
    const a = day(addDays(from, i));
    const b = day(addDays(from, Math.min(i + RANGE_MAX, days)));
    parts.push(call('GET', `/api/events?from=${a}&to=${b}`).then((r) => (i ? r.events.filter((e) => e.start.slice(0, 10) >= a) : r.events)));
  }
  return { events: (await Promise.all(parts)).flat().map(normalizeEvent) };
}
const RANGE_MAX = 62; // worker/7_items.js MAX_RANGE_DAYS

// 아침 브리핑 카드(AI 4_night): { briefing: { date, made_at, by, events, top3, postpone, warning, today, new_tasks } }. 예시 모드는 null(화면이 할 일 순서로 만든다)
export function getBriefing() {
  if (ex) return Promise.resolve(null);
  return call('GET', '/api/briefing');
}

// 날마다 몫(AI 4_night planDays, 11-11): 밀도 고리·'고르게' 줄을 서버 셈 하나로 그린다. 예시 모드는 화면 셈(density.js)
// → { ok, awake: { from, minutes }, daily_min, guessed, warning, days: [{ date, event_min, room_min, task_min, extra_min, over_min, cram_min, items: [{ task_id, min }] }] }
export function getDailyPlan(days = 42) {
  if (ex) return Promise.resolve(null);
  return call('GET', `/api/briefing/plan?days=${days}`);
}

// 예시 모드도 서버(7_items.js)와 같은 모양 { ok, task } · { ok, event }로 돌려준다(일정 옮기기 '되돌리기'가 event.id를 쓴다)
export function setTaskDone(id, done) {
  if (ex) {
    const task = ex.tasks.find((t) => t.id === id);
    if (task) Object.assign(task, { done: done ? 1 : 0, done_at: done ? toKstIso(new Date()) : null });
    return reply({ ok: true, task });
  }
  return call('PATCH', `/api/tasks/${encodeURIComponent(id)}`, { done: done ? 1 : 0 });
}

// 눌러서 고치기: fields = { title, due, minutes, ready, remind } 가운데 바꾼 것 (캘린더에서 온 할 일은 done·minutes·ready·remind만)
// remind = 마감 · 시작 몇 분 전 알림(0~1440, null = 안 함)
export function updateTask(id, fields) {
  if (ex) {
    const task = ex.tasks.find((t) => t.id === id);
    if (task) Object.assign(task, fields);
    return reply({ ok: true, task });
  }
  return call('PATCH', `/api/tasks/${encodeURIComponent(id)}`, fields);
}

// 눌러서 고치기: fields = { important, remind, title, start, end, place } 가운데 바꾼 것 (시각을 모르면 start는 날짜만, end는 null)
// 캘린더에서 온 일정은 돌아온 event의 id가 새 것이다 → 목록을 다시 부른다
export function updateEvent(id, fields) {
  if (ex) {
    const event = ex.events.find((e) => e.id === id);
    // 캘린더 일정의 이름·시각·장소를 고치면 서버(7_items.js editCopy)처럼 고친 사본을 넣고 원본은 가린다 — 사본을 지우면 원본이 다시 보인다
    if (event && fromFeed(event) && ['title', 'start', 'end', 'place'].some((k) => k in fields && fields[k] !== event[k])) {
      const copy = { ...event, ...fields, id: Date.now(), source: 'memo', edited: 1 };
      event.moved_to = copy.id;
      ex.events.push(copy);
      return reply({ ok: true, event: copy });
    }
    if (event) Object.assign(event, fields);
    return reply({ ok: true, event });
  }
  return call('PATCH', `/api/events/${encodeURIComponent(id)}`, fields);
}

// 달력 빈 칸을 눌러 바로 넣기(11-14): { title, start, end?, place? } → { event }. 끝이 없으면 서버가 1시간
export function createEvent(fields) {
  if (ex) {
    // repeat: true = 학기 끝까지 매주(서버 7_items.js createEvent와 같게)
    const { repeat, ...f } = fields;
    const until = repeat === true ? repeatEnd(f.start.slice(0, 10)) : f.start.slice(0, 10);
    const made = [];
    for (let k = 0; k === 0 || weeksLater(f.start, k).slice(0, 10) <= until; k++) made.push({ id: Date.now() + k, place: null, end: null, ...f, start: weeksLater(f.start, k), end: weeksLater(f.end ?? null, k), source: 'memo', important: 0 });
    ex.events.push(...made);
    return reply({ event: made[0], ...(made.length > 1 ? { repeat: made.length, ids: made.map((e) => e.id) } : {}) });
  }
  return call('POST', '/api/events', fields);
}

// 지우기: Tachyon에서 넣은 할 일(메모 · 바로 넣기)만 된다(eTL에서 온 것은 서버가 409)
export function deleteTask(id) {
  if (ex) {
    ex.tasks = ex.tasks.filter((t) => t.id !== id);
    ex.memos = ex.memos.map((m) => (m.task_id === id ? { ...m, task_id: null } : m));
    return reply({ ok: true });
  }
  // 지웠으면 이 기기 기록(맨 앞으로 · 미룸 · 정함)도 — 같은 id를 받은 새 할 일이 물려받지 않게
  return call('DELETE', `/api/tasks/${encodeURIComponent(id)}`).then((r) => (forgetTask(id), r));
}

// 지우기(12-04 사람: "반복되는 일정 지울 때 전체/일부"): scope 'one' = 이 일정만 · 'after' = 이 일정부터 · 'all' = 반복 모두(지난 것도).
// 메모 · 시간표에서 온 것과 고친 사본은 지운다(고친 사본을 지우면 가린 원본이 다시 보인다). 다른 캘린더에서 온 것은 그 캘린더가 원본이라
// Tachyon에서만 가린다(hidden — 되돌리기 = showEvents). 묶음 = 서버 worker/lib/series.js, 예시는 같은 이름 · 같은 출처
// → { ok, ids: 화면에서 뺄 일정, hidden, deleted, restored } restored = 가려 둔 옛 일정이 다시 보임(화면은 그때 되돌리기를 뺀다)
export function deleteEvent(id, scope = 'one') {
  if (ex) {
    const row = ex.events.find((e) => e.id === id);
    const picked = !row ? [] : scope === 'one' ? [row] : exampleSeries(row).filter((e) => scope === 'all' || e.start >= row.start);
    const hidden = picked.filter(fromFeed).map((e) => e.id);
    const drop = new Set(picked.filter((e) => !fromFeed(e)).map((e) => e.id));
    for (const e of picked) if (fromFeed(e)) e.moved_to = -1;
    ex.events = ex.events.filter((e) => !drop.has(e.id));
    const back = ex.events.filter((e) => drop.has(e.moved_to));
    for (const e of back) e.moved_to = null;
    ex.memos = ex.memos.map((m) => (drop.has(m.event_id) ? { ...m, event_id: null } : m));
    return reply({ ok: true, ids: picked.map((e) => e.id), hidden, deleted: drop.size, restored: back.length > 0 });
  }
  return call('DELETE', `/api/events/${encodeURIComponent(id)}${scope === 'one' ? '' : `?scope=${scope}`}`);
}
const exampleSeries = (row) => ex.events.filter((e) => e.title === row.title && e.source === row.source && !e.moved_to);
// 반복 묶음 크기 → { count: 보이는 것 모두, after: 이 일정부터, hide: 가리기만 하는 출처인가 }. 지우기 단추가 count > 1이면 범위를 묻는다
export function eventSeries(id) {
  if (ex) {
    const row = ex.events.find((e) => e.id === id);
    const rows = row ? exampleSeries(row) : [];
    return reply({ count: rows.length, after: rows.filter((e) => e.start >= row.start).length, hide: !!row && fromFeed(row) }, 60);
  }
  return call('GET', `/api/events/${encodeURIComponent(id)}/series`);
}
// 가린 일정을 다시 보이기(가리기의 되돌리기) → { ok, shown }
export function showEvents(ids) {
  if (ex) {
    const shown = ex.events.filter((e) => ids.includes(e.id) && e.moved_to < 0);
    for (const e of shown) e.moved_to = null;
    return reply({ ok: true, shown: shown.length });
  }
  return call('POST', '/api/events/show', { ids });
}

/* ── 8_calendar_feed (서버 세션, worker/8_calendar_feed.js): 폰 달력에서 구독하는 Tachyon 주소 ── */

// → { url: 'https://…/api/calendar/<id>.<서명>.ics', webcal: 'webcal://…' }. 사람마다 다른 비밀 주소라 어디에도 남기지 않는다.
export function getCalendarFeed() {
  if (ex) return reply({ url: 'https://example.com/api/calendar/0.example.ics', webcal: 'webcal://example.com/api/calendar/0.example.ics', example: true });
  return call('GET', '/api/calendar');
}

/* ── 12_gcal (worker/12_gcal.js, 11-18): 구글 캘린더 실시간 양방향 연동. 노션 캘린더는 구글 캘린더를 보여 줘서 같이 맞춰진다 ── */

// → { ready, linked, error, pulled_at }. ready false = 서버에 아직 준비가 안 됨(표·구글 설정)
export async function getGcal() {
  if (ex) return reply({ ready: true, linked: false, error: null, pulled_at: null, example: true });
  const r = await call('GET', '/api/gcal');
  gcalOn = r.linked;
  return r;
}
// 화면에 돌아올 때 한 번 맞춘다(알림을 놓쳐도) → 맞춘 뒤의 상태 { ready, linked, error, pulled_at }(getGcal과 같음)
export async function syncGcal() {
  if (ex) return getGcal();
  const r = await call('POST', '/api/gcal/sync');
  gcalOn = r.linked;
  if (r.linked && !r.error && r.changed !== 0) widgetsChanged(); // 구글에서 바뀐 일정을 받았으면(changed, 없는 옛 서버면 늘) 앱 위젯 · 리마인드도 다시
  return r;
}
// 끊기 → { ok, linked: false, cleaned }. cleaned false = 구글에 Tachyon 일정이 남았을 수 있음(CalendarSheet가 '직접 지워 주세요')
export async function disconnectGcal() {
  const r = await call('DELETE', '/api/gcal', undefined, LONG_WAIT_MS); // 넣은 일정을 50개씩 구글에서 지운다
  gcalOn = false;
  widgetsChanged(); // 구글에서 온 일정이 지워졌다
  return r;
}
// AI 앱 연결(13_mcp.js): Claude·ChatGPT·Gemini에 넣을 주소와 연결된 앱 목록 → { mcp, links: [{ id, client, host, created_at, used_at }] }
export async function getAiLinks() {
  if (ex) return reply({ mcp: `${BASE || location.origin}/mcp`, links: [], example: true });
  return call('GET', '/api/ai');
}
export async function unlinkAi(id) {
  await call('DELETE', `/api/ai/${id}`);
}
// 구글 동의 화면으로 가는 주소(화면 전체를 옮긴다 → 끝나면 /?gcal=ok|denied|scope|… 로 돌아옴)
export const gcalConnectUrl = () => `${BASE}/api/gcal/connect`;
// 안드로이드 앱(11-20): 폰 브라우저로 여는 주소(2분짜리 표가 붙음 — 그 브라우저엔 로그인 쿠키가 없어서). 끝나면 tachyon://gcal로 앱에 돌아옴
export const gcalAppUrl = async () => (await call('POST', '/api/gcal/app')).url;
const GCAL_BACK_TEXT = {
  ok: '구글 캘린더와 연결했어요. 일정을 동기화하는 중이에요',
  denied: '구글 캘린더 연결을 취소했어요',
  scope: '캘린더 권한에 체크해야 연결돼요. 다시 시도해 주세요',
  db_limit: DB_LIMIT_TEXT, // 연결 중 서버 저장소 하루 한도(12_gcal.js). 'server'는 아래 기본 글
  config: '구글 캘린더 연결은 아직 준비 중이에요. 그동안은 캘린더 주소로 연결해 주세요', // 서버에 구글 설정이 없음(다시 해도 안 됨)
};
export const gcalBackText = (code) => (code ? GCAL_BACK_TEXT[code] || '구글 캘린더에 연결하지 못했어요. 잠시 후 다시 시도해 주세요' : null);

// 안드로이드 앱이 폰 'Tachyon' 캘린더에 쓸 목록(구독 주소와 같은 줄, ms 시각) → { items: [{ key, title, start, end, allDay, place }] } (native.js)
export function getCalendarItems() {
  if (ex) return reply({ items: [] });
  return call('GET', '/api/calendar/items');
}

// 구글 캘린더 웹에서 '이 캘린더를 추가할까요?'를 바로 띄우는 주소(PC에서 주소 붙여 넣기 대신 한 번 누르기)
export const googleSubscribeLink = (webcal) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;

// 끝나지 않은 할 일 전체를 여유 적은 순(AI 세션 4_night.js의 순서)으로 + 몰린 주 경고 한 줄 → { tasks, warning }
// 대시보드 '할 일 3개'는 앞 3개, 메뉴의 '할 일 전체'와 달력의 마감 줄도 같은 목록을 쓴다.
// 예시 모드는 1단계 규칙(마감 가까운 순, 이번 주 마감 4개부터 경고)으로 흉내 낸다.
export function getTasks(now = new Date()) {
  if (ex) {
    const tasks = topThree(ex.tasks, Infinity); // 셋이 아니라 전부를 마감 가까운 순으로
    const due = dueThisWeek(ex.tasks, weekStart(now));
    return reply({ tasks, warning: due >= CROWDED ? `이번 주 마감인 할 일이 ${due}개 몰려 있어요. 미리 시작해 두세요` : null });
  }
  return call('GET', '/api/tasks');
}

// 끝낸 할 일(끝낸 지 얼마 안 된 순). done_at = 끝낸 시각(기록이 없으면 null) → { tasks }
export function getDoneTasks() {
  if (ex) {
    const tasks = ex.tasks.filter((t) => t.done).map((t) => ({ done_at: null, ...t }));
    return reply({ tasks: tasks.sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '')) });
  }
  return call('GET', '/api/tasks?done=1&limit=100');
}

/* ── 3_memo_popup (AI 세션, worker/3_memo_popup.js) ── */

// 최근 메모 50개, 오래된 것부터. event_id가 있으면 팝업으로 일정에 넣은 메모
export function listMemos() {
  return ex ? reply({ memos: ex.memos }) : call('GET', '/api/memo?limit=50');
}

// 메모 하나: 글 고치기 → { memo: { id, text } } · 지우기 → { ok }(메모로 넣은 일정 · 할 일은 남는다)
export function editMemo(id, text) {
  if (ex) {
    const m = ex.memos.find((x) => x.id === id);
    if (m) m.text = text;
    return reply({ memo: { id, text } });
  }
  return call('PATCH', `/api/memo/${encodeURIComponent(id)}`, { text });
}
export function deleteMemo(id) {
  if (ex) {
    ex.memos = ex.memos.filter((x) => x.id !== id);
    return reply({ ok: true });
  }
  return call('DELETE', `/api/memo/${encodeURIComponent(id)}`);
}

// 메모에 파일 · 사진 하나(11-29, 합치기_결정 18 '나와의 채팅처럼') → { file: { name, type, size } }. 10 MB까지, 큰 파일은 오래 걸려 3분까지 기다린다.
// 받는 주소는 memoFileUrl(로그인한 본인만 열린다). 예시 모드는 이 기기 안의 주소(blob:)
export const FILE_MAX = 10 * 1024 * 1024;
export function uploadMemoFile(id, file) {
  if (ex) {
    const memo = ex.memos.find((x) => x.id === id);
    const info = { name: file.name, type: file.type, size: file.size, url: URL.createObjectURL(file) };
    if (memo) memo.file = info;
    return reply({ file: info }, 300);
  }
  return call('POST', `/api/memo/${encodeURIComponent(id)}/file?name=${encodeURIComponent(file.name)}`, file, LONG_WAIT_MS);
}
export const memoFileUrl = (memo) => memo.file?.url ?? `${BASE}/api/memo/${encodeURIComponent(memo.id)}/file`;

// 메모 모두 지우기(11-15 사람) → { ok, deleted }. 메모로 만든 일정·할 일은 남는다
export function clearMemos() {
  if (ex) {
    const deleted = ex.memos.length;
    ex.memos = [];
    return reply({ ok: true, deleted });
  }
  return call('DELETE', '/api/memo', { confirm: true });
}

// 메모 하나를 보내고, 일정처럼 보이면 popup { title, date, time, end_time, place, by },
// 할 일처럼 보이면 popup { kind: 'task', title, date, time, minutes?, also?, by }(마감, 모르면 '?')를 받는다.
// AI 때문에 짧은 메모는 2.5초, 긴 메모(120자 이상이나 3줄 이상)는 8초까지 걸릴 수 있다.
// suggest: false = 팝업을 만들지 않는다(AI 안 부름, popup null) — 메신저에서 찾은 후보를 '저장'할 때(chatFind.js, 11-26)
export function sendMemo(text, { suggest = true } = {}) {
  if (ex) {
    const memo = { id: Date.now(), text, created_at: toKstIso(new Date()), handled: 0, event_id: null };
    ex.memos.push(memo);
    return reply({ memo, popup: suggest ? exampleDelete(text, ex.events) ?? examplePopup(text) : null }, 450);
  }
  return call('POST', '/api/memo', suggest ? { text } : { text, suggest: false });
}

// eTL 새 소식 · 제출 확인(11-27, news.js · 서버 worker/17_news.js). 소식은 서버가 eTL을 받을 때 적는다
// getNews(after) → { news: [{ id, kind, title, course?, at, due?, prev_due?, submitted_at?, url? }], last, kinds, etl }
export function getNews(after = 0) {
  if (ex) return reply({ news: [], last: 0, kinds: [], etl: false });
  return call('GET', `/api/news?after=${encodeURIComponent(after)}`);
}
// 알림으로 받을 종류 → { kinds }(서버가 모르는 종류는 버림)
export function saveNewsKinds(kinds) {
  if (ex) return reply({ kinds });
  return call('PUT', '/api/news/prefs', { kinds });
}
// 브라우저 알림(웹 푸시): 준비됐나 · 공개 키 → { ready, key } · 이 브라우저 받기 · 그만
export function getPushKey() {
  if (ex) return reply({ ready: false, key: null });
  return call('GET', '/api/news/push');
}
export const savePush = (subscription) => call('PUT', '/api/news/push', { subscription });
export const dropPush = (endpoint) => call('DELETE', '/api/news/push', { endpoint });

// 메신저에서 일정 찾기(11-26, chatFind.js): 폰 안에 담긴 메시지 글 · 받은 시각([{ text, at }], 8개까지) → { found: [{ i, popup }] }.
// 서버(worker/16_chat.js)는 아무것도 저장하지 않는다. 10분에 6번까지(429)
export function findInChats(items) {
  if (ex) return reply({ found: [] });
  return call('POST', '/api/chat/find', { items });
}

// 팝업 저장. fields = { title, date, time, end_time, place }('?' 그대로), suggested = 받았던 popup.
// 할 일 팝업은 fields = { kind: 'task', title, date, time, minutes, also } → { task, tasks }(마감 날짜만 있으면 그날 23:59).
// also = 같은 메모의 나머지 할 일 [{ title, minutes }](11-12), tasks = 넣은 할 일 모두.
// 고쳤는지는 서버가 suggested와 견줘 log에 남긴다(팝업 정확도).
// changeId = 옮길 일정(popup.change.id). 주면 서버가 그 일정을 달력에서 가린다.
// weekly = 매주 되풀이(popup.repeat가 있고 켜 둠). 서버가 학기 끝까지 주마다 넣고 { event(첫 주), repeat: 넣은 횟수 }를 준다.
export function savePopup(memoId, fields, suggested, changeId, weekly) {
  // 지우기 팝업(12-04): fields = { kind: 'delete', items: [{ id, scope }] } → { ids, hidden, deleted }(deleteEvent를 일정마다)
  if (ex && fields.kind === 'delete') {
    return Promise.all(fields.items.map((it) => deleteEvent(it.id, it.scope))).then((rs) => {
      const memo = ex.memos.find((m) => m.id === memoId);
      if (memo) memo.handled = 1;
      return { ok: true, ids: rs.flatMap((r) => r.ids), hidden: rs.flatMap((r) => r.hidden), deleted: rs.reduce((n, r) => n + r.deleted, 0) };
    });
  }
  if (ex && fields.kind === 'task') {
    const due = fields.date && fields.date !== '?' ? `${fields.date}T${fields.time && fields.time !== '?' ? fields.time : '23:59'}:00+09:00` : null;
    const tasks = [fields, ...(fields.also ?? [])].map((t, i) => ({ id: Date.now() + i, title: t.title, due, minutes: t.minutes ?? null, ready: 1, done: 0, source: 'memo', remind: due ? fields.remind ?? null : null }));
    ex.tasks.push(...tasks);
    const memo = ex.memos.find((m) => m.id === memoId);
    if (memo) Object.assign(memo, { handled: 1, task_id: tasks[0].id });
    return reply({ task: tasks[0], tasks });
  }
  if (ex) {
    const event = { id: Date.now(), title: fields.title, ...popupToEvent(fields), place: fields.place === '?' ? null : fields.place, source: 'memo', important: 0, remind: fields.remind ?? null };
    ex.events.push(event);
    const memo = ex.memos.find((m) => m.id === memoId);
    if (memo) Object.assign(memo, { handled: 1, event_id: event.id });
    // 일정 전에 할 일(prep): 마감 = 일정 시작(종일이면 전날 23:59) — 서버 3_memo_popup.js와 같은 셈
    const due = event.start.length > 10 ? event.start : toKstIso(Date.parse(`${event.start}T23:59:00+09:00`) - 86400000);
    const tasks = (fields.prep ?? []).map((t, i) => ({ id: Date.now() + 1 + i, title: t.title, due, minutes: t.minutes ?? null, ready: 1, done: 0, source: 'memo' }));
    ex.tasks.push(...tasks);
    return reply({ event, ...(tasks.length ? { tasks } : {}) });
  }
  return call('POST', `/api/memo/${encodeURIComponent(memoId)}/save`, { ...fields, suggested, change_id: changeId, repeat: weekly || undefined });
}

// 지금 정리(11-13 사람 피드백 10 · 15, AI 0ea4fff): 밤 정리를 기다리지 않고 지금. AI 한 번이라 몇 초~수십 초.
// 정리 보기 → { plan: { memos: [{ id, text, task, title, due, minutes, ready, answered }], tasks: [{ id, title, due, minutes, ready }] }, summary } — 아무것도 안 바뀐다
// 이대로 정리하기(뺀 줄은 안 보냄) → { briefing, applied, summary }. 429 · 502 · 503은 서버 문장 그대로
export function tidyNow() {
  if (ex) return reply(exampleTidy(ex), 700);
  return call('POST', '/api/briefing/now', {}, LONG_WAIT_MS); // 서버 AI가 2분까지(4_night.js askNight)
}
export function tidyApply(plan) {
  if (ex) return reply(applyExampleTidy(ex, plan));
  return call('POST', '/api/briefing/now', { apply: plan });
}

// 팝업 취소: 메모는 메모로 남는다. 일정 팝업이면 밤 정리가 다시 읽고, 할 일 · 지우기 팝업(kind 'task' · 'delete')이면 메모로만 둔다
// app = 앱이 쓴 메모의 팝업('이 시간에 넣기' · 모임 잡기) — AI가 고른 게 아니라 서버가 취소 기록(팝업 정확도)에 넣지 않는다
export function cancelPopup(memoId, kind, app) {
  if (ex) {
    const memo = kind && ex.memos.find((m) => m.id === memoId);
    if (memo) memo.handled = 1; // 서버처럼: 할 일로 넣지 않겠다고 했으니 지금 정리도 다시 내밀지 않는다
    return reply({ ok: true });
  }
  return call('POST', `/api/memo/${encodeURIComponent(memoId)}/cancel`, kind ? { kind, ...(app ? { app: true } : {}) } : undefined);
}

/* ── 6_feedback (서버 세션) ── */

// 'Android · 홈 화면 앱 · 412×915' 처럼 짧게. 이름·이메일은 넣지 않는다.
function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '기타';
  const app = window.Capacitor?.isNativePlatform?.() ? '앱' : window.matchMedia('(display-mode: standalone)').matches ? '홈 화면 앱' : '브라우저';
  return `${os} · ${app} · ${window.innerWidth}×${window.innerHeight}`;
}

// 서버(6_feedback.js)가 시각·기기(User-Agent)를 붙인다. 화면은 홈 화면 앱인지·화면 크기를 화면 이름 뒤에 붙인다.
// kind: 'bug'(버그) · 'pain'(불편) · 'idea'(추가) → { ok, issue, url }
export function sendFeedback({ kind, text, screen }) {
  if (ex) return reply({ ok: true, example: true }, 300);
  return call('POST', '/api/feedback', { kind, text, screen: `${screen} · ${deviceLabel()}` });
}

// 화면 오류 자동 보고 → { ok, issue, duplicate, capped? }. 같은 오류는 서버도 이슈 하나로 묶는다(capped = 오늘 새 오류 이슈 한도라 안 만듦).
export function reportError({ message, stack, screen }) {
  if (ex) return Promise.resolve(null);
  return call('POST', '/api/feedback/error', { message, stack, screen: `${screen} · ${deviceLabel()}` });
}

/* ── 9_etl (컨셉 세션, worker/9_etl.js) ── */
// eTL API(학생 개인 액세스 토큰, 선택). 토큰은 서버가 잠가 두고 다시 돌려주지 않는다.
// 상태 { ok, connected, last_ok_at, last_error, dead, counts: { notice, file } }. 서버에 표가 아직 없으면 503(준비 중).
export function getEtl() {
  if (ex) return reply({ ok: true, ...ex.etl.status });
  return call('GET', '/api/etl');
}

// 붙여 넣은 토큰 → eTL이 받으면 저장하고 바로 한 번 받는다 → 상태 + result { ok, courses, tasks, notices, files, calendar, classes, ai }
//   (eTL에서 못 받으면 result { ok: false, error }, 요청 한도가 모자라면 budget: true도. 1분 안에 다시 연결하면 429)
//   + calendar { ok, saved, count } | null: eTL 캘린더 주소가 없었으면 eTL이 알려 준 주소로 같이 넣은 결과(11-20)
//   Tachyon 쪽 오류(코드 · D1)는 result 없이 500(D1 한도 · 바쁨이면 503), 상태 last_error는 'Tachyon 서버 문제로…'
export function connectEtl(token) {
  if (ex) return Promise.reject(new Error('예시에서는 eTL을 연결할 수 없어요. 로그인한 뒤 연결해 주세요'));
  return call('PUT', '/api/etl', { token }, LONG_WAIT_MS); // eTL을 여러 번(45번까지) 묻고 AI로 공지를 읽는다
}

export function disconnectEtl() {
  if (ex) {
    ex.etl.status = { connected: false };
    return reply({ ok: true, connected: false });
  }
  return call('DELETE', '/api/etl');
}

// 지금 다시 받기 → 상태 + result(connectEtl과 같은 모양, 1분 안에 받았으면 받지 않고 { ok: true, recent: true })
export function collectEtl() {
  if (ex) return reply({ ok: true, result: { ok: true, recent: true }, ...ex.etl.status });
  return call('POST', '/api/etl/collect', undefined, LONG_WAIT_MS);
}

// 강의자료·공지 목록(새 것 먼저) → { notices: [{ id, course, title, url, posted_at, tag }], files: [...] }
export function getEtlItems() {
  if (ex) return reply({ ok: true, notices: ex.etl.notices, files: ex.etl.files });
  return call('GET', '/api/etl/items');
}

// 활동 모아보기(11-19, worker/15_activities.js) → { items, kinds, updated_at, refreshing, waiting }. 서울대 공개 게시판이라 모두 같은 목록
export function getActivities() {
  if (ex) return reply({ items: ex.activities, kinds: ['특강·세미나', '공모전·대회', '모집·프로그램', '장학', '해외·교류', '취업·창업', '봉사', '문화·공연', '연구 참여'], updated_at: toKstIso(new Date()), refreshing: false, waiting: 0 });
  return call('GET', '/api/activities');
}

// 할 일 바로 넣기(활동의 '신청 마감 할 일로'): { title, due? } → { task }. 서버 7_items POST /api/tasks
export function createTask(fields) {
  if (ex) {
    const task = { id: Date.now(), due: null, minutes: null, ready: 1, done: 0, source: 'memo', remind: null, ...fields };
    ex.tasks.push(task);
    return reply({ task });
  }
  return call('POST', '/api/tasks', fields);
}

// TT Wizard 시간표 링크(11-11 컨셉, worker/ttwizard.js). 살펴보기 → { sem, title, classes: [{ title, found, custom, times: [{ day, start, end, place }] }], from, until, replaces }
// 넣기 → { saved, classes }. 내보내기 → { link, count, matched }(TT Wizard에서 여는 주소)
export function ttwizardPreview(link) {
  if (ex) return Promise.reject(new Error('예시에서는 시간표를 넣을 수 없어요. 로그인한 뒤 넣어 주세요'));
  return call('POST', '/api/etl/ttwizard', { link });
}

export function ttwizardSave(link) {
  if (ex) return Promise.reject(new Error('예시에서는 시간표를 넣을 수 없어요. 로그인한 뒤 넣어 주세요'));
  return call('POST', '/api/etl/ttwizard', { link, save: true });
}

export function ttwizardExport() {
  if (ex) return Promise.reject(new Error('예시에서는 TT Wizard로 보낼 수 없어요. 로그인한 뒤 보내 주세요'));
  return call('GET', '/api/etl/ttwizard');
}

// TT Wizard의 'Tachyon으로 보내기'가 여는 주소(…/#ttw=<글>)를 처음 열 때 받아 둔다(로그인으로 나갔다 와도 남게 sessionStorage)
const TTW_KEY = 'tachyon_ttw';
let ttwHeld = null; // 저장이 막힌 브라우저면 이 창 메모리에(이번에만 — 로그인으로 나갔다 오면 없다)
export function catchTtwLink(loc = window.location) {
  const m = /#ttw=([zj][A-Za-z0-9_-]+)/.exec(loc.hash || '');
  if (!m) return;
  try {
    sessionStorage.setItem(TTW_KEY, m[1]);
  } catch {
    ttwHeld = m[1];
  }
  window.history.replaceState(null, '', loc.pathname + loc.search); // 주소창에서 지운다
}
// 예시에서는 꺼내지 않는다 — 둘러본 뒤 로그인하면(화면을 새로 연다) 그때 연다
export function takeTtwLink() {
  if (ex) return null;
  const held = ttwHeld;
  ttwHeld = null;
  if (held) return `#ttw=${held}`;
  try {
    const code = sessionStorage.getItem(TTW_KEY);
    sessionStorage.removeItem(TTW_KEY);
    return code ? `#ttw=${code}` : null;
  } catch {
    return null;
  }
}

/* ── 10_together (서버 세션, worker/10_together.js): 친구 · 그룹 · 모임 시간표(when2meet 모양) ──
   남에게는 빈/바쁨만 온다(일정 이름 없음). 친구·그룹은 초대 링크로만 맺는다. 원격에 표가 없으면 503 '같이 쓰기를 준비 중이에요…' */
const exT = (fn, ms = 200) => {
  if (!ex.together) ex.together = makeTogether(new Date());
  try {
    return reply(fn(ex.together), ms);
  } catch (err) {
    return Promise.reject(err);
  }
};
const exLink = () => ({ ok: true, code: 'example', url: `${window.location.origin}/?join=example`, expiresAt: toKstIso(addDays(new Date(), 7)), example: true });

export const getTogether = () => (ex ? exT(summary) : call('GET', '/api/together'));
export const inviteFriend = () => (ex ? exT(exLink) : call('POST', '/api/together/invite'));
export const previewJoin = (code) =>
  ex ? Promise.reject(Object.assign(new Error('예시에서는 초대 링크를 열 수 없어요. 로그인한 뒤 링크를 다시 열어 주세요'), { status: 400 })) : call('GET', `/api/together/join/${encodeURIComponent(code)}`);
export const acceptJoin = (code) => call('POST', '/api/together/join', { code });
export const removeFriend = (id) =>
  ex
    ? exT((t) => {
        t.friends = t.friends.filter((f) => f.id !== id);
        return { ok: true };
      })
    : call('DELETE', `/api/together/friends/${encodeURIComponent(id)}`);
export const createGroup = (name) =>
  ex
    ? exT((t) => {
        const group = { id: t.nextId++, name, owner: true, members: [ME] };
        t.groups.push(group);
        return { ok: true, group: { id: group.id, name, owner: true, members: 1 } };
      })
    : call('POST', '/api/together/groups', { name });
export const getGroup = (id) => (ex ? exT((t) => groupDetail(t, id)) : call('GET', `/api/together/groups/${encodeURIComponent(id)}`));
// 내 달력에 겹쳐 그릴 '다 같이 빈 시간'(11-13, 서버 3830ac1): from = 'YYYY-MM-DD'부터 days일, 08:00~24:00, 30분 칸
// → { group, members, known, slots: [{ start, free }], together: [{ start, end }] } — 사람 수만 온다(이름·일정 없음)
export const getGroupFree = (id, from, days = 7) =>
  ex
    ? exT((t) => groupFree(t, id, { from, days, mine: ex.events.filter((e) => !e.moved_to) }))
    : call('GET', `/api/together/groups/${encodeURIComponent(id)}/free?from=${encodeURIComponent(from)}&days=${days}`);
export const renameGroup = (id, name) =>
  ex
    ? exT((t) => {
        const g = t.groups.find((x) => x.id === id);
        g.name = name;
        return { ok: true };
      })
    : call('PATCH', `/api/together/groups/${encodeURIComponent(id)}`, { name });
export const inviteToGroup = (id) => (ex ? exT(exLink) : call('POST', `/api/together/groups/${encodeURIComponent(id)}/invite`));
export const addFriendToGroup = (id, friendId) =>
  ex
    ? exT((t) => {
        const g = t.groups.find((x) => x.id === id);
        if (!g.members.includes(friendId)) g.members.push(friendId);
        return { ok: true };
      })
    : call('POST', `/api/together/groups/${encodeURIComponent(id)}/members`, { friendId });
export const leaveGroup = (id) =>
  ex
    ? exT((t) => {
        t.groups = t.groups.filter((g) => g.id !== id);
        return { ok: true };
      })
    : call('DELETE', `/api/together/groups/${encodeURIComponent(id)}/members/me`);
export const removeMember = (id, userId) =>
  ex
    ? exT((t) => {
        const g = t.groups.find((x) => x.id === id);
        g.members = g.members.filter((m) => m !== userId);
        return { ok: true };
      })
    : call('DELETE', `/api/together/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`);
// body = { title, from, to, dayStart, dayEnd, slot, length }
export const createMeet = (groupId, body) =>
  ex
    ? exT((t) => {
        const meet = { id: t.nextId++, groupId, createdBy: ME, ...body };
        t.meets.push(meet);
        return { ok: true, meet: { id: meet.id } };
      })
    : call('POST', `/api/together/groups/${encodeURIComponent(groupId)}/meets`, body);
export const getMeet = (id) => (ex ? exT((t) => meetView(t, id)) : call('GET', `/api/together/meets/${encodeURIComponent(id)}`));
// marks = [{ start, state: 'free' | 'busy' | null }] → 새 표 전체
export const markMeet = (id, marks) =>
  ex
    ? exT((t) => {
        for (const m of marks) {
          const key = `${id}|${m.start}`;
          if (m.state) t.marks.set(key, m.state);
          else t.marks.delete(key);
        }
        return meetView(t, id);
      }, 60)
    : call('PUT', `/api/together/meets/${encodeURIComponent(id)}/marks`, { marks });
export const deleteMeet = (id) =>
  ex
    ? exT((t) => {
        t.meets = t.meets.filter((m) => m.id !== id);
        return { ok: true };
      })
    : call('DELETE', `/api/together/meets/${encodeURIComponent(id)}`);

// 초대 링크(…/?join=<code>)는 로그인 전에 받아 두었다가 대시보드에서 연다(TT Wizard 링크와 같은 방식)
const JOIN_KEY = 'tachyon.join';
let joinHeld = null; // 저장이 막힌 브라우저면 이 창 메모리에(ttwHeld와 같음)
export function catchJoinLink(loc = window.location) {
  const params = new URLSearchParams(loc.search);
  const code = params.get('join');
  if (!code || !/^[A-Za-z0-9_-]{4,64}$/.test(code)) return;
  try {
    sessionStorage.setItem(JOIN_KEY, code);
  } catch {
    joinHeld = code;
  }
  params.delete('join');
  const rest = params.toString();
  window.history.replaceState(null, '', loc.pathname + (rest ? `?${rest}` : '') + loc.hash);
}
export function takeJoinLink() {
  if (ex) return null; // 예시에서는 꺼내지 않는다(takeTtwLink와 같음)
  const held = joinHeld;
  joinHeld = null;
  if (held) return held;
  try {
    const code = sessionStorage.getItem(JOIN_KEY);
    sessionStorage.removeItem(JOIN_KEY);
    return code;
  } catch {
    return null;
  }
}
