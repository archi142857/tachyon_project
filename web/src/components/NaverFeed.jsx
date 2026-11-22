// 캘린더 연결의 '네이버 캘린더' 칸(11-13 컨셉, 사람 요청 "네이버 캘린더랑 동기화").
// 네이버는 구독 주소가 없어서 아이디 + 애플리케이션 비밀번호를 받는다(setup.js NAVER). 서버는 CalDAV로 읽기만 한다.
// 연결하면 비밀번호 칸은 바로 비운다. 연결된 뒤에는 '연결됨 · 아이디 앞 두 글자'만 보이고 비밀번호는 다시 보이지 않는다.
import { useEffect, useState } from 'react';
import { saveFeeds } from '../api.js';
import { NAVER, checkNaver, resultLine, unsavedErrors } from '../setup.js';

// onTyped(true) = 칸에 쳐 두고 아직 연결하지 않음 — Setup이 아래 '저장' · '다음'에서 말없이 버리지 않게 멈춘다
export default function NaverFeed({ saved, line: given, disabled, onFeeds, onLine, onTyped }) {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [editing, setEditing] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const [error, setError] = useState(null);
  const [invalid, setInvalid] = useState(false); // 넣은 값이 틀렸을 때만 칸에 aria-invalid(인터넷 · 서버 오류는 칸 탓이 아니다)
  const [removeError, setRemoveError] = useState(null); // 끊기 실패는 연결됨 칸 안에(입력 칸으로 바꾸면 끊긴 것처럼 보인다)
  const [sure, setSure] = useState(false); // '한 번 더 누르면 끊어요'(구글 캘린더 연결 끊기와 같게)
  // 결과 한 줄: Setup이 onLine을 주면 Setup이 든다(다시 받기 결과와 한 곳에). 안 주면 여기 — undefined = 받은 것 없음, null = 끊어서 지움
  const [line, setLine] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const shown = line !== undefined ? line : given;
  const showLine = (l) => (onLine ? onLine(l) : setLine(l));
  const savedView = saved?.set && !editing && !error; // 연결됨 칸(입력 칸이 안 보임)
  const typed = !savedView && Boolean(id.trim() || password);
  useEffect(() => {
    onTyped?.(typed);
    return () => onTyped?.(false); // 칸이 내려가면(앞 단계로) 쳐 둔 것도 없다
  }, [typed, onTyped]);

  async function connect() {
    const r = checkNaver(id, password);
    setInvalid(Boolean(r.empty || r.error));
    if (r.empty) {
      setError('네이버 아이디와 애플리케이션 비밀번호를 넣어 주세요');
      return;
    }
    if (r.error) {
      setError(r.error);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { results, feeds } = await saveFeeds({ naver: { id: r.id, password: r.password } });
      onFeeds(feeds);
      const bad = unsavedErrors(results).naver;
      if (bad) {
        setError(bad); // 서버가 그 아이디 · 비밀번호로 읽지 못함
        setInvalid(true);
        return;
      }
      setPassword('');
      setEditing(false);
      showLine(resultLine(results.find((x) => x.kind === 'naver')));
    } catch (err) {
      setError(err.message || '연결하지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!sure) {
      setSure(true);
      return;
    }
    setBusy(true);
    setRemoveError(null);
    try {
      const { feeds } = await saveFeeds({ naver: null });
      onFeeds(feeds);
      showLine(null);
      setError(null);
      setId('');
      setPassword('');
    } catch (err) {
      setRemoveError(err.message || '연결을 끊지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
      setSure(false);
    }
  }

  // 비밀번호 바꾸기: 아이디는 저장하지 않으니(앞 두 글자만) 아이디도 다시 넣는다
  function edit() {
    setSure(false);
    setRemoveError(null);
    setEditing(true);
  }

  if (savedView)
    return (
      <div className="feed">
        <div className="feed-saved">
          <span className="name">{NAVER.label}</span>
          <span className={saved.stopped ? 'tag warn' : 'tag ok'}>{saved.stopped ? '끊김' : '연결됨'}</span>
          <span className="addr">{saved.hint}</span>
        </div>
        {shown && (
          <p className={shown.ok ? 'hint' : 'error'} role="status">
            {shown.text}
          </p>
        )}
        {sure && <p className="hint">끊으면 네이버에서 온 일정은 달력에서 빠져요.</p>}
        {removeError && (
          <p className="error" role="alert">
            {removeError}
          </p>
        )}
        <div className="feed-acts">
          <button type="button" className="btn-text quiet" disabled={busy || disabled} onClick={edit}>
            비밀번호 바꾸기
          </button>
          <button type="button" className="btn-text quiet" disabled={busy || disabled} onClick={remove}>
            {sure ? '한 번 더 누르면 끊어요' : '연결 끊기'}
          </button>
        </div>
      </div>
    );

  return (
    <div className="feed">
      <div className="feed-head">
        <label className="feed-name" htmlFor="feed-naver-id">
          {NAVER.label}
        </label>
        <button type="button" className="how-toggle" aria-expanded={howOpen} aria-controls="feed-naver-how" onClick={() => setHowOpen(!howOpen)}>
          찾는 법
        </button>
      </div>
      {editing && <p className="hint">아이디와 새 애플리케이션 비밀번호를 함께 넣어 주세요.</p>}
      <input
        id="feed-naver-id"
        className="input"
        type="text"
        inputMode="email"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck="false"
        placeholder="네이버 아이디"
        aria-label="네이버 아이디"
        autoFocus={editing}
        value={id}
        onChange={(e) => setId(e.target.value)}
        aria-describedby={error ? 'feed-naver-error' : undefined}
        aria-invalid={error && invalid ? 'true' : undefined}
      />
      <input
        id="feed-naver-password"
        className="input"
        type="password"
        autoComplete="new-password"
        autoCapitalize="off"
        spellCheck="false"
        placeholder="애플리케이션 비밀번호"
        aria-label="네이버 애플리케이션 비밀번호"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-describedby={[howOpen && 'feed-naver-how', error && 'feed-naver-error'].filter(Boolean).join(' ') || undefined}
        aria-invalid={error && invalid ? 'true' : undefined}
      />
      <div className="how-panel" id="feed-naver-how" hidden={!howOpen}>
        <ol>
          {NAVER.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <a className="feed-open" href={NAVER.open} target="_blank" rel="noreferrer">
          네이버 내정보 열기 ↗
        </a>
      </div>
      {error && (
        <p className="error" id="feed-naver-error" role="alert">
          {error}
        </p>
      )}
      {!error && shown && (
        <p className={shown.ok ? 'hint' : 'error'} role="status">
          {shown.text}
        </p>
      )}
      <p className="hint">네이버 로그인 비밀번호가 아니라 ‘애플리케이션 비밀번호’를 넣어요. 일정을 읽기만 하고 네이버 캘린더에 쓰거나 지우지 않아요.</p>
      <div className="feed-acts">
        {saved?.set && (
          <button
            type="button"
            className="btn-text quiet"
            disabled={busy || disabled}
            onClick={() => {
              setEditing(false);
              setError(null);
              setPassword('');
            }}
          >
            그대로 두기
          </button>
        )}
        <button type="button" className="btn-line" disabled={busy || disabled} onClick={connect}>
          {busy ? '연결해 보는 중…' : '연결'}
        </button>
      </div>
    </div>
  );
}
