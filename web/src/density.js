// 날마다 밀도(11-11 사람: "그 날마다 밀도 고리 만들고 주간 밀도가 일정하게 유지하는 기능이 시각적으로 보이도록").
// 밀도 = 그날 깨어 있는 시간(일어나는 시각~24시, 날마다 awake 분) 가운데 일정 + 할 일에 쓰는 몫.
// 할 일의 걸리는 시간은 오늘부터 마감 전 날들에 고르게 나눈다(물 채우기: 가장 덜 찬 날부터 15분씩, 그날 빈 시간까지만).
// '마감 날에 몰아서 할 때'(naive)도 같이 세어 두지만 아직 화면에 안 보인다. 화면에서만 셈하고 저장하지 않는다.
import { endOf, isAllDay } from './layout.js';
import { WAKE } from './slots.js';
import { addDays, dayStart, dayStartKst, isDateOnly, minuteOfDay } from './time.js';

export const AWAKE = (24 - WAKE) * 60; // 깨어 있는 분(1020). 불러올 때 한 번 센 값이라 고리는 날마다의 awake로 나눈다(나 창에서 일어나는 시각을 바꿔도 맞게)
export const PLAN_DAYS = 42; // 오늘부터 6주까지 나눈다
export const GUESS_MIN = 60; // 걸리는 시간을 아직 모르는 할 일(밤 정리가 채우기 전)은 1시간으로 센다
const STEP = 15;
const DAY = 24 * 60 * 60 * 1000;

export const dateKey = (date) => {
  const d = new Date(dayStart(date).getTime() + 9 * 3600000);
  return d.toISOString().slice(0, 10);
};

// 서버 셈(GET /api/briefing/plan) → planDensity와 같은 날 모양. 할 일 몫 = 편한 몫(task_min) + 빠듯(extra_min),
// 넘침 = over_min, 몰아서 할 때 = cram_min. items의 task_id는 지금 할 일 목록에서 찾고, 없는 것(끝낸 것 등)은 뺀다.
// 받은 뒤 자정이 지나면(다시 받기 전 · 받기 실패) 지난날은 빼고 오늘을 now로 정한다.
// 한 바퀴 = 서버가 센 깨어 있는 분(awake.minutes, 없으면 서버 규칙 7시~24시 = 1020)
export function fromServerPlan(res, tasks = [], now = new Date()) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const todayKey = dateKey(now);
  const awake = res?.awake?.minutes || 1020;
  return (res?.days || []).filter((d) => d.date >= todayKey).map((d) => {
    const date = dayStartKst(d.date);
    return {
      date,
      key: d.date,
      today: d.date === todayKey,
      awake,
      eventMin: d.event_min || 0,
      room: d.room_min || 0,
      taskMin: (d.task_min || 0) + (d.extra_min || 0),
      extraMin: d.extra_min || 0,
      over: d.over_min || 0,
      naiveTaskMin: d.cram_min || 0,
      items: (d.items || []).map((it) => ({ task: byId.get(it.task_id), min: it.min })).filter((it) => it.task),
    };
  });
}

// 그날 fromMin(분)부터 자정까지 시간 일정이 차지하는 분(겹친 것은 한 번만)
export function busyMinutes(events, day, fromMin = WAKE * 60) {
  const d0 = dayStart(day).getTime();
  const a = d0 + fromMin * 60000;
  const b = d0 + DAY;
  const spans = events
    .filter((ev) => !isAllDay(ev))
    .map((ev) => [Math.max(a, Date.parse(ev.start)), Math.min(b, endOf(ev))])
    .filter(([s, e]) => e > s)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur = null;
  for (const [s, e] of spans) {
    if (!cur || s > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [s, e];
    } else cur[1] = Math.max(cur[1], e);
  }
  if (cur) total += cur[1] - cur[0];
  return Math.round(total / 60000);
}

// 날짜만 마감('2026-11-30')은 그날 23:59로 읽는다(서버 4_night lastDay · dueMs와 같게)
const dueIso = (due) => (isDateOnly(due) ? `${due}T23:59:00+09:00` : due);

// 할 일을 몇째 날(오늘 = 0)까지 할 수 있나: 정오 전 마감이면 전날까지, 지났으면 오늘, 마감 없으면 2주
function lastIndex(task, today, now) {
  if (!task.due) return 13;
  const due = dueIso(task.due);
  if (Date.parse(due) <= now.getTime()) return 0;
  const i = Math.round((dayStart(due) - today) / DAY);
  return minuteOfDay(due) < 12 * 60 ? Math.max(0, i - 1) : i;
}

// 오늘부터 days일의 밀도. events = 그 기간 일정, tasks = 끝나지 않은 할 일(due·minutes)
// → [{ date, key, awake, eventMin, taskMin, room, over, naiveTaskMin, items: [{ task, min }], today }]
export function planDensity({ events, tasks, now = new Date(), days = PLAN_DAYS }) {
  const nowDate = new Date(now);
  const today = dayStart(nowDate);
  const list = Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    const startMin = i === 0 ? Math.max(WAKE * 60, minuteOfDay(nowDate)) : WAKE * 60;
    const busy = busyMinutes(events, date);
    return {
      date,
      key: dateKey(date),
      today: i === 0,
      awake: (24 - WAKE) * 60,
      eventMin: busy,
      room: Math.max(0, 1440 - startMin - (i === 0 ? busyMinutes(events, date, startMin) : busy)), // 할 일에 쓸 수 있는 빈 분
      taskMin: 0,
      naiveTaskMin: 0,
      over: 0,
      items: [],
    };
  });
  const open = tasks
    .filter((t) => !t.done)
    .map((t) => ({ task: t, minutes: t.minutes > 0 ? t.minutes : GUESS_MIN }))
    .sort((a, b) => (a.task.due ? Date.parse(dueIso(a.task.due)) : Infinity) - (b.task.due ? Date.parse(dueIso(b.task.due)) : Infinity));
  for (const { task, minutes } of open) {
    const hi = Math.min(days - 1, lastIndex(task, today, nowDate));
    if (hi < 0) continue;
    list[hi].naiveTaskMin += minutes; // 몰아서 할 때
    const got = new Map();
    let left = minutes;
    while (left > 0) {
      let best = null;
      for (let i = 0; i <= hi; i += 1) {
        const d = list[i];
        if (d.taskMin >= d.room) continue;
        if (!best || d.eventMin + d.taskMin < best.eventMin + best.taskMin) best = d;
      }
      if (!best) {
        list[hi].over += left; // 마감 전 빈 시간이 모자라다
        break;
      }
      const add = Math.min(STEP, left, best.room - best.taskMin);
      best.taskMin += add;
      got.set(best, (got.get(best) || 0) + add);
      left -= add;
    }
    for (const [d, min] of got) d.items.push({ task, min });
  }
  return list;
}

// 일정만 아는 날(지난날, 또는 6주 밖). past = 지난날이면 고리를 옅게
export function eventOnlyDay(events, date, past = true) {
  return { date, key: dateKey(date), awake: (24 - WAKE) * 60, eventMin: busyMinutes(events, date), taskMin: 0, naiveTaskMin: 0, room: 0, over: 0, items: [], past };
}

// 240 → '4시간', 90 → '1.5시간', 40 → '40분'
export function hoursText(min) {
  if (min < 60) return `${Math.round(min)}분`;
  const h = Math.round((min / 60) * 2) / 2;
  return `${h}시간`;
}
