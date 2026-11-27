// 월 달력 로고 궤적(사람 11-28 02:00 "지나온 날짜들 전체에 궤적 … 앞으로 남은 날들에는 전부 남겨두고 … 진행 중인 것만 시간에 따라",
// 02:12 "다 이어져야지"): 주(줄)마다 띠 하나 — 다 지난 주는 줄 끝까지, 오늘이 든 주는 지금에서 끝, 남은 주는 없음. 진하기는 줄이 바뀌어도 이어진다
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MonthCalendar, { TRAIL_DAYS, barRows, isLong, trailAlpha, trailRows } from './components/MonthCalendar.jsx';
import { monthGrid } from './time.js';

const NOW = new Date('2026-11-28T15:30:00+09:00'); // 토요일
const html = (now, anchor = { y: 2026, m: 11 }) =>
  renderToStaticMarkup(createElement(MonthCalendar, { anchor, events: [], tasks: [], now, density: () => null, onPrev() {}, onNext() {}, onToday() {}, onDay() {} }));

describe('월 달력 로고 궤적', () => {
  it('11월(10/26 ~ 12/6): 지난 네 주는 줄 끝까지, 다섯째 주는 토요일 15:30에서 끝, 여섯째 주는 없음', () => {
    const rows = trailRows(monthGrid(2026, 11), NOW);
    expect(rows.map((x) => x.r)).toEqual([0, 1, 2, 3, 4]);
    expect(rows.slice(0, 4).every((x) => !x.now)).toBe(true);
    const now = rows[4];
    expect([now.now, now.c, now.b]).toEqual([true, 5, 75]);
    expect(now.p).toBeCloseTo(930 / 1440, 6);
  });

  it('진하기는 이어진다: 줄 끝 = 다음 줄 처음, 오래될수록 옅게(4주 전부터 14%)', () => {
    const rows = trailRows(monthGrid(2026, 11), NOW);
    for (let i = 0; i + 1 < rows.length; i++) expect(rows[i].b).toBeCloseTo(rows[i + 1].a, 6);
    expect(rows.every((x) => x.a <= x.b)).toBe(true);
    expect(trailAlpha(NOW.getTime(), NOW.getTime())).toBe(75);
    expect(trailAlpha(NOW.getTime() - TRAIL_DAYS * 86400000, NOW.getTime())).toBe(14);
    expect(trailAlpha(NOW.getTime() - 60 * 86400000, NOW.getTime())).toBe(14);
    expect(trailAlpha(NOW.getTime() - 0.4 * TRAIL_DAYS * 86400000, NOW.getTime())).toBeCloseTo(41, 6);
  });

  it('그리기: 줄마다 덧그림 하나, 오늘 줄만 now(칸 · 몫), 칸 안에는 줄이 없다', () => {
    const out = html(NOW);
    expect(out.match(/class="mtrail"/g)).toHaveLength(4);
    expect(out).toMatch(/class="mtrail now"[^>]*style="grid-row:5 \/ span 1;--a:[\d.]+%;--b:75\.0%;--c:5;--p:0\.6458"/);
    expect(out).not.toContain('class="dp');
  });

  it('시각이 가면 오늘 줄만 바뀐다, 지난 달은 모두 궤적 · 다음 달은 없음', () => {
    const a = trailRows(monthGrid(2026, 11), new Date('2026-11-28T08:00:00+09:00'));
    const b = trailRows(monthGrid(2026, 11), new Date('2026-11-28T22:00:00+09:00'));
    expect(a.map((x) => x.r)).toEqual(b.map((x) => x.r));
    expect(a[4].p).toBeLessThan(b[4].p);
    expect(trailRows(monthGrid(2026, 9), NOW)).toHaveLength(6);
    expect(trailRows(monthGrid(2026, 12), NOW)).toEqual([]);
    expect(html(NOW, { y: 2026, m: 12 })).not.toContain('mtrail');
  });

  it('월요일 0시에는 그 주 줄이 0에서 시작(점만), 일요일 밤에는 줄 끝 가까이', () => {
    const mon = trailRows(monthGrid(2026, 11), new Date('2026-11-23T00:00:00+09:00'));
    expect(mon.at(-1)).toMatchObject({ r: 4, now: true, c: 0, p: 0 });
    const sun = trailRows(monthGrid(2026, 11), new Date('2026-11-29T23:59:00+09:00'));
    expect(sun.at(-1)).toMatchObject({ r: 4, now: true, c: 6 });
  });
});

describe('월 달력 여러 날 막대(11-28)', () => {
  const ev = (id, start, end) => ({ id, title: `일정${id}`, start, end });
  const fest = ev(1, '2026-11-26T00:00:00+09:00', '2026-11-29T00:00:00+09:00'); // 목 ~ 토 종일
  const cross = ev(2, '2026-11-29T00:00:00+09:00', '2026-12-02T00:00:00+09:00'); // 일 ~ 화: 주가 바뀐다
  const one = ev(3, '2026-11-27T00:00:00+09:00', '2026-11-28T00:00:00+09:00'); // 하루 종일은 칸 안 줄 그대로
  const trip = ev(4, '2026-11-24T10:00:00+09:00', '2026-11-25T18:00:00+09:00'); // 24시간 넘는 시각 일정
  const night = ev(5, '2026-11-24T23:00:00+09:00', '2026-11-25T01:00:00+09:00'); // 밤을 넘겨도 두 시간이면 줄

  it('종일 이틀 넘게 · 24시간 넘는 일정만 막대', () => {
    expect([fest, cross, one, trip, night].map(isLong)).toEqual([true, true, false, true, false]);
  });
  it('주마다 시작 칸 · 날 수 · 자리를 나누고, 주가 바뀌면 다음 줄 월요일부터 다시', () => {
    const rows = barRows(monthGrid(2026, 11), [fest, cross, one, trip, night]); // 10/26(월)부터 6주
    const pick = (r) => rows[r].map((b) => [b.ev.id, b.col, b.span, b.lane]);
    expect(pick(4)).toEqual([[4, 1, 2, 0], [1, 3, 3, 0], [2, 6, 1, 0]]); // 11/23 주: 화 ~ 수, 목 ~ 토, 일
    expect(pick(5)).toEqual([[2, 0, 2, 0]]); // 11/30 주: 월 ~ 화
    expect(rows.slice(0, 4).every((r) => !r.length)).toBe(true);
  });
  it('막대는 시작 칸에만 글자, 지나가는 칸엔 빈 자리 · 하루 일정은 그 밑', () => {
    const out = renderToStaticMarkup(createElement(MonthCalendar, { anchor: { y: 2026, m: 11 }, events: [fest, one], tasks: [], now: NOW, density: () => null, onPrev() {}, onNext() {}, onToday() {}, onDay() {} }));
    expect(out.match(/class="mline allday mbar[^"]*"/g)).toHaveLength(1);
    expect(out.match(/mgap/g)).toHaveLength(2); // 금 · 토
    expect(out).toContain('--span:3');
    expect(out.match(/>일정1</g)).toHaveLength(1);
  });
});
