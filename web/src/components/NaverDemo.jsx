// 네이버 캘린더 연결을 4단계 그림으로(11-23 02:28 사람 "어려워. etl이랑 비슷한 방식으로 안되나 어떻게든 더 쉽고 자동으로").
// 네이버는 바깥 앱이 일정을 읽는 공식 길이 '애플리케이션 비밀번호'(CalDAV) 하나뿐이라(공식 API는 일정 추가만) 그 길을 eTL 폰 그림처럼:
// ① '네이버에서 비밀번호 만들기' → 네이버 보안설정 ② 2단계 인증 '관리' → 애플리케이션 비밀번호 '직접 입력' Tachyon → '생성하기'
// ③ 나온 12자리 '복사' ④ Tachyon으로 돌아오면 복사한 비밀번호를 알아서 찾음 → 아이디 넣고 '연결'.
// 틀 · 훅 · 단계 단추는 TokenDemo · BookmarkletDemo와 같다('다음 단계'로만 넘어가고 단계 그림은 한 번 움직이고 멈춤). 그림은 aria-hidden.
// 그림 속 네이버 화면은 모양만 비슷하게 그린 것이다(네이버 화면을 베끼지 않음, 아이디 · 비밀번호 글자는 지어낸 것).
import { DemoControls } from './BookmarkletDemo.jsx';

export const NAVER_STEPS = 4;
const LABELS = ['네이버 열기', '비밀번호 만들기', '복사', '돌아와 연결'];

export default function NaverDemo({ demo }) {
  const { step, round } = demo;
  return (
    <div className="bm-demo">
      <div key={`${step}-${round}`} className={`bm-stage tk-stage nk${step}`} aria-hidden="true">
        <div className="tk-screen">
          <div className="tk-bar">
            <span className="b-tachyon">Tachyon</span>
            <span className="b-nid">nid.naver.com › 보안설정</span>
          </div>
          <div className="tk-sc sc-n0">
            <b className="tk-title">네이버 캘린더 연결</b>
            <span className="tk-btn n0-open">네이버에서 비밀번호 만들기</span>
          </div>
          <div className="tk-sc sc-n1">
            <b className="tk-title">보안설정</b>
            <span className="nv-row">2단계 인증</span>
            <span className="tk-btn line n1-manage">관리</span>
          </div>
          <div className="tk-sc sc-n2">
            <span className="tk-dlg">
              <b>애플리케이션 비밀번호 관리</b>
              <span className="tk-field n2-kind">
                <span className="k-a">종류 선택 ▾</span>
                <span className="k-b">직접 입력 ▾</span>
              </span>
              <span className="tk-field n2-name">
                <i>Tachyon</i>
              </span>
              <span className="tk-btn n2-make">생성하기</span>
            </span>
          </div>
          <div className="tk-sc sc-n3">
            <span className="tk-dlg">
              <b>생성된 비밀번호</b>
              <span className="n3-code">ABCD EFGH WXYZ</span>
              <span className="tk-btn line n3-copy">복사</span>
            </span>
            <span className="tk-toast">복사했어요</span>
          </div>
          <div className="tk-sc sc-n4">
            <span className="tk-found">복사한 비밀번호를 찾았어요(…WXYZ)</span>
            <span className="tk-field n4-id">
              <i>my_naver_id</i>
            </span>
            <span className="tk-btn n4-go">연결</span>
          </div>
          <div className="tk-sc sc-n5">
            <b className="tk-done">네이버 캘린더 연결됨 ✓</b>
            <span className="tk-sub">일정을 읽기만 하고 네이버 캘린더에 쓰지 않아요</span>
          </div>
          <span className="tk-tap" />
        </div>
      </div>
      <DemoControls demo={demo} labels={LABELS} />
    </div>
  );
}
