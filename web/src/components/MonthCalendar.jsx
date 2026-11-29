// 월 달력(11-11 사람 "달력이 왜 3주만 보이는지.. 전체 다 보여야지"): 그 달 1일이 든 주 월요일부터 6주.
// 칸마다 날짜 · 밀도 고리 · 마감(시각 먼저) · 일정 몇 개, 넘치면 '+N'. 칸을 누르면 그날부터 주간 달력으로.
// 앞날부터 이어지는 일정은 시작 대신 '~끝 시각'(그날 끝나면), 더 이어지면 시각 없이.
// 모든 테마가 같은 칸(사람 11-15 16:52, 기본 테마 기준): 날짜 · 밀도 고리 · 시각 붙은 줄, 칸 밑에 로고 모양 한 줄(.dp, trail1128.css).
// 11-28 사람 "저 재생바처럼 생긴 거 타키온 로고 모양으로 바꿔주고, 지나온 날짜들 전체에 궤적을 그려줘. 앞으로 남은 날들에는 전부 남겨두고.
//   하루 단위로 궤적, 진행 중, 남은 거 나눠놓고, 진행 중인 것만 시간에 따라 변하게": 하루에 로고 하나 — 점이 그날 0시(왼쪽 벽)에서 나와
//   오른쪽으로 가며 띠를 남긴다. 지난날 = 띠만 끝까지(점은 지나감), 오늘 = 지금까지 띠 + 빨간 점(1분마다 useNow), 남은 날 = 없음.
//   같은 날 02:12 사람 "아 이게 아니지 다 이어져야지 저게": 칸마다 따로 그리던 띠를 주(줄)마다 하나로(trailRows → .mtrail) — 칸 사이 틈까지
//   이어 그리고, 진하기는 시간을 따라 이어진다(줄 끝 = 다음 줄 처음). 그래서 지난 4주가 하나의 궤적이 되어 오늘의 점에서 끝난다.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { hoursText } from '../density.js';
import { categoryOf, dDay, endOf, isAllDay, isLong, kindOf, packLanes } from '../layout.js';
import { WEEKDAYS, addDays, dateInput, dayStart, dayStartKst, dueAt, hhmm, kst, minuteOfDay, monthGrid, sameDay } from '../time.js';
import { holidayOf } from '../holidays.js';
import DensityRing from './DensityRing.jsx';
import Icon from './Icon.jsx';
import { tint, useThemeName } from '../themeName.js';

const MAX_LINES = 3; // 칸 높이를 재기 전(첫 그림 · 시험)에 쓰는 줄 수
const WRAP_LINE = 13; // 폰에서 이름을 두 줄로 쓸 때 한 줄 높이(calendar1128.css .mcell.roomy와 같은 값)

// 칸에 들어가는 줄 수를 잰다(11-28 재확인: 작은 폰 · 입자 테마에서 셋째 줄과 '+N'이 칸 밑으로 잘리거나 줄이 눌려 글자 위쪽만 보였다).
// all = '+N' 없이 들어가는 줄 수, more = '+N' 한 줄과 같이 들어가는 줄 수. 판 크기 · 테마가 바뀌면 다시 잰다
// again = 일정 수 · 달: 첫 그림에 줄이 없으면 재지 못한 채 남았다(1차 점검 E13) → 일정이 오거나 달이 바뀌면 다시 잰다
function useFit(ref, theme, again) {
  const [fit, setFit] = useState(null);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g || typeof ResizeObserver !== 'function') return undefined;
    const measure = () => {
      const cell = g.querySelector('.mcell');
      const top = cell?.querySelector('.mtop');
      const line = g.querySelector('.mcell:not(.roomy) > .mline');
      if (!top || !line) return;
      const cs = getComputedStyle(cell);
      const gap = parseFloat(cs.rowGap) || 0;
      const room = cell.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - top.offsetHeight;
      const step = line.offsetHeight + gap;
      const moreH = (g.querySelector('.mmore')?.offsetHeight || step - gap) + gap;
      const all = Math.max(1, Math.floor(room / step));
      const next = { all, more: Math.max(0, Math.floor((room - moreH) / step)), room, step, gap }; // more = 0이면 '+N'만
      setFit((f) => (f && f.all === next.all && f.more === next.more && Math.abs(f.room - room) < 1 && f.step === step ? f : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    return () => ro.disconnect();
  }, [ref, theme, again]);
  return fit;
}

// 궤적(로고 띠)의 진하기를 시간에 맞춘다: 로고 띠 14% → 41%(60% 자리) → 75%(점 앞). 지금 = 75%, TRAIL_DAYS 전부터는 가장 옅은 14%
export const TRAIL_DAYS = 28;
const DAY_MS = 86400000;
export function trailAlpha(t, now) {
  const p = Math.min(1, Math.max(0, 1 - (now - t) / (TRAIL_DAYS * DAY_MS)));
  return p <= 0.6 ? 14 + (27 * p) / 0.6 : 41 + (34 * (p - 0.6)) / 0.4;
}
// 주(달력 한 줄)마다 띠 하나: 다 지난 주는 줄 끝까지, 오늘이 든 주는 지금(c = 오늘 칸 0 = 월, p = 하루 중 지난 몫)에서 끝, 남은 주는 없음.
// a = 줄 처음 진하기, b = 줄 끝 진하기(%) — 줄 끝 = 다음 줄 처음이라 줄이 바뀌어도 이어진다
export function trailRows(cells, now) {
  const t = new Date(now).getTime();
  const rows = [];
  for (let r = 0; r * 7 < cells.length; r++) {
    const from = cells[r * 7].getTime();
    if (from > t) break; // 남은 주 — 그 주 월요일 0시 정각이면 점만(오늘이 막 시작)
    const to = addDays(cells[r * 7 + 6], 1).getTime();
    if (to <= t) rows.push({ r, a: trailAlpha(from, t), b: trailAlpha(to, t) });
    else rows.push({ r, a: trailAlpha(from, t), b: 75, now: true, c: Math.floor((t - from) / DAY_MS), p: minuteOfDay(t) / 1440 });
  }
  return rows;
}

// 여러 날 일정(종일 이틀 넘게 · 24시간 넘는 일정, layout.js isLong)은 칸마다 따로 그리지 않고 주(줄)마다 막대 하나로 잇는다(11-28 재확인: 날마다 같은 칩이
// 되풀이돼 다른 일정이 '+4'로 밀렸다 — 구글 · 애플 월 보기처럼). 줄 안 자리(lane)는 주간 머리와 같은 packLanes.
export { isLong };
export function barRows(cells, events) {
  const longs = events.filter(isLong);
  const rows = [];
  for (let r = 0; r * 7 < cells.length; r++) rows.push(packLanes(longs, cells.slice(r * 7, r * 7 + 7)));
  return rows;
}

export default function MonthCalendar({ anchor, events, tasks, now, density, onPrev, onNext, onToday, onJump, onDay, tools }) {
  const cells = monthGrid(anchor.y, anchor.m);
  const t = kst(now);
  const isCurrent = anchor.y === t.y && anchor.m === t.m;

  // 일정 · 할 일은 바뀔 때만 한 번 읽어 시작순으로 둔다(42칸마다 다시 읽고 정렬하지 않게)
  const evs = useMemo(() => events.filter((e) => !isLong(e)).map((e) => ({ e, s: Date.parse(e.start), end: endOf(e) })).sort((a, b) => a.s - b.s), [events]);
  const bars = useMemo(() => barRows(cells, events), [events, anchor.y, anchor.m]);
  const gridRef = useRef(null);
  const fit = useFit(gridRef, useThemeName(), `${events.length}:${tasks.length}:${anchor.y}-${anchor.m}`) || { all: MAX_LINES, more: MAX_LINES }; // cells는 그릴 때마다 새로 만들어 anchor로 대신 본다
  const dues = useMemo(() => tasks.filter((x) => x.due).map((x) => ({ x, at: dueAt(x.due).getTime() })), [tasks]); // 날짜만 마감은 그날 23:59(바로 읽으면 9:00)

  const linesOf = (day) => {
    const d0 = dayStart(day).getTime();
    const d1 = addDays(day, 1).getTime();
    const deadlines = dues
      .filter(({ at }) => at >= d0 && at < d1)
      .map(({ x, at }) => ({ key: `t${x.id}`, kind: 'deadline', text: x.title, time: hhmm(at) === '23:59' ? null : hhmm(at), dd: dDay(at, now) })); // 23:59는 시각을 쓰지 않는다(eTL 과제는 거의 다 23:59)
    const dayEvents = evs
      .filter(({ s, end }) => s < d1 && end > d0)
      .map(({ e, s, end }) => ({ key: `e${e.id}`, kind: isAllDay(e) ? 'allday' : kindOf(e), cat: categoryOf(e), text: e.title, time: isAllDay(e) ? null : s >= d0 ? hhmm(s) : end < d1 ? `~${hhmm(end)}` : null }));
    return [...deadlines, ...dayEvents];
  };

  return (
    <section className="card month" aria-label="월 달력">
      <div className="cal-head">
        <h2 className="card-title num">
          {onJump ? (
            <>
              {/* 고르기 창은 보는 달 1일에서 열고(value), 고른 뒤엔 다시 1일로 돌아가 같은 날도 또 고를 수 있다. showPicker가 없는 브라우저는 focus · click */}
              <button
                type="button"
                className="cal-jump"
                title="날짜로 가기"
                onClick={(e) => {
                  const el = e.currentTarget.nextSibling;
                  try {
                    el.showPicker();
                  } catch {
                    el.focus();
                    el.click();
                  }
                }}
              >
                {anchor.y}년 {anchor.m}월
              </button>
              <input type="date" className="sr-only" tabIndex={-1} aria-label="날짜로 가기" value={`${anchor.y}-${String(anchor.m).padStart(2, '0')}-01`} onChange={(e) => e.target.value && onJump(dayStartKst(e.target.value))} />
            </>
          ) : (
            `${anchor.y}년 ${anchor.m}월`
          )}
        </h2>
        {!isCurrent && (
          <button type="button" className="btn-text" onClick={onToday}>
            오늘
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="앞 달" onClick={onPrev}>
          <Icon name="left" />
        </button>
        <button type="button" className="icon-btn" aria-label="다음 달" onClick={onNext}>
          <Icon name="right" />
        </button>
        {tools}
      </div>
      <div className="month-wd" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="month-grid" ref={gridRef}>
        {cells.map((day, i) => {
          const p = kst(day);
          const c = i % 7;
          const row = bars[Math.floor(i / 7)];
          const over = row.filter((b) => b.col <= c && c < b.col + b.span); // 이 칸을 지나는 막대
          const slots = over.length ? Math.max(...over.map((b) => b.lane)) + 1 : 0; // 막대 자리 수(빈 자리도 맞춰 둔다 — 줄 높이가 같아야 막대가 곧다)
          const lines = linesOf(day);
          const hol = holidayOf(dateInput(day)); // 공휴일(11-28): 날짜 빨강 + 이름 한 줄
          // 막대 자리는 모든 칸이 같은 수만(fit.more) — 칸마다 다르면 이어 그린 막대가 옆 칸의 줄 위에 겹친다
          const vs = Math.min(slots, fit.more);
          const hiddenBars = over.filter((b) => b.lane >= fit.more).length;
          const holN = hol ? 1 : 0;
          const fitsAll = !hiddenBars && vs + holN + lines.length <= fit.all;
          const shown = fitsAll ? lines : lines.slice(0, Math.max(0, fit.more - holN - vs));
          const hidden = hiddenBars + lines.length - shown.length;
          // 두 줄 이하이고 이름을 두 줄로 써도 칸에 들어가면 폰에서 두 줄로(calendar1128.css .roomy)
          const roomy = !hidden && !hol && vs + lines.length <= 2 && fit.step > 0 && vs * fit.step + lines.length * (2 * WRAP_LINE + fit.gap) <= fit.room;
          const out = p.m !== anchor.m;
          const today = sameDay(day, now);
          const past = !today && day < new Date(now);
          const d = density(day);
          const busy = d ? d.eventMin + d.taskMin + d.over : 0;
          return (
            <button
              key={day.toISOString()}
              type="button"
              className={`mcell${out ? ' out' : ''}${today ? ' today' : ''}${past ? ' past' : ''}${hol ? ' hol' : ''}${p.wd === 6 ? ' sun' : p.wd === 5 && !hol ? ' sat' : ''}${roomy ? ' roomy' : ''}`}
              onClick={() => onDay(day)}
            >
              {/* 이름 = 화면 읽기용 날짜 한 줄(오늘 · 밀도 고리 몫 포함) + 보이는 글자(보이는 글자가 이름 안에 있어야 한다). 누르면 그날부터 주간 달력 */}
              <span className="sr-only">{`${today ? '오늘, ' : ''}${p.m}월 ${p.d}일 ${WEEKDAYS[p.wd]}요일, ${hol ? `${hol}, ` : ''}${lines.length + over.length ? `일정과 마감 ${lines.length + over.length}개` : '일정과 마감 없음'}${busy ? `, ${hoursText(busy)}(일정 ${hoursText(d.eventMin)}, 할 일 ${hoursText(d.taskMin + d.over)})` : ''}, 이 날부터 보기. `}</span>
              <span className="mtop">
                <span className="mdn num" aria-hidden="true">
                  {p.d === 1 ? `${p.m}.1` : p.d}
                </span>
                {/* 빈 날은 고리를 그리지 않는다(42칸 모두 빈 고리였다, 3차 점검 T66) — 자리는 남겨 날짜 줄 높이를 맞춘다 */}
                <DensityRing day={busy ? d : null} size={18} />
              </span>
              {Array.from({ length: vs }, (_, lane) => {
                const b = over.find((x) => x.lane === lane);
                if (!b || b.col !== c) return <span key={`g${lane}`} className="mline allday mgap" aria-hidden="true">&nbsp;</span>;
                const from = Date.parse(b.ev.start) < day.getTime(); // 앞 주에서 이어짐
                const to = endOf(b.ev) > addDays(day, b.span).getTime(); // 다음 주로 이어짐
                return (
                  <span key={`b${b.ev.id}`} className={`mline allday mbar cat-${categoryOf(b.ev)}${from ? ' from' : ''}${to ? ' to' : ''}${endOf(b.ev) < new Date(now).getTime() ? ' done' : ''}`} style={{ '--c': tint(b.ev.title), '--span': b.span }}>
                    {b.ev.title}
                  </span>
                );
              })}
              {hol && (
                <span className="mhol" aria-hidden="true">
                  {hol}
                </span>
              )}
              {shown.map((l) => (
                <span key={l.key} className={`mline ${l.kind}${l.cat ? ` cat-${l.cat}` : ''}${l.dd ? ` ${l.dd.level}` : ''}`} style={{ '--c': tint(l.text) }}>
                  {l.kind === 'deadline' && <span className="sr-only">마감 </span>}
                  {l.dd && l.dd.level === 'hot' && <span className="dd num">{l.dd.text}</span>}{/* 오늘 · 내일 마감만, 줄이 잘려도 보이게 맨 앞 */}
                  {l.time && <b className="num">{l.time}</b>} {l.text}
                </span>
              ))}
              {hidden > 0 && <span className="mmore num">{shown.length + vs === 0 ? `${hidden}개` : `+${hidden}`}</span>}{/* 이름 없이 '+7'만 보이던 작은 칸(T42) */}
            </button>
          );
        })}
        {/* 주마다 이어진 궤적(trail1128.css): 판에 붙은 덧그림이라 칸 자리를 차지하지 않는다(position: absolute + grid-row).
            grid-row는 끝 줄까지 적는다 — absolute에서 끝이 auto면 판 아래 끝까지 늘어 모든 줄이 맨 아래에 겹친다 */}
        {trailRows(cells, now).map((x) => (
          <i
            key={x.r}
            className={x.now ? 'mtrail now' : 'mtrail'}
            aria-hidden="true"
            style={{ gridRow: `${x.r + 1} / span 1`, '--a': `${x.a.toFixed(1)}%`, '--b': `${x.b.toFixed(1)}%`, ...(x.now && { '--c': String(x.c), '--p': x.p.toFixed(4) }) }}
          />
        ))}
      </div>
    </section>
  );
}
