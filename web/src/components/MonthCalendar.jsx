// 월 달력(11-11 사람 "달력이 왜 3주만 보이는지.. 전체 다 보여야지"): 그 달 1일이 든 주 월요일부터 6주.
// 칸마다 날짜 · 밀도 고리 · 마감(시각 먼저) · 일정 몇 개, 넘치면 '+N'. 칸을 누르면 그날부터 주간 달력으로.
// 앞날부터 이어지는 일정은 시작 대신 '~끝 시각'(그날 끝나면), 더 이어지면 시각 없이.
// 모든 테마가 같은 칸(사람 11-15 16:52, 기본 테마 기준): 날짜 · 밀도 고리 · 시각 붙은 줄, 칸 밑에 로고 모양 한 줄(.dp, trail1128.css).
// 11-28 사람 "저 재생바처럼 생긴 거 타키온 로고 모양으로 바꿔주고, 지나온 날짜들 전체에 궤적을 그려줘. 앞으로 남은 날들에는 전부 남겨두고.
//   하루 단위로 궤적, 진행 중, 남은 거 나눠놓고, 진행 중인 것만 시간에 따라 변하게": 하루에 로고 하나 — 점이 그날 0시(왼쪽 벽)에서 나와
//   오른쪽으로 가며 띠를 남긴다. 지난날 = 띠만 끝까지(.dp.done, 점은 지나감), 오늘 = 지금(--p)까지 띠 + 빨간 점(1분마다 useNow), 남은 날 = 없음.
import { useMemo } from 'react';
import { hoursText } from '../density.js';
import { endOf, isAllDay, kindOf } from '../layout.js';
import { WEEKDAYS, addDays, dayStart, dayStartKst, dueAt, hhmm, kst, minuteOfDay, monthGrid, sameDay } from '../time.js';
import DensityRing from './DensityRing.jsx';
import Icon from './Icon.jsx';
import { tint } from '../themeName.js';

const MAX_LINES = 3;

export default function MonthCalendar({ anchor, events, tasks, now, density, onPrev, onNext, onToday, onJump, onDay, tools }) {
  const cells = monthGrid(anchor.y, anchor.m);
  const t = kst(now);
  const isCurrent = anchor.y === t.y && anchor.m === t.m;

  // 일정 · 할 일은 바뀔 때만 한 번 읽어 시작순으로 둔다(42칸마다 다시 읽고 정렬하지 않게)
  const evs = useMemo(() => events.map((e) => ({ e, s: Date.parse(e.start), end: endOf(e) })).sort((a, b) => a.s - b.s), [events]);
  const dues = useMemo(() => tasks.filter((x) => x.due).map((x) => ({ x, at: dueAt(x.due).getTime() })), [tasks]); // 날짜만 마감은 그날 23:59(바로 읽으면 9:00)

  const linesOf = (day) => {
    const d0 = dayStart(day).getTime();
    const d1 = addDays(day, 1).getTime();
    const deadlines = dues
      .filter(({ at }) => at >= d0 && at < d1)
      .map(({ x, at }) => ({ key: `t${x.id}`, kind: 'deadline', text: x.title, time: hhmm(at) }));
    const dayEvents = evs
      .filter(({ s, end }) => s < d1 && end > d0)
      .map(({ e, s, end }) => ({ key: `e${e.id}`, kind: isAllDay(e) ? 'allday' : kindOf(e), text: e.title, time: isAllDay(e) ? null : s >= d0 ? hhmm(s) : end < d1 ? `~${hhmm(end)}` : null }));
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
      <div className="month-grid">
        {cells.map((day) => {
          const p = kst(day);
          const lines = linesOf(day);
          const shown = lines.slice(0, MAX_LINES);
          const out = p.m !== anchor.m;
          const today = sameDay(day, now);
          const past = !today && day < new Date(now);
          const d = density(day);
          const busy = d ? d.eventMin + d.taskMin + d.over : 0;
          return (
            <button
              key={day.toISOString()}
              type="button"
              className={`mcell${out ? ' out' : ''}${today ? ' today' : ''}${past ? ' past' : ''}`}
              onClick={() => onDay(day)}
            >
              {/* 이름 = 화면 읽기용 날짜 한 줄(오늘 · 밀도 고리 몫 포함) + 보이는 글자(보이는 글자가 이름 안에 있어야 한다). 누르면 그날부터 주간 달력 */}
              <span className="sr-only">{`${today ? '오늘, ' : ''}${p.m}월 ${p.d}일 ${WEEKDAYS[p.wd]}요일, ${lines.length ? `일정과 마감 ${lines.length}개` : '일정과 마감 없음'}${busy ? `, ${hoursText(busy)}(일정 ${hoursText(d.eventMin)}, 할 일 ${hoursText(d.taskMin + d.over)})` : ''}, 이 날부터 보기. `}</span>
              <span className="mtop">
                <span className="mdn num" aria-hidden="true">
                  {p.d}
                </span>
                <DensityRing day={d} size={18} />
              </span>
              {shown.map((l) => (
                <span key={l.key} className={`mline ${l.kind}`} style={{ '--c': tint(l.text) }}>
                  {l.kind === 'deadline' && <span className="sr-only">마감 </span>}
                  {l.time && <b className="num">{l.time}</b>} {l.text}
                </span>
              ))}
              {lines.length > MAX_LINES && <span className="mmore num">+{lines.length - MAX_LINES}</span>}
              {today ? <i className="dp" style={{ '--p': `${((minuteOfDay(now) / 1440) * 100).toFixed(1)}%` }} aria-hidden="true" /> : past && <i className="dp done" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
