import { useEffect, useRef, useState } from 'react';

// 두 번 눌러야 하는 단추(끊기·나가기·지우기). 한 번 누른 상태는 8초 뒤 · 다른 곳으로 가면 풀리고,
// 더블클릭 · 두 번 톡은 한 번으로 친다(DeleteAccount와 같게). 보내는 동안은 막는다. name = 누구 것인지(화면 읽기에 '끊기: 이름')
export function TwoStep({ label, sure, onGo, name, className = 'btn-text quiet' }) { // 빨강은 한 번 누른 뒤(확인 단계)만(11-29 50명 점검 E19: 같이 쪽에 빨간 글자가 늘 떠 있었다)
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
