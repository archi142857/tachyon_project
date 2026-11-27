// 로그인: 구글 로그인(이름·이메일만). 서버 없이 보려면 '예시로 둘러보기'.
// 서울대 구글 계정(@snu.ac.kr)으로 하라고 안내만 한다(11-11 사람 요청). 막지는 않는다: 팀원 개인 계정과 구글 시험 사용자 목록이 걸려서.
import { useEffect, useState } from 'react';
import { LOGIN_URL, OFFLINE_TEXT } from '../api.js';
import pic1 from '../assets/guide/guide1.svg';
import Logo from '../components/Logo.jsx';
import { appLogin, inApp } from '../native.js';

// 아이폰 · 아이패드 홈 화면 앱(사파리와 쿠키가 따로)인지. 아이패드(iPadOS 13~)는 맥처럼 'Macintosh'로 알려 와서 터치 수로 가른다
const iosHomeApp = () => window.navigator.standalone === true && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
// 카카오톡 · 네이버 · 인스타그램 · 페이스북 · 라인 앱 안의 브라우저: 구글이 그 안의 로그인을 막는다(403 disallowed_useragent)
const shutBrowser = () => /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\//.test(navigator.userAgent);
const kakao = () => /KAKAOTALK/.test(navigator.userAgent);
// 안드로이드 앱으로 초대 링크를 여는 주소(앱 링크 /j/<코드>). 앱이 없으면 back으로
const joinIntent = (code, back) => `intent://${window.location.host}/j/${code}#Intent;scheme=https;package=com.tachyonproject.app;S.browser_fallback_url=${encodeURIComponent(back)};end`;

export default function Login({ error, notice, onExample }) {
  const [opening, setOpening] = useState(false); // 앱: 로그인 창을 여는 중. 거듭 누르면 확인 값(PKCE)이 바뀌어 먼저 연 창의 로그인이 실패해서 막는다
  const [openError, setOpenError] = useState(null);
  const shut = shutBrowser();

  // 앱 안 브라우저: 다른 브라우저로 옮길 때 초대 코드가 따라가게 주소에 다시 붙인다
  // (App이 api.js catchJoinLink로 주소의 ?join=을 빼서 이 창의 sessionStorage 'tachyon.join'에만 둔다)
  useEffect(() => {
    if (!shut) return;
    let code = null;
    try {
      code = sessionStorage.getItem('tachyon.join');
    } catch {
      /* 저장이 막힌 브라우저 */
    }
    if (!code) return;
    const url = new URL(window.location.href);
    url.searchParams.set('join', code);
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    // 카톡 + 안드로이드(11-28): Tachyon 앱이 깔려 있으면 로그인 없이 앱의 받기 창으로 바로. 없으면 이 화면으로 돌아온다(web=1 → 다시 안 감)
    if (!kakao() || !/Android/.test(navigator.userAgent) || url.searchParams.has('web')) return;
    url.searchParams.set('web', '1');
    window.location.href = joinIntent(code, url.href);
  }, [shut]);

  // 끊겼으면 브라우저 오류 쪽으로 보내지 않는다(아이폰 홈 화면 앱에는 돌아올 단추가 없다)
  function onLogin(e) {
    if (navigator.onLine === false) {
      e.preventDefault();
      setOpenError(OFFLINE_TEXT);
      return;
    }
    if (inApp()) openAppLogin(e);
  }

  async function openAppLogin(e) {
    e.preventDefault();
    if (opening) return;
    setOpening(true);
    setOpenError(null);
    try {
      await appLogin();
    } catch {
      setOpenError('로그인 창을 열지 못했어요. 잠시 후 다시 눌러 주세요');
    } finally {
      setOpening(false);
    }
  }

  const shownError = openError || error;
  return (
    <main className="center-page">
      <div className="card login">
        <h1 className="wordmark">
          <Logo height={40} />
        </h1>
        {/* 앱 목적 한 줄 + 해 주는 일 셋 + 길잡이 그림 1(사람 피드백 8, 디자인 ⑩, 문구 docs/tachyon/앱_소개_문구.md).
            11-28 사람 "타키온이 뭐하는 앱인지 모르는 사람들도 쉽게": 처음 본 사람이 이 화면만 보고 무슨 앱인지 · 무엇을 해 주는지 알게 */}
        <p className="lead">서울대 학생의 수업 · 과제 · 일정을 한곳에 모아 주는 앱이에요</p>
        <ul className="login-points">
          <li>
            <b>저절로 모여요</b> eTL 과제 · 수업 시간표 · 구글 캘린더가 한 달력에 들어와요
          </li>
          <li>
            <b>적기만 하세요</b> ‘내일 3시 팀플 2동’처럼 적으면 일정이나 할 일로 넣어 줘요
          </li>
          <li>
            <b>빈 시간을 써요</b> 빈 시간에 할 일을 넣고, 친구와 되는 시간을 맞춰요
          </li>
        </ul>
        <img className="guide-pic" src={pic1} alt="메모 칸에 적으면 일정과 할 일로 나뉘는 그림" />
        {notice && (
          <p className="hint" role="status">
            {notice}
          </p>
        )}
        {shownError && (
          <p className="error" role="alert">
            {shownError}
          </p>
        )}
        <p className="school">
          서울대 구글 계정(<b>@snu.ac.kr</b>)으로 로그인해 주세요
        </p>
        {shut && (
          <p className="error" role="alert">
            {kakao() ? '카카오톡 안에서는 구글 로그인이 안 돼요. ‘다른 브라우저로 열기’를 눌러 주세요' : '이 앱 안에서는 구글 로그인이 안 돼요. 메뉴(⋮ 또는 ⋯)에서 다른 브라우저로 열어 주세요'}
          </p>
        )}
        {shut && kakao() && (
          <button
            type="button"
            className="btn-line"
            onClick={() => {
              window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
            }}
          >
            다른 브라우저로 열기
          </button>
        )}
        {/* 앱 안에서는 폰 브라우저로 나가 로그인하고 돌아온다(native.js) */}
        <a className="btn" href={LOGIN_URL} onClick={onLogin}>
          학교 구글 계정으로 로그인
        </a>
        {/* 처음 본 사람은 로그인 전에 써 보고 싶다 — 글 단추가 아니라 테 단추로 */}
        <button type="button" className="btn-line" onClick={onExample}>
          로그인 없이 예시로 둘러보기
        </button>
        <p className="hint">계정 고르는 화면에 학교 계정이 없으면 ‘다른 계정 사용’을 눌러 주세요. 구글에서는 이름과 이메일만 받아요.</p>
        {iosHomeApp() && <p className="hint">아이폰이나 아이패드의 홈 화면 앱에서 로그인이 안 되면, 사파리에서 로그인한 뒤 홈 화면에 다시 추가해 주세요</p>}
      </div>
    </main>
  );
}
