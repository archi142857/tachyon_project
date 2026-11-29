// 화면 흐름: 로그인 → (처음이면) 첫 설정 → 대시보드. 주소 끝에 ?example을 붙이면 서버 없이 예시 자료로 연다.
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import * as api from './api.js';
import Dashboard from './screens/Dashboard.jsx';
import { catchHashGift } from './etlToken.js';
import { BACK, clearEtlLogin, clearNotify, forgetNotify, inApp, listenAppLogin, listenAppResume, listenBack, listenNotify, morningOn, openEtlLinksInApp, pushOn, pushToDevice, setDeviceUser, turnMorningOff, turnPushOff } from './native.js';
import { canChat, chatOff } from './chatFind.js';
import { forgetNewsHere } from './news.js';
import Logo from './components/Logo.jsx';
import { ThemeBackdrop } from './components/art/Backdrop.jsx';
import Login from './screens/Login.jsx';

// 첫 설정 조각을 못 받으면(끊김 · 새 판) 앱 전체가 오류 화면이 되지 않게 그 자리에 한 줄 + 다시 불러오기(Dashboard.jsx LoadFailed와 같은 말).
// 메뉴에서 연 설정이면 '닫기'로 대시보드에 돌아간다
function SetupFailed({ again, onDone }) {
  return (
    <div className="boot">
      <Logo height={30} />
      <p role="alert">화면을 불러오지 못했어요{navigator.onLine ? '' : '. 인터넷 연결을 확인해 주세요'}</p>
      <button type="button" className="btn" onClick={() => window.location.reload()}>
        다시 불러오기
      </button>
      {again && (
        <button type="button" className="btn-text" onClick={onDone}>
          닫기
        </button>
      )}
    </div>
  );
}
const Setup = lazy(() => import('./screens/Setup.jsx').catch(() => ({ default: SetupFailed }))); // 첫 설정은 처음 한 번만 쓰니 그때 받는다(11-21)

// 답이 15초 넘게 안 오면 '다시 시도' 화면에 이 글 — 아직 기다리는 중이라(늦게라도 오면 그대로 연다) 연결 실패라고 하지 않는다
const SLOW_TEXT = '연결이 느려요. 조금 더 기다리거나 다시 시도해 주세요';

// 주소에서 ?name=… 하나를 지운다(나머지 · # 뒤는 그대로)
function dropParam(name) {
  const q = new URLSearchParams(window.location.search);
  if (!q.has(name)) return;
  q.delete(name);
  const rest = q.toString();
  window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
}

// 웹 첫 설정 캘린더 장에서 구글 동의 화면에 갔다 돌아왔나(/?gcal= + Setup.jsx가 적어 둔 표시) — 그러면 학과를 저장했어도 그 장을 다시 연다.
// 표시는 읽으면 늘 지운다(그냥 새로 고쳤으면 다음부터 대시보드로)
function takeSetupResume() {
  try {
    const on = sessionStorage.getItem('tachyon.setup-resume') === '1';
    sessionStorage.removeItem('tachyon.setup-resume');
    return on && new URLSearchParams(window.location.search).has('gcal');
  } catch {
    return false; // 저장소가 막힌 브라우저면 지금처럼 대시보드로
  }
}

// 로그아웃 · 계정 지우기: 이 폰에 남은 그 계정 것을 지운다 — 잡아 둔 알림 · 폰 'Tachyon' 캘린더 · 아침 브리핑 켬 · 마감 임박 끔(다음 계정에 이어지지 않게)
// 메신저에서 일정 찾기(11-26)도 끄고 폰 안에 담긴 메시지 · 찾은 후보를 지운다(chatFind.js chatOff)
function clearDevice() {
  clearNotify().catch(() => null);
  if (canChat()) chatOff();
  forgetNewsHere().catch(() => null); // eTL 새 소식: 이 기기의 폰 알림 일 · 웹 푸시 받기를 닫고 본 번호를 잊는다(11-27)
  if (!inApp()) return;
  if (pushOn()) turnPushOff().catch(() => null);
  if (morningOn()) turnMorningOff().catch(() => null);
  forgetNotify();
}

// 계정을 지우면 이 기기에 적어 둔 그 계정 것도 지운다 — 활동 관심사 · 별표(activities.js), 폰에 저장한 강의자료 번호(saveFiles.js),
// 겹쳐 보기 그룹(Dashboard.jsx), 첫 설정 건너뜀(api.js). 할 일 기록은 api.js가 지운다. 테마 · 보기 설정은 남긴다
const ACCOUNT_KEYS = /^tachyon(_activities_v1|_saved_files|_together_overlay|_news_seen|_chat_found|\.setup-skipped\.)/;
function clearAccountKeys() {
  try {
    for (const k of Object.keys(localStorage)) if (ACCOUNT_KEYS.test(k)) localStorage.removeItem(k);
  } catch {
    /* 저장소가 막힌 브라우저면 그대로 */
  }
}

export default function App() {
  const [screen, setScreen] = useState('loading'); // loading | down(인터넷 끊김) | login | setup | dashboard
  const screenRef = useRef(screen);
  const ttwRef = useRef(undefined); // TT Wizard에서 보낸 시간표 링크(대시보드에 한 번만)
  const joinRef = useRef(undefined); // 초대 링크 코드(한 번만 연다)
  screenRef.current = screen;
  const [user, setUser] = useState(null);
  const [again, setAgain] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(false); // 이 탭에서 방금 설치를 마침(대시보드가 '홈 화면에 추가'를 더 권하지 않게)
  const [notice, setNotice] = useState(null); // 로그인 화면의 알림 한 줄(계정을 지운 뒤 등)
  const [loginError, setLoginError] = useState(() => api.loginErrorText(new URLSearchParams(window.location.search).get('login_error')));
  const [triedAt, setTriedAt] = useState(''); // '다시 시도'를 누른 시각 — 바로 또 실패해도 눌린 것이 보이게(11-29 50명 점검)
  const [downText, setDownText] = useState(null); // '다시 시도' 화면의 글 — 무엇이 안 됐나(끊김 · 서버 오류 · 느림). 다시 실패할 때마다 새로
  const loadTurn = useRef(0); // load()를 부른 차례(다시 시도 · 30초마다 · 연결 돌아옴이 겹칠 때)

  async function load() {
    const turn = ++loadTurn.current;
    // 답이 안 온 채 멈추면(약한 신호 · 막힌 와이파이) 15초 뒤 '다시 시도' 화면으로 — 로고만 끝없이 보이지 않게. 늦게라도 오면 그대로 이어 연다
    const stuck = setTimeout(() => {
      if (screenRef.current !== 'loading') return;
      setDownText(SLOW_TEXT);
      setScreen('down');
    }, 15000);
    try {
      const me = await api.getMe();
      // 앞 부름의 늦은 성공은 아직 기다리는 중(로고 · '다시 시도' 화면)일 때만 연다 — 이미 열었거나 그사이 로그아웃했으면 버린다
      if (turn !== loadTurn.current && screenRef.current !== 'loading' && screenRef.current !== 'down') return;
      loadTurn.current++; // 열었으니 아직 오는 중인 앞 부름의 실패는 버린다(아래 catch — 늦은 실패가 열린 대시보드를 덮지 않게)
      setDeviceUser(api.isExample() ? '' : me.id); // 폰 캘린더를 이은 계정인지 볼 때 쓴다(native.js syncDevice — 다른 계정에 앞사람 폰 일정을 올리지 않게)
      // 앱: 화면부터 연다. 폰 캘린더 올리기는 대시보드가 뜬 뒤에(Dashboard.jsx back — 11-21, 빈 화면에서 기다리지 않게)
      if (inApp() && !api.isExample()) pushToDevice().catch(() => null); // 켜 두었으면 폰 'Tachyon' 캘린더를 맞춘다(기다리지 않음, 11-10 컨셉)
      setUser(me);
      setNotice(null); // 로그인 화면 알림(예시를 끝냈어요 등)은 열렸으면 다 본 것
      const resume = takeSetupResume();
      setScreen(me.setup_done && !resume ? 'dashboard' : 'setup');
    } catch (err) {
      if (turn !== loadTurn.current) return; // 뒤에 다시 불렀거나 이미 열렸다 — 그쪽 답을 따른다
      // 401 = 로그인 전 → 로그인 화면. 잡아 둔 폰 알림은 지운다(로그인이 풀린 계정의 할 일이 울리지 않게 — 다시 로그인하면 대시보드가 다시 잡는다)
      if (err.status === 401) {
        clearNotify().catch(() => null);
        return setScreen('login');
      }
      // 그 밖(끊김 · 서버 오류 · 저장소 사정 db_limit · db_busy · 읽지 못한 답)은 로그인 화면이 아니라 '다시 시도' 화면에 api.js가 준 글 그대로
      // (대시보드와 같은 말) — 로그인된 사람이 구글 로그인을 다시 돌지 않게. 연결이 돌아오거나 30초마다 저절로 다시 연다(11-21)
      setDownText(err.message);
      setScreen('down');
    } finally {
      clearTimeout(stuck);
    }
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('example') && !api.isExample()) api.startExample();
    dropParam('login_error'); // 로그인 실패 표시는 한 번 읽었으면 주소에서 뺀다(새로 고칠 때 또 뜨지 않게)
    api.catchTtwLink(); // TT Wizard 'Tachyon으로 보내기'(…/#ttw=…)를 로그인 전에 받아 둔다(11-11 컨셉)
    api.catchJoinLink(); // 친구·그룹 초대 링크(…/?join=…)도 로그인 전에 받아 둔다
    catchHashGift(); // PC eTL 북마크가 보낸 #etl=…도 — 로그인 화면이어도 주소 · 방문 기록에 토큰이 남지 않게 바로 지운다
    if (inApp()) {
      listenAppLogin();
      listenBack(); // 안드로이드 뒤로 단추 = 열린 창 닫기(11-21)
      listenNotify(); // 알림을 누르면 그 일정 · 할 일로(11-21)
      listenAppResume(() => screenRef.current === 'dashboard' && !api.isExample());
    }
    openEtlLinksInApp(); // 앱 · 데스크톱만: eTL 링크를 로그인이 든 eTL 창으로
    load();
    const onPrompt = (e) => {
      e.preventDefault();
      // 설치 창(prompt)은 한 번만 띄울 수 있다 → 쓰고 나면 비운다(다음에는 '브라우저 메뉴' 안내)
      setInstallPrompt({
        prompt: async () => {
          await e.prompt().catch(() => null); // 두 번 누르면 거부된다
          setInstallPrompt(null);
        },
      });
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => {
      setInstallPrompt(null); // 설치를 마치면 '설치하기'를 더 보이지 않는다
      setInstalled(true);
    };
    window.addEventListener('appinstalled', onInstalled);
    const onSignedOut = () => {
      if (screenRef.current === 'login' || screenRef.current === 'loading') return; // 로그아웃 직후 늦게 온 401은 무시
      clearNotify().catch(() => null); // 잡아 둔 폰 알림도 지운다(load의 401과 같게 — 폰 'Tachyon' 캘린더 · 아침 브리핑 켬은 다시 로그인할 같은 사람을 위해 둔다)
      setLoginError('로그인이 풀렸어요. 다시 로그인해 주세요');
      setScreen('login');
    };
    window.addEventListener(api.SIGNED_OUT, onSignedOut);
    const onOnline = () => screenRef.current === 'down' && load();
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener(api.SIGNED_OUT, onSignedOut);
    };
  }, []);

  useEffect(() => {
    document.body.dataset.screen = screen; // 오류 자동 보고에 화면 이름으로 붙는다
    // 대시보드를 떠나면 받아 둔 TT Wizard · 초대 링크를 비운다 — 다시 열 때(설정 닫기 · 로그아웃 뒤 예시) 받기 창이 또 뜨지 않게
    if (screen !== 'dashboard') {
      if (ttwRef.current !== undefined) ttwRef.current = null;
      if (joinRef.current !== undefined) joinRef.current = null;
    }
  }, [screen]);

  // 끊김 화면 동안 30초마다 다시 연다 — 기기는 온라인인데 서버만 안 될 때는 'online' 알림이 오지 않는다
  useEffect(() => {
    if (screen !== 'down') return;
    const retry = setInterval(load, 30000);
    return () => clearInterval(retry);
  }, [screen]);

  // 계정을 지운 뒤 → 로그인 화면. 예시에서 '계정 지우기'는 예시 끝내기와 같게 다시 연다(로그인돼 있으면 내 대시보드, 아니면 로그인 화면)
  // gcalLeft = 구글에 Tachyon이 넣은 일정이 남았을 수 있음(서버 1_login.js — 구글 연결이 풀렸거나 끊다 멈춤). 지운 뒤에는 알릴 길이 없어 여기서 알린다
  const onDeleted = (example, gcalLeft) => {
    clearDevice(); // 잡아 둔 폰 알림 · 폰 'Tachyon' 캘린더도 지운다
    if (!example) clearAccountKeys();
    if (!example) clearEtlLogin(); // 앱 쿠키를 다 지우므로 로그인을 이어 가는 예시 끝내기에서는 부르지 않는다(clearDevice 밖)
    dropParam('example'); // 예시를 끝냈으면 새로 고쳐도 예시로 다시 열리지 않게
    setAgain(false);
    setLoginError(null);
    const gone = gcalLeft ? '계정을 삭제했어요. Tachyon이 구글 캘린더에 넣은 일정은 남아 있으니 구글 캘린더에서 직접 삭제해 주세요' : '계정을 삭제했어요';
    setNotice(example ? '예시를 끝냈어요. 아무것도 삭제하지 않았어요' : gone);
    if (!example) return setScreen('login');
    setScreen('loading');
    load();
  };

  // 로그아웃 · 예시 끝내기(대시보드 메뉴 · 첫 설정). 로그인 쿠키(HttpOnly)는 서버 답으로만 지워진다 — 닿지 못하면(끊김 · 서버 오류)
  // 화면을 그대로 두고 부른 쪽에 오류를 넘긴다(401은 api.logout이 이미 풀린 것으로 본다)
  const logout = async () => {
    const wasExample = api.isExample();
    // 웹 푸시 받기는 로그인이 살아 있을 때 서버에서 빼야 한다(로그아웃 뒤엔 서버가 이 브라우저를 몰라 계속 깨운다)
    if (!wasExample) await forgetNewsHere().catch(() => null);
    await api.logout();
    clearDevice(); // 잡아 둔 폰 알림 · 폰 'Tachyon' 캘린더 · 아침 브리핑 켬도 지운다(다음 사람에게 이어지지 않게)
    if (!wasExample) clearEtlLogin(); // eTL 창이 받은 서울대 로그인도(서버가 로그인 쿠키를 지운 뒤라 앱 쿠키를 다 지워도 된다)
    dropParam('example');
    setAgain(false);
    setLoginError(null);
    // 예시를 끝냈으면 계정 지우기(onDeleted)와 같게 다시 연다 — 로그인돼 있으면 내 대시보드, 아니면 로그인 화면에 이 한 줄
    if (wasExample) {
      setNotice('예시를 끝냈어요');
      setScreen('loading');
      return load();
    }
    setNotice(null);
    setScreen('login');
  };

  // 첫 설정을 마치면 다시 연다 — 로고 화면에서(답이 멈추면 15초 뒤 '다시 시도' 화면, load)
  const [backNote, setBackNote] = useState(); // 메뉴에서 다시 연 설정을 저장하고 돌아오면 대시보드가 띄울 한 줄
  const doneSetup = (note) => {
    setBackNote(typeof note === 'string' ? note : undefined);
    setAgain(false);
    if (!again) {
      setScreen('loading');
      return load();
    }
    // 메뉴에서 다시 연 설정: 서버에 다시 묻지 않고 대시보드로(잠깐 안 되는 것으로 로그인 · 끊김 화면에 보내지 않게). 고친 학과 · 학번은 뒤에서 받아 둔다
    setScreen('dashboard');
    api.getMe().then(setUser, () => null);
    if (inApp() && !api.isExample()) pushToDevice().catch(() => null); // 넣은 캘린더도 폰 'Tachyon' 캘린더에(load와 같이)
  };

  // 메뉴에서 다시 연 설정: 안드로이드 뒤로 단추 = '닫기'(듣는 화면이 없으면 앱이 내려간다, native.js listenBack)
  useEffect(() => {
    if (screen !== 'setup' || !again) return;
    const onBack = (e) => {
      e.preventDefault();
      doneSetup();
    };
    window.addEventListener(BACK, onBack);
    return () => window.removeEventListener(BACK, onBack);
  }, [screen, again]);

  // TT Wizard에서 보낸 시간표(#ttw=…)는 대시보드를 처음 열 때 한 번만 넘긴다
  if (screen === 'dashboard' && ttwRef.current === undefined) ttwRef.current = api.takeTtwLink();
  if (screen === 'dashboard' && joinRef.current === undefined) joinRef.current = api.takeJoinLink();

  // 처음 여는 동안: 빈 화면 대신 로고(11-21). '여는 중'은 화면 읽기 프로그램에만(역할 없는 div의 aria-label은 읽히지 않는다)
  const booting = (
    <div className="boot" role="status" aria-busy="true">
      <Logo height={30} />
      <span className="sr-only">여는 중</span>
    </div>
  );
  // 그림 테마의 화면 뒤 그림(태양계 별 · 오선지 오선 띠)은 대시보드 밖(여는 중 · 다시 시도 · 로그인 · 첫 설정)에도 — 대시보드는 제 것을 그린다
  const withBackdrop = (page) => (
    <>
      <ThemeBackdrop />
      {page}
    </>
  );
  if (screen === 'loading') return withBackdrop(booting);
  if (screen === 'down')
    return withBackdrop(
      <div className="boot">
        <Logo height={30} />
        <p role="alert">{downText || api.OFFLINE_TEXT}</p>
        {triedAt && <p className="hint num">{triedAt}에 다시 시도했어요</p>}
        <button
          type="button"
          className="btn"
          onClick={() => {
            setScreen('loading');
            setTriedAt(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
            setTimeout(load, 600); // 불러오는 화면이 잠깐은 보이게
          }}
        >
          다시 시도
        </button>
      </div>,
    );
  if (screen === 'login')
    return withBackdrop(
      <Login
        error={loginError}
        notice={notice}
        onExample={() => {
          setNotice(null);
          api.startExample();
          // 주소 끝에 ?example을 붙인다 — 새로 고쳐도(새 판 자동 새로 고침 · 다시 불러오기) 예시 그대로. 끝낼 때 dropParam이 지운다
          const q = new URLSearchParams(window.location.search);
          q.set('example', '');
          window.history.replaceState(null, '', `${window.location.pathname}?${q}${window.location.hash}`);
          load();
        }}
      />,
    );
  if (screen === 'setup')
    return withBackdrop(
      <Suspense fallback={booting}>
        <Setup
          user={user}
          example={api.isExample()}
          again={again}
          onDone={doneSetup}
          onDeleted={onDeleted}
          onLogout={logout}
        />
      </Suspense>,
    );
  return (
    <Dashboard
      user={user}
      example={api.isExample()}
      installPrompt={installPrompt}
      installed={installed}
      ttwLink={ttwRef.current}
      joinCode={joinRef.current}
      onOpenSetup={() => {
        setAgain(true);
        setScreen('setup');
      }}
      backNote={backNote}
      onLogout={logout}
      onDeleted={onDeleted}
    />
  );
}
