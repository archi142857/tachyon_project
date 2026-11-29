// 메뉴(☰) — 11-27 사람 "메뉴들이 상당히 난잡해 … 최대한 간소화할 수 있는 건 줄이고, 트리 형태로 서랍장처럼 … 메뉴 순서도".
// 열한 줄이던 메뉴와 '나'(내 설정)에 흩어져 있던 설정을 서랍 넷 + 줄 둘로 묶었다(Drawer.jsx, 한 번에 서랍 하나만 열림):
//   연결 ▸ eTL / 구글 캘린더(주고받기 · 폰에서 보기) / 애플 · 네이버 캘린더 · 학과 / 수업 시간표(TT Wizard) / AI 앱 — 서비스 하나에 줄 하나(11-28)
//   알림 ▸ 아침 브리핑 · 마감 임박(앱) / eTL 새 소식 / 메신저에서 일정 찾기(안드로이드 앱)   — 예시 모드에서는 숨김
//   화면 ▸ 테마 / 오늘 화면 배치 바꾸기(넓은 화면 — 머리 줄에서 옮겨 옴) / 앱을 열면 어디부터 / 글자 크기 / 홈 화면에 추가(설치 안 했을 때)
//   사용법 보기 · 의견 보내기 · 개발자 보기(개발자 기기만)
//   계정 ▸ 로그아웃(예시 끝내기) / 계정 지우기   — 머리에 로그인한 계정
// 끊긴 연결이 있거나 아직 아무것도 잇지 않았으면 '연결' 서랍을 열어 둔다. 글(이름)은 라이팅 세션이 다듬는다(프로젝트 문서 Tachyon_라이팅_스킬.md) — 여기서는 자리와 순서만.
import Drawer from './Drawer.jsx';
import { AlertRows, ScreenRows, hasAlerts } from './MeSheet.jsx';
import Sheet from './Sheet.jsx';

const Row = ({ name, sub }) => (
  <span className="menu-name">
    {name}
    <span className="inbox-sub">{sub}</span>
  </span>
);
const tag = (text) => text && <span className={text === '끊김' ? 'menu-state bad' : 'menu-state'}>{text}</span>;

// state = { feeds, etl, gcal } 메뉴 줄 오른쪽 상태('끊김' · '연결됨' · 'N개 연결됨' · '')
// onOpen(kind) = 창 열기('etl' · 'ttw' · 'calendar' · 'ai' · 'theme' · 'feedback' · 'delete')
// admin = 이 기기에서 개발자 합계를 받은 적이 있음 → 줄 '개발자 보기'(AdminSheet.jsx)
// onArrange = 오늘 쪽 위젯 배치 바꾸기(넓은 화면에서만 넘긴다 — 좁은 화면은 한 줄로 쌓여 고를 배치가 없다)
// 마지막으로 연 서랍 — 메뉴에서 연 창을 닫고 메뉴로 돌아오면 그 서랍이 다시 열려 있다(11-29)
let lastDrawer = null;
const drawer = (title) => ({ open: lastDrawer === title, onOpened: () => (lastDrawer = title) });

export default function MenuSheet({ example, email, state, admin = false, canInstall, onInstall, onSetup, onOpen, onArrange, onGuide, onLogout, onNews, onClose }) {
  const states = Object.values(state);
  const broken = states.includes('끊김');
  const none = !example && states.every((s) => !s);
  return (
    <Sheet title="메뉴" className="menu-sheet" onClose={onClose}>
      <div className="drawers">
        <Drawer title="연결" note={broken ? '끊김' : null} bad={broken} group="menu" {...drawer('연결')} open={broken || none || lastDrawer === '연결'}>
          <div className="menu-list">
            {/* 11-28 첫사용자 시험 2: eTL · 구글이 두 줄씩(‘캘린더 연결 · 학과(eTL · 구글 …)’과 따로) 있어 어디를 눌러야 할지 몰랐다 → 서비스 하나에 줄 하나, 밑에 무엇이 되는지 */}
            <button type="button" onClick={() => onOpen('etl')}>
              <Row name="eTL" sub="과제 · 공지 · 강의자료 · 수업 일정" />
              {tag(state.etl)}
            </button>
            <button type="button" onClick={() => onOpen('calendar')}>
              <Row name="구글 캘린더" sub="주고받기 · 폰 캘린더에도 보이기" />
              {tag(state.gcal)}
            </button>
            <button type="button" onClick={onSetup}>
              <Row name="애플 · 네이버 캘린더 · 학과" sub="캘린더 주소 붙이기 · 학과에 맞는 활동" />
              {tag(state.feeds)}
            </button>
            <button type="button" onClick={() => onOpen('ttw')}>
              <Row name="수업 시간표" sub="TT Wizard에서 가져오기" />
            </button>
            <button type="button" onClick={() => onOpen('ai')}>
              <Row name="AI 앱" sub="Claude · ChatGPT · Gemini에서 내 일정 쓰기" />
            </button>
          </div>
        </Drawer>
        {hasAlerts() && (
          <Drawer title="알림" group="menu" {...drawer('알림')}>
            <AlertRows onNews={onNews} onEtl={() => onOpen('etl')} />
          </Drawer>
        )}
        <Drawer title="화면" group="menu" {...drawer('화면')}>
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
        <Drawer title="계정" sub={example ? '예시 자료로 보는 중' : email} group="menu" {...drawer('계정')}>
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
