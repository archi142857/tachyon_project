// 할 일을 누르면 뜨는 정면 창(9판 '할 일 바로 다루기', 사람 11-13 결정 + 피드백 5 '추천/고르기 명확하게').
// 추천 자리(점선, 앱이 골라 둔 것)가 있으면 '이 시간에 넣기'로 정한다(실선). 집중 N분 · 맨 앞으로 · 내일로 미루기 · 고치기.
import { useState } from 'react';
import { fromFeed } from '../api.js';
import { hm } from '../slots.js';
import { minutesLabel } from '../tasks.js';
import { dateInput, deadlineLabel, dueAt, minuteOfDay } from '../time.js';
import { isPinned, snoozeCount, snoozedPast } from '../taskLocal.js';
import Sheet from './Sheet.jsx';

export default function TaskActSheet({ task, slot, fixed, now, focusMin, onClose, onPlace, onFocus, onPin, onUnpin, onSnooze, onUnsnooze, onEdit, onLater, onDone }) {
  const snoozed = snoozeCount(task.id);
  const pinned = isPinned(task.id);
  const later = snoozedPast(task.id, dateInput(now));
  // 추천 자리는 창을 연 때 오늘 화면이 셈한 것 — 그 시각이 지나거나 날이 바뀌면 보이지 않는다
  const [day] = useState(() => dateInput(now));
  const fresh = slot && dateInput(now) === day && slot[0] >= minuteOfDay(now);
  // 마감이 지난 일은 목록 줄처럼 '마감 내일로'도(11-29 50명 점검 T32: 창의 '내일 하기'는 마감을 그대로 둬 '마감 지남'이 남았다)
  const late = task.due && !task.done && !fromFeed(task) && dueAt(task.due) < new Date(now);
  return (
    <Sheet title={task.title} onClose={onClose} front>
      <p className="hint num">
        {deadlineLabel(task.due, now)}
        {` · ${minutesLabel(task.minutes)}`}
        {pinned ? ' · 오늘 맨 먼저' : later ? ' · 내일로 미룸' : ''}
      </p>
      {fixed && (
        <p className="act-slot fixed num">
          예정 {hm(fixed.from)}–{hm(fixed.to)}{fixed.eventId ? ' · 달력에 넣었어요' : ''}
        </p>
      )}
      {!fixed && fresh && (
        <>
          <p className="act-slot num">
            <span className="tag suggest">추천</span> 오늘 {hm(slot[0])}–{hm(slot[1])} 어때요?
          </p>
          <div className="suggest-actions">
            <button type="button" className="btn" onClick={() => onPlace(slot)}>
              이 시간에 넣기
            </button>
          </div>
        </>
      )}
      <div className="suggest-actions" style={{ marginTop: 8 }}>
        <button type="button" className="btn-line" onClick={onFocus}>
          지금 집중 {focusMin}분
        </button>
      </div>
      {snoozed >= 3 && <p className="hint">{snoozed}번 미뤘어요. {fromFeed(task) ? '안 할 일이면 ‘끝내기’로 목록에서 빼도 돼요.' : '안 해도 되는 일이면 ‘고치기’에서 삭제해도 돼요.'}</p>}
      <div className="act-row">
        <button type="button" className="btn-text" onClick={pinned ? onUnpin : onPin}>
          {pinned ? '맨 먼저 풀기' : '오늘 맨 먼저 하기'}
        </button>
        <button type="button" className="btn-text" onClick={later ? onUnsnooze : onSnooze}>
          {later ? '미룸 풀기' : '내일 하기'}
        </button>
        {late && onLater && (
          <button type="button" className="btn-text" onClick={onLater}>
            마감 내일로
          </button>
        )}
        <button type="button" className="btn-text" onClick={onEdit}>
          고치기
        </button>
        <button type="button" className="btn-text" onClick={onDone}>
          끝내기
        </button>
      </div>
    </Sheet>
  );
}
