// 주간 달력에서 일정 칸을 어디에 그릴지 계산한다(그리기와 따로 두어 테스트한다).
import { DEFAULT_EVENT_MIN, dayIndex, dueAt, kst, minuteOfDay } from './time.js';

const HOUR = 60 * 60 * 1000;

// 끝 시각이 없으면 한 시간짜리로 그린다(11-13부터 끝 없는 일정은 1시간이 규칙 — time.js DEFAULT_EVENT_MIN · endOrHour와 같은 값)
export function endOf(ev) {
  return ev.end ? Date.parse(ev.end) : Date.parse(ev.start) + DEFAULT_EVENT_MIN * 60000;
}

// 하루 종일 일정: 한국 시간 0시에 시작하고 길이가 24시간의 배수
export function isAllDay(ev) {
  if (!ev.end) return false;
  const p = kst(ev.start);
  const len = Date.parse(ev.end) - Date.parse(ev.start);
  return p.h === 0 && p.min === 0 && len >= 24 * HOUR && len % (24 * HOUR) === 0;
}

// 여러 날 일정: 종일 이틀 넘게 · 24시간 넘는 시각 일정. 달력은 칸마다 따로 그리지 않고 맨 위 막대로 잇는다(월 · 주 같은 규칙)
export function isLong(ev) {
  const len = endOf(ev) - Date.parse(ev.start);
  return isAllDay(ev) ? len > 24 * HOUR : len >= 24 * HOUR;
}

// 일정 칸의 색 종류(클래스): 시간표 · 메모는 그대로, 캘린더에서 온 것(eTL · 구글 · 애플 · 폰 …)은 모두 'ics'
export const kindOf = (ev) => (ev.source === 'timetable' || ev.source === 'memo' ? ev.source : 'ics');

// 11-28 달력 개편 — 한 벌의 시각 언어(모든 보기 · 목록이 같이 쓴다, calendar1128.css). 종류는 면의 모양으로, 색은 이름(tint)으로 가른다:
//   class 수업(시간표 · eTL 수업) = 옅은 면 + 왼쪽 띠 · mine 내 일정(메모 · 직접 넣음 · 같이 잡은 약속) = 진한 면 ·
//   ext 바깥 캘린더(구글 · 애플 · 네이버 · 폰 · eTL 공지 · eTL 과목 일정) = 흰 면 + 테 + 왼쪽 띠
export const categoryOf = (ev) => (ev.source === 'timetable' || ev.lecture ? 'class' : ev.source === 'memo' || ev.source === 'together' ? 'mine' : 'ext');

// 마감까지 남은 날(한국 날짜 기준) → 알약 글 · 급함. 지난 것은 null(칩이 '지남'을 따로 쓴다)
export function dDay(dueMs, now) {
  const day = (t) => Math.floor((t + 9 * HOUR) / (24 * HOUR));
  // 0:00 마감은 그 전날 밤까지인 일 — 1 ms 당겨 전날로 센다(11-29 50명 점검 E50: 12/1 0:00 마감이 D-2로 보였다)
  const d = day(dueMs - 1) - day(new Date(now).getTime());
  if (dueMs < new Date(now).getTime() || d < 0) return null;
  return { text: d === 0 ? 'D-day' : `D-${d}`, level: d <= 1 ? 'hot' : d <= 3 ? 'warm' : 'calm' };
}

// 같은 과제를 가리키는 일정(11-28 수집 감사: 노트북 etl-sync가 구글에 넣은 'eTL · 과제' 일정이 마감 칩 옆에 한 번 더 보였다).
// 이름에서 'eTL · ' · '✓ ' · [과목 코드] · (과목)을 떼고 공백 · 기호를 뺀 뒤 한쪽이 다른 쪽을 품으면 같은 과제로 본다
const bare = (t) =>
  String(t ?? '')
    .replace(/^\s*(eTL\s*·|✓)\s*/i, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
/**
 * 마감(할 일 due)과 같은 날 · 같은 과제인 바깥 캘린더 일정을 뺀다(마감 칩 하나만 남게).
 * 11-28 달력 비교 시험: 내가 넣은 '토론'이 같은 날 마감 '토론 글 올리기'에 먹혀 사라졌다 → 수업 · 내 일정(메모 · 직접 · 같이)은 절대 빼지 않고,
 * 바깥 일정도 사본 티가 날 때만 뺀다: 이름이 'eTL ·'로 시작 · 종일 · 시작 시각이 마감 시각과 같음
 */
export function dropDeadlineTwins(events, tasks) {
  const dues = tasks
    .filter((t) => t.due)
    .map((t) => ({ at: dueAt(t.due), day: kst(dueAt(t.due)), k: bare(t.title) }))
    .filter((d) => d.k.length >= 2);
  if (!dues.length) return events;
  return events.filter((e) => {
    if (categoryOf(e) !== 'ext') return true;
    const k = bare(e.title);
    if (k.length < 2) return true;
    const p = kst(e.start);
    // 'eTL ·' 사본은 이름이 어느 쪽으로 품어도 같은 과제. 종일 · 같은 시각만으로 사본 티가 날 때는 일정 이름이 할 일 이름을 품을 때만
    // (11-29 점검: 구글 종일 '시험'이 마감 '시험 범위 정리'에 먹혀 달력에서 사라졌다)
    const etl = /^\s*eTL\s*·/i.test(e.title || '');
    const twin = (d) => (etl ? d.k.includes(k) || k.includes(d.k) : k.includes(d.k) && (isAllDay(e) || Math.abs(Date.parse(e.start) - d.at) < 60000));
    return !dues.some((d) => d.day.y === p.y && d.day.m === p.m && d.day.d === p.d && twin(d));
  });
}

/**
 * 종일 일정(여러 날 포함)을 보이는 날 칸에 줄(lane)로 쌓는다 → [{ ev, col, span, lane }] (col = days 안 첫 칸, span = 이어지는 칸 수).
 * 앞 줄이 비는 첫 줄에 넣는다(긴 것 먼저). days = 0시 Date 목록(이어진 날들)
 */
export function packLanes(events, days) {
  if (!days.length) return [];
  const d0 = days[0].getTime();
  const DAY = 24 * HOUR;
  const n = days.length;
  const items = events
    .map((ev) => {
      const s = Math.max(0, Math.floor((Date.parse(ev.start) - d0) / DAY));
      const e = Math.min(n, Math.ceil((endOf(ev) - d0) / DAY));
      return { ev, col: s, span: e - s };
    })
    .filter((x) => x.span > 0 && x.col < n)
    .sort((a, b) => a.col - b.col || b.span - a.span);
  const ends = []; // 줄마다 마지막으로 찬 칸 다음
  for (const it of items) {
    let lane = ends.findIndex((end) => end <= it.col);
    if (lane < 0) lane = ends.push(0) - 1;
    ends[lane] = it.col + it.span;
    it.lane = lane;
  }
  return items;
}

// 하루 안의 일정들을 겹치지 않게 칸으로 나눈다 → [{ ev, col, cols }]
// minMs = 그릴 때 가장 짧은 길이(달력은 짧은 일정을 한 줄 높이로 키운다 — 키운 칸끼리도 안 겹치게, 11-20)
export function layoutDay(events, minMs = 0) {
  const items = events
    .map((ev) => ({ ev, s: Date.parse(ev.start), e: Math.max(endOf(ev), Date.parse(ev.start) + minMs) }))
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let group = [];
  let groupEnd = -Infinity;
  const flush = () => {
    const cols = Math.max(...group.map((g) => g.col)) + 1;
    for (const g of group) out.push({ ev: g.ev, col: g.col, cols });
    group = [];
  };
  for (const it of items) {
    if (group.length && it.s >= groupEnd) {
      flush();
      groupEnd = -Infinity;
    }
    const used = new Set(group.filter((g) => g.e > it.s).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col += 1;
    group.push({ ...it, col });
    groupEnd = Math.max(groupEnd, it.e);
  }
  if (group.length) flush();
  return out;
}

// 처음 스크롤할 자리: 그 주 일정이 걸친 시간(기본 9시~20시, 더 이르거나 늦으면 늘린다). 축 자체는 늘 0~24시(WeekCalendar)
export function hourRange(start, events) {
  let first = 9;
  let last = 20;
  for (const ev of events) {
    if (isAllDay(ev) || dayIndex(start, ev.start) < 0) continue;
    const startMin = minuteOfDay(ev.start);
    first = Math.min(first, Math.floor(startMin / 60));
    // 자정까지 가거나 넘기면(22:00~01:00) 끝은 24시
    const toMidnight = endOf(ev) - Date.parse(ev.start) >= (1440 - startMin) * 60000;
    last = Math.max(last, toMidnight ? 24 : Math.ceil(minuteOfDay(endOf(ev)) / 60));
  }
  return { first, last };
}
