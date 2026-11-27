// 메뉴(☰) — 11-27 사람 "메뉴들이 상당히 난잡해 … 최대한 간소화할 수 있는 건 줄이고, 트리 형태로 서랍장처럼 … 메뉴 순서도".
// 열한 줄이던 메뉴와 '나'(내 설정)에 흩어져 있던 설정을 서랍 넷 + 줄 둘로 묶었다(Drawer.jsx, 한 번에 서랍 하나만 열림):
//   연결 ▸ 캘린더 가져오기 · 학과 / eTL 연결 · 강의자료 / TT Wizard 시간표 / 구글 캘린더 동기화 · 폰에서 보기 / AI 앱 연결
//   알림 ▸ 아침 브리핑 · 마감 임박(앱) / eTL 새 소식 / 메신저에서 일정 찾기(안드로이드 앱)   — 예시 모드에서는 숨김
//   화면 ▸ 테마 / 오늘 화면 배치 바꾸기(넓은 화면 — 머리 줄에서 옮겨 옴) / 앱을 열면 어디부터 / 글자 크기 / 홈 화면에 추가(설치 안 했을 때)
//   사용법 보기 · 의견 보내기 · 개발자 보기(개발자 기기만)
//   계정 ▸ 로그아웃(예시 끝내기) / 계정 지우기   — 머리에 로그인한 계정
// 끊긴 연결이 있거나 아직 아무것도 잇지 않았으면 '연결' 서랍을 열어 둔다. 글(이름)은 라이팅 세션이 다듬는다(프로젝트 문서 Tachyon_라이팅_스킬.md) — 여기서는 자리와 순서만.
import Drawer from './Drawer.jsx';
import { AlertRows, ScreenRows, hasAlerts } from './MeSheet.jsx';
import Sheet from './Sheet.jsx';

const tag = (text) => text && <span className={text === '끊김' ? 'menu-state bad' : 'menu-state'}>{text}</span>;

// state = { feeds, etl, gcal } 메뉴 줄 오른쪽 상태('끊김' · '연결됨' · 'N개 연결됨' · '')
// onOpen(kind) = 창 열기('etl' · 'ttw' · 'calendar' · 'ai' · 'theme' · 'feedback' · 'delete')
// admin = 이 기기에서 개발자 합계를 받은 적이 있음 → 줄 '개발자 보기'(AdminSheet.jsx)
// onArrange = 오늘 쪽 위젯 배치 바꾸기(넓은 화면에서만 넘긴다 — 좁은 화면은 한 줄로 쌓여 고를 배치가 없다)
export default function MenuSheet({ example, email, state, admin = false, canInstall, onInstall, onSetup, onOpen, onArrange, onGuide, onLogout, onNews, onClose }) {
  const states = Object.values(state);
  const broken = states.includes('끊김');
  const none = !example && states.every((s) => !s);
  return (
    <Sheet title="메뉴" onClose={onClose}>
      <div className="drawers">
        <Drawer title="연결" note={broken ? '끊김' : null} bad={broken} open={broken || none} group="menu">
          <div className="menu-list">
            {/* 11-28 첫사용자: '캘린더와 학과' · '구글 캘린더와 폰 캘린더'가 둘 다 캘린더라 애플 · 네이버가 어디 있는지 몰랐다 → 첫 설정과 같은 목록이 첫 줄 */}
            <button type="button" onClick={onSetup}>
              캘린더 연결 · 학과(eTL · 구글 · 애플 · 네이버)
              {tag(state.feeds)}
            </button>
            <button type="button" onClick={() => onOpen('etl')}>
              eTL 과제 · 공지 · 강의자료
              {tag(state.etl)}
            </button>
            <button type="button" onClick={() => onOpen('ttw')}>
              수업 시간표 가져오기(TT Wizard)
            </button>
            <button type="button" onClick={() => onOpen('calendar')}>
              구글 · 폰 캘린더 주고받기
              {tag(state.gcal)}
            </button>
            <button type="button" onClick={() => onOpen('ai')}>
              AI 앱에서 쓰기(Claude, ChatGPT, Gemini)
            </button>
          </div>
        </Drawer>
        {hasAlerts() && (
          <Drawer title="알림" group="menu">
            <AlertRows onNews={onNews} />
          </Drawer>
        )}
        <Drawer title="화면" group="menu">
          <div className="menu-list">
            <button type="button" onClick={() => onOpen('theme')}>
              테마
            </button>
            {onArrange && (
              <button type="button" onClick={onArrange}>
                오늘 화면 배치 바꾸기
              </button>
            )}
          </div>
          <ScreenRows />
          {canInstall && (
            <div className="menu-list">
              <button type="button" className="act" onClick={onInstall}>
                홈 화면에 추가
              </button>
            </div>
          )}
        </Drawer>
        <div className="menu-list">
          <button type="button" onClick={onGuide}>
            사용법 보기
          </button>
          <button type="button" onClick={() => onOpen('feedback')}>
            의견 보내기
          </button>
          {/* 개발자 계정으로 합계를 한 번 받은 기기에만(api.js adminSeen, 처음은 /?admin) */}
          {admin && (
            <button type="button" onClick={() => onOpen('admin')}>
              개발자 보기
            </button>
          )}
        </div>
        {/* 어느 구글 계정으로 들어왔는지(학교 계정인지) 서랍 머리에서 보인다 */}
        <Drawer title="계정" sub={example ? '예시 자료로 보는 중' : email} group="menu">
          <div className="menu-list">
            <button type="button" className="act" onClick={onLogout}>
              {example ? '예시 끝내기' : '로그아웃'}
            </button>
            <button type="button" className="danger" onClick={() => onOpen('delete')}>
              계정 삭제
            </button>
          </div>
        </Drawer>
      </div>
    </Sheet>
  );
}
