import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import EtlLink from './components/EtlLink.jsx';
import { LINK_PARAM } from './etlToken.js';
import Logo from './components/Logo.jsx';
import { reportError } from './api.js';
// 본문 · 바우하우스 글꼴은 앱 안에 싣는다(입자 테마의 Inter · Noto Sans KR만 Google Fonts에서 — themes.js loadFonts). 아래 둘 다 SIL OFL 1.1 — docs/tachyon/디자인/디자인_가이드.md '글꼴'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'; // 본문 Pretendard: 화면에 나온 글자 조각만 받는다
import '@fontsource-variable/jost'; // 바우하우스 제목·날짜·숫자 Jost(라틴 글자만, 한글은 Pretendard로 이어짐)
import './styles.css';
import './themes.css';
import './shell.css'; // 앱 틀(꽉 찬 화면, 칸 안에서만 굴림) — styles.css 다음에
import './shape.css'; // ③ 모양 층(디자인 components.css 셋째 묶음) — shell.css 다음에
import './request1113.css'; // 11-13 요청 층(디자인 components.css 넷째 묶음: 겹쳐 보기 · 위젯 · 일정 끌기 · 고리 금) — shape.css 다음에
import './feedback1113.css'; // 11-13 피드백 열다섯의 디자인 몫(정면 창 · 마감 자 · 추천 · 길잡이 · 메모 칸 · 로그인) — request1113.css 다음에
import './actions1113.css'; // 11-13 결정의 9판 기능(할 일 바로 다루기 · 집중 막대 · 정함/추천 줄 · 나) — feedback1113.css 다음에
import './nine.css'; // 입자 테마 = 시연 9판 모양 그대로(바우하우스는 건드리지 않음) — actions1113.css 다음, looks 앞에
// 그림 테마 글꼴(components/art/fonts.js)은 그 테마를 입힐 때만 받는다(11-21, themes.js applyTheme)
import './looks/태양계.css'; // 그림 테마 셋의 모양 층(11-19 테마마다 새로) — nine.css 다음에
import './looks/오선지.css';
import './looks/뉴모피즘.css';
import './feedback1114.css'; // 11-14 피드백(앱다움 · 고리 면 · 달력 손조작 · 폰 첫 화면) — looks 다음에
import './unify1115.css'; // 11-15 테마 통일(자리 · 기능은 모든 테마가 같게, 9판에만 있던 것의 기본 모양) — feedback1114.css 다음에
import './memofloat.css'; // 11-17 데스크탑 작은 메모 창(MemoFloat.jsx)
import './activities.css'; // 11-19 '활동' 쪽(ActivitiesPage.jsx)
import './bmdemo.css'; // 11-23 eTL 북마크 3단계 움직이는 그림(BookmarkletDemo.jsx)
import './setup1123.css'; // 11-23 첫 설정 캘린더 연결을 한 줄 + 단추 하나씩(Setup.jsx CalRow)
import './chat1126.css'; // 11-26 메신저에서 일정 찾기(ChatFindRow · 머리 줄 '메신저 N' · 팝업 출처 줄)
import './news1127.css'; // 11-27 eTL 새 소식 알림(NewsRow) · 소식 창(NewsSheet)
import './request1119.css'; // 11-19 18:16 요청 층(바우하우스 뺀 넷: 넓은 화면 공간 · 렉) — 앞 층들 다음에
import './calendar1120.css'; // 11-20 주간 달력 다시 짜기(가독성, 모든 테마) — 앞 층들 다음에
import './menu1127.css'; // 11-27 메뉴 정리: 서랍(Drawer.jsx) · 메뉴(MenuSheet.jsx) — 앞 층들 다음, loader · polish1121 앞에
import './admin1128.css'; // 11-28 개발자 보기(AdminSheet.jsx) 표와 막대
import './trail1128.css'; // 11-28 월 달력 칸 밑 로고 궤적(MonthCalendar .dp) — unify1115 · nine의 .dp 다음에
import './loader.css'; // 테마를 바꿀 때 덮는 테마별 로딩 화면
import './polish1121.css'; // 11-21 편의 · 알림 · 다듬기 층(새 요소 모양 + 바우하우스 뺀 다섯 테마 다듬기) — 맨 끝에
import './calendar1128.css'; // 11-28 달력 개편(종류별 면 · 마감 D-day · 여러 날 막대 · 폰 월 제목 · 목록 보기) — 달력은 이 층이 마지막
import './newcomer1128.css'; // 11-28 처음 쓰는 사람 — 로그인 소개 · 첫 설정 장 수 · 고리 가운데 다음 일정 · 길잡이 탭 지도
import './fix1129.css'; // 11-29 마감 빛 줄(주간 · 하루 · 오늘 타임라인) + 50명 써 보기에서 나온 다듬기 — 맨 끝
import { applyTheme, currentTheme } from './themes.js';
import { applyText } from './prefs.js';

// 지난번에 고른 테마를 첫 화면이 그려지기 전에 입힌다(메뉴 → 테마). 여기서는 기억하지 않는다(고를 때만 적음).
applyTheme(currentTheme(), undefined, { save: false });
applyText(); // '내 설정'에서 고른 글자 크기

// 새 판이 올라간 뒤 옛 화면이 없어진 조각을 찾으면 한 번 새로 연다(11-21). 오류는 막지 않는다(preventDefault) — 막으면 import가
// undefined로 끝나 아래 오류 경계가 화면 전체를 바꾸고 가짜 오류를 보고한다. 부른 쪽(창)이 새 화면이 뜰 때까지 '불러오지 못했어요'를 보인다.
// 끊겼을 때 · 메모 칸에 쓰던 글이 있을 때 · 다시 연 지 10초 안이면 새로 열지 않는다 — 부른 쪽이 [다시 불러오기]로 안내한다(쓰던 글 · 되풀이 새로 고침 막기)
window.addEventListener('vite:preloadError', () => {
  if (document.getElementById('memo-input')?.value.trim()) return;
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem('tachyon_reload_at') || 0) < 10000) return;
    sessionStorage.setItem('tachyon_reload_at', String(Date.now()));
  } catch {
    return; // 적어 둘 수 없으면 되풀이를 막을 수 없어 새로 열지 않는다
  }
  window.location.reload();
});
// 창이 안 보이는 동안(다른 탭 · 내린 창)은 계속 도는 꾸밈 움직임을 멈춘다(polish1121.css html[data-idle]). 초점만 옮긴 때(작은 메모 창 · 옆 창)는
// 멈추지 않는다 — 그사이 본 창에 뜬 팝업 · 스낵바의 등장 움직임이 첫 장면(투명)에 멈추지 않게
document.addEventListener('visibilitychange', () => (document.hidden ? (document.documentElement.dataset.idle = '') : delete document.documentElement.dataset.idle));

// 화면 오류 자동 보고(서버 6_feedback → GitHub 이슈). 한 번 열었을 때 같은 메시지는 한 번만, 다 합쳐 5개까지.
// 보내다 실패하면 다시 보내지 않는다(렌더마다 나는 오류가 요청을 쏟지 않게).
const sent = new Set();
const MAX_REPORTS = 5;
function report(message, stack) {
  const key = String(message);
  if (sent.has(key) || sent.size >= MAX_REPORTS) return;
  sent.add(key);
  reportError({
    message: String(message).slice(0, 300),
    stack: String(stack || '').slice(0, 2000),
    screen: document.body.dataset.screen || '?',
  }).catch(() => {});
}
window.addEventListener('error', (e) => report(e.message, e.error?.stack));
window.addEventListener('unhandledrejection', (e) => report(e.reason?.message || String(e.reason), e.reason?.stack));

// 홈 화면에 추가한 앱이 빠르게 열리도록 화면 파일만 저장해 둔다(public/sw.js).
// 개발 서버와 Capacitor 안드로이드 앱(app/) 안에서는 쓰지 않는다.
if ('serviceWorker' in navigator && import.meta.env.PROD && !window.Capacitor?.isNativePlatform?.()) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// 그리다 난 오류 하나에 화면 전체가 하얗게 되지 않게: 까닭 한 줄 + 다시 불러오기(Dashboard LoadFailed와 같은 말). 자동 보고는 여기서 보낸다
class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err) {
    report(err?.message || String(err), err?.stack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="boot">
        <Logo height={30} />
        <p role="alert">화면을 불러오지 못했어요{navigator.onLine ? '' : '. 인터넷 연결을 확인해 주세요'}</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          다시 불러오기
        </button>
      </div>
    );
  }
}

// PC eTL 북마크의 작은 창(/?etl-link, 11-23): 앱 화면 없이 연결만 하고 닫힌다(components/EtlLink.jsx)
const linkOnly = new URLSearchParams(window.location.search).has(LINK_PARAM);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Boundary>{linkOnly ? <EtlLink /> : <App />}</Boundary>
  </StrictMode>,
);
