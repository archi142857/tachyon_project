// 의견 보내기: 종류(버그 / 불편 / 추가) + 한 줄. 화면 이름·시각·기기는 저절로 붙어 GitHub 이슈가 된다(서버 6_feedback).
import { useEffect, useRef, useState } from 'react';
import { isExample, sendFeedback } from '../api.js';
import Sheet from './Sheet.jsx';

const KINDS = [
  { key: 'bug', label: '버그', ask: '어디서 무엇이 안 됐나요?' },
  { key: 'pain', label: '불편', ask: '무엇이 불편했나요?' },
  { key: 'idea', label: '추가', ask: '어떤 기능이 있으면 좋겠어요?' },
];

export default function FeedbackSheet({ screen, onClose, onSent }) {
  const [kind, setKind] = useState('bug');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const example = isExample(); // 예시 모드는 의견을 서버로 보내지 않는다(api.js) — 다 쓴 뒤에 알게 되지 않게 처음부터 알리고 막는다
  const alive = useRef(true); // 보내는 중에 창을 닫으면 늦게 온 답은 스낵으로만(그 사이 연 다른 창을 닫지 않게)
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await sendFeedback({ kind, text: text.trim(), screen });
      onSent(res?.example ? '예시 모드라 보내지 않았어요' : '의견을 보냈어요. 감사해요');
      if (alive.current) onClose();
    } catch (err) {
      // 4xx(하루 한도 등) · 503(저장소 사정 안내)은 서버 문장, 연결 끊김은 연결 안내(api.js의 offline 글), 그 밖의 5xx는 무엇이 안 됐는지 말하는 이 글
      const why = (err.offline || err.status < 500 || err.status === 503) && err.message ? err.message : '의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요';
      if (alive.current) setError(why);
      else onSent(why);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="의견 보내기" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="segmented" role="group" aria-label="종류">
          {KINDS.map((k) => (
            <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
              {k.label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>한 줄로</span>
          <input className="input" value={text} maxLength={200} placeholder={KINDS.find((k) => k.key === kind).ask} onChange={(e) => setText(e.target.value)} aria-describedby="feedback-hint" data-autofocus />
        </label>
        <p className="hint" id="feedback-hint">{example ? '예시 모드에서는 의견을 보낼 수 없어요. 로그인한 뒤 보내 주세요.' : '보낸 의견은 공개될 수 있어요. 이름, 학번, 이메일은 쓰지 마세요.'}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn" disabled={example || busy || !text.trim()}>
          {busy ? '보내는 중' : '보내기'}
        </button>
      </form>
    </Sheet>
  );
}
