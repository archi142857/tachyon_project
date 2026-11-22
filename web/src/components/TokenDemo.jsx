// 폰 브라우저의 eTL 토큰 넣기를 4단계 그림으로(11-23 사람 "모바일에서 처음 열면 etl 어떻게 쉽게 연결함?" — PC 북마크 그림과 같은 모양,
// 01:57 "다음 챕터 버튼 누르면 다음으로" · "세 줄 설명 … 그냥 버튼만"을 폰에도). EtlSheet ConnectForm의 단계 글 줄 대신.
// ① 'eTL 열어 토큰 만들기' → ② eTL 설정 '+ 새 액세스 토큰' → 용도 'Tachyon' → '토큰 생성' → ③ 나온 토큰 길게 눌러 복사
// → ④ Tachyon 탭으로 돌아오면 '복사한 eTL 토큰을 찾았어요' → '이 토큰으로 연결'.
// 단계는 '다음 단계'로만 넘어가고 그 단계 그림은 한 번 움직이고 멈춘다(BookmarkletDemo와 같은 훅 · 단추). 그림은 aria-hidden — 같은 설명은 화면 읽기용 글로.
// 그림 속 eTL 화면은 모양만 비슷하게 그린 것이다(학교 화면을 베끼지 않음, 토큰 글자는 지어낸 것).
import { DemoControls } from './BookmarkletDemo.jsx';

export const TOKEN_STEPS = 4;
const LABELS = ['eTL 열기', '토큰 만들기', '복사', '돌아와 연결'];

export default function TokenDemo({ demo }) {
  const { step, round } = demo;
  return (
    <div className="bm-demo">
      <div key={`${step}-${round}`} className={`bm-stage tk-stage k${step}`} aria-hidden="true">
        <div className="tk-screen">
          <div className="tk-bar">
            <span className="b-tachyon">Tachyon</span>
            <span className="b-etl">myetl.snu.ac.kr › 설정</span>
          </div>
          {/* Tachyon: eTL 연결 창 */}
          <div className="tk-sc sc-t1">
            <b className="tk-title">eTL 연결</b>
            <span className="tk-btn t1-open">eTL 열어 토큰 만들기</span>
          </div>
          {/* eTL 설정(모양만) */}
          <div className="tk-sc sc-e1">
            <b className="tk-title">설정</b>
            <span className="tk-sec">승인된 통합</span>
            <span className="tk-btn line e1-new">+ 새 액세스 토큰</span>
          </div>
          {/* 새 토큰 만들기(모양만) */}
          <div className="tk-sc sc-e2">
            <span className="tk-dlg">
              <b>새 액세스 토큰</b>
              <span className="tk-lab l-purpose">용도</span>
              <span className="tk-field f-purpose">
                <i>Tachyon</i>
              </span>
              <span className="tk-btn e2-make">토큰 생성</span>
            </span>
          </div>
          {/* 나온 토큰(지어낸 글자) */}
          <div className="tk-sc sc-e3">
            <span className="tk-dlg">
              <b>토큰</b>
              <span className="tk-field f-token">1234~Tk7qWm2xAbCd…</span>
              <span className="tk-copy">복사</span>
            </span>
            <span className="tk-toast">복사했어요</span>
          </div>
          {/* Tachyon으로 돌아옴: 복사한 토큰을 알아서 찾음 */}
          <div className="tk-sc sc-t2">
            <span className="tk-found">복사한 eTL 토큰을 찾았어요(…AbCd)</span>
            <span className="tk-btn t2-go">이 토큰으로 연결</span>
          </div>
          <div className="tk-sc sc-t3">
            <b className="tk-done">eTL 연결됨 ✓</b>
            <span className="tk-sub">과제 · 공지 · 강의자료 · eTL 캘린더를 가져왔어요</span>
          </div>
          <span className="tk-tap" />
        </div>
      </div>
      <DemoControls demo={demo} labels={LABELS} />
    </div>
  );
}
