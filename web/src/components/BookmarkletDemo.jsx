// eTL 북마크 3단계 그림(11-23 01:33 사람 "3단계 다 애니메이션이나 뭐든 써서 시각화" → 01:57 "다음 챕터 버튼 누르면 다음으로 넘어가도록").
// EtlSheet '컴퓨터에서 한 번에'의 작은 브라우저 그림: ① 단추를 즐겨찾기 줄로 끌어다 놓기 ② eTL 열고 로그인 ③ eTL에서 그 북마크 누르기.
// 단계는 저절로 넘어가지 않는다 — 그 단계 그림이 한 번(3.6초) 움직이고 끝 모습에 멈춘다. '다음'을 눌러야 다음 단계, 단계 단추는 그 단계를 다시 튼다.
// 5초 안에 멈추니 멈춤 단추는 없다(WCAG 2.2.2). '동작 줄이기'면 처음부터 끝 모습(bmdemo.css).
// 그림은 꾸밈이라 화면 읽기에서는 숨기고(aria-hidden), 같은 설명은 EtlSheet의 화면 읽기용 글에 있다.
// 그림 속 eTL · 로그인 화면은 모양만 비슷하게 그린 것이다(학교 화면을 베끼지 않음, 글자는 지어낸 것).
import { useState } from 'react';

export const DEMO_STEP_MS = 3600;
export const DEMO_STEPS = 3;

/** 지금 단계(1~total) · 몇 번째 틀기(같은 단계를 다시 틀 때 그림을 새로 그린다) · 고르기 · 다음. 폰 토큰 그림(TokenDemo.jsx)도 같이 쓴다 */
export function useDemoStep(total = DEMO_STEPS) {
  const [at, setAt] = useState({ step: 1, round: 0 });
  const go = (step) => setAt((a) => ({ step, round: a.round + 1 }));
  return { step: at.step, round: at.round, total, go, next: () => go(at.step === total ? 1 : at.step + 1) };
}

/** 그림 아래 단계 단추들 + '다음 단계'(마지막엔 '처음부터') */
export function DemoControls({ demo, labels }) {
  const { step, total, go, next } = demo;
  return (
    <div className="bm-controls">
      {labels.map((label, i) => (
        <button key={label} type="button" className="bm-dot" aria-current={step === i + 1 ? 'step' : undefined} onClick={() => go(i + 1)}>
          <span className="num">{i + 1}</span> <span className="lbl">{label}</span>
        </button>
      ))}
      <button type="button" className="btn bm-next" onClick={next}>
        {step === total ? '처음부터' : '다음 단계'}
      </button>
    </div>
  );
}

const LABELS = ['끌어다 놓기', 'eTL 로그인', '북마크 누르기'];

function Cursor() {
  return (
    <svg className="bm-cursor" viewBox="0 0 16 22" width="16" height="22" aria-hidden="true">
      <path d="M1 1 L1 17 L5.2 13.2 L8 20 L11 18.8 L8.2 12.2 L14 12.2 Z" />
    </svg>
  );
}

export default function BookmarkletDemo({ demo }) {
  const { step, round } = demo;
  return (
    <div className="bm-demo">
      <div key={`${step}-${round}`} className={`bm-stage s${step}`} aria-hidden="true">
        <div className="bm-win">
          <div className="bm-tabs">
            <span className="bm-tab t-tachyon">Tachyon</span>
            <span className="bm-tab t-etl">eTL</span>
          </div>
          <div className="bm-addr">
            <span className="a-tachyon">tachyon.tachyon-project.workers.dev</span>
            <span className="a-etl">myetl.snu.ac.kr</span>
          </div>
          <div className="bm-marks">
            <span className="bm-slot">여기로 끌어다 놓기</span>
            <span className="bm-chip">★ Tachyon eTL 연결</span>
          </div>
          <div className="bm-page">
            {/* Tachyon: eTL 연결 창 */}
            <div className="sc sc-tachyon">
              <b>eTL 연결</b>
              <span className="bm-acts">
                <span className="bm-pill">Tachyon eTL 연결</span>
                <span className="bm-open">eTL 열기 ↗</span>
              </span>
            </div>
            {/* eTL 로그인(모양만) */}
            <div className="sc sc-login">
              <b>서울대 로그인</b>
              <span className="bm-field f-id">
                <i>2025-12345</i>
              </span>
              <span className="bm-field f-pw">
                <i>••••••••</i>
              </span>
              <span className="bm-btn">로그인</span>
            </div>
            {/* 로그인한 eTL(모양만) */}
            <div className="sc sc-etl">
              <b>대시보드</b>
              <span className="bm-course">미적분학</span>
              <span className="bm-course">유기화학</span>
              <span className="bm-course">글쓰기</span>
            </div>
            {/* 끝: eTL 탭은 그대로 두고 Tachyon 탭으로 돌아오면 연결됨 */}
            <div className="sc sc-done">
              <b>eTL 연결됨 ✓</b>
              <span>과제 · 공지 · 강의자료 · eTL 캘린더를 가져왔어요</span>
            </div>
          </div>
        </div>
        <span className="bm-ghost">Tachyon eTL 연결</span>
        <span className="bm-toast">✓ Tachyon에 연결됐어요</span>
        <Cursor />
      </div>
      <DemoControls demo={demo} labels={LABELS} />
    </div>
  );
}
