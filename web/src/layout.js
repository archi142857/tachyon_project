// 주간 달력에서 일정 칸을 어디에 그릴지 계산한다(그리기와 따로 두어 테스트한다).
import { DEFAULT_EVENT_MIN, dayIndex, kst, minuteOfDay } from './time.js';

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

// 일정 칸의 색 종류(클래스): 시간표 · 메모는 그대로, 캘린더에서 온 것(eTL · 구글 · 애플 · 폰 …)은 모두 'ics'
export const kindOf = (ev) => (ev.source === 'timetable' || ev.source === 'memo' ? ev.source : 'ics');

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
