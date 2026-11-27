// 메모(왼쪽 아래, 나와의 채팅처럼 쌓인다). 팝업으로 일정에 넣은 메모(event_id)·밤 정리로 할 일이 된 메모(task_id) 아래에는 한 줄을 붙인다.
import { useEffect, useRef } from 'react';
import { dayLabel, hhmm } from '../time.js';

// widget = 넓은 화면 '오늘' 쪽 위젯 칸(WidgetGrid의 widget('memo')): { slot, lifted, grip }
// onTidy = '지금 정리' 창 열기(11-13 사람 피드백 10 · 15). 없으면 단추도 없다
// onClear = 메모 모두 지우기(11-15 사람). 묻고 나서 부른다. 메모가 없을 때 · 보내는 중 · 팝업이 떠 있을 때는 단추도 없다(그 메모가 지워져 팝업 저장이 실패하지 않게).
//   목록을 아직 못 받았을 때도 없다(안 보이는 메모까지 지우지 않게)
// loading = 처음 받는 중(빈 목록 글 대신 '불러오는 중…'), failed = 처음 받기를 못 함 → 한 줄 + [다시 시도](onRetry) — 할 일 쪽과 같게(11-21)
export default function MemoCard({ memos, now, activeId, waiting, loading = false, failed = false, onRetry, widget = {}, onTidy, onClear }) {
  const logRef = useRef(null);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [memos.length, waiting, activeId]);

  let lastDay = null;
  return (
    <section className={`card memo-card${widget.lifted ? ' lifted' : ''}`} data-slot={widget.slot} data-widget={widget.slot && 'memo'} aria-label="메모">
      {widget.grip}
      <div className="tasks-head">
        <h2 className="card-title">메모</h2>
        <span className="grow" />
        {/* 11-28 첫사용자: '지금 정리'는 무엇을 어디로 정리하는지 몰랐다 → 하는 일 그대로. 되돌릴 수 없는 '모두 삭제'는 뒤에, 흐리게 */}
        {onTidy && (
          <button type="button" className="btn-text" onClick={onTidy}>
            일정 · 할 일 찾기
          </button>
        )}
        {onClear && memos.length > 0 && !waiting && !activeId && !loading && !failed && (
          <button type="button" className="btn-text quiet" onClick={() => window.confirm('메모를 모두 삭제할까요? 되돌릴 수 없어요. 메모로 넣은 일정과 할 일은 그대로 남아요.') && onClear()}>
            모두 삭제
          </button>
        )}
      </div>
      {/* 목록 전체를 aria-live로 두면 불러올 때 메모를 줄줄이 읽는다 → '살펴보는 중…'만 알린다 */}
      <p className="sr-only" role="status">
        {waiting ? '살펴보는 중' : ''}
      </p>
      {/* 굴러가는 칸이라 키보드로도 굴리게 초점을 받는다 */}
      <div className="memo-log" ref={logRef} tabIndex={0} role="region" aria-label="메모 목록">
        {/* 못 받았으면 그 뒤 새로 쓴 메모가 있어도 남긴다(옛 메모가 사라진 것처럼 보이지 않게) */}
        {(failed || memos.length === 0) && (
          <p className="empty">
            {failed ? '메모를 불러오지 못했어요. 잠시 후 다시 시도해 주세요' : loading ? '불러오는 중' : '아래 칸에 적으면 여기에 쌓여요'}
            {failed && onRetry && (
              <button type="button" className="btn-text" onClick={onRetry}>
                다시 시도
              </button>
            )}
          </p>
        )}
        {memos.map((memo) => {
          const day = dayLabel(memo.created_at, now);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <div key={memo.id} style={{ display: 'contents' }}>
              {showDay && <p className="memo-day">{day}</p>}
              <div className="bubble-row">
                <time className="num" dateTime={memo.created_at}>
                  {hhmm(memo.created_at)}
                </time>
                <span className={memo.id === activeId ? 'bubble on' : 'bubble'}>{memo.text}</span>
              </div>
              {memo.event_id && <p className="memo-saved">달력에 넣었어요</p>}
              {!memo.event_id && memo.task_id && <p className="memo-saved">할 일에 넣었어요</p>}
            </div>
          );
        })}
        {waiting && <p className="memo-wait">살펴보는 중</p>}
      </div>
    </section>
  );
}
