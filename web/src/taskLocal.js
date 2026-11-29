// 할 일 바로 다루기(9판, 사람 11-13 결정 '할 일 바로 다루기'): 맨 앞으로 · 미루기 · 이 시간에 넣음 · 집중한 시간.
// 서버의 할 일은 그대로 두고 이 기기(localStorage)에만 적는다. ponytail: 다른 기기와는 안 맞는다 — 실사용 뒤 쓰임을 보고 서버 칸으로.
// 날짜는 'YYYY-MM-DD'(한국 시간, density.js dateKey)로 받는다.
const KEY = 'tachyon_task_local';
const empty = () => ({ pin: {}, snooze: {}, fixed: {}, plan: {}, focus: [] });
// 예시 모드(api.js startExample)는 이 기기에 적지 않고 메모리에만 둔다 — 로그인한 뒤의 실제 할 일 · 집중한 시간에 섞이지 않게
let mem = null;
export const keepInMemory = () => (mem = empty());

function read() {
  if (mem) return mem;
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return empty();
  }
}
function write(s) {
  if (mem) {
    mem = s;
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 못 적으면 이번 한 번만
  }
}

// 로그아웃 · 계정 지우기 뒤(api.js): 다음 사람에게 앞 사람 기록이 남지 않게. 예시를 끝낼 때는 메모리 것만 버린다
export function clearTaskLocal() {
  if (mem) {
    mem = null;
    return;
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 못 지우면 그대로
  }
}

// 맨 앞으로 당기기. 미뤄 둔 것이면 미룸도 푼다(오늘 목록에 다시 보이게) — 미룬 횟수는 남긴다
export function pinTask(id) {
  const s = read();
  s.pin[id] = Date.now();
  if (s.snooze[id]) delete s.snooze[id].until;
  write(s);
}
// 당긴 것 풀기(맨 앞으로 스낵의 [되돌리기]). 당길 때 풀린 미룸은 되살리지 않는다
export function unpinTask(id) {
  const s = read();
  delete s.pin[id];
  write(s);
}

// 미루기: until 날까지 오늘 목록에서 뺀다. 몇 번째 미룸인지 돌려준다(세 번이면 화면이 '안 해도 되나요?'를 묻는다).
// 그날까지 이미 미뤘으면(정리 카드 · 알림에서 또 누름) 다시 세지 않는다
export function snoozeTask(id, until) {
  const s = read();
  if (s.snooze[id]?.until >= until) return s.snooze[id].n;
  const n = (s.snooze[id]?.n ?? 0) + 1;
  s.snooze[id] = { until, n };
  delete s.pin[id];
  write(s);
  return n;
}
// 미룸 풀기(미루기 스낵의 [되돌리기]): 오늘 목록에 다시, 미룬 횟수도 하나 덜(0이면 지운다)
export function unsnoozeTask(id) {
  const s = read();
  const n = (s.snooze[id]?.n ?? 1) - 1;
  if (n > 0) s.snooze[id] = { n };
  else delete s.snooze[id];
  write(s);
}

// 이 시간에 넣음(추천 자리 → 정한 자리). 그날 그 할 일은 '정함'으로 보이고 다시 자리를 잡지 않는다.
// 넣은 일정 id도 적으면 화면이 그 일정을 따라간다(되돌리거나 지우면 풀리고, 옮기면 그 시각 — Dashboard fixedToday)
export function fixTask(id, date, from, to, eventId = null) {
  const s = read();
  for (const [key, f] of Object.entries(s.fixed)) if (f.date < date) delete s.fixed[key]; // 지난 날 것은 같이 지운다
  s.fixed[id] = { date, from, to, eventId };
  write(s);
}
export const fixedOn = (date) => Object.fromEntries(Object.entries(read().fixed).filter(([, f]) => f.date === date));

// 하기로 한 날·때(메모 '월요일 오전에 …' → 서버 popup.plan { date, from?, to?, said? }, 11-15 사람 "추천 시간대가 오전이 아닌 것 같은데").
// 그날 전에는 오늘 자리를 잡지 않고 '그날 그때 하기로 함'만 보이고, 그날엔 그 시간대에서 먼저 자리를 찾는다(slots.js window).
// 지난 것은 적을 때 같이 지운다
export function planTask(id, plan, today) {
  const s = read();
  for (const [key, p] of Object.entries(s.plan)) if (!p || p.date < today) delete s.plan[key];
  s.plan[id] = plan;
  write(s);
}
export const plansFrom = (date) => Object.fromEntries(Object.entries(read().plan).filter(([, p]) => p && p.date >= date));

// 지운 할 일의 기록도 지운다(api.js deleteTask) — 서버가 그 id를 다음에 넣는 할 일에 다시 줄 수 있어서(schema.sql tasks id)
export function forgetTask(id) {
  const s = read();
  for (const k of ['pin', 'snooze', 'fixed', 'plan']) delete s[k][id];
  write(s);
}

// 집중한 분을 적는다(그날 몫). 최근 14일만 둔다
export function addFocus(min, date) {
  const s = read();
  s.focus = [...s.focus.filter((f) => f.date >= isoDaysAgo(date, 13)), { date, min }];
  write(s);
}
// 이번 주(월요일부터 오늘까지) 집중한 분 — 앱의 주는 월요일에 시작한다(time.js weekStart)
export function focusWeek(today) {
  const from = isoDaysAgo(today, (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7);
  return read().focus.filter((f) => f.date >= from).reduce((sum, f) => sum + f.min, 0);
}
const isoDaysAgo = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

// 오늘 목록 차례: 미룬 것은 빼고(until이 오늘보다 뒤), 당긴 것은 맨 앞(나중에 당긴 것이 먼저). 나머지는 받은 차례(여유 순) 그대로
export function arrange(tasks, today) {
  const { pin, snooze } = read();
  const shown = tasks.filter((t) => !(snooze[t.id]?.until > today));
  return [...shown.filter((t) => pin[t.id]).sort((a, b) => pin[b.id] - pin[a.id]), ...shown.filter((t) => !pin[t.id])];
}
export const snoozeCount = (id) => read().snooze[id]?.n ?? 0;
// 할 일 창이 지금 상태를 보이게(3차 점검 T33: '내일 하기' · '오늘 맨 먼저'를 누른 뒤 상태가 안 보였고 스낵이 지나면 풀 수 없었다)
export const isPinned = (id) => !!read().pin[id];
export const snoozedPast = (id, today) => read().snooze[id]?.until > today;
