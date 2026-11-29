// 메모(왼쪽 아래, 나와의 채팅처럼 쌓인다). 팝업으로 일정에 넣은 메모(event_id)·밤 정리로 할 일이 된 메모(task_id) 아래에는 한 줄을 붙인다.
import { useEffect, useRef, useState } from 'react';
import { memoFileUrl } from '../api.js';
import { dayLabel, hhmm } from '../time.js';
import Sheet from './Sheet.jsx';
import { TwoStep } from './TwoStep.jsx';

// 붙은 파일(11-29): 사진은 작은 그림, 나머지는 이름 · 크기. 누르면 새 탭에서 연다. 글이 '📎 이름'뿐이면 말풍선 대신 이것만
const sizeLabel = (n) => (n == null ? '' : n < 1024 * 1024 ? ` · ${Math.max(1, Math.round(n / 1024))} KB` : ` · ${(n / 1024 / 1024).toFixed(1)} MB`);
function Attachment({ memo }) {
  const { file } = memo;
  const url = typeof memo.id === 'number' || file.url ? memoFileUrl(memo) : null; // 올리는 중(임시 메모)은 아직 주소가 없다
  const body = file.type?.startsWith('image/') && url ? <img src={url} alt={file.name} loading="lazy" /> : <span className="memo-file-name">📎 {file.name}<span className="num">{sizeLabel(file.size)}</span></span>;
  return url ? (
    <a className="memo-file" href={url} target="_blank" rel="noopener noreferrer" aria-label={`${file.name} 열기`}>
      {body}
    </a>
  ) : (
    <span className="memo-file" aria-busy="true">
      {body}
      <span className="memo-file-up">올리는 중</span>
    </span>
  );
}
const fileOnly = (memo) => memo.file && memo.text === `📎 ${memo.file.name}`;

const FINE = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches; // 마우스 컴퓨터만 창을 열자마자 글 칸에 초점(폰은 글자판이 화면을 덮는다)

// widget = 넓은 화면 '오늘' 쪽 위젯 칸(WidgetGrid의 widget('memo')): { slot, lifted, grip }
// onTidy = '지금 정리' 창 열기(11-13 사람 피드백 10 · 15). 없으면 단추도 없다
// onClear = 메모 모두 지우기(11-15 사람). 두 번 눌러야 지운다(되돌릴 수 없어서 — 브라우저 확인 창 대신 같이 탭 '끊기'와 같은 TwoStep). 메모가 없을 때 · 보내는 중 · 팝업이 떠 있을 때는 단추도 없다(그 메모가 지워져 팝업 저장이 실패하지 않게).
//   목록을 아직 못 받았을 때도 없다(안 보이는 메모까지 지우지 않게)
// loading = 처음 받는 중(빈 목록 글 대신 '불러오는 중…'), failed = 처음 받기를 못 함 → 한 줄 + [다시 시도](onRetry) — 할 일 쪽과 같게(11-21)
// onEdit(memo, text) · onDelete(memo) = 메모 하나 고치기 · 지우기(Promise). onOpenEvent(id) · onOpenTask(id) = '달력에 넣었어요' · '할 일에 넣었어요'를 누르면 그것을 연다.
//   11-28 달력 비교 시험: 말풍선을 눌러도 꾹 눌러도 아무 일이 없고, 지우는 길은 '모두 삭제'뿐이었다(카톡 나와의 채팅은 꾹 눌러 삭제 · 복사)
// jump = 찾기에서 누른 메모 id: 그 말풍선을 목록 가운데로 굴리고 잠깐 칠한다(11-28 친절 점검 4). onCopied = 복사한 뒤 알림
// 메모 속 주소는 눌러서 연다(3차 점검 T27: 링크를 눌러도 고치기 창만 떴다). 말풍선 누르기(고치기)로는 번지지 않게
const linked = (text) =>
  String(text)
    .split(/(https?:\/\/[^\s]+)/g)
    .map((p, i) =>
      i % 2 ? (
        <a key={i} href={p} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {p}
        </a>
      ) : (
        p
      ),
    );

export default function MemoCard({ memos, now, activeId, jump, waiting, loading = false, failed = false, onRetry, widget = {}, onTidy, onClear, onEdit, onDelete, onCopied, onOpenEvent, onOpenTask }) {
  const logRef = useRef(null);
  const [open, setOpen] = useState(null); // 누른 메모
  // 글을 끌어 고르는 중(복사하려고)이면 창을 열지 않는다
  const tap = (memo) => onEdit && !String(window.getSelection?.() || '') && setOpen(memo);

  // 새 메모가 붙을 때만 맨 아래로(옛 메모를 지워도 목록이 맨 아래로 튀었다, 3차 점검 T26)
  const lastId = memos.at(-1)?.id;
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [lastId, waiting, activeId]);
  useEffect(() => {
    const log = logRef.current;
    const hit = jump && log?.querySelector(`[data-memo="${jump}"]`);
    if (hit) log.scrollTop += hit.getBoundingClientRect().top - log.getBoundingClientRect().top - (log.clientHeight - hit.offsetHeight) / 2; // 쪽 전체는 굴리지 않게 목록만
  }, [jump]);

  let lastDay = null;
  return (
    <section className={`card memo-card${widget.lifted ? ' lifted' : ''}`} data-slot={widget.slot} data-widget={widget.slot && 'memo'} aria-label="메모">
      {widget.grip}
      <div className="tasks-head">
        <h2 className="card-title">메모</h2>
        <span className="grow" />
        {/* 11-28 첫사용자: '지금 정리'는 무엇을 어디로 정리하는지 몰랐다 → 오늘 화면과 같은 이름 '메모 정리'(창이 일정 · 할 일을 찾는다고 말한다). 되돌릴 수 없는 '모두 삭제'는 뒤에, 흐리게 */}
        {onTidy && memos.length > 0 && !failed && (
          <button type="button" className="btn-text" onClick={onTidy}>
            메모 정리
          </button>
        )}
        {onClear && memos.length > 0 && !waiting && !activeId && !loading && !failed && <TwoStep label="모두 삭제" sure="한 번 더 누르면 모두 삭제" className="btn-text quiet nowrap" onGo={onClear} />}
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
            {failed ? '메모를 불러오지 못했어요. 잠시 후 다시 시도해 주세요' : loading ? '불러오는 중' : (
              <>
                아래 칸에 적으면 여기에 쌓여요
                <span className="memo-ex">‘내일 3시 팀플’ → 일정 · ‘금요일까지 과제’ → 할 일</span>
              </>
            )}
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
                {!fileOnly(memo) && (
                <span
                  className={memo.id === activeId || memo.id === jump ? 'bubble on' : 'bubble'}
                  data-memo={memo.id}
                  {...(onEdit && typeof memo.id === 'number'
                    ? { role: 'button', tabIndex: 0, 'aria-label': `메모 ‘${memo.text}’ 고치기 · 지우기`, onClick: () => tap(memo), onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(memo)) }
                    : {})}
                >
                  {linked(memo.text)}
                </span>
                )}
                {fileOnly(memo) && memo.file && <Attachment memo={memo} />}
              </div>
              {memo.file && !fileOnly(memo) && <Attachment memo={memo} />}
              {memo.event_id &&
                (onOpenEvent ? (
                  <button type="button" className="memo-saved link" onClick={() => onOpenEvent(memo.event_id)}>
                    달력에 넣었어요 ›
                  </button>
                ) : (
                  <p className="memo-saved">달력에 넣었어요</p>
                ))}
              {!memo.event_id &&
                memo.task_id &&
                (onOpenTask ? (
                  <button type="button" className="memo-saved link" onClick={() => onOpenTask(memo.task_id)}>
                    할 일에 넣었어요 ›
                  </button>
                ) : (
                  <p className="memo-saved">할 일에 넣었어요</p>
                ))}
            </div>
          );
        })}
        {waiting && <p className="memo-wait">살펴보는 중</p>}
      </div>
      {open && <MemoSheet memo={memos.find((m) => m.id === open.id) || open} onEdit={onEdit} onDelete={onDelete} onCopied={onCopied} onClose={() => setOpen(null)} />}
    </section>
  );
}

// 메모 하나: 글 고치기 · 복사 · 삭제. 삭제는 한 번에 — 지운 뒤 알림의 되돌리기로 무른다(일정 · 할 일 지우기와 같은 규칙, 11-28 친절 점검 3).
// 넣은 일정 · 할 일은 그대로 남는다(서버 3_memo_popup PATCH · DELETE)
function MemoSheet({ memo, onEdit, onDelete, onCopied, onClose }) {
  const [text, setText] = useState(memo.text);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = (job) => {
    setBusy(true);
    setErr('');
    Promise.resolve(job())
      .then(onClose, (e) => setErr(e?.message || '바꾸지 못했어요. 잠시 후 다시 시도해 주세요'))
      .finally(() => setBusy(false));
  };
  const save = () => (text.trim() && text.trim() !== memo.text ? go(() => onEdit(memo, text.trim())) : onClose());
  return (
    <Sheet title="메모" onClose={onClose} onEnter={save} front>
      <textarea className="memo-edit" value={text} rows={Math.min(10, Math.max(3, Math.ceil(text.length / 22)))} maxLength={1000} aria-label="메모 글" onChange={(e) => setText(e.target.value)} data-autofocus={FINE || undefined} />
      {memo.file && (
        <p className="hint">
          붙은 파일: <a href={memoFileUrl(memo)} target="_blank" rel="noopener noreferrer">{memo.file.name}</a> · 메모를 지우면 파일도 지워져요.
        </p>
      )}
      {(memo.event_id || memo.task_id) && <p className="hint">고치거나 지워도 이 메모로 넣은 {memo.event_id ? '일정' : '할 일'}은 그대로 남아요.</p>}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <div className="sheet-actions">
        <button type="button" className="btn" disabled={busy || !text.trim()} onClick={save}>
          저장
        </button>
        <button type="button" className="btn-line" onClick={() => navigator.clipboard?.writeText(memo.text).then(() => (onCopied?.(), onClose()), () => setErr('복사하지 못했어요. 글을 길게 눌러 복사해 주세요'))}>
          복사
        </button>
        <span className="grow" />
        <button type="button" className="btn-text danger" disabled={busy} onClick={() => go(() => onDelete(memo))}>
          삭제
        </button>
      </div>
    </Sheet>
  );
}
