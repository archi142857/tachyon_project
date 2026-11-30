// 오늘 화면: 오늘 타임라인 · 하루 고리 · 할 일을 한 번에 본다(넓은 화면은 타임라인 왼쪽, 고리 오른쪽 위, 할 일 오른쪽 아래. 폰은 고리 → 타임라인 → 할 일).
// 고리의 색 구간이나 할 일 줄을 누르면 고리 · 타임라인 · 할 일이 같이 골라진다(sel = 'e일정 id' | 't할 일 id').
// 타임라인은 하루가 한눈에 보이게 그리고(낮은 칸이면 카드 안에서 굴며 처음엔 지금 시각을 보인다), 누르면 주간 달력으로 간다(onWeek).
// 옅은 점선 칸은 빈 시간에 할 일을 넣어 본 '추천 시간'이다(slots.js). 저장하지 않는다.
import { useLayoutEffect, useRef, useState } from 'react';
import { categoryOf, dDay, isAllDay, kindOf, layoutDay } from '../layout.js';
import { dayEvents, daySlots, freeMinutes, hm } from '../slots.js';
import { planLabel } from '../tasks.js';
import { daysUntil, deadlineShort, dueAt, minuteOfDay } from '../time.js';
import { PARTICLE_THEMES, tint, useThemeName } from '../themeName.js';
import DayRing from './DayRing.jsx';
import { TaskRow } from './TasksCard.jsx';

const parts = (min) => [[Math.floor(min / 60), '시간'], [min % 60, '분']].filter(([n]) => n);
// 큰 숫자: 숫자는 크게, 단위는 작게('14시간 45분') — 모든 테마(단위 크기는 테마 몫)
const bigSpan = (min) => (parts(min).length ? parts(min).map(([n, u]) => (
  <span key={u}>
    {n}
    <i>{u}</i>{' '}
  </span>
)) : '0분');

// 할 일을 오늘 못 넣은 까닭(수업·자료 뒤면 시간을 넣어도 추천이 없으니 그것부터). dueToday = 오늘 마감이라 마감 전 자리만 찾았다
function noSlot(task, dueToday) {
  if (task.ready === 0) return '수업을 듣거나 자료가 나온 뒤에 할 수 있어요';
  if (!task.minutes) return '걸리는 시간을 넣으면 시간을 추천해요';
  if (dueToday) return '마감 전에 넣을 빈 시간이 없어요';
  return '오늘은 넣을 빈 시간이 없어요';
}

// today = 오늘 0시(ISO), tasks = 화면에 보일 할 일(순서대로), total = 안 끝낸 할 일 수
// widget(id) = 넓은 화면 위젯 칸(WidgetGrid): { slot, lifted, grip } — 없으면 지금 그대로. editing이면 타임라인 카드를 눌러도 달력으로 가지 않는다
const card = (base, w) => `card ${base}${w.lifted ? ' lifted' : ''}`;
// fixed = { 할 일 id: { from, to } } 오늘 '이 시간에 넣기'로 정한 것(taskLocal.js) — 자리를 다시 잡지 않고 '예정'으로 보인다
// plans = { 할 일 id: { date, from?, to?, said? } } 하기로 한 날·때(taskLocal plan, 메모 '월요일 오전에 …', 11-15): 그날 전이면 오늘 자리를 안 잡고
//   '내일 오전에 하기로 했어요', 그날이면 그때(from~to)에서 먼저 자리를 찾는다. todayKey = 'YYYY-MM-DD'
// onTask(task, slot) = 할 일 바로 다루기 창(slot = 추천 자리, 없으면 null)
// failed = 일정 · 할 일 처음 받기를 못 함 → 할 일 칸에 한 줄 + [다시 시도](onRetry, 메모 칸과 같게)
export default function TodayView({ today, events, tasks, total, now, fixed = {}, plans = {}, todayKey = '', onDone, onEvent, onTask, onAll, onWeek, loose = [], tidyCount = loose.length, onTidy, loading = false, failed = false, onRetry, widget = () => ({}), editing = false, layoutKey = '', slotsRef }) {
  const [sel, setSel] = useState(null);
  const w = { day: widget('day'), ring: widget('ring'), tasks: widget('tasks') };
  // 낮은 칸에서 타임라인이 카드 안에서 굴면(디자인 ②) 처음엔 지금 시각이 보이게 굴려 둔다
  const dayRef = useRef(null);
  useLayoutEffect(() => {
    const box = dayRef.current;
    const line = box?.querySelector('.now-line');
    if (!box || !line || box.scrollHeight <= box.clientHeight + 1) return;
    box.scrollTop = Math.max(0, line.offsetTop - box.clientHeight / 3);
  }, [layoutKey, w.day.slot]);
  const theme = useThemeName();
  const particles = PARTICLE_THEMES.has(theme); // 입자 테마는 고리 그림과 그 설명 한 줄만 다르다(자리·기능은 모든 테마가 같다, 사람 11-15 16:52)
  const nowMin = minuteOfDay(now);
  const busy = dayEvents(events, today);
  // 종일 일정은 시간 칸이 없어 타임라인 위에 칩으로(11-21 — 오늘 화면에서 빠져 있었다). 0시~다음 날 0시 시각 일정도(dayEvents가 빼는 것과 같게)
  const t0 = new Date(today).getTime();
  const allDay = events.filter((e) => (e.all_day || isAllDay(e)) && Date.parse(e.start) <= t0 && Date.parse(e.end) > t0);
  // 처음 불러오는 동안 일정이 아직 없으면 하루가 다 빈 것처럼 보이지 않게(못 받았으면 지금처럼)
  const waiting = loading && !failed && busy.length + allDay.length === 0;
  // 고리 가운데: 지금 하는 일정, 없으면 다음 일정을 크게(이름 · 시각 · 장소), 빈 시간은 그 밑 작은 줄(11-21 '지금 무엇을 · 다음은 무엇').
  // 11-28 첫사용자 시험: 가장 큰 글자가 '남은 빈 시간 13시간'이라 "오늘 뭐 있지?"에 30초 안에 답을 못 했다 — 남은 일정이 없을 때만 빈 시간을 크게
  const span = (m) => parts(m).map(([n, u]) => `${n}${u}`).join('\u00a0') || '0분'; // '12시간 51분'이 숫자 사이에서 꺾이지 않게(11-29)
  const going = busy.find((b) => b.from <= nowMin && b.to > nowMin);
  const coming = busy.find((b) => b.from > nowMin);
  const head = going || coming;
  // 타임라인의 일정 · 추천 칸을 누르면 그것이 바로 열린다(카드 빈 곳은 지금처럼 달력으로). 배치를 바꾸는 중에는 안 열린다
  const open = (fn) =>
    editing
      ? {}
      : {
          role: 'button',
          tabIndex: 0,
          onClick: (e) => (e.stopPropagation(), fn()),
          onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), e.stopPropagation(), fn()), // Space는 화면을 굴리지 않게
        };
  const later = (t) => plans[t.id] && plans[t.id].date > todayKey; // 다른 날 하기로 한 것
  const windowOf = (t) => (plans[t.id]?.date === todayKey && plans[t.id].from != null ? [plans[t.id].from, plans[t.id].to] : undefined);
  // 오늘 마감(아직 안 지남)이면 그 분까지만 넣을 수 있다, 아니면 1440
  const dueBy = (t) => {
    const due = t.due && dueAt(t.due);
    return due && due > now && daysUntil(due, now) === 0 ? minuteOfDay(due) : 1440;
  };
  // 정한 것·다른 날 하기로 한 것은 자리를 잡지 않고(정한 시간은 다른 할 일이 피한다), 오늘 하기로 한 때가 있으면 그때에서 먼저.
  // 마감 뒤에 끝나는 자리는 잡지 않는다(dueMin — 버린 자리를 다음 할 일이 쓸 수 있게 daySlots가 거른다)
  const slots = daySlots(tasks.map((t) => (fixed[t.id] || later(t) ? { ...t, minutes: 0 } : { ...t, window: windowOf(t), dueMin: dueBy(t) })), [...busy, ...Object.values(fixed)], nowMin);
  // 팝업에서 '이 시간에 하기'로 정한 할 일은 그 자리에 그린다(달력 일정으로 넣은 것은 일정으로 이미 보인다, 11-29 50명 점검 E11: 고리 · 시간표에 없었다)
  const mine = (t) => !t.done && fixed[t.id] && !fixed[t.id].eventId;
  const placed = tasks.map((task, i) => ({ task, slot: mine(task) ? [fixed[task.id].from, fixed[task.id].to] : slots[i], key: `t${task.id}` })).filter((p) => p.slot);
  // 브리핑 '먼저 할 것'도 같은 추천 시간을 쓴다(11-29 50명 점검: 브리핑에서 연 할 일엔 '추천 … 어때요?'가 없었다)
  if (slotsRef) slotsRef.current = Object.fromEntries(placed.filter((p) => !fixed[p.task.id] && !later(p.task)).map((p) => [p.task.id, p.slot]));

  // 고를 수 있는 것 모두: 일정 + 넣어 본 자리
  const items = [
    ...busy.map(({ ev, from, to }) => ({ key: `e${ev.id}`, from, to, kind: kindOf(ev), title: ev.title, sub: ev.place, edit: () => onEvent(ev) })),
    ...placed.map(({ task, slot, key }) => ({ key, from: slot[0], to: slot[1], kind: 'slot', title: task.title, sub: `${fixed[task.id] ? '정한' : '추천'} 시간 · 마감 ${deadlineShort(task.due, now)}`, edit: () => onTask(task, slot) })),
  ];
  const picked = items.find((x) => x.key === sel);
  const firstAsk = tasks.findIndex((t, i) => slots[i] && !fixed[t.id] && !later(t));
  const pick = (key) => setSel((s) => (s === key ? null : key));

  // 타임라인 눈금: 모든 테마가 1시간마다, 9시(또는 더 이른 일정 · 지금)부터 20시(또는 더 늦은 일정 · 지금)까지
  const SHORT = 30; // 가장 낮은 칸(분): 짧은 일정도 이 높이로 그리고, 칸 나누기 · 끝 눈금도 이 길이로 센다(주간 달력처럼, 11-20)
  const first = Math.min(9, ...items.map((x) => Math.floor(x.from / 60)), Math.floor(nowMin / 60));
  const last = Math.max(20, ...items.map((x) => Math.ceil(Math.min(1440, Math.max(x.to, x.from + SHORT)) / 60)), Math.ceil((nowMin + 1) / 60));
  const top = (min) => `calc(var(--hour) * ${(min - first * 60) / 60})`;
  const box = (from, to) => ({ top: `calc(${top(from)} + 1px)`, height: `calc(var(--hour) * ${Math.max(to - from, SHORT) / 60} - 2px)` });

  return (
    <>
      {/* 카드 빈 곳을 누르면 달력으로 간다. 키보드로는 머리의 '달력' 단추(누름이 카드로 올라온다, 배치를 바꾸는 중엔 꺼 둔다) */}
      <section ref={dayRef} className={card('day', w.day)} data-slot={w.day.slot} data-widget={w.day.slot && 'day'} aria-label="오늘 일정" onClick={editing ? undefined : onWeek}>
        {w.day.grip}
        <div className="tasks-head">
          <h2 className="card-title">오늘 일정</h2>
          {!waiting && <span className="tag num" title={`오늘 일정 ${busy.length + allDay.length}개`}>{busy.length + allDay.length}<span className="sr-only">개</span></span>}
          <span className="grow" />
          <button type="button" className="btn-text" disabled={editing}>
            달력
          </button>
        </div>
        {allDay.length > 0 && (
          <div className="today-allday">
            {allDay.map((ev) => (
              <span key={ev.id} className="chip allday" style={{ '--c': tint(ev.title) }} {...open(() => onEvent(ev))}>
                <span className="sr-only">종일, </span>
                {ev.title}
              </span>
            ))}
          </div>
        )}
        {/* 하루 전체가 --day-h 높이에 들어가게 한 시간 높이를 나눈다 */}
        <div className="cal-grid one" style={{ '--hour': `calc(var(--day-h) / ${last - first})`, height: 'var(--day-h)' }}>
          {Array.from({ length: last - first - 1 }, (_, i) => (
            <div key={i} className="hline" style={{ top: `calc(var(--hour) * ${i + 1})` }} aria-hidden="true" />
          ))}
          <div className="hours" aria-hidden="true">
            {/* 지금 시각 글자(05:25)와 겹치는 시 글자는 뺀다(11-28 친절 점검: '5'가 반쯤 가려 보였다, 구글 캘린더와 같게) */}
            {Array.from({ length: last - first }, (_, i) =>
              Math.abs(nowMin - (first + i) * 60) < 30 ? null : (
                <span key={i} className="num" style={{ top: i === 0 ? '2px' : `calc(var(--hour) * ${i} - 8px)` }}>
                  {first + i}
                </span>
              ),
            )}
          </div>
          <div className="col">
            {layoutDay(busy.map((b) => b.ev), SHORT * 60000).map(({ ev, col, cols }) => {
              const { from, to } = busy.find((b) => b.ev === ev);
              const key = `e${ev.id}`;
              return (
                <div
                  key={key}
                  className={`ev ${kindOf(ev)} cat-${categoryOf(ev)}${to - from <= 60 ? ' short' : ''}${ev.important ? ' important' : ''}${sel === key ? ' sel' : ''}`}
                  style={{ ...box(from, to), left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, '--c': tint(ev.title) }}
                  {...open(() => onEvent(ev))}
                >
                  {/* 제목을 span으로: 두 줄이면 표시(■)만 첫 줄에 남고 제목이 아래로 밀려 잘렸다(11-29 점검) */}
                  <span className="ev-tt">{ev.title}</span>
                  <span className="place">{[ev.place, `${hm(from)} – ${to >= 1440 && Date.parse(ev.end) > t0 + 86400000 ? `다음 날 ${hm(minuteOfDay(ev.end))}` : hm(to)}`].filter(Boolean).join(' · ')}</span>
                  {ev.important ? <span className="sr-only">, 중요</span> : null}
                </div>
              );
            })}
            {placed.map(({ task, slot, key }) => (
              <div key={key} className={`ev slot${slot[1] - slot[0] <= 30 ? ' short' : ''}${sel === key ? ' sel' : ''}`} style={{ ...box(slot[0], slot[1]), left: '2px', width: 'calc(100% - 4px)', '--c': tint(task.title) }} {...open(() => onTask(task, slot))}>
                <span className="sr-only">
                  {hm(slot[0])}–{hm(slot[1])},{' '}
                </span>
                {task.title}
                <span className="place">마감 {deadlineShort(task.due, now)}</span>{/* 앞의 '추천' 표와 같은 말을 두 번 쓰지 않는다 */}
              </div>
            ))}
            {/* 오늘 마감 = 그 시각의 빛나는 줄(11-29 사람 "마감 … 빛나는 줄로 달력 타임라인에", 주간 달력과 같은 .dl). 눈금 끝(20시 등)보다 늦으면 끝에 두고 시각을 쓴다 */}
            {tasks
              .filter((t) => t.due && daysUntil(dueAt(t.due), now) === 0)
              .map((t, k) => {
                const at = dueAt(t.due);
                const dd = dDay(at.getTime(), now);
                return (
                  <div key={`d${t.id}`} className={`dl ${dd ? dd.level : 'over'}`} style={{ height: top(Math.min(minuteOfDay(at), last * 60)), '--k': k }}>
                    <span className="dl-tag" {...open(() => onTask(t))}>
                      <span className="sr-only">마감 </span>
                      <span className="dl-t">{t.title}</span>
                      <b className="num">{hm(minuteOfDay(at))}</b>
                    </span>
                  </div>
                );
              })}
            <div className="now-line" role="img" style={{ top: top(nowMin) }} aria-label={`지금 ${hm(nowMin)}`}>
              <span className="now-at num">{hm(nowMin).padStart(5, '0')}</span>
            </div>
          </div>
        </div>
      </section>

      <section className={card('ring-card', w.ring)} data-slot={w.ring.slot} data-widget={w.ring.slot && 'ring'} aria-label="하루 고리">
        {w.ring.grip}
        {/* 개수는 정리 창과 같은 목록(정리 안 된 메모 전부)으로 센다 — 바깥 점은 오늘 적은 것만(11-28 첫사용자 시험 2: '1개 정리'를 눌렀더니 창은 2개) */}
        {tidyCount > 0 && onTidy && (
          <button type="button" className="btn-text loose-btn" onClick={onTidy}>
            <i className="key-loose" />
            메모 {tidyCount}개 정리
          </button>
        )}
        <DayRing arcs={items} nowMin={nowMin} sel={sel} onPick={pick} loose={loose}>
          {picked ? (
            <>
              <strong className="mid-title">{picked.title}</strong>
              <span className="mid-sub num">
                {hm(picked.from)}–{hm(picked.to)}
              </span>
              {picked.sub && <span className="mid-sub">{picked.sub}</span>}
            </>
          ) : head ? (
            <>
              <span className="mid-sub">{going ? (<><span className="mid-now">지금 · </span>{span(going.to - nowMin)} 남음</>) : `${span(coming.from - nowMin)} 뒤`}</span>{/* 11-28 테마 점검: '다음 일정 · 5시간 52분 / 뒤'로 쪼개져 고리 위(원 윗부분은 좁다)에 겹쳤다 */}
              <strong className="mid-title next">{head.ev.title}</strong>
              <span className="mid-sub num">
                {hm(head.from)}–{hm(head.to)}
                {/* 장소는 따로 — 입자 고리는 작아지면 장소를 다음 줄로(fix1129.css 11-30) */}
                {head.ev.place && <span className="sr-only"> · </span>}
                {head.ev.place && <span className="mid-place">{head.ev.place}</span>}
              </span>
              <span className="mid-sub mid-free num">오늘 남은 빈 시간 {span(freeMinutes(busy, nowMin))}</span>
            </>
          ) : (
            <>
              {/* 못 받았으면 빈 날처럼 그리지 않는다(11-29 50명 점검: 실패인데 '남은 일정이 없어요') */}
              <span className="mid-sub">{waiting ? '불러오는 중' : failed ? '일정을 불러오지 못했어요' : '오늘 남은 빈 시간'}</span>
              {!waiting && !failed && <strong className="mid-big num">{bigSpan(freeMinutes(busy, nowMin))}</strong>}
              {!waiting && !failed && <span className="mid-sub">남은 일정이 없어요</span>}
            </>
          )}
        </DayRing>
        {picked ? (
          <div className="ring-key">
            <button type="button" className="btn-text" onClick={picked.edit}>
              자세히
            </button>
            <button type="button" className="btn-text quiet" onClick={() => setSel(null)}>
              닫기
            </button>
          </div>
        ) : particles ? (
          // 짧게(11-29 50명 점검 E41: 두 줄로 고리를 밀었다), 긴 풀이는 title
          <p className="ring-cap" title={`한 바퀴 = 오늘 0~24시 · 색 = 수업과 일정 · 옅은 구간 = 할 일 추천 시간 · ${theme === '입자 낮' ? '검은' : '흰'} 입자 = 지금 · 바깥 점 = 아직 정리 안 된 메모`}>
            0~24시 한 바퀴 · 색 = 일정 · 옅은 칸 = 추천 · {theme === '입자 낮' ? '검은' : '흰'} 입자 = 지금 · 바깥 점 = 메모
          </p>
        ) : (
          // 오늘 고리에 실제로 있는 것만(11-28 첫사용자: 없는 '수업'은 보이고 큰 회색 '잠'은 설명이 없었다)
          <p className="ring-key">
            {items.some((a) => a.kind === 'timetable') && (
              <span>
                <i className="key-face timetable" />
                수업
              </span>
            )}
            {items.some((a) => a.kind !== 'timetable' && a.kind !== 'slot') && (
              <span>
                <i className="key-face ics" />내 일정
              </span>
            )}
            {items.some((a) => a.kind === 'slot') && (
              <span>
                <i className="key-face slot" />할 일 추천 시간
              </span>
            )}
            <span>
              <i className="key-face free" />빈 시간
            </span>
            <span>
              <i className="key-face sleep" />잠
            </span>
            <span>
              <i className="key-face past" />지난 시간
            </span>
            <span>
              <i className="key-now" />지금
            </span>
            {loose.length > 0 && (
              <span>
                <i className="key-loose" />정리 안 된 메모
              </span>
            )}
          </p>
        )}
      </section>

      <section className={card('tasks', w.tasks)} data-slot={w.tasks.slot} data-widget={w.tasks.slot && 'tasks'} aria-label="할 일">
        {w.tasks.grip}
        <div className="tasks-head">
          <h2 className="card-title">할 일</h2>
          {/* 넓은 화면은 칸이 작아 끝까지 안 보일 때가 많다 → 늘 '전체 N개'(11-29 50명 점검) */}
          {total > 0 && (
            <button type="button" className="btn-text" onClick={onAll}>
              전체 {total}개
            </button>
          )}
        </div>
        {tasks.length === 0 && (
          <p className="empty">
            {failed ? '일정과 할 일을 불러오지 못했어요. 잠시 후 다시 시도해 주세요' : loading ? '불러오는 중' : total > 0 ? '오늘 할 일은 모두 미뤘어요. 전체 목록에서 볼 수 있어요.' : '남은 할 일이 없어요. 아래 메모 칸에 ‘금요일까지 과제’처럼 적어 보세요.'}
            {failed && onRetry && (
              <button type="button" className="btn-text" onClick={onRetry}>
                다시 시도
              </button>
            )}
          </p>
        )}
        {tasks.map((task, i) => {
          const key = `t${task.id}`;
          const ask = i === firstAsk; // '어때요?'는 첫 추천 줄에만 — 줄마다 물으면 잔소리로 읽힌다(11-28 친절 점검 7)
          return (
            // 11-28 첫사용자 시험 2: 줄을 누르면 할 일 창과 함께 고리 가운데까지 그 할 일로 바뀐 채 남아 '다음 일정'이 사라졌다 → 줄은 창만 연다(고리 고르기는 고리 · 타임라인에서)
            <div key={key} className={picked?.key === key ? 'pick on' : 'pick'}>
              <TaskRow task={task} now={now} onDone={onDone} onEdit={(t) => onTask(t, slots[i])} />
              {fixed[task.id] ? (
                <p className="slot-note fixed num">예정 {hm(fixed[task.id].from)}–{hm(fixed[task.id].to)}</p>
              ) : later(task) ? (
                <p className="slot-note plan num">{planLabel(plans[task.id], now)}에 하기로 했어요</p>
              ) : slots[i] ? (
                // 추천(점선 · '추천' 꼬리표, 디자인 ⑦) — 누르면 '이 시간에 넣기'
                <button type="button" className="slot-note suggest num" onClick={() => onTask(task, slots[i])}>
                  <span className="tag suggest">추천</span> {hm(slots[i][0])}–{hm(slots[i][1])}{ask ? ' 어때요?' : ''}
                </button>
              ) : (
                <p className="slot-note num">{noSlot(task, dueBy(task) < 1440)}</p>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}
