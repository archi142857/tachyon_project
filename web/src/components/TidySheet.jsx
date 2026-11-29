// 지금 정리(11-13 사람 피드백 10 '할 일 바로 정리' · 15 '메모 더 똑똑하게 정리', AI 0ea4fff, 시연 9판 '지금 정리 · 정리 보기 · 이대로 정리하기').
// 밤 정리(01:30)를 기다리지 않고 지금: 창을 열면 정리 보기(아무것도 안 바뀜) → 줄마다 넣을지 고르고 → '이대로 정리하기'.
// 할 일이 될 메모는 줄마다 '적은 대로(AI가 읽은 마감, 없으면 '마감 없음' — 11-28 첫사용자 시험 2: '그대로'가 무엇인지 몰랐다) · 오늘 · 내일 · 일주일 안 · 빼기'(결정 '메모 정리', 9판). 고른 마감은 서버가 그대로 넣는다(worker 4_night keepDue).
// AI 한 번이라 몇 초~수십 초 걸린다. 10분에 5번까지(429) · AI 없음(503) · AI 실패(502)는 서버 문장 그대로, 그 밖의 서버 오류는 이 창 문장(failText).
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { minutesLabel } from '../tasks.js';
import { dateKey } from '../density.js';
import { addDays, hhmm, shortDate } from '../time.js';
import Sheet from './Sheet.jsx';

const WHEN = [
  ['ai', '그대로'],
  [0, '오늘'],
  [1, '내일'],
  [7, '일주일 안'],
  ['skip', '빼기'],
];
const dueText = (due) => (!due ? '마감 없음' : due.length <= 10 ? `마감 ${shortDate(`${due}T23:59:00+09:00`)}` : `마감 ${shortDate(due)} ${hhmm(due)}`);
// 실패 글: 끊김 · 4xx(한도 429 등) · AI 없음(503) · AI 실패(502)는 api.js가 넘긴 문장, 나머지는 무엇이 안 됐는지 + 다음 할 일
const failText = (err) => (err.offline || (err.status && err.status < 500) || err.status === 502 || err.status === 503 ? err.message : '정리하지 못했어요. 잠시 후 다시 시도해 주세요');

export default function TidySheet({ onClose, onDone }) {
  const [res, setRes] = useState(null); // { plan, summary }
  const [error, setError] = useState(null); // { text, again } — again = 정리 보기를 다시 해 볼 만함(한도 · AI 없음이 아님)
  const [tries, setTries] = useState(0); // '다시 정리 보기'를 누른 수 — 바뀌면 정리 보기를 다시 부른다
  const [busy, setBusy] = useState(false);
  const [skip, setSkip] = useState(() => new Set()); // 뺄 줄: 'm<id>' | 't<id>'
  const [when, setWhen] = useState({}); // 할 일 메모 id → 0 | 1 | 7(오늘부터 며칠 뒤까지). 없으면 AI가 읽은 마감
  const [base] = useState(() => new Date()); // '오늘 · 내일 · 일주일 안'의 기준 날(창을 연 때) — 자정을 넘겨도 보인 마감과 넣는 마감이 같게

  useEffect(() => {
    let live = true;
    api.tidyNow().then(
      (r) => live && setRes(r),
      (err) => live && setError({ text: failText(err), again: err.status !== 429 && err.status !== 503 }),
    );
    return () => {
      live = false;
    };
  }, [tries]);

  const plan = res?.plan;
  const rows = plan ? plan.memos.length + plan.tasks.length : 0;
  // 그냥 메모로 둘 줄은 접어 둔다(11-28 친절 점검 6: 바뀌는 것 없는 줄이 할 일 줄 사이에 섞여 길었다). 그것뿐이면 펼쳐서
  const isNote = (m) => !m.task && m.answered !== false;
  const notes = plan ? plan.memos.filter(isNote) : [];
  const usable = plan ? rows - plan.memos.filter((m) => m.answered === false).length : 0; // AI가 못 읽은 메모는 넣어도 그대로라(서버가 뺀다) 고르지 않는다
  const toggle = (key) =>
    setSkip((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const dueOf = (m) => (m.task && when[m.id] != null ? dateKey(addDays(base, when[m.id])) : m.due);
      const chosen = { memos: plan.memos.filter((m) => !skip.has(`m${m.id}`)).map((m) => ({ ...m, due: dueOf(m) })), tasks: plan.tasks.filter((t) => !skip.has(`t${t.id}`)) };
      const r = await api.tidyApply(chosen);
      onDone(r.summary || '정리했어요');
    } catch (err) {
      setError({ text: failText(err) });
      setBusy(false);
    }
  }

  // 넣는 동안은 닫지 않는다(늦게 온 onDone이 그사이 연 다른 창을 닫거나, 실패를 못 보지 않게 — 메모 팝업 저장과 같게)
  return (
    <Sheet title="메모 정리" onClose={busy ? () => {} : onClose} front>
      {/* 기다림 글 → 결과 요약을 늘 있는 한 칸에(결과가 오면 화면 읽기가 알린다) */}
      {(res || !error) && (
        <p className={res ? 'tidy-summary' : 'hint'} role="status">
          {res ? res.summary : '정리하지 않은 메모에서 일정 · 할 일을 찾고, 걸리는 시간을 모르는 할 일을 살펴보는 중이에요. 몇십 초 걸릴 수 있어요'}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error.text}
        </p>
      )}
      {error?.again && (
        <div className="sheet-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setError(null);
              setTries((n) => n + 1);
            }}
          >
            다시 정리 보기
          </button>
        </div>
      )}
      {res && (
        <>
          {usable > 0 && <p className="hint">할 일은 언제까지 할지 고르고, 넣고 싶지 않은 줄은 ‘빼기’를 골라요. 뺀 메모는 메모에 그대로 남아요.</p>}
          {rows > notes.length && (
            <ul className="tidy-list">
              {plan.memos.filter((m) => !isNote(m)).map((m) => (
                <li key={`m${m.id}`}>
                  {m.task ? (
                    <div className="tidy-row">
                      <span className="tidy-text">
                        {/* 메모 글이 할 일 이름과 같으면 두 번 쓰지 않는다 · 긴 메모는 두 줄만(3차 점검 T14) */}
                        {m.text.trim() !== m.title && (
                          <span className="tidy-from" title={m.text}>
                            ‘{m.text}’
                          </span>
                        )}
                        <span className="tidy-to">
                          할 일 <b>{m.title}</b>
                          {when[m.id] != null ? ` · 마감 ${shortDate(addDays(base, when[m.id]))}` : m.due ? ` · ${dueText(m.due)}` : ''} · {minutesLabel(m.minutes)}
                          {m.ready === 'after' ? ' · 수업이나 자료 뒤' : ''}
                        </span>
                        <span className="seg" role="group" aria-label={`‘${m.title}’ 언제까지`}>
                          {WHEN.map(([k, label]) => {
                            const on = skip.has(`m${m.id}`) ? k === 'skip' : k === 'ai' ? when[m.id] == null : when[m.id] === k;
                            const pick = () => {
                              setSkip((s0) => {
                                const next = new Set(s0);
                                if (k === 'skip') next.add(`m${m.id}`);
                                else next.delete(`m${m.id}`);
                                return next;
                              });
                              if (k !== 'skip') setWhen((w) => ({ ...w, [m.id]: k === 'ai' ? undefined : k }));
                            };
                            return (
                              <button key={k} type="button" aria-pressed={on} onClick={pick}>
                                {k === 'ai' ? (m.due ? '적은 대로' : '마감 없음') : label}
                              </button>
                            );
                          })}
                        </span>
                      </span>
                    </div>
                  ) : m.answered === false ? (
                    <div className="tidy-row">
                      <span className="tidy-text">
                        <span className="tidy-from">‘{m.text}’</span>
                        <span className="tidy-to">이번에는 정리하지 못했어요. 밤사이 다시 정리해 둘게요</span>
                      </span>
                    </div>
                  ) : null}
                </li>
              ))}
              {plan.tasks.map((t) => (
                <li key={`t${t.id}`}>
                  <label className="tidy-row">
                    <input type="checkbox" checked={!skip.has(`t${t.id}`)} onChange={() => toggle(`t${t.id}`)} />
                    <span className="tidy-text">
                      <span className="tidy-from">할 일 ‘{t.title}’</span>
                      <span className="tidy-to">걸리는 시간을 {minutesLabel(t.minutes)}으로 채워요</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {notes.length > 0 && (
            <details className="task-old tidy-notes" open={rows === notes.length || undefined}>
              <summary>메모로만 남길 것 {notes.length}개</summary>
              <ul className="tidy-list">
                {notes.map((m) => (
                  <li key={`m${m.id}`}>
                    <label className="tidy-row">
                      <input type="checkbox" checked={!skip.has(`m${m.id}`)} onChange={() => toggle(`m${m.id}`)} />
                      <span className="tidy-text">
                        <span className="tidy-from">‘{m.text}’</span>
                        <span className="tidy-to">그냥 메모로 둬요</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="sheet-actions">
            {usable > 0 && (
              <button type="button" className="btn" disabled={busy || skip.size === usable} onClick={apply}>
                {busy ? '정리하는 중' : '이대로 정리하기'}
              </button>
            )}
            {/* 닫기는 위 머리 하나(11-28 첫사용자 시험 2: 위 · 아래 두 개) — 넣을 것이 없을 때만 여기에도 */}
            {usable === 0 && (
              <button type="button" className="btn-text quiet" disabled={busy} onClick={onClose}>
                닫기
              </button>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}
