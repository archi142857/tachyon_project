// 네이버 캘린더 연결 창(11-23 02:28 사람 "어려워. etl이랑 비슷한 방식으로 안되나 어떻게든 더 쉽고 자동으로 되도록 해야 함").
// 첫 설정 '캘린더 연결'의 네이버 줄 → 이 창: 4단계 그림(NaverDemo) + 단추 하나('네이버에서 비밀번호 만들기')
// → 네이버에서 만든 12자리를 복사하고 돌아오면 알아서 찾아 채운다(eTL 토큰처럼, 모양이 맞을 때만) → 아이디만 넣고 '연결'.
// 연결 · 저장은 NaverFeed와 같은 길(saveFeeds naver · checkNaver · 서버가 CalDAV로 읽기만). 아이디는 저장하지 않는다(NaverFeed와 같은 뜻).
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveFeeds } from '../api.js';
import { appBrowser, openOutside } from '../native.js';
import { NAVER, checkNaver, naverPasswordFrom, resultLine, unsavedErrors } from '../setup.js';
import { useDemoStep } from './BookmarkletDemo.jsx';
import NaverDemo, { NAVER_STEPS } from './NaverDemo.jsx';

export default function NaverConnect({ onFeeds, onLine, onDone }) {
  const demo = useDemoStep(NAVER_STEPS);
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [found, setFound] = useState(false); // 복사해 둔 12자리를 찾아 채웠나
  const [opened, setOpened] = useState(false); // 네이버를 열었나(돌아오면 복사한 것을 찾아본다)
  const [missed, setMissed] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const idField = useRef(null);
  const app = Boolean(appBrowser()); // 앱 화면은 복사한 글을 못 읽는다 → 칸을 길게 눌러 붙여 넣는다

  const check = useCallback(async () => {
    let text = null;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return null; // 허락하지 않음 · 못 읽는 브라우저 → 칸에 직접
    }
    const p = naverPasswordFrom(text);
    if (p) {
      setPassword(p);
      setFound(true);
      setMissed(false);
      setError(null);
      setTimeout(() => idField.current?.focus()); // 남은 것은 아이디 하나
    }
    return p;
  }, []);

  // 네이버를 연 뒤 이 화면으로 돌아오면(탭 바꾸기 · 창 닫기) 복사한 비밀번호를 찾아본다. 찾은 뒤에는 더 읽지 않는다
  useEffect(() => {
    if (!opened || found) return undefined;
    const back = () => document.visibilityState === 'visible' && check();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [opened, found, check]);

  async function connect(e) {
    e.preventDefault();
    const r = checkNaver(id, password);
    if (r.empty) return setError('네이버 아이디와 애플리케이션 비밀번호를 넣어 주세요');
    if (r.error) return setError(r.error);
    setError(null);
    setBusy(true);
    try {
      const { results, feeds } = await saveFeeds({ naver: { id: r.id, password: r.password } });
      onFeeds(feeds);
      const bad = unsavedErrors(results).naver;
      if (bad) return setError(bad); // 그 아이디 · 비밀번호로 네이버가 읽게 해 주지 않음
      setPassword('');
      onLine?.(resultLine(results.find((x) => x.kind === 'naver')));
      onDone?.();
    } catch (err) {
      setError(err.message || '연결하지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid naver-connect" onSubmit={connect}>
      <NaverDemo demo={demo} />
      <p className="sr-only">
        네이버 내정보의 ‘보안설정’에서 2단계 인증 ‘관리’를 누르고, ‘애플리케이션 비밀번호 관리’에서 종류는 ‘직접 입력’, 이름은 Tachyon으로 정해 ‘생성하기’를 눌러요. 나온 12자리 비밀번호를 복사해
        이 화면으로 돌아오면 Tachyon이 찾아요. 네이버 아이디를 넣고 ‘연결’을 누르면 돼요. 네이버 로그인 비밀번호가 아니에요.
      </p>
      <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
        <button
          type="button"
          className="btn"
          onClick={() => {
            openOutside(NAVER.open);
            setOpened(true);
          }}
        >
          {opened ? '네이버 다시 열기 ↗' : '네이버에서 비밀번호 만들기 ↗'}
        </button>
      </div>
      <p className="hint">2단계 인증이 꺼져 있으면 네이버에서 먼저 켜야 해요. 폰의 네이버 앱으로 한 번 승인하면 돼요.</p>
      {found && (
        <p className="hint" role="status" style={{ color: 'var(--accent-text)' }}>
          복사한 비밀번호를 찾았어요(…{password.slice(-4)}). 네이버 아이디만 넣어 주세요.
        </p>
      )}
      {missed && !found && (
        <p className="hint" role="status">
          복사한 12자리를 못 찾았어요. 아래 칸에 직접 붙여 넣어 주세요.
        </p>
      )}
      <label className="field">
        <span>네이버 아이디</span>
        <input ref={idField} className="input" type="text" inputMode="email" autoComplete="off" autoCapitalize="off" spellCheck="false" placeholder="…@naver.com의 앞부분" value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <label className="field">
        <span>애플리케이션 비밀번호(12자리)</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          autoCapitalize="off"
          spellCheck="false"
          placeholder="네이버 로그인 비밀번호가 아니에요"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFound(false);
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="sheet-actions">
        {!app && !found && (
          <button type="button" className="btn-text" disabled={busy} onClick={async () => setMissed(!(await check()))}>
            복사한 것 붙여넣기
          </button>
        )}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? '연결하는 중' : '연결'}
        </button>
      </div>
      <p className="hint">일정을 읽기만 하고 네이버 캘린더에 쓰거나 삭제하지 않아요</p>
    </form>
  );
}
