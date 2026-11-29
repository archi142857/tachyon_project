// 일정 목록(11-28 달력 개편, 폰 첫 달력 보기): 날마다 머리 한 줄 + 그날 마감 · 일정을 시각 순서로. 구글 캘린더 '일정' 보기 · Fantastical 목록처럼
// 시간 칸이 좁아 제목이 잘리던 폰 3일 · 7일 대신, 제목 · 장소를 다 읽을 수 있게 한 줄씩 쓴다.
// 처음 열면 오늘이 맨 위(지난 날은 위로 굴리면 옅게). 오늘 목록엔 지금 자리에 빨간 선. 비어 있는 날이 이어지면 한 줄로 묶는다.
// 날 머리를 누르면 그날 하루 보기(onDay), 일정 · 마감을 누르면 바로 자세히(onEvent · onTask) — 주간 달력과 같은 손짓
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { hoursText } from '../density.js';
import { categoryOf, dDay, endOf, isAllDay } from '../layout.js';
import { WEEKDAYS, addDays, dateInput, dayStart, dueAt, hhmm, kst, sameDay } from '../time.js';
import { holidayOf } from '../holidays.js';
import { tint } from '../themeName.js';

const dateText = (day) => {
  const p = kst(day);
  return `${p.m}월 ${p.d}일(${WEEKDAYS[p.wd]})`;
};
let kept = null; // { from, top } 목록을 마지막으로 굴린 자리(이 탭에서만)
const weekend = (day) => (holidayOf(dateInput(day)) ? ' sun' : ['', '', '', '', '', ' sat', ' sun'][kst(day).wd]); // 공휴일도 일요일처럼 빨강

// 종강까지(서버 3_memo_popup.js semesterEnd와 같은 규칙: 2학기 12월 14일 — 2026-2 서울대 학사일정 11-28 확인, 1학기 6월 15일)
export function termLeft(now) {
  const p = kst(now);
  const end = p.m >= 9 && p.m <= 12 ? Date.parse(`${p.y}-12-14T23:59:59+09:00`) : p.m >= 3 && p.m <= 6 ? Date.parse(`${p.y}-06-15T23:59:59+09:00`) : null;
  if (!end) return null;
  const d = dDay(end, now);
  return d && `종강 ${d.text}`;
}

// 일정 한 줄의 왼쪽 시각 칸: 종일 · 앞날에서 이어짐(~끝) · 시작(+ 끝)
function timeOf(ev, d0, d1) {
  const s = Date.parse(ev.start);
  const e = endOf(ev);
  if (isAllDay(ev) || (s < d0 && e >= d1)) {
    // 여러 날이면 며칠째인지(11-28 달력 비교 8: 날마다 같은 '종일 학술제 준비 주간'이라 기간을 몰랐다)
    const n = Math.round((dayStart(e - 1).getTime() - dayStart(s).getTime()) / 86400000) + 1;
    return n > 1 ? { main: '종일', sub: `${Math.round((d0 - dayStart(s).getTime()) / 86400000) + 1}/${n}일` } : { main: '종일' };
  }
  if (s < d0) return { main: `~${hhmm(e)}` };
  // 자정에 끝나면 24:00, 밤을 넘으면 '다음 날 1:30'(11-29 점검: '0:00' · '다음 날'만 나왔다)
  return { main: hhmm(s), sub: e === d1 ? '24:00' : e < d1 ? hhmm(e) : `다음 날 ${hhmm(e)}` };
}

// failed = 그 기간 일정을 못 받음 → '일정 없음' 줄 대신 한 줄 + [다시 시도](onRetry). 11-29 50명 점검: 못 받았는데 두 달 내내 '일정 없음'으로 보였다
export default function AgendaList({ from, n, events, tasks, now, onEvent, onTask, onDay, onMonth, tools, failed = false, onRetry }) {
  const scRef = useRef(null);
  const todayRef = useRef(null);
  const nowMs = new Date(now).getTime();
  const evs = useMemo(() => events.map((e) => ({ e, s: Date.parse(e.start), end: endOf(e) })).sort((a, b) => a.s - b.s || b.end - a.end), [events]);
  const dues = useMemo(() => tasks.filter((t) => t.due).map((t) => ({ t, at: dueAt(t.due).getTime() })).sort((a, b) => a.at - b.at), [tasks]);

  // 날마다 묶기. 비어 있는 날(오늘은 빼고)이 이어지면 한 묶음
  const blocks = useMemo(() => {
    const out = [];
    let empty = [];
    const flush = () => empty.length && (out.push({ empty }), (empty = []));
    for (let i = 0; i < n; i++) {
      const day = addDays(from, i);
      const d0 = day.getTime();
      const d1 = addDays(day, 1).getTime();
      const dl = dues.filter((x) => x.at >= d0 && x.at < d1);
      const ev = evs.filter((x) => x.s < d1 && x.end > d0);
      const today = sameDay(day, now);
      if (!dl.length && !ev.length && !today && !holidayOf(dateInput(day))) {
        empty.push(day);
        continue;
      }
      flush();
      out.push({ day, d0, d1, dl, ev, today });
    }
    flush();
    return out;
  }, [from, n, evs, dues, now]);

  // 처음 열 때(와 보는 기간이 바뀔 때) 오늘 머리를 맨 위로
  const toToday = () => {
    const sc = scRef.current;
    const el = todayRef.current;
    if (sc && el) sc.scrollTop = el.offsetTop;
  };
  // 하루 · 월 보기에 갔다 오면 보던 자리 그대로(11-29 3차 점검: 12월 7일까지 내렸다가 돌아오면 오늘로 튀었다). 새로 고침 · 기간이 바뀌면 오늘
  useLayoutEffect(() => {
    const sc = scRef.current;
    if (sc && kept?.from === from) sc.scrollTop = kept.top;
    else toToday();
  }, [from]);
  // 일정이 늦게 오면 오늘 위 빈 날 묶음이 펼쳐져 오늘이 아래로 밀렸다(1차 점검 E12: 처음 열면 지난 날에 머묾) → 아직 손으로 굴리지 않았으면 오늘을 다시 맨 위로
  useLayoutEffect(() => {
    if (kept?.from !== from) toToday();
  }, [blocks]); // eslint-disable-line react-hooks/exhaustive-deps
  // 오늘이 화면 밖으로 멀어지면 머리에 [오늘](11-28 달력 비교 9: 1,000 px 굴린 뒤 돌아올 단추가 없었다)
  const [away, setAway] = useState(false);
  const onScroll = () => {
    const sc = scRef.current;
    const el = todayRef.current;
    if (sc) kept = el && Math.abs(sc.scrollTop - el.offsetTop) < 2 ? null : { from, top: sc.scrollTop }; // 오늘 자리(처음 · [오늘])는 '굴린 자리'로 치지 않는다
    setAway(!!(sc && el) && Math.abs(sc.scrollTop - el.offsetTop) > sc.clientHeight / 2);
  };

  const last = addDays(from, n - 1);
  const term = termLeft(now);

  return (
    <section className="card agenda" aria-label="일정 목록">
      <div className="cal-head">
        <h2 className="card-title">다가오는 일정</h2>
        {term && <span className="ag-term num">{term}</span>}
        {away && (
          <button type="button" className="chip-btn ag-today" onClick={toToday}>
            오늘
          </button>
        )}
        {tools}
      </div>
      <div className="ag-scroll" ref={scRef} onScroll={onScroll}>
        {failed && (
          <p className="empty">
            일정을 불러오지 못했어요.{' '}
            {onRetry && (
              <button type="button" className="btn-line" onClick={onRetry}>
                다시 시도
              </button>
            )}
          </p>
        )}
        {!failed && blocks.map((b) => {
          if (b.empty) {
            const a = b.empty[0];
            const z = b.empty[b.empty.length - 1];
            const past = z.getTime() < nowMs;
            return (
              <p key={a.toISOString()} className={`ag-empty${past ? ' past' : ''}`}>
                {b.empty.length > 1 ? `${dateText(a)} ~ ${dateText(z)}` : dateText(a)} <span>일정 없음</span>
              </p>
            );
          }
          const { day, d0, d1, dl, ev, today } = b;
          const past = d1 <= nowMs;
          // 마감과 일정을 한 줄로 시각 순서(11-29 3차 점검: 18:00 마감이 늘 맨 위라 시각 순서가 뒤섞였다).
          // 종일 · 앞날에서 이어진 일정, 날짜만 있는 마감(23:59)이 맨 위, 시각 있는 마감은 그 시각 자리
          const items = [...ev.map((x) => ({ x, key: x.s < d0 || isAllDay(x.e) ? -2 : x.s })), ...dl.map((d) => ({ d, key: hhmm(d.at) === '23:59' ? -1 : d.at }))].sort((p, q) => p.key - q.key);
          // 오늘은 지금 자리에 선: 맨 위 줄 다음, 아직 오지 않은 첫 시각 앞
          const nowAt = today ? items.findIndex((it) => it.key > nowMs) : -1;
          const nowLine = (
            <div key="now" className="ag-now" role="img" aria-label={`지금 ${hhmm(now)}`}>
              <span className="num">{hhmm(now)}</span>
            </div>
          );
          const tomorrow = sameDay(day, addDays(now, 1));
          return (
            <section key={day.toISOString()} ref={today ? todayRef : undefined} className={`ag-day${today ? ' today' : ''}${past ? ' past' : ''}`} aria-label={dateText(day)}>
              <h3 className="ag-date">
                <button type="button" className={`ag-date-btn${weekend(day)}`} onClick={() => onDay?.(day)} aria-label={`${today ? '오늘, ' : tomorrow ? '내일, ' : ''}${dateText(day)}${holidayOf(dateInput(day)) ? ` ${holidayOf(dateInput(day))}` : ''}, 이 날 하루 보기`}>
                  {today && <b>오늘</b>}
                  {tomorrow && <b>내일</b>}
                  <span className="num">{dateText(day)}</span>
                  {holidayOf(dateInput(day)) && <span className="ag-hol">{holidayOf(dateInput(day))}</span>}
                </button>
              </h3>
              {items.map((it, i) => {
                const row = it.d ? deadlineRow(it.d) : eventRow(it.x);
                return i === nowAt ? [nowLine, row] : row;
              })}
              {today && nowAt < 0 && nowLine}
              {!dl.length && !ev.length && <p className="ag-none">{today ? '오늘은 일정이 없어요' : '일정 없음'}</p>}
            </section>
          );
          function deadlineRow({ t, at }) {
            const dd = dDay(at, now);
            const tm = hhmm(at);
            return (
              <button key={`t${t.id}`} type="button" className={`ag-row deadline${dd ? ` ${dd.level}` : ' over'}`} onClick={() => onTask(t)}>
                <span className="ag-time num">
                  <b>마감</b>
                  {tm !== '23:59' && <small>{tm}</small>}
                </span>
                <span className="ag-bar" aria-hidden="true" />
                <span className="ag-main">
                  <span className="ag-title">{t.title}</span>
                </span>
                <span className="dd num">{dd ? dd.text : '지남'}</span>
              </button>
            );
          }
          function eventRow(x) {
            const tm = timeOf(x.e, d0, d1);
            // 그날 시작한 일정은 밤을 넘어도 전체 길이(앞날에서 이어진 줄은 그날 몫만)
            const min = Math.round(((x.s >= d0 ? x.end : Math.min(x.end, d1)) - Math.max(x.s, d0)) / 60000);
            const row = (
              <button
                key={`e${x.e.id}`}
                type="button"
                className={`ag-row cat-${categoryOf(x.e)}${x.end <= nowMs ? ' past' : ''}${x.e.important ? ' important' : ''}`}
                style={{ '--c': tint(x.e.title) }}
                onClick={() => onEvent(x.e)}
              >
                <span className="ag-time num">
                  <b>{tm.main}</b>
                  {tm.sub && <small>{tm.sub}</small>}
                </span>
                <span className="ag-bar" aria-hidden="true" />
                <span className="ag-main">
                  <span className="ag-title">{x.e.title}</span>
                  {x.e.place && <span className="ag-sub">{x.e.place}</span>}
                </span>
                {tm.main !== '종일' && min > 0 && <span className="ag-len num">{hoursText(min)}</span>}
                {x.e.important ? <span className="sr-only">, 중요</span> : null}
              </button>
            );
            return row;
          }
        })}
        <p className="ag-foot">
          {dateText(last)}까지 보여요
          {onMonth && (
            <button type="button" className="btn-text" onClick={onMonth}>
              월 달력으로
            </button>
          )}
        </p>
      </div>
    </section>
  );
}
