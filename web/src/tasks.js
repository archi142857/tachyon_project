// 할 일 표시 도우미. 진짜 순서(여유 적은 순)와 몰린 주 경고는 서버가 준다(GET /api/tasks — 7_items.js가 4_night.js rankTasks · crowdedWarning을 씀).
// 여기 topThree·dueThisWeek는 예시 모드에서만 쓰는 1단계 규칙(마감 가까운 순, 이번 주 마감 수)이다.
import { addDays, dayStartKst, daysUntil, shortDate } from './time.js';

export const CROWDED = 4; // 한 주에 마감이 이만큼 이상이면 '몰림'

export function topThree(tasks, n = 3) {
  return tasks
    .filter((t) => !t.done)
    .sort((a, b) => (a.due ? Date.parse(a.due) : Infinity) - (b.due ? Date.parse(b.due) : Infinity))
    .slice(0, n);
}

// 이번 주(start부터 7일)에 마감인 끝나지 않은 할 일 수
export function dueThisWeek(tasks, start) {
  const from = new Date(start);
  const to = addDays(start, 7);
  return tasks.filter((t) => !t.done && t.due && new Date(t.due) >= from && new Date(t.due) < to).length;
}

// schema.sql: ready 1 = 지금 시작 가능, 0 = 수업·자료 뒤(기본 1).
// 밤 정리가 걸리는 시간(minutes)을 매기기 전에는 기본값일 뿐이라 '지금 가능'을 보이지 않는다.
export function readyLabel(task) {
  if (task.ready === 0) return '수업이나 자료 뒤';
  if (task.ready === 1 && task.minutes != null) return '지금 가능';
  return null;
}

// 약 2시간 / 약 30분, 모르면 '걸리는 시간 모름'(11-29: '시간 ?'은 고장 난 글처럼 보였다. 앱 프롬프트의 '?' 규칙은 AI에만)
export function minutesLabel(minutes) {
  if (minutes == null) return '걸리는 시간 모름';
  if (minutes < 60) return `약 ${minutes}분`;
  const h = Math.round((minutes / 60) * 2) / 2;
  return `약 ${h}시간`;
}

// 여유: slack_days = 마감까지 남는 날(소수, 4_night.js). 0이면 빠듯, 음수면 모자람, null이면 마감 없음.
// 화면에는 내림한 날 수만 보인다(2.3 → '여유 2일').
export function slackLabel(slackDays) {
  if (slackDays == null) return null;
  if (slackDays < 0) return '시간 모자람';
  if (slackDays < 1) return '빠듯';
  return `여유 ${Math.floor(slackDays)}일`;
}

// 하기로 한 날·때(taskLocal plan, 11-15): '내일 오전' · '모레 10:00' · '11/18(수) 오후' · '오늘 저녁'
export function planLabel(plan, now = new Date()) {
  if (!plan?.date) return '';
  const day = dayStartKst(plan.date);
  const d = daysUntil(day, now);
  const name = ['오늘', '내일', '모레'][d] ?? shortDate(day);
  return plan.said ? `${name} ${plan.said}` : name;
}
