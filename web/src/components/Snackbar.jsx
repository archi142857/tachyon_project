// 잠깐 떴다 사라지는 알림 막대. 되돌릴 수 있는 일은 확인 창 대신 여기서 [되돌리기]를 준다.
// 아래 창(<dialog>)이 열려 있으면 그 창 안에 그린다: 열린 창은 맨 위 층이라 밖에 그리면 가려지고 눌리지도 않는다.
// 떠 있는 동안 창이 열리고 닫히는 것(늦게 받는 창 · 사용법 · 초대 창까지)을 지켜보고 맨 위 창으로 옮긴다(다 닫히면 화면 쪽으로).
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// 단추가 있으면 8초(되돌리기를 읽고 누를 시간), 마우스를 올리거나 초점이 들어가 있는 동안은 안 사라진다(11-21)
// snack = 알림 하나(Dashboard가 setSnack에 넣은 것): 같은 글이 잇달아 와도 새 알림이면 다시 읽히고 시간도 다시 잰다
export default function Snackbar({ text, actionLabel, onAction, onDone, ms = actionLabel ? 8000 : 5000, snack }) {
  const [hold, setHold] = useState(false);
  const [host, setHost] = useState(null);
  const [said, setSaid] = useState(''); // 화면 낭독기에 읽힐 글

  useLayoutEffect(() => {
    const pick = () => setHost([...document.querySelectorAll('dialog[open]')].pop() || document.body);
    pick();
    const watch = new MutationObserver(pick);
    watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] });
    return () => watch.disconnect();
  }, []);

  // 글은 빈 알림 칸이 생긴 뒤에 넣는다: 글째 새로 생긴 live region은 화면 낭독기가 못 읽을 때가 많다. 새 알림마다 비웠다가 넣는다(같은 글도 다시 읽게)
  useEffect(() => {
    setSaid('');
    const t = setTimeout(() => setSaid(text), 100);
    return () => clearTimeout(t);
  }, [text, snack]);

  // 같은 글이어도 새 알림(새 snack · 새 onAction — 같은 이름의 일정을 잇달아 지움)이면 시간을 다시 잰다
  useEffect(() => {
    if (hold) return undefined;
    const timer = setTimeout(onDone, ms);
    return () => clearTimeout(timer);
  }, [text, onAction, onDone, ms, hold, snack]);

  if (!host) return null;
  // 멈춤은 마우스만: 터치는 손을 떼도 mouseleave가 안 와 계속 멈춰 있었다
  return createPortal(
    <div className="snackbar" onPointerEnter={(e) => e.pointerType === 'mouse' && setHold(true)} onPointerLeave={(e) => e.pointerType === 'mouse' && setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only" role="status">
        {said}
      </span>
      {actionLabel && (
        <button
          type="button"
          onClick={() => {
            onAction();
            onDone();
          }}
        >
          {actionLabel}
        </button>
      )}
    </div>,
    host,
  );
}
