// '할 일' 쪽(11-11 사람 피드백): 마감이 가까운 무리별로(지남 · 오늘 · 내일 · 일주일 안 · 나중 · 마감 없음), 줄마다 마감 날짜·시각.
// 넓은 화면 오른쪽 '하루 분량'은 밀도(density.js)가 할 일을 오늘부터 며칠에 고르게 나눈 것. 폰은 맨 위 한 줄만.
import { useState } from 'react';
import { dateKey, hoursText } from '../density.js';
import { arrange } from '../taskLocal.js';
import { daysUntil, dueAt, shortDate } from '../time.js';
import DensityRing from './DensityRing.jsx';
import { TaskRow } from './TasksCard.jsx';

const GROUPS = [
  ['late', '마감 지남'],
  ['today', '오늘'],
  ['tomorrow', '내일'],
  ['week', '일주일 안'],
  ['later', '나중'],
  ['none', '마감 없음'],
];

function groupOf(task, now) {
  if (!task.due) return 'none';
  if (dueAt(task.due) < new Date(now)) return 'late';
  const d = daysUntil(task.due, now);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d < 7) return 'week';
  return 'later';
}

// 과목별 묶음(사람 11-13 결정 '할 일 전체': 과목별 · 합계 시간). 할 일에 과목 칸이 없어서, 시간표 수업 이름이 제목에 들어 있으면 그 과목,
// 없으면 제목 맨 앞 괄호('[실험]보고서' → 실험)나 첫 낱말('영어 에세이 초안' → 영어)로 친다
export function subjectOf(task, subjects) {
  const title = task.title.trim();
  const tag = title.match(/^[[(]([^\])]+)[\])]/);
  return subjects.find((s) => task.title.includes(s)) ?? ((tag ? tag[1].trim() : title.split(/\s+/)[0].replace(/^[[(]|[\])]$/g, '')) || '기타');
}

function bySubject(tasks, subjects) {
  const names = [...subjects].sort((a, b) => b.length - a.length); // 긴 이름 먼저('유기화학실험'이 '유기화학'보다)
  const map = new Map();
  for (const t of tasks) {
    const s = subjectOf(t, names);
    map.set(s, [...(map.get(s) ?? []), t]);
  }
  // 첫 낱말로 짐작한 묶음이 하나뿐이면 과목이 아니라 '지난' · '내일까지' 같은 말일 때가 많다(3차 점검 T69) → 기타로. 수업 이름 · [괄호] 묶음은 그대로
  for (const [s, list] of [...map]) {
    if (s === '기타' || list.length > 1 || names.includes(s) || /^[[(]/.test(list[0].title.trim())) continue;
    map.delete(s);
    map.set('기타', [...(map.get('기타') ?? []), ...list]);
  }
  return [...map].sort(([a], [b]) => (a === '기타') - (b === '기타') || a.localeCompare(b, 'ko')).map(([s, list]) => [s, s, list]);
}

const total = (list) => list.reduce((sum, t) => sum + (t.minutes || 0), 0);

const OLD = 7 * 24 * 60 * 60 * 1000; // 이보다 오래 지난 일은 접어 둔다(11-21 — 묵은 일이 맨 위를 차지해 오늘 할 일을 가린다)

// plan = 오늘부터 며칠의 밀도(서버 계획 fromServerPlan, 없으면 planDensity), subjects = 시간표 수업 이름들
// failed = 처음 받기를 못 함 → 빈 목록 글 대신 한 줄 + [다시 시도](onRetry, 메모 칸과 같게)
export default function TaskList({ tasks, now, plan, subjects = [], onDone, onEdit, onLater, onDoneList, onAdd, loading = false, failed = false, onRetry }) {
  const [by, setBy] = useState('due');
  const groups =
    by === 'subject' ? bySubject(tasks, subjects) : GROUPS.map(([key, label]) => [key, label, tasks.filter((t) => groupOf(t, now) === key)]).filter(([, , list]) => list.length);
  const today = plan[0];
  const todayMin = today ? today.taskMin + today.over : 0;
  // 내일로 미룬 할 일(이 기기, taskLocal)은 오늘 화면에서 빠지니(오늘 화면 '전체 목록에서 볼 수 있어요') 여기서는 그렇다고 적는다
  const shown = new Set(arrange(tasks, dateKey(now)).map((t) => t.id));
  const row = (task) => <TaskRow key={task.id} task={task} now={now} onDone={onDone} onEdit={onEdit} onLater={onLater} note={shown.has(task.id) ? '' : '내일로 미룸'} track />;
  const isOld = (t) => new Date(now) - dueAt(t.due) > OLD;
  return (
    <>
      <section className="card task-list" aria-label="할 일 전체">
        <div className="tasks-head">
          <h2 className="card-title">할 일</h2>
          {!loading && <span className="tag num" title={`할 일 ${tasks.length}개`}>{tasks.length}<span className="sr-only">개</span></span>}
          <span className="grow" />
          <span className="segmented" role="group" aria-label="묶는 법">
            <button type="button" aria-pressed={by === 'due'} onClick={() => setBy('due')}>
              마감별
            </button>
            <button type="button" aria-pressed={by === 'subject'} onClick={() => setBy('subject')}>
              과목별
            </button>
          </span>
          <button type="button" className="btn-text quiet" onClick={onDoneList}>
            끝낸 일
          </button>
          {onAdd && (
            <button type="button" className="chip-btn tasks-add only-narrow" aria-label="할 일 넣기" title="할 일 넣기" onClick={onAdd}>
              +<span className="tasks-add-t"> 할 일</span>
            </button>
          )}
        </div>
        {today && todayMin > 0 && (
          <p className="share-line num">
            오늘 할 분량 {hoursText(todayMin)} · {today.items.length}개
          </p>
        )}
        <div className="list-scroll">
          {tasks.length === 0 && (
            <p className="empty">
              {failed ? '할 일을 불러오지 못했어요. 잠시 후 다시 시도해 주세요' : loading ? '불러오는 중' : '남은 할 일이 없어요. 아래 메모 칸에 ‘금요일까지 과제’처럼 적으면 여기에 쌓여요.'}
              {failed && onRetry && (
                <button type="button" className="btn-text" onClick={onRetry}>
                  다시 시도
                </button>
              )}
            </p>
          )}
          {tasks.some((t) => t.due) && (
            <div className="due-axis num" aria-hidden="true">
              {[[0, '지금'], [1, '1일'], [3, '3일'], [7, '7일']].map(([i, t]) => (
                <span key={t} style={{ '--i': i }}>
                  {t}
                </span>
              ))}
            </div>
          )}
          {groups.map(([key, label, list]) => (
            <div key={key} className={`task-group ${by === 'due' ? key : 'subject'}`}>
              <h3 className="group-title">
                {label} <span className="num">{list.length}</span>
                {by === 'subject' && total(list) > 0 && <span className="num"> · 합계 {hoursText(total(list))}</span>}
              </h3>
              {by === 'due' && key === 'late' ? (
                <>
                  {list.filter((t) => !isOld(t)).map(row)}
                  {list.some(isOld) && (
                    <details className="task-old">
                      <summary>일주일 넘게 지난 일 {list.filter(isOld).length}개</summary>
                      {list.filter(isOld).map(row)}
                    </details>
                  )}
                </>
              ) : (
                list.map(row)
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 할 일이 없거나 못 받았으면 빈 고리 7줄을 그리지 않는다(11-29 50명 점검) */}
      {tasks.length > 0 && !failed && (
      <section className="card share" aria-label="날마다 할 양">
        <div className="tasks-head">
          <h2 className="card-title">날마다 할 양</h2>
        </div>
        <p className="hint">마감까지 남은 날에 할 일을 고르게 나눴어요.</p>
        <div className="list-scroll">
          {plan.slice(0, 7).map((d) => {
            return (
              <div key={d.key} className="share-day">
                <DensityRing day={d} size={30} />
                <div className="share-body">
                  <p className="share-date num">
                    {d.today ? '오늘' : shortDate(d.date)} · 일정 {hoursText(d.eventMin)}
                    {d.taskMin + d.over > 0 && ` · 할 일 ${hoursText(d.taskMin + d.over)}`}
                    {!d.over && d.extraMin > 0 && ' · 빠듯'}
                    {d.over > 0 && <span className="late-due"> · 빈 시간 모자람</span>}
                  </p>
                  {d.items.map(({ task, min }) => (
                    <button key={task.id} type="button" className="share-item" onClick={() => onEdit(task)}>
                      <span className="num">{hoursText(min)}</span> {task.title}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      )}
    </>
  );
}
