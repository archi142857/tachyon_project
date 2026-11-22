// 처음 길잡이 4장(사람 피드백 9 '튜토리얼 다시 넣기', 8 '앱 사용 목적'). 문구 docs/tachyon/앱_소개_문구.md, 모양 디자인 ⑧, 그림 docs/tachyon/디자인/길잡이/.
// 처음 대시보드를 열 때 한 번(이 기기), 메뉴 '사용법 보기'로 다시. 옆으로 밀면 카드가 손가락을 따라오다 넘어간다(11-14 피드백 '스와이프').
import { useRef, useState } from 'react';
import pic1 from '../assets/guide/guide1.svg';
import pic2 from '../assets/guide/guide2.svg';
import pic3 from '../assets/guide/guide3.svg';
import pic4 from '../assets/guide/guide4.svg';
import Sheet from './Sheet.jsx';

const SEEN = 'tachyon_guide_seen';
export const guideSeen = () => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return true; // 저장이 막힌 브라우저에서 매번 뜨지 않게
  }
};

const CARDS = [
  [pic1, '적기만 하세요', ['아래 칸에 아무렇게나 적으면 돼요. 예: ‘내일 3시 팀플 2동’, ‘과제 3장까지 금요일’.', '일정이면 달력에, 할 일이면 할 일에 넣을지 바로 물어봐요.']],
  [pic2, '수업 · 과제를 한곳에', ['eTL · 구글 캘린더 · TT Wizard를 연결하면 수업 · 과제 · 마감이 자동으로 들어와요.', '메뉴에서 언제든 연결할 수 있어요(하지 않아도 돼요).']],
  // 고리 모양은 테마마다 달라서(띠 · 입자 · 행성 · 음표 · 점토) 어느 테마에서도 맞는 말로
  [pic3, '하루 고리로 한눈에', ['동그라미 하나가 오늘 24시간이에요.', '수업 · 내 일정 · 추천 시간 · 지금을 색 · 모양으로 나눠 보여 줘요.', '빈 시간에 할 일 시간을 추천해요. 마음에 들면 넣고, 아니면 다른 시간을 골라요.']],
  [pic4, '같이 쓰면 더 쉬워요', ['친구 · 그룹을 만들면 다 같이 빈 시간을 찾아 줘요. 다른 사람에게는 내 일정이 ‘바쁨’으로만 보여요.']],
];

export default function GuideSheet({ onClose }) {
  const [i, setI] = useState(0);
  const x0 = useRef(null);
  const [pic, title, lines] = CARDS[i];
  const last = i === CARDS.length - 1;
  const close = () => {
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      // 못 적으면 다음에 한 번 더 뜬다
    }
    onClose();
  };
  const go = (d) => setI((n) => Math.min(CARDS.length - 1, Math.max(0, n + d)));
  // 키보드: 단추에서 ←/→로 앞뒤 장(밀기를 못 쓰는 사람도 앞 장으로 돌아가게)
  const onKey = (e) => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };
  const [dx, setDx] = useState(0); // 미는 중인 거리(px). 더 갈 카드가 없는 쪽은 1/3만 따라온다
  const move = (e) => {
    if (x0.current === null) return;
    if (e.pointerType === 'mouse' && !e.buttons) return end(); // 뗀 것을 못 받았으면(맥 문맥 메뉴) 끝낸다
    const d = e.clientX - x0.current;
    setDx((d > 0 && i === 0) || (d < 0 && last) ? d / 3 : d);
  };
  const end = () => {
    if (x0.current === null) return;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    x0.current = null;
    setDx(0);
  };

  return (
    <Sheet title={`사용법 ${i + 1}/${CARDS.length}`} onClose={close} front className="guide">
      <div
        className={`guide-swipe${dx ? ' moving' : ''}`}
        style={{ transform: `translateX(${dx}px)`, opacity: 1 - Math.min(0.5, Math.abs(dx) / 400) }}
        aria-live="polite"
        onPointerDown={(e) => {
          if (e.button !== 0) return; // 오른쪽 단추 등은 밀기가 아니다
          x0.current = e.clientX;
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <img className="guide-pic" src={pic} alt="" draggable={false} />
        <h3>{title}</h3>
        <ul>
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
      {/* 점 = 장 고르기: 밀지 않고 한 번 눌러 앞 장으로도 간다. 점 모양(.guide-dots i)을 그대로 두려고 <button> 대신 role */}
      <div className="guide-dots" role="group" aria-label="장 고르기" onKeyDown={onKey}>
        {CARDS.map((c, n) => (
          <i
            key={c[1]}
            className={n === i ? 'on' : undefined}
            role="button"
            tabIndex={0}
            aria-label={`${n + 1}장`}
            aria-current={n === i ? 'step' : undefined}
            onClick={() => setI(n)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setI(n))}
          />
        ))}
      </div>
      <div className="guide-actions" onKeyDown={onKey}>
        <button type="button" className="btn-text quiet" onClick={close}>
          건너뛰기
        </button>
        {/* 열면 초점이 여기로(닫기가 아니라): Enter는 다음 장, ←/→도 바로 듣는다 */}
        <button type="button" className="btn" onClick={last ? close : () => go(1)} data-autofocus>
          {last ? '시작하기' : '다음'}
        </button>
      </div>
    </Sheet>
  );
}
