import { useEffect, useRef, useState } from 'react';

// 두 번 눌러야 하는 단추(끊기·나가기·지우기). 한 번 누른 상태는 8초 뒤 · 다른 곳으로 가면 풀리고,
// 더블클릭 · 두 번 톡은 한 번으로 친다(DeleteAccount와 같게). 보내는 동안은 막는다. name = 누구 것인지(화면 읽기에 '끊기: 이름')
export function TwoStep({ label, sure, onGo, name, className = 'btn-text danger' }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const armedAt = useRef(0);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 8000);
    return () => clearTimeout(t);
  }, [armed]);
  async function click() {
    if (!armed) {
      armedAt.current = Date.now();
      setArmed(true);
      return;
    }
    if (Date.now() - armedAt.current < 700) return;
    setArmed(false);
    setBusy(true);
    try {
      await onGo();
    } finally {
      setBusy(false);
    }
  }
  const text = armed ? sure : label;
  return (
    <button type="button" className={armed && !className.includes('danger') ? `${className} danger` : className} disabled={busy} aria-label={name ? `${text}: ${name}` : undefined} onClick={click} onBlur={() => setArmed(false)} onKeyDown={(e) => e.repeat && e.preventDefault()}>
      {text}
    </button>
  );
}
