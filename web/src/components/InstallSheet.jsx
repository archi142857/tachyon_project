// 홈 화면에 추가 안내. 안드로이드·PC 크롬은 설치 창을 바로 띄우고, 아이폰·아이패드는 사파리에서 하는 법을 보인다.
// 아이폰 홈 화면 앱은 사파리와 쿠키가 따로라, 로그인한 뒤에 추가하라고 안내한다(추가할 때 쿠키가 옮겨 간다).
import { isExample } from '../api.js';
import Sheet from './Sheet.jsx';

export default function InstallSheet({ prompt, onClose }) {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // 아이패드 사파리는 맥처럼 알린다 — 터치로 가린다
  const notSafari = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) || !/Safari\//.test(ua); // 아이폰의 크롬 · 파이어폭스 · 앱 안 창(카톡 등): 사파리 공유 버튼이 없고 쿠키도 사파리와 따로
  return (
    <Sheet title="홈 화면에 추가" onClose={onClose}>
      {prompt ? (
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await prompt.prompt();
            onClose();
          }}
        >
          설치하기
        </button>
      ) : ios && notSafari ? (
        <p>사파리에서 이 주소를 열어 로그인한 뒤, 공유 버튼 → ‘홈 화면에 추가’를 눌러 주세요. 그래야 홈 화면 앱에도 로그인이 이어져요.</p>
      ) : ios ? (
        <p>사파리 공유 버튼 → ‘홈 화면에 추가’를 누르면 앱처럼 열려요. {isExample() ? '먼저 로그인한 뒤에 추가하면 홈 화면 앱에도 로그인이 이어져요.' : '지금처럼 로그인한 채로 추가하면 보통 홈 화면 앱에도 로그인이 이어져요.'}</p>
      ) : (
        <p>브라우저 메뉴(⋮) → ‘홈 화면에 추가’ 또는 ‘앱 설치’를 누르면 앱처럼 열려요. 맥 사파리는 파일 → ‘Dock에 추가’예요.</p>
      )}
    </Sheet>
  );
}
