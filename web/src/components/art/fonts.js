// 그림 테마의 글꼴(앱 안에 싣는다, 바깥 글꼴 주소를 부르지 않음). 모두 SIL OFL 1.1, @fontsource에서.
// 글꼴 파일은 그 글자를 처음 그릴 때만 받는다(한글은 글자 조각마다 나뉘어 있음). 테마를 안 고르면 받지 않는다.
//  태양계 = 함렛(제목 · 이름 · 숫자) + Cinzel(로딩 화면 글자)   오선지 = 본명조 + DM Serif Display(숫자 · 로딩 화면 글자) + Noto Music(음표)
//  뉴모피즘 = 프리텐다드(이미 있음) + Nunito(로딩 화면 글자). 로딩 화면 = loader.css, 로고는 글꼴 없이 선(Logo.jsx)
import '@fontsource-variable/hahmlet';
import '@fontsource-variable/cinzel';
import '@fontsource-variable/noto-serif-kr';
import '@fontsource/dm-serif-display/400-italic.css';
import '@fontsource/noto-music';
import '@fontsource-variable/nunito';
