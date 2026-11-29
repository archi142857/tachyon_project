// 받은함 · 오늘 브리핑(결정 '받은함 · 아침 브리핑', 9판): 먼저 할 것 · 미룰 것 · 경고 · 메모에서 찾은 할 일(밤 정리 · 지금 정리) · 하루 한 질문.
// 서버 GET /api/briefing(AI 4_night). 예시 모드거나 못 받으면 지금 할 일 순서(rank)로 같은 모양을 만든다.
// 친구 요청은 친구 표(서버)가 열리면 여기에 붙인다.
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { minutesLabel } from '../tasks.js';
import { endOf, isAllDay } from '../layout.js';
import { addDays, dayStart, deadlineLabel, hhmm, minuteOfDay } from '../time.js';
import { hm } from '../slots.js';
import Sheet from './Sheet.jsx';

const ASK = [
  [30, '30분'],
  [60, '1시간'],
  [120, '2시간'],
];

export default function InboxSheet({ tasks, events = [], slots = {}, now = new Date(), warning, onClose, onTask, onEvent, onSnooze, onChanged }) {
  const [card, setCard] = useState(undefined); // undefined = 받는 중, null = 없음(예시 · 실패)
  const [asked, setAsked] = useState(null); // 답한 질문의 할 일 id
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState(null); // 답을 저장하지 못한 글
  const [snoozed, setSnoozed] = useState(null); // 내일로 미룬 할 일(그 자리에 '내일 하기로 했어요'를 남긴다)

  useEffect(() => {
    let live = true;
    api.getBriefing().then(
      (r) => live && setCard(r?.briefing ?? null),
      () => live && setCard(null),
    );
    return () => {
      live = false;
    };
  }, []);

  if (card === undefined) {
    return (
      <Sheet title="오늘 브리핑" onClose={onClose} front>
        <p className="hint">오늘 브리핑을 불러오는 중</p>
      </Sheet>
    );
  }
  // 미룰 것은 서버 postponeOf처럼 여유가 하루 이상이거나 마감 없는 것만(지났거나 빠듯한 일을 '여유가 가장 많아요'로 고르지 않게)
  // 먼저 할 것은 지금 할 수 있는 일만(수업 · 자료 뒤 = ready 0은 빼고, 11-29 50명 점검 E64)
  const b = card ?? { top3: tasks.filter((t) => t.ready !== 0).slice(0, 3), postpone: tasks.slice(3).filter((t) => t.slack_days == null || t.slack_days >= 1).at(-1) ?? null, warning, new_tasks: [], events: [] };
  // 카드는 밤 01:30(또는 '지금 정리') 때 것 → 지금 목록에 있는 할 일만, 지금 이름 · 마감으로(그 뒤 끝내거나 지운 것은 빠진다).
  // 바로 다루기 창도 화면의 할 일을 받는다
  const inList = (t) => tasks.find((x) => x.id === t.id);
  const top3 = b.top3.map(inList).filter(Boolean);
  // 미룬 뒤에는 그 할 일을 그대로 보인다(11-29 50명 점검: 미루자마자 다른 할 일이 '미뤄도 되는 것'으로 바뀌었다)
  const postpone = snoozed ?? (b.postpone && inList(b.postpone));
  const newTasks = (b.new_tasks ?? []).flatMap((t) => {
    const cur = inList(t);
    return cur ? [{ ...cur, memo: t.memo }] : [];
  });
  // 오늘 일정(11-28 첫사용자 2: 브리핑에 오늘 알바 11:00–15:00이 없었다). 밤에 만든 카드가 아니라 지금 받아 둔 일정에서
  const d0 = dayStart(now).getTime();
  const d1 = addDays(dayStart(now), 1).getTime();
  const todays = events.filter((e) => Date.parse(e.start) < d1 && endOf(e) > d0).sort((x, y) => Date.parse(x.start) - Date.parse(y.start));
  const question = asked == null ? tasks.find((t) => t.minutes == null) : null;

  async function answer(task, minutes) {
    setSaving(true);
    setFail(null);
    try {
      await api.updateTask(task.id, { minutes });
      setAsked(task.id);
      onChanged();
    } catch (err) {
      setFail(err.offline ? err.message : '걸리는 시간을 저장하지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title="오늘 브리핑" onClose={onClose} front>
      <h3 className="group-title">오늘 일정</h3>
      {todays.length === 0 && <p className="empty">오늘은 일정이 없어요</p>}
      <div className="menu-list">
        {todays.slice(0, 6).map((e) => (
          <button key={e.id} type="button" onClick={() => onEvent?.(e)}>
            <span className="menu-name">
              {e.title}
              <span className="inbox-sub num">
                {isAllDay(e) ? '하루 종일' : `${hhmm(e.start)}~${hhmm(endOf(e))}`}
                {e.place ? ` · ${e.place}` : ''}
              </span>
            </span>
          </button>
        ))}
      </div>
      {b.warning && (
        <p className="inbox-warn" role="note">
          {b.warning}
        </p>
      )}

      <h3 className="group-title">먼저 할 것</h3>
      {top3.length === 0 && <p className="empty">할 일이 없어요</p>}
      <div className="menu-list">
        {top3.map((t) => {
          // 오늘 화면이 잡아 둔 추천 시간(아직 안 지난 것만)
          const slot = slots[t.id] && slots[t.id][1] > minuteOfDay(now) ? slots[t.id] : undefined;
          return (
          <button key={t.id} type="button" onClick={() => onTask(t, slot)}>
            <span className="menu-name">
              {t.title}
              <span className="inbox-sub num">
                {deadlineLabel(t.due)}
                {t.minutes ? ` · ${minutesLabel(t.minutes)}` : ''}
                {slot ? ` · 추천 ${hm(slot[0])}–${hm(slot[1])}` : ''}
              </span>
            </span>
          </button>
          );
        })}
      </div>

      {postpone && (
        <>
          <h3 className="group-title">미뤄도 되는 것</h3>
          <p className="inbox-line">
            ‘{postpone.title}’, 여유가 가장 많아요{' '}
            {snoozed?.id === postpone.id ? (
              '내일 하기로 했어요'
            ) : (
              <button type="button" className="btn-text" onClick={() => (onSnooze(postpone), setSnoozed(postpone))}>
                내일 하기
              </button>
            )}
          </p>
        </>
      )}

      {newTasks.length > 0 && (
        <>
          <h3 className="group-title">메모에서 찾은 할 일</h3>
          <ul className="inbox-new">
            {newTasks.map((t) => (
              <li key={t.id}>
                <b>{t.title}</b>
                {t.memo && <span className="inbox-sub">메모 ‘{t.memo}’에서</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {question && (
        <>
          <h3 className="group-title">하루 한 질문</h3>
          <p className="inbox-line">‘{question.title}’ 얼마나 걸릴까요? 답하면 빈 시간에 맞춰 넣어 봐요.</p>
          <span className="seg" role="group" aria-label="걸리는 시간">
            {ASK.map(([m, label]) => (
              <button key={m} type="button" disabled={saving} onClick={() => answer(question, m)}>
                {label}
              </button>
            ))}
          </span>
          {fail && (
            <p className="error" role="alert">
              {fail}
            </p>
          )}
        </>
      )}
      {asked != null && (
        <p className="hint" role="status">
          추천 시간을 다시 계산했어요
        </p>
      )}
    </Sheet>
  );
}
