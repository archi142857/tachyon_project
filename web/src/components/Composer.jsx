// 아래 긴 메모 칸. Enter로 보낸다(한글 조합 중 Enter는 글자 확정만 하고 보내지 않는다).
// 모든 테마: 왼쪽 로고 표시(띠 + 빨간 점) + 입력 + 오른쪽 보내기. 왼쪽의 '메모 N ▴' 단추는 11-19 사람 "왜 있는지 모르겠음 지워줘"로 뺐고
// (메모 쪽은 옆 메뉴 · 폰 탭의 '메모'로 간다), 그때 같이 뺀 로고 표시는 11-27 사람 "메모 입력하는 곳에 타키온 로고가 빠졌더라 그건 다시 넣어줘"로 되살렸다(Logo.jsx LogoMark).
// 보내기 단추 모양만 테마 몫: 입자는 흰 '남기기 →'(nine.css), 나머지는 화살표 그림.
// seed = { text } — 달력의 '+ 일정' · '+ 할 일'이 날짜를 미리 적어 두고 칸에 초점을 준다(일정은 메모 → 팝업 → 저장, 또는 달력 빈 칸 → 일정 넣기 창으로 생긴다).
// onFloat = 데스크탑 작은 메모 창 열기/닫기(MemoFloat.jsx, 크롬 · 엣지 PC만 — 없으면 단추도 없음), floating = 열려 있는지(단추 이름은 그대로, 눌림 aria-pressed로만).
// waiting = 앞 메모를 살펴보는 중(AI 답 기다림) — 그동안 보낸 글은 줄 세워 두었다가 끝나면 보낸다, 빈 칸에는 '살펴보는 중…'(작은 창과 같게).
// inert = 이 창에 메모 팝업이 떠 있는 동안(Dashboard) — Tab이 막 뒤의 이 칸으로 나가 새 메모가 팝업을 덮지 않게.
// onFile(file, text) = 클립 단추로 고른 사진 · 파일 하나와 칸에 쓰던 글(11-29, 카톡 나와의 채팅처럼). 없으면 단추도 없다
import { useEffect, useRef, useState } from 'react';
import { useParticles } from '../themeName.js';
import Icon from './Icon.jsx';
import { LogoMark } from './Logo.jsx';

export default function Composer({ onSend, onFile = null, waiting = false, seed, onFloat = null, floating = false, inert = false }) {
  const nine = useParticles();
  const [text, setText] = useState('');
  const input = useRef(null);
  const picker = useRef(null);
  // 인터넷이 끊기면 칸에 바로 보인다(11-29 50명 점검: 무엇을 보내 봐야 알았다)
  const [offline, setOffline] = useState(() => globalThis.navigator?.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => (window.removeEventListener('online', on), window.removeEventListener('offline', off));
  }, []);
  const seeded = useRef(''); // 앞서 미리 적어 둔 글
  useEffect(() => {
    if (!seed) return;
    const prev = seeded.current;
    seeded.current = seed.text;
    // 쓰던 글은 지우지 않고 뒤에 남긴다(보내기 실패 되돌리기 · '+ 일정'). 비었거나 앞서 적어 둔 글 그대로면 바꾼다
    setText((t) => (!t.trim() || t === prev ? seed.text : [seed.text.trim(), t].filter(Boolean).join(' ')));
    input.current?.focus();
  }, [seed]);

  // 살펴보는 중에 보낸 글은 버리지 않고 줄 세워 두었다가 앞 메모가 끝나면 하나씩 보낸다(11-29 50명 점검 E16: Enter가 아무 표시 없이 무시됐다)
  const [held, setHeld] = useState([]);
  useEffect(() => {
    if (waiting || !held.length) return;
    onSend(held[0]);
    setHeld((h) => h.slice(1));
  }, [waiting, held]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    const value = text.trim();
    if (!value) return;
    if (waiting) setHeld((h) => [...h, value]);
    else onSend(value);
    setText('');
  };

  return (
    <div className="composer" inert={inert}>
      <form
        aria-label="메모 쓰기"
        aria-busy={waiting}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <LogoMark className="logo-mark composer-mark" />
        <label htmlFor="memo-input" className="sr-only">
          메모
        </label>
        <input
          id="memo-input"
          ref={input}
          value={text}
          maxLength={1000}
          autoComplete="off"
          enterKeyHint="send"
          placeholder={offline ? '인터넷이 끊겼어요. 연결되면 보낼 수 있어요' : held.length ? `메모 ${held.length}개는 앞 메모를 살펴본 뒤 보내요` : waiting ? '살펴보는 중' : '예: 내일 3시 팀플'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            send();
          }}
        />
        {onFile && (
          <>
            <input
              ref={picker}
              type="file"
              accept="image/*,application/pdf,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ''; // 같은 파일을 또 골라도 다시 보낸다
                if (file) onFile(file, text.trim()), setText('');
              }}
            />
            <button type="button" className="clip-btn" aria-label="사진 · 파일 넣기" title="사진 · 파일 넣기(10 MB까지)" disabled={waiting} onClick={() => picker.current?.click()}>
              <Icon name="clip" size={20} />
            </button>
          </>
        )}
        {onFloat && (
          <button type="button" className="float-btn" aria-pressed={floating} title={floating ? '작은 메모 창 닫기' : '다른 창 위에 늘 떠 있는 작은 메모 창'} onClick={onFloat}>
            <Icon name="float" size={18} />
            <span>작은 창</span>
          </button>
        )}
        {/* 누를 때 입력에서 초점을 빼지 않는다: 자판이 그대로 남아 이어 적을 수 있고, 폰 아래 탭이 그 순간 다시 나타나 단추가 밀리는 일도 없다(11-28) */}
        <button type="submit" className="send" aria-label="메모 남기기" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()}>
          {nine ? '남기기' : <Icon name="send" />}
        </button>
      </form>
    </div>
  );
}
