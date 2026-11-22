// eTL 북마크 3단계 움직이는 그림(11-23 사람 "이거 설명만으로는 어려워할 것 같음. 3단계 다 애니메이션이나 뭐든 써서 시각화 해서 보여줘").
// EtlSheet 'PC에서 한 번에' 위에 작은 브라우저 그림 하나: ① 단추를 즐겨찾기 줄로 끌어다 놓기 ② eTL 열고 로그인 ③ eTL에서 그 북마크 누르기.
// 단계마다 3.6초, 끝나면 잠깐 쉬고 다시. 아래 단계 글은 지금 그림과 같은 줄이 진해진다(useDemoStep → OneTouch).
// 그림은 꾸밈이라 화면 읽기에서는 숨기고(aria-hidden), 글 단계가 그대로 설명이다. 5초 넘게 움직이니 멈춤 단추(WCAG 2.2.2),
// '동작 줄이기'를 켠 사람에겐 처음부터 멈춘 채 단계 단추로 넘겨 본다(bmdemo.css가 각 단계의 끝 모습을 보여 줌).
// 그림 속 eTL · 로그인 화면은 모양만 비슷하게 그린 것이다(학교 화면을 베끼지 않음, 글자는 지어낸 것).
import { useEffect, useState } from 'react';

export const DEMO_STEP_MS = 3600;
const REST_MS = 1400; // 셋째 단계 뒤 쉬는 때

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 지금 단계(1~3) · 몇 번째 돌기(그림 다시 틀기용) · 멈춤 · 고르기 */
export function useDemoStep(enabled = true) {
  const [step, setStep] = useState(1);
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(() => !reduced());
  useEffect(() => {
    if (!playing || !enabled) return undefined;
    const t = setTimeout(
      () => {
        setStep((s) => (s === 3 ? 1 : s + 1));
        setRound((r) => r + 1);
      },
      step === 3 ? DEMO_STEP_MS + REST_MS : DEMO_STEP_MS,
    );
    return () => clearTimeout(t);
  }, [playing, enabled, step, round]);
  const jump = (n) => {
    setStep(n);
    setRound((r) => r + 1);
  };
  return { step, round, playing, toggle: () => setPlaying((p) => !p), jump };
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
  const { step, round, playing, toggle, jump } = demo;
  return (
    <div className="bm-demo">
      <div key={`${step}-${round}`} className={`bm-stage s${step}${playing ? '' : ' still'}`} aria-hidden="true">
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
              <span className="bm-pill">Tachyon eTL 연결</span>
              <span className="bm-open">eTL 열기 →</span>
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
            {/* 끝: Tachyon으로 돌아와 연결됨 */}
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
      <div className="bm-controls">
        {LABELS.map((label, i) => (
          <button key={label} type="button" className="bm-dot" aria-current={step === i + 1 ? 'step' : undefined} onClick={() => jump(i + 1)}>
            <span className="num">{i + 1}</span> {label}
          </button>
        ))}
        <button type="button" className="btn-text quiet bm-play" onClick={toggle} aria-label={playing ? '그림 멈추기' : '그림 움직이기'}>
          {playing ? '멈춤' : '보기'}
        </button>
      </div>
    </div>
  );
}
