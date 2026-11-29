// 하루 고리: 한 바퀴가 오늘 하루(0–24시, 맨 위가 0시)이고 입자 하나하나가 시간 조각이다. 모양은 테마에 따라 셋(themeName.js).
//  - 그림 테마(태양계 · 오선지 · 뉴모피즘): 테마마다 그린 고리(components/art, 맨 아래 DayRing).
//  - 기본(③ 바우하우스와 나머지 테마): 입자 없이 면(띠)으로만 가른다(11-14 피드백 "바우하우스 테마 고리는 입자 빼고 면으로만").
//    파랑 면 = 수업, 먹 면 = 내 일정(달력·메모), 노랑 면 = 할 일을 넣어 본 자리, 옅은 바탕 = 빈 시간, 지난 시간은 흐리게, 붉은 금 = 지금.
//  - 입자 테마('입자 밤'·'입자 낮'): 시연 9판의 하루 고리 그대로 — 과목 색 입자, 넣어 본 자리의 섬유, 흰 타키온(아래 ParticleRing, 모양은 nine.css).
// 붙어 보이는 구간은 경계에 바탕색 금(디자인 ④), 같은 모양끼리는 번갈아 속을 뒤집는다(ringRuns, 사람 11-13 "분간이 안 됨").
// 색 구간을 누르면 onPick(key). 가운데 글자는 children으로 받는다.
// 같은 내용이 옆의 타임라인·할 일 목록에 글자로 있어서 그림은 화면 읽기에서 뺀다(aria-hidden).
import { WAKE, hm } from '../slots.js';
import { PARTICLE_THEMES, tint, useThemeName } from '../themeName.js';
import { RINGS as ART } from './art/index.js';
import { ringRuns } from './art/common.jsx';

const MID = 84; // 누르는 띠의 가운데 반지름
const FRAME = 114; // 바깥 테(사람 11-11 23:34 'B')

// 붙어 보이는 구간 가르기(seps = `.ring line.sep` 바탕색 금, alt = 같은 겉모양끼리 번갈아 속을 뒤집을 key, 디자인 가이드 '11-13' ④).
// 계산은 art/common.jsx(그림 고리와 한 벌 — 순환 import를 피해 거기 둠)
export { ringRuns };

// 하루 가운데 f(0~1) 지점, 반지름 rad인 곳의 좌표
function point(rad, f) {
  const a = f * 2 * Math.PI - Math.PI / 2;
  return [rad * Math.cos(a), rad * Math.sin(a)].map((v) => v.toFixed(1));
}

// 하루 경계: 0시(맨 위)에만 진한 금(11-14 피드백 '12시 정각은 까만 선으로 경계'). 낮 12시(맨 아래) 금은 뺐다(사람 11-15 16:46 "12시 부분은 검은 막대 없애줘").
// 모양은 .ring line.day-edge — 바탕이 어두운 테마는 먹 대신 그 테마의 가장 진한 글자색.
function DayEdges({ r0 = 60, r1 = 112 }) {
  return <line className="day-edge" x1={point(r0, 0)[0]} y1={point(r0, 0)[1]} x2={point(r1, 0)[0]} y2={point(r1, 0)[1]} />;
}

// 바깥 점 = 아직 정리 안 된 메모(적은 시각 자리, 결정 '하루 고리' 11-13). 누르는 일은 고리 밑 글 단추가 한다(피드백 16 '고리를 딱히 누르지 않음')
function Loose({ loose = [] }) {
  return (
    <g className="loose">
      {loose.map((m, i) => {
        const [x, y] = point(121, m / 1440);
        return <circle key={i} cx={x} cy={y} r="3.4" />;
      })}
    </g>
  );
}

// from~to(분) 구간을 따라가는 호
function arcPath({ from, to }) {
  const a = from / 1440;
  const b = Math.min(to / 1440, a + 0.999);
  return `M${point(MID, a)}A${MID} ${MID} 0 ${b - a > 0.5 ? 1 : 0} 1 ${point(MID, b)}`;
}

// 하루 둘레 위 두 분 사이(0~720, 그림 고리 art/common.jsx gap과 같은 셈)
const apart = (a, b) => Math.abs(((((a - b) % 1440) + 1440 + 720) % 1440) - 720);
// 바깥 메모 점과 30분 안에 있는 시각 글자는 뺀다(점이 글자를 덮어 '2●4시'로 보였음 — 그림 고리 HourLabels와 같게)
const nearLoose = (h, loose = []) => loose.some((m) => apart(h * 60, m) < 30);

// 눈금과 3시간마다 시각 글자(지금 시각 글자 · 바깥 메모 점과 겹치는 숫자는 뺀다)
function Ticks({ now, loose }) {
  return Array.from({ length: 24 }, (_, h) => {
    const [x1, y1] = point(109, h / 24);
    const [x2, y2] = point(111, h / 24);
    const [tx, ty] = point(127, h / 24); // 눈금 끝(111)에서 글자가 떨어지게
    const nearNow = Math.abs(((h / 24 - now + 1.5) % 1) - 0.5) * 24 < 1.2;
    return (
      <g key={h}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        {h % 3 === 0 && !nearNow && !nearLoose(h, loose) && (
          <text x={tx} y={ty}>
            {h || 24}시
          </text>
        )}
      </g>
    );
  });
}

function ShapeRing({ arcs, nowMin, sel, onPick, loose, children }) {
  const now = nowMin / 1440;
  const { alt, seps } = ringRuns(arcs);
  const on = arcs.some((a) => a.key === sel); // 고른 할 일을 끝내 띠가 없어지면 흐리게 두지 않는다
  return (
    <div className="ring-wrap">
      <svg className={on ? 'ring has-sel' : 'ring'} viewBox="-136 -136 272 272" aria-hidden="true">
        {/* 바깥 테: 눈금 바깥 가는 선 하나(사람 11-11 23:34 'B'), 입자보다 먼저 */}
        <circle className="frame" r={FRAME} />
        <circle className="track" r={MID} />
        <path className="sleep-band" d={arcPath({ from: 0, to: WAKE * 60 })} />
        {arcs.map((a) => (
          <path key={a.key} className={`band ${a.kind}${alt.has(a.key) ? ' alt' : ''}${a.key === sel ? ' on' : ''}`} d={arcPath(a)} />
        ))}
        {/* 지난 시간은 바탕색 덮개로 흐리게(입자 대신 면) */}
        {nowMin > 0 && <path className="past-veil" d={arcPath({ from: 0, to: nowMin })} />}
        {/* 붙어 보이는 두 구간 사이 바탕색 금(디자인 ④): 띠·입자를 그린 뒤, 눈금 앞 */}
        {seps.map((m) => (
          <line key={`sep${m}`} className="sep" x1={point(60, m / 1440)[0]} y1={point(60, m / 1440)[1]} x2={point(108, m / 1440)[0]} y2={point(108, m / 1440)[1]} />
        ))}
        <Ticks now={now} loose={loose} />
        <DayEdges />
        {/* 지금 선: 같은 자리에 바탕색 테(now-halo)를 먼저 그어 어떤 띠·입자 위에서도 보이게 */}
        <line className="now-halo" x1={point(60, now)[0]} y1={point(60, now)[1]} x2={point(108, now)[0]} y2={point(108, now)[1]} />
        <line className="now" x1={point(60, now)[0]} y1={point(60, now)[1]} x2={point(108, now)[0]} y2={point(108, now)[1]} />
        <text className="now" x={point(128, now)[0]} y={point(128, now)[1]}>
          {hm(nowMin)}
        </text>
        <Loose loose={loose} />
        {/* 누름 띠는 긴 것부터 — 짧은 일정이 위에 와서 겹쳐도 고를 수 있다(11-29 점검: 겹친 일정 4개는 못 골랐다) */}
        {[...arcs]
          .sort((x, y) => y.to - y.from - (x.to - x.from))
          .map((a) => (
            <path key={a.key} className="hit" d={arcPath(a)} onClick={() => onPick(a.key)} />
          ))}
      </svg>
      <div className="ring-mid">{children}</div>
    </div>
  );
}

// ── 입자 테마 = 시연 9판의 하루 고리 그대로(dhsrua555 시안, 사람 11-13 01:48 "입자에서는 시안 9판의 요소들이 그대로").
// 입자 다섯 겹(작은 점), 일정 · 넣어 본 자리에 든 입자만 과목 색(tint)으로, 넣어 본 자리는 안쪽 마디로 모이는 섬유,
// 지금 = 고리 바깥 흰 타키온과 꼬리(.ty), 가운데 숨 쉬는 빛(--sc = 고른 것의 색). 모양은 nine.css.
const NINE = [[66, 40, 1], [75, 46, 1.2], [84, 52, 1.4], [93, 58, 1.6], [102, 64, 1.8]];

// 추천 자리의 섬유: 바깥 입자 띠(62)에서 안쪽 마디(41)로 휘어 들어가는 다섯 가닥(k = 0 … 1), 가운데(0.5)를 점이 타고 돈다
const P = (rad, f) => point(rad, f).join(' ');
const fiber = (a, k) => {
  const x = a.from / 1440;
  const d = (a.to - a.from) / 1440;
  const m = x + d / 2;
  return `M${P(62, x + d * k)} Q${P(55, m + d * (k - 0.5) * 0.5)} ${P(41, m)}`;
};

function ParticleRing({ arcs, nowMin, sel, onPick, loose = [], children }) {
  const now = nowMin / 1440;
  const picked = arcs.find((a) => a.key === sel);
  const groups = new Map(arcs.map((a) => [a.key, []]));
  const rest = [];
  for (const [rad, n, r] of NINE) {
    for (let j = 0; j < n; j++) {
      const f = (j + (n % 4) / 4) / n;
      const min = f * 1440;
      const arc = arcs.find((a) => min >= a.from && min < a.to);
      const [cx, cy] = point(rad, f);
      const cls = `${min < WAKE * 60 ? 'z' : ''}${min < nowMin ? ' p' : ''}`.trim() || undefined;
      (arc ? groups.get(arc.key) : rest).push(<circle key={`${rad}-${j}`} className={cls} cx={cx} cy={cy} r={r} />);
    }
  }
  const slotPicked = picked?.kind === 'slot';
  const knot = picked ? point(41, (picked.from + picked.to) / 2880) : null; // 섬유가 모이는 안쪽 마디
  return (
    <div className="ring-wrap nine" style={{ '--sc': picked ? tint(picked.title) : 'var(--vi)' }}>
      {/* 바탕 고리: 고른 것과 상관없이 늘 같은 그림(11-19 렉 — 고를 때마다 빛 번짐 입자 수백 개가 0.45초 동안 매 장면 다시 그려졌다) */}
      <svg className="ring day" viewBox="-120 -120 240 240" aria-hidden="true">
        <g className="bg">{rest}</g>
        {arcs.map((a) => (
          <g key={a.key} className={a.kind === 'slot' ? 'sg' : 'eg'} style={{ '--c': tint(a.title) }}>
            {groups.get(a.key)}
          </g>
        ))}
        {Array.from({ length: 24 }, (_, h) => {
          const [x1, y1] = point(108, h / 24);
          const [x2, y2] = point(h % 3 ? 109.5 : 111.5, h / 24);
          return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} />;
        })}
        {[0, 3, 6, 9, 12, 15, 18, 21]
          .filter((h) => Math.abs(h - nowMin / 60) > 0.8 && Math.abs(h + 24 - nowMin / 60) > 0.8 && !nearLoose(h, loose))
          .map((h) => {
            const [x, y] = point(119, h / 24);
            return (
              <text key={h} x={x} y={y}>
                {h || 24}시
              </text>
            );
          })}
        <DayEdges r0={58} r1={112} />
        <text className="nw" x={point(119, now)[0]} y={point(119, now)[1]}>
          {hm(nowMin).padStart(5, '0')}
        </text>
        {/* 바깥 점 = 정리 안 된 메모(적은 시각 자리), 9판의 떠 있는 메모 입자 모양 */}
        {loose.map((m, i) => {
          const [x, y] = point(127, m / 1440);
          return (
            <g key={i} className="fl">
              <circle className="fo" cx={x} cy={y} r="5.5" />
              <circle className="fd" cx={x} cy={y} r="2.4" />
            </g>
          );
        })}
        {/* 누름 띠는 긴 것부터 — 짧은 일정이 위에 와서 겹쳐도 고를 수 있다(11-29 점검: 겹친 일정 4개는 못 골랐다) */}
        {[...arcs]
          .sort((x, y) => y.to - y.from - (x.to - x.from))
          .map((a) => (
            <path key={a.key} className="hit" d={arcPath(a)} onClick={() => onPick(a.key)} />
          ))}
      </svg>
      {/* 고른 것: 커진 입자 · 센 빛 · (추천 자리면) 섬유와 타고 도는 점을 따로 얇은 그림에 얹어 떠오르게(합성기만 움직임). 바꾸면 새로 떠오른다 */}
      {picked && (
        <svg key={picked.key} className="ring live" viewBox="-120 -120 240 240" aria-hidden="true">
          <g className={`${slotPicked ? 'sg' : 'eg'} on`} style={{ '--c': tint(picked.title) }}>
            {groups.get(picked.key)}
            {slotPicked && [0, 0.25, 0.5, 0.75, 1].map((k) => <path key={k} className="fb" d={fiber(picked, k)} />)}
            {slotPicked && <circle className="nd" cx={knot[0]} cy={knot[1]} r="1.5" />}
            {slotPicked && (
              <g>
                <circle className="pl-halo" r="3.2" />
                <circle className="pl" r="1.4" />
                <animateMotion dur="1.6s" repeatCount="indefinite" path={fiber(picked, 0.5)} />
              </g>
            )}
          </g>
        </svg>
      )}
      <i className="ty day" style={{ transform: `rotate(${now * 360}deg)` }} />
      <div className="ring-mid">{children}</div>
    </div>
  );
}

// arcs = [{ key, from, to, kind }] (분, kind = timetable | ics | memo | slot), loose = 정리 안 된 메모를 적은 분들
// 그림 테마(태양계 · 오선지 · 뉴모피즘, 사람 11-13 02:47)는 그 테마의 고리(components/art)를 쓴다.
export default function DayRing({ loose = [], ...rest }) {
  const theme = useThemeName();
  // 방금 적은 메모 점은 지금 시각 글자를 덮는다('●24') → 지금에서 30분 안의 점은 그리지 않는다(11-28 친절 점검). 개수는 고리 밑 '메모 N개 정리'가 센다
  const props = { ...rest, loose: loose.filter((m) => apart(m, rest.nowMin) >= 30) };
  const Art = ART.find((r) => r.name === theme)?.Ring;
  const particles = PARTICLE_THEMES.has(theme);
  if (Art) return <Art {...props} />;
  return particles ? <ParticleRing {...props} /> : <ShapeRing {...props} />;
}
