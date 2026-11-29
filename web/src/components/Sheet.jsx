// 아래에서 올라오는 창(넓은 화면은 가운데). front = 폰에서도 정면 가운데 + 뒤 흐림(사람 피드백 3 '정면에 뙇', 디자인 ⑤). 브라우저의 <dialog>를 써서 Esc·포커스 가두기를 그대로 받는다.
import { useLayoutEffect, useRef } from 'react';
import { useLift } from '../lift.js';

// onEnter = 글 칸에서 Enter를 누르면 할 일(저장). 한글을 조합하는 중의 Enter는 뺀다(11-21)
export default function Sheet({ title, onClose, onEnter, front = false, className = '', children }) {
  const ref = useRef(null);
  // 바깥(바탕) 누르기로 닫기는 누름이 바깥에서 시작했을 때만(칸 안에서 끌어 고르다 바깥에서 뗀 것은 빼고),
  // 두 번 누름의 둘째(detail 2: 일정을 두 번 눌러 창이 막 열림)도 빼고
  const downOut = useRef(false);
  // 칸을 고쳤으면 바깥 누르기로는 닫지 않고 창을 살짝 흔든다(11-29 50명 점검 E17: 고치던 일정 창이 바깥을 스치자 사라졌다). '닫기'는 그대로, Esc는 두 번, 찾기 칸은 고친 것으로 치지 않는다
  const dirty = useRef(false);
  const warned = useRef(false); // 고친 창에서 Esc: 첫 번은 흔들기만, 한 번 더 누르면 닫는다(11-29 T24: '+ 일정'에 적던 제목이 Esc 한 번에 사라졌다)
  const nudge = () => {
    const d = ref.current;
    d.classList.remove('nudge');
    void d.offsetWidth; // 흔들기를 처음부터 다시
    d.classList.add('nudge');
  };
  const [lifted, onFocus] = useLift(); // 폰: 글자판 뜨는 칸에 초점이 가면 위로(날짜 · 시각 칸은 그대로, lift.js)

  // layout effect: 닫을 때 close()가 dialog를 문서에서 떼기 전에 돈다 — 그래야 브라우저가 초점을 연 단추로 돌려준다
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[data-autofocus]')?.focus(); // showModal은 첫 단추(닫기)에 초점을 준다 — 바로 쓸 칸이 있으면 그리로(달력 빈 칸 → 일정 넣기 제목)
    return () => dialog.open && dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`sheet${front ? ' front' : ''}${front && lifted ? ' lifted' : ''}${className ? ` ${className}` : ''}`}
      onFocus={front ? onFocus : undefined}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (dirty.current && !warned.current) return (warned.current = true), nudge();
        onClose();
      }}
      onPointerDown={(e) => (downOut.current = e.target === ref.current)}
      onInput={(e) => e.target.type !== 'search' && (dirty.current = true)}
      onClick={(e) => {
        if (!downOut.current || e.target !== ref.current || e.detail >= 2) return;
        if (!dirty.current) return onClose();
        nudge();
      }}
      onKeyDown={(e) => onEnter && e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && !e.nativeEvent.isComposing && (e.preventDefault(), onEnter())}
    >
      <div className="sheet-inner">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="btn-text quiet" onClick={onClose}>
            닫기
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
