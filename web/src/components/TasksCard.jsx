// 할 일 한 줄(TaskRow)과 마감 자: 오늘 화면(TodayView) · 할 일 쪽(TaskList)이 같이 쓴다. 체크하면 끝, 제목을 누르면 부르는 쪽이 정한 창(onEdit).
import { fromFeed } from '../api.js';
import { minutesLabel, readyLabel, slackLabel } from '../tasks.js';
import { daysUntil, deadlineLabel, dueAt } from '../time.js';
import { tint } from '../themeName.js';
import { dDay } from '../layout.js';

// track = 마감 자(디자인 ⑥, 사람 피드백 4 '마감 시간 선형으로'): 지금 → 7일 뒤 같은 자에 마감 ▲. 할 일 쪽 전체 목록에서만
// 모든 테마가 같은 줄(사람 11-15 16:52 "테마가 달라도 위치·레이아웃·기능은 같게" — 기준은 기본 테마 배치):
// 왼쪽 체크 · 제목 · 그 밑 한 줄(마감 · 걸리는 시간 · 여유 · 할 수 있는지). --c = 과목 색(입자 테마는 제목 앞 점으로 보인다, nine.css)
// onLater = 마감 지난 일을 한 번에 '마감 내일로'(11-21 — 지난 일이 쌓이면 목록을 안 보게 된다). 직접 넣은 할 일에만
// note = 그 밑 한 줄 끝에 붙일 말(할 일 쪽: 오늘 화면에서 빠진 '내일로 미룸')
export function TaskRow({ task, now, onDone, onEdit, onLater, track = false, note = '' }) {
  const ready = readyLabel(task);
  const minutes = minutesLabel(task.minutes);
  const slack = slackLabel(task.slack_days);
  // 마감은 날짜·시각을 늘 함께(11-11 사람 "마감 시간 같은 게 안 보이니까 불편함"). 지났으면 붉게, 오늘이면 진하게
  const late = task.due && dueAt(task.due) < new Date(now); // 날짜만 마감은 그날 23:59(dueAt)
  const soon = !late && task.due && daysUntil(task.due, now) === 0;
  const due = <span className={late ? 'due late-due' : soon ? 'due soon' : 'due'}>{deadlineLabel(task.due, now)}</span>;
  // 사흘 안 마감은 달력과 같은 D-day 알약(오늘 · D-1 빨강, D-2 · D-3 주황). 11-28 첫사용자 시험 2: 오늘 화면의 '내일 마감'이 회색 12 px라 덜 급해 보였다
  const dd = task.due && !task.done && !late ? dDay(dueAt(task.due).getTime(), now) : null;
  return (
    <div className={task.done ? 'task done' : 'task'} style={{ '--c': tint(task.title) }}>
      <input type="checkbox" aria-label={`${task.title} 끝내기`} title="끝내기" checked={!!task.done} onChange={() => onDone(task)} />
      <span className="body">
        <button type="button" className="title" title={task.title} onClick={() => onEdit(task)}>
          {task.title}
        </button>
        <span className="meta num">
          {dd && dd.level !== 'calm' && (
            <span className={`task-dd ${dd.level}`}>
              <span className="dd">{dd.text}</span>{' '}
            </span>
          )}
          {due}
          {minutes && <span className="min"> · {minutes}</span>}
          {slack && <span className={task.slack_days < 0 ? 'min short' : 'min'}> · {slack}</span>}
          {ready && <span className="ready"> · {ready}</span>}
          {note && <span> · {note}</span>}
        </span>
        {track && task.due && <DueTrack due={task.due} now={now} />}
      </span>
      {late && onLater && !fromFeed(task) && (
        <button type="button" className="btn-text quiet task-later" aria-label={`${task.title} 마감 내일로 옮기기`} onClick={() => onLater(task)}>
          마감 내일로
        </button>
      )}
    </div>
  );
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
function DueTrack({ due, now }) {
  const left = dueAt(due) - new Date(now);
  const p = Math.min(1, Math.max(0, left / WEEK));
  return (
    <span className={`due-track${left < 0 ? ' late' : left > WEEK ? ' far' : ''}`} style={{ '--p': p }} aria-hidden="true">
      <i className="fill" />
      <i className="mark" />
    </span>
  );
}
