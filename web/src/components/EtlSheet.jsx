// eTL 연결(선택)과 강의자료·공지 목록 (서버 worker/9_etl.js).
// 토큰은 학생이 eTL에서 직접 만든다: eTL → 계정 → 설정 → '승인된 통합' → '+ 새 액세스 토큰'.
// '이건 eTL 비밀번호가 아니에요'를 크게 보인다(비밀번호를 넣을 뻔한 일이 있었음 — 팀원 11-10). 서버도 짧은 글은 eTL에 보내지 않는다.
// 강의자료는 목록 + eTL 링크만(앱 서버에 복사하지 않음, 11-10). 링크는 eTL에 로그인해야 열린다.
// '과목 폴더로 모두 저장'(11-19): 서버가 eTL 파일을 흘려보내기만 하고(남기지 않음) 컴퓨터 폴더 · 폰 Download에 과목별로(saveFiles.js).
// 원터치(11-20 사람 "로그인만 하면 나머진 알아서"): 앱 = eTL 로그인 창 하나로 끝, PC = 북마크 한 번 끌어다 놓고 로그인 뒤 한 번 누르기(etlToken.js).
//   토큰이 들어가면 서버가 eTL 캘린더 주소도 같이 넣는다. 폰 웹 브라우저만 아래 '직접 토큰 넣기'가 기본.
import { useCallback, useEffect, useRef, useState } from 'react';
import BookmarkletDemo, { useDemoStep } from './BookmarkletDemo.jsx';
import TokenDemo, { TOKEN_STEPS } from './TokenDemo.jsx';
import * as api from '../api.js';
import { ETL_ORIGIN, bookmarklet, giftFrom, maskToken, onEtlLinked, tokenFrom } from '../etlToken.js';
import { appBrowser, appIntent, canEtlLogin, etlLogin, inApp, inDesktop, openOutside } from '../native.js';
import { canSave, saveFiles } from '../saveFiles.js';
import { hhmm, kst } from '../time.js';
import Sheet from './Sheet.jsx';

const SETTINGS_URL = `${ETL_ORIGIN}/profile/settings`;
const RELEASES_URL = '/app'; // 새 앱(tachyon.apk)을 받는 한 주소(worker/index.js → Releases 앱-시험판)
const TAG = { exam: '시험', cancel: '휴강', makeup: '보강' };
let etlTab = null; // PC 'eTL 열기'로 연 탭 — 북마크가 보낸 것은 이 탭에서 온 것만 받는다(창을 닫았다 다시 열어도 남게 모듈에 둠)

// '11월 10일 16:05'
function when(iso) {
  if (!iso) return '';
  const p = kst(iso);
  return `${p.m}월 ${p.d}일 ${hhmm(iso)}`;
}

function errorText(err) {
  // 서버의 503 안내(eTL 표 준비 중 · 저장소 사정)도 api.js가 그 글 그대로 message에 넣는다. Cloudflare 503은 api.js의 한 줄 안내
  return (err && err.message) || 'eTL에서 불러오지 못했어요. 잠시 후 다시 시도해 주세요';
}

// 복사한 글 읽기. 웹 브라우저가 허락을 물을 수 있고, 안 되면(앱 화면·사파리 등) null → 칸을 길게 눌러 붙여 넣으면 된다
async function readCopied() {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

// 원터치 칸: 앱이면 로그인 창, PC면 북마크. 폰 웹은 null(아래 직접 넣기). → { token, ics }를 onGift로
export function oneTouchKind() {
  if (inApp()) return canEtlLogin() ? 'app' : 'old-app';
  if (inDesktop()) return 'app'; // 데스크톱 앱(desktop/): 로그인 창이 eTL에서 토큰을 만들어 온다
  if (window.matchMedia?.('(pointer: fine)').matches) return 'pc';
  return /Android/.test(navigator.userAgent) ? 'android-web' : null; // 안드로이드 폰 웹(11-28): 원터치가 되는 앱으로 보낸다(없으면 앱 받기)
}

function OneTouch({ kind, busy, onGift, auto }) {
  const [note, setNote] = useState(null);
  const [error, setError] = useState(null); // 로그인 창 실패 글(빨간 '!' · 바로 읽어 줌)
  const [opening, setOpening] = useState(false); // 로그인 창이 떠 있는 동안 — 두 번 눌러 창 · eTL 토큰이 둘 생기지 않게
  const mark = useRef(null);
  const gift = useRef(onGift);
  gift.current = onGift;
  const demo = useDemoStep(); // PC 북마크 3단계 그림(11-23 사람 "3단계 다 … 시각화" · "다음 챕터 버튼 누르면 다음으로") — 그 단계의 단추를 채운 모양으로

  // PC: 북마크 주소는 React가 javascript: 를 막아서 직접 넣는다. 새 북마크(11-23)는 작은 창(EtlLink.jsx)이 연결해서 여기로 오지 않는다.
  // 아래는 옛 북마크(11-20판)용: 'eTL 열기'로 연 eTL 탭이 보낸 것만 받는다(보낸 곳 · 탭 · 모양 확인)
  useEffect(() => {
    if (kind !== 'pc') return undefined;
    mark.current?.setAttribute('href', bookmarklet(window.location.origin));
    const got = (e) => {
      const g = e.origin === ETL_ORIGIN && e.source === etlTab && giftFrom(e.data);
      if (!g) return;
      // 받았다는 답: 북마크가 이 답을 보고 eTL 창을 닫게(답이 없으면 #etl=로 옮기게, etlToken.js). 옛 북마크는 무시한다
      e.source.postMessage({ tachyonEtlAck: 1 }, e.origin);
      gift.current(g);
    };
    window.addEventListener('message', got);
    return () => window.removeEventListener('message', got);
  }, [kind]);

  async function login() {
    setError(null);
    setOpening(true);
    try {
      const r = await etlLogin();
      const g = giftFrom({ tachyonEtl: 1, token: r.token, ics: r.ics }); // PC 북마크와 같은 검사(토큰 모양 · eTL 주소)
      if (g) return gift.current(g);
      if (r.error) console.warn('eTL 토큰 만들기 실패', r.error); // 영어 예외 글은 화면에 넣지 않는다
      setError(r.error ? 'eTL에서 토큰을 만들지 못했어요. ‘직접 토큰 넣기’로 연결해 주세요' : 'eTL에서 불러온 것이 없어요. ‘직접 토큰 넣기’로 연결해 주세요');
    } catch (err) {
      if (err?.code !== 'closed') setError('eTL 창을 열지 못했어요. 다시 시도해 주세요');
    } finally {
      setOpening(false);
    }
  }

  // 첫 설정 'eTL 로그인으로 연결'로 열었으면(EtlSheet autoLogin) 창 안 단추를 또 누르지 않게 로그인 창을 바로 띄운다 — 한 번만
  useEffect(() => {
    if (kind !== 'app' || !auto?.current) return;
    auto.current = false;
    login();
  }, [kind, auto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (kind === 'android-web')
    return (
      <div className="one-touch">
        <a className="btn" href={appIntent('etl')}>
          앱에서 한 번에 연결
        </a>
        <p className="hint">Tachyon 앱에서는 eTL에 로그인만 하면 과제, 공지, 강의자료가 연결돼요. 앱이 없으면 앱 파일을 받아요(처음 한 번 ‘출처를 알 수 없는 앱’ 허용). 아래 ‘직접 토큰 넣기’로도 돼요.</p>
      </div>
    );
  if (kind === 'old-app')
    return (
      <p className="hint">
        지금 앱을 삭제하고{' '}
        <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
          새 앱
        </a>
        을 설치하면 eTL에 로그인만 해도 연결돼요. Tachyon 로그인은 다시 해야 해요. 지금 앱에서는 토큰을 직접 넣어 주세요.
      </p>
    );
  return (
    <div className="one-touch">
      {kind === 'app' ? (
        <>
          <button type="button" className="btn" disabled={busy || opening} onClick={login}>
            {busy ? '연결하는 중' : 'eTL 로그인하고 바로 연결'}
          </button>
          <p className="hint">서울대 로그인 화면이 열려요. 로그인하면 과제, 공지, 강의자료와 eTL 캘린더까지 연결하고 창이 닫혀요. 비밀번호는 서울대 화면에만 들어가요.</p>
        </>
      ) : (
        <>
          <p className="one-touch-title">컴퓨터에서 한 번에</p>
          <BookmarkletDemo demo={demo} />
          {/* 11-23 사람 "세 줄 설명 저대로 놔두지 말고 그냥 버튼만 남겨줘. 특히 etl열기 버튼은 버튼인 줄도 몰랐음": 설명은 그림이 하고 단추 둘만.
              지금 그림 단계의 단추를 채운 모양으로. 같은 설명은 화면 읽기용 글로만(그림은 aria-hidden) */}
          <p className="sr-only" id="etl-pc-how">
            처음 한 번만 ‘Tachyon eTL 연결’ 버튼을 북마크바로 끌어다 놓아요. 북마크바가 안 보이면 Ctrl+Shift+B를 눌러요. ‘eTL 열기’로 eTL에 로그인한 뒤, 그 eTL 창에서 북마크바의 ‘Tachyon eTL 연결’을 누르면 과제, 공지,
            강의자료와 eTL 캘린더까지 연결돼요. eTL 창은 그대로 있어요.
          </p>
          <div className="etl-pc-acts">
            <a
              ref={mark}
              className={`${demo.step === 1 ? 'btn' : 'btn-line'} bookmarklet`}
              draggable
              aria-describedby="etl-pc-how"
              onClick={(e) => (e.preventDefault(), setNote('누르지 말고 북마크바로 끌어다 놓아 주세요. 북마크바가 안 보이면 Ctrl+Shift+B(맥은 ⌘+Shift+B)'))}
            >
              Tachyon eTL 연결
            </a>
            {/* 'popup' 창에는 북마크바가 없어 북마크를 못 누른다 → 보통 새 탭(이름은 옛 북마크용) */}
            <button
              type="button"
              className={demo.step === 2 ? 'btn' : 'btn-line'}
              onClick={() => {
                etlTab = window.open(`${ETL_ORIGIN}/`, 'tachyon-etl');
              }}
            >
              eTL 열기 ↗
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

// 11-13 사람 피드백 'eTL 넣는 거 쉽게(클릭만 하면 되도록)'·'eTL(외부 사이트)에서 돌아가기'(기록 Tachyon-컨셉-21):
// 'eTL 열기' 한 번 → eTL에서 토큰 만들고 복사 → 돌아오면 복사한 토큰을 알아서 찾아 '이 토큰으로 연결' 한 번.
// 토큰 모양(etlToken.js)이 아니면 아무것도 하지 않는다 — 복사해 둔 다른 글은 서버로 보내지 않는다.
function ConnectForm({ busy, onConnect, folded, tip }) {
  const [token, setToken] = useState('');
  const [opened, setOpened] = useState(null); // null | 'tab' | 'app'
  const [found, setFound] = useState(null); // 복사해 둔 글에서 찾은 토큰
  const [missed, setMissed] = useState(false);
  const [bad, setBad] = useState(null); // 토큰 모양이 아닌 글: 서버(9_etl.js checkToken)와 같은 검사로 보내기 전에 막는다
  const field = useRef(null);
  const app = Boolean(appBrowser()); // 앱 화면은 복사한 글을 못 읽는다(readCopied) → 칸을 길게 눌러 붙여 넣는다
  // 폰 브라우저(원터치가 없는 곳 — tip)는 단계 글 대신 4단계 그림 + '다음 단계'(11-23 사람 "모바일에서 처음 열면 etl 어떻게 쉽게 연결함?", TokenDemo.jsx)
  const pictured = tip && !app;
  const demo = useDemoStep(TOKEN_STEPS);

  const check = useCallback(async () => {
    const t = tokenFrom(await readCopied());
    if (t) {
      setFound(t);
      setMissed(false);
    }
    return t;
  }, []);

  // eTL을 연 뒤 이 화면으로 돌아오면(탭 바꾸기·브라우저 창 닫기) 복사한 토큰을 찾아본다. 찾은 뒤에는 클립보드를 더 읽지 않는다
  useEffect(() => {
    if (!opened || found) return undefined;
    const back = () => {
      if (document.visibilityState === 'visible') check();
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    let handle = null;
    const browser = appBrowser();
    if (browser && browser.addListener) {
      Promise.resolve(browser.addListener('browserFinished', back))
        .then((h) => {
          handle = h;
        })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      if (handle && handle.remove) handle.remove();
    };
  }, [opened, found, check]);

  // 안드로이드 앱 안이면 폰 브라우저 창(위 ✕로 닫으면 앱으로 돌아옴), 웹이면 새 탭(Tachyon 탭은 그대로 남음)
  function openEtl() {
    openOutside(SETTINGS_URL);
    setOpened(appBrowser() ? 'app' : 'tab');
  }

  async function pasteCopied() {
    const t = await check();
    if (!t) setMissed(true);
  }

  const typed = tokenFrom(token);
  const form = (
    <form
      className="form-grid"
      onSubmit={(e) => {
        e.preventDefault();
        const t = token.trim().replace(/^Bearer\s+/i, '');
        if (!t) return;
        // 토큰 모양이면 줄바꿈 · 빈칸을 뺀 그 글을(서버는 빈칸이 있으면 받지 않음). 서버도 받지 않을 글(비밀번호 등)은 보내지 않는다
        if (!typed && (t.length < 40 || t.length > 300 || !/^[A-Za-z0-9~._-]+$/.test(t))) {
          setBad("eTL 비밀번호가 아니라 eTL → 계정 → 설정 → ‘승인된 통합’의 ‘+ 새 액세스 토큰’으로 만든 긴 글을 붙여 넣어 주세요");
          return;
        }
        onConnect(typed || t);
      }}
    >
      <p className="warn-box" role="note">
        이건 eTL 비밀번호가 아니에요. 비밀번호는 넣지 마세요.
      </p>

      {found ? (
        <div className="form-grid" role="status">
          <p style={{ fontSize: 16, lineHeight: '24px', fontWeight: 700 }}>복사한 eTL 토큰을 찾았어요({maskToken(found)})</p>
          <div className="sheet-actions">
            <button
              type="button"
              className="btn-text"
              disabled={busy}
              onClick={() => {
                setFound(null);
                setOpened(null); // 같은 토큰을 다시 찾아 이 카드가 되살아나지 않게 알아서 찾기를 멈춘다
                setTimeout(() => field.current?.focus()); // 이 단추가 사라지므로 새로 그려진 토큰 칸으로
              }}
            >
              다른 것 넣기
            </button>
            {/* 누른 '붙여넣기'가 이 카드로 바뀌어 사라지므로 초점은 여기로(autoFocus = 그려질 때 한 번) */}
            <button type="button" className="btn" disabled={busy} autoFocus onClick={() => onConnect(found)}>
              {busy ? '연결하는 중' : '이 토큰으로 연결'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {pictured && <TokenDemo demo={demo} />}
          <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn" onClick={openEtl}>
              {opened ? 'eTL 다시 열기' : 'eTL 열어 토큰 만들기'}
            </button>
          </div>
          {/* 사람 피드백 2 '링크 열었을 때 주소가 바로 보여야': 로그인 뒤 다른 쪽으로 가도 이 주소로 찾아가게 */}
          <p className="hint">
            주소: <span className="num" style={{ userSelect: 'all' }}>{SETTINGS_URL.replace('https://', '')}</span>
          </p>
          {pictured ? (
            <p className="sr-only">
              열린 eTL 설정 아래쪽 ‘승인된 통합’에서 ‘+ 새 액세스 토큰’을 누르고, 용도에 ‘Tachyon’을 넣은 뒤 ‘토큰 생성’을 눌러요. 나온 긴 글을 복사해 이 탭으로 돌아오면 Tachyon이 복사한 토큰을 찾아요.
            </p>
          ) : (
            <ol className="etl-steps">
              <li>열린 eTL 설정 아래쪽 ‘승인된 통합’에서 ‘+ 새 액세스 토큰’</li>
              <li>용도에 ‘Tachyon’ → ‘토큰 생성’(만료일은 비워도 돼요)</li>
              <li>나온 긴 글을 복사</li>
              <li>{app ? '위의 ✕(닫기)를 눌러 돌아와 아래 칸을 길게 눌러 붙여 넣어 주세요' : '이 탭으로 돌아오면 Tachyon이 복사한 토큰을 찾아요'}</li>
            </ol>
          )}
          {!app && (opened || missed) && (
            <p className="hint" aria-live="polite">
              {missed
                ? '복사한 토큰을 못 찾았어요. 아래 칸에 직접 붙여 넣어 주세요.'
                : '브라우저가 ‘붙여넣기 허락’을 물으면 허락해 주세요. 복사한 글이 토큰일 때만 써요.'}
            </p>
          )}
          <label className="field">
            <span>eTL 액세스 토큰</span>
            <input
              ref={field}
              className="input"
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setMissed(false);
                setBad(null);
              }}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="예: 1234~AbCd…"
            />
          </label>
          {bad && (
            <p className="error" role="alert">
              {bad}
            </p>
          )}
          <div className="sheet-actions">
            {!app && (
              <button type="button" className="btn-text" disabled={busy} onClick={pasteCopied}>
                복사한 것 붙여넣기
              </button>
            )}
            <button type="submit" className="btn" disabled={busy || !token.trim()}>
              {busy ? '연결하는 중' : typed ? '연결' : '연결해 보기'}
            </button>
          </div>
        </>
      )}
      <p className="hint">
        토큰은 잠가서 저장하고 다시 보이지 않아요. ‘연결 끊기’를 누르거나 eTL 설정에서 토큰을 삭제하면 연결이 바로 끊겨요.{tip ? ' 앱이나 PC에서는 로그인만 하면 연결돼요.' : ''}
      </p>
    </form>
  );
  return folded ? (
    <details className="etl-manual">
      <summary>직접 토큰 넣기</summary>
      {form}
    </details>
  ) : (
    form
  );
}

function ItemList({ items, empty, notices }) {
  if (!items.length) return <p className="hint">{empty}</p>;
  return (
    <ul className="etl-list">
      {items.map((it) => (
        <li key={it.id}>
          <a href={it.url || `${ETL_ORIGIN}/`} target="_blank" rel="noopener noreferrer">
            <span className="etl-title">
              {notices && TAG[it.tag] && <span className={`etl-tag ${it.tag}`}>{TAG[it.tag]}</span>}
              {it.title}
            </span>
            <span className="hint">
              {it.course}
              {it.posted_at ? ` · ${when(it.posted_at)}` : ''}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function EtlSheet({ onClose, onChanged, gift, autoLogin }) {
  const [state, setState] = useState(null);
  const [items, setItems] = useState({ notices: [], files: [] });
  const [itemsFailed, setItemsFailed] = useState(false); // 목록을 못 받았으면 '아직 없어요' 대신 다시 불러오기
  const [tab, setTab] = useState('files');
  const [busy, setBusy] = useState(false); // true 또는 'collect'(지금 받기 — 그때만 '받는 중…')
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [sure, setSure] = useState(false);
  // PC 북마크가 Tachyon 탭을 새로 연 경우(#etl=…, Dashboard가 읽어 넘김): 남이 만든 링크일 수도 있어 묻고 연결한다(postMessage · 앱 로그인은 바로)
  const [pending, setPending] = useState(gift || null);

  // 상태를 못 받으면 연결 화면을 띄우지 않는다: 받아 둔 상태가 있으면 그대로, 처음부터 못 받았으면 failed(다시 불러오기)
  const load = useCallback(async () => {
    let s;
    try {
      s = await api.getEtl();
    } catch (err) {
      setState((old) => old || { failed: true });
      setError(errorText(err));
      return;
    }
    setState(s);
    if (!s.connected || s.dead) return; // 끊긴 사람에게는 목록을 보이지 않는다
    try {
      setItems(await api.getEtlItems());
      setItemsFailed(false);
    } catch (err) {
      setItemsFailed(true);
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // PC 북마크의 작은 창(EtlLink.jsx)이 연결을 마치면 이 창도 '연결됨'으로(목록 · 달력은 대시보드 · 첫 설정이 따로 다시 읽음)
  useEffect(() => onEtlLinked(load), [load]);

  async function run(job, done, what = true) {
    setBusy(what);
    setError(null);
    setNote(null);
    try {
      const r = await job();
      if (done) setNote(done(r));
      await load();
      onChanged && onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setSure(false);
    }
  }

  // 강의자료를 과목 폴더로 저장(11-19, saveFiles.js)
  async function saveAll() {
    const total = items.files.length;
    let last = null; // 멈춰도 몇 개를 저장했는지 알리려고 마지막 진행을 들고 있는다
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await saveFiles(items.files, (p) => {
        last = p;
        setNote(`저장하는 중 ${p.saved + p.skipped + p.failed}/${total}`);
      });
      if (!r) return setNote(null);
      const where = r.phone ? '폰의 Download/Tachyon 강의자료' : '고른 폴더의 Tachyon 강의자료';
      const parts = [!r.saved ? '새로 저장할 자료가 없어요' : r.phone ? `${r.saved}개를 ${where}에 내려받기 시작했어요. 진행 상황은 알림에서 볼 수 있어요` : `${r.saved}개를 ${where}에 과목별로 저장했어요`];
      if (r.skipped) parts.push(`${r.phone ? '전에 내려받은' : '이미 있던'} ${r.skipped}개는 건너뛰었어요`);
      if (r.failed) parts.push(`${r.failed}개는 내려받지 못했어요. eTL에서 잠긴 자료일 수 있어요`);
      setNote(parts.join(' · '));
    } catch (err) {
      setNote(last?.saved ? `${last.saved}개는 저장했어요. 다시 누르면 나머지만 내려받아요` : null);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const resultText = (r) => {
    const x = r && r.result;
    if (!x) return null;
    if (x.recent) return '방금 불러왔어요. 1분 뒤에 다시 눌러 주세요'; // 서버는 받아 본 때(last_try_at)로 1분을 잰다 — 실패했어도
    if (!x.ok) return x.budget ? x.error : null; // 실패 글은 서버가 last_error에도 적어 위 빨간 줄에 한 번만 보인다
    const cal = r.calendar?.saved ? ' · eTL 캘린더도 연결했어요' : '';
    return `과목 ${x.courses}개, 과제 ${x.tasks}개, 공지 ${x.notices}개, 강의자료 ${x.files}개를 불러왔어요${cal}`;
  };

  // 원터치로 받은 것: 토큰이면 연결(서버가 달력 주소도), 토큰 없이 달력 주소만 오면 달력만
  function connectGift(g) {
    if (g.token) return run(() => api.connectEtl(g.token), resultText);
    if (g.ics)
      return run(
        async () => {
          const x = (await api.saveFeeds({ etl: g.ics })).results?.[0]; // 주소가 안 열리면 200에 saved: false
          if (!x?.saved) throw new Error(x?.error || 'eTL 캘린더를 연결하지 못했어요. 위 ‘직접 토큰 넣기’로 해 주세요');
        },
        () => 'eTL 캘린더는 연결했어요. eTL에서 토큰을 만들지 못해서 과제, 공지, 강의자료는 ‘직접 토큰 넣기’로 연결해 주세요',
      );
  }
  const kind = oneTouchKind();
  const example = api.isExample();
  // 서버는 종류마다 최근 100개만 준다(worker/9_etl.js listItems) → 전체 수보다 적으면 알린다
  const list = tab === 'files' ? items.files : items.notices;
  const cut = list.length > 0 && list.length < ((tab === 'files' ? state?.counts?.file : state?.counts?.notice) ?? 0);

  // 연결 · 끊기로 칸이 통째로 바뀌면 누른 단추가 사라진다 → 새 칸 첫 줄로 초점(키보드 · 화면 읽기). 처음 열 때는 그대로
  const view = !state ? null : state.failed ? 'failed' : state.connected && !state.dead ? 'linked' : 'connect';
  const first = useRef(null);
  const lastView = useRef(null);
  const autoOnce = useRef(Boolean(autoLogin)); // 처음 뜬 칸이 연결 칸일 때만 로그인 창을 바로(OneTouch auto)
  useEffect(() => {
    if (lastView.current && view !== lastView.current) first.current?.focus();
    lastView.current = view;
    if (view) autoOnce.current = false; // 연결됨 · 못 받음으로 먼저 떴거나 끊은 뒤 연결 칸이 다시 떠도 저절로 띄우지 않는다
  }, [view]);

  return (
    <Sheet title="eTL 연결" onClose={onClose}>
      {pending && (
        <div className="form-grid" role="status">
          <p style={{ fontSize: 16, lineHeight: '24px', fontWeight: 700 }}>
            {pending.token ? `받은 eTL 토큰(${maskToken(pending.token)})으로 연결할까요?` : 'eTL 캘린더 주소를 받았어요. 연결할까요?'}
          </p>
          <p className="hint">eTL 창에서 ‘Tachyon eTL 연결’을 직접 누르지 않았다면 닫아 주세요.</p>
          {/* #etl=은 옛 북마크(11-20~23판)만 보낸다 — 새 북마크는 eTL 창을 그대로 둔다 */}
          <p className="hint">북마크바의 ‘Tachyon eTL 연결’이 예전 것이라 eTL 창이 Tachyon으로 바뀌었어요. 그 북마크를 삭제하고 이 창의 버튼을 새로 끌어다 놓으면 다음부터는 eTL 창이 그대로 있어요.</p>
          <div className="sheet-actions">
            <button type="button" className="btn-text" onClick={() => setPending(null)}>
              닫기
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => (setPending(null), connectGift(pending))}>
              연결
            </button>
          </div>
        </div>
      )}
      {!state && <p className="hint">불러오는 중</p>}
      {view === 'failed' && (
        <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn-line" onClick={() => (setError(null), load())}>
            다시 불러오기
          </button>
        </div>
      )}
      {view === 'connect' && (
        <>
          {state.dead && (
            <p className="error" role="alert">
              {state.last_error || 'eTL 연결이 끊겼어요. 새 토큰으로 다시 연결해 주세요'}
            </p>
          )}
          <p ref={first} tabIndex={-1} style={{ fontSize: 16, lineHeight: '24px' }}>
            eTL의 과제, 공지, 강의자료와 eTL 캘린더를 자동으로 불러와요. 연결하지 않아도 돼요. 시험과 휴강 날짜를 찾으려고 AI(Claude)가 공지 글을 읽어요. 공지 글은 저장하지 않아요.
          </p>
          {/* 예시에서는 실제 eTL에 토큰을 만들지 않게 연결 칸을 감춘다(api.connectEtl도 예시면 거절) */}
          {example ? (
            <p className="hint">예시에서는 eTL을 연결하지 않아요. 로그인한 뒤 연결해 주세요.</p>
          ) : (
            <>
              {kind && <OneTouch kind={kind} busy={busy} onGift={connectGift} auto={autoOnce} />}
              <ConnectForm busy={busy} folded={Boolean(kind)} tip={!kind || kind === 'android-web'} onConnect={(token) => run(() => api.connectEtl(token), resultText)} />
            </>
          )}
        </>
      )}
      {view === 'linked' && (
        <div className="form-grid">
          <p ref={first} tabIndex={-1} style={{ fontSize: 15, lineHeight: '22px' }}>
            연결됨{state.last_ok_at ? ` · 마지막으로 불러온 때 ${when(state.last_ok_at)}` : ''}
          </p>
          {state.last_error && (
            <p className="error" role="alert">
              {state.last_error}
            </p>
          )}
          {/* eTL이 토큰을 한 번 거절해도 아직 끊긴 것(dead)은 아니라 이 화면이다 → 끊지 않고 새 토큰으로 바꿔 끼운다(서버 PUT은 토큰만 바꿈) */}
          {state.last_error && !example && <ConnectForm busy={busy} folded tip={false} onConnect={(token) => run(() => api.connectEtl(token), resultText)} />}
          <div className="seg" role="group" aria-label="eTL 목록">
            <button type="button" aria-pressed={tab === 'files'} className={tab === 'files' ? 'on' : undefined} onClick={() => setTab('files')}>
              강의자료 <span className="num">{state.counts?.file ?? items.files.length}</span>
            </button>
            <button type="button" aria-pressed={tab === 'notices'} className={tab === 'notices' ? 'on' : undefined} onClick={() => setTab('notices')}>
              공지 <span className="num">{state.counts?.notice ?? items.notices.length}</span>
            </button>
          </div>
          {itemsFailed ? (
            <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className="btn-line" disabled={busy} onClick={() => (setError(null), load())}>
                다시 불러오기
              </button>
            </div>
          ) : tab === 'files' ? (
            <>
              <ItemList items={items.files} empty="이번 학기 강의자료가 아직 없어요" />
              {cut && <p className="hint">최근 {list.length}개만 보여요. 나머지는 eTL에서 볼 수 있어요</p>}
              {items.files.length > 0 &&
                (example ? (
                  <p className="hint">예시에서는 강의자료를 저장하지 않아요</p>
                ) : canSave() ? (
                  <button type="button" className="btn-line" disabled={busy} onClick={saveAll}>
                    {cut ? `최근 ${list.length}개 과목 폴더로 저장` : '과목 폴더로 모두 저장'}
                  </button>
                ) : (
                  <p className="hint">과목 폴더로 모두 저장은 컴퓨터의 크롬, 엣지나 Tachyon 앱에서 할 수 있어요</p>
                ))}
            </>
          ) : (
            <>
              <ItemList items={items.notices} empty="최근 30일 공지가 없어요" notices />
              {cut && <p className="hint">최근 {list.length}개만 보여요. 나머지는 eTL에서 볼 수 있어요</p>}
            </>
          )}
          <p className="hint">{canEtlLogin() ? '누르면 앱 안 eTL 창에서 바로 열려요.' : '누르면 eTL에서 열려요. eTL에 로그인돼 있어야 해요.'} 공지에서 AI(Claude)가 찾은 시험, 휴강, 보강은 달력에 넣었어요. 틀리면 달력에서 고치거나 삭제해 주세요.</p>
          {/* 끊기는 토큰 · 목록과 eTL로 넣은 수업 · 과목 일정(eTL 캘린더 주소가 없으면 과제도)을 지운다 — worker/9_etl.js disconnect */}
          {sure && (
            <p className="hint" role="status">
              끊으면 eTL에서 불러온 수업과 과목 일정이 달력에서 빠져요. eTL 캘린더 주소를 연결하지 않았다면 과제도 빠져요. 공지에서 찾은 시험과 휴강은 남아요.
            </p>
          )}
          <div className="sheet-actions">
            <button
              type="button"
              className="btn-text danger"
              disabled={busy}
              onClick={() =>
                sure
                  ? run(
                      () => api.disconnectEtl(),
                      () => '연결을 끊고 강의자료와 공지 목록, eTL에서 불러온 수업과 과목 일정을 삭제했어요. eTL 캘린더 주소가 연결돼 있으면 과제와 일정은 계속 들어와요. 그것도 끊으려면 메뉴 → ‘애플 · 네이버 캘린더 · 학과’에서 eTL 주소를 지워요',
                    )
                  : setSure(true)
              }
            >
              {sure ? '한 번 더 누르면 끊어요' : '연결 끊기'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => api.collectEtl(), resultText, 'collect')}>
              {busy === 'collect' ? '불러오는 중' : '지금 불러오기'}
            </button>
          </div>
        </div>
      )}
      {note && <p className="hint" role="status">{note}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
