// 월 달력 칸 밑 로고 줄(사람 11-28 "지나온 날짜들 전체에 궤적 … 앞으로 남은 날들에는 전부 남겨두고 … 진행 중인 것만 시간에 따라"):
// 지난날 = 띠만(.dp.done), 오늘 = 지금까지 띠 + 점(.dp, --p = 하루 중 지난 몫), 남은 날 = 없음
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MonthCalendar from './components/MonthCalendar.jsx';

const view = (now, anchor = { y: 2026, m: 11 }) => {
  const html = renderToStaticMarkup(createElement(MonthCalendar, { anchor, events: [], tasks: [], now, density: () => null, onPrev() {}, onNext() {}, onToday() {}, onDay() {} }));
  // 칸마다: T = 궤적(지난날), N = 오늘(지금), - = 비움(남은 날)
  return [...html.matchAll(/<button[^>]*class="mcell[^"]*"[^>]*>(.*?)<\/button>/g)].map(([, inner]) => (/class="dp done"/.test(inner) ? 'T' : /class="dp"/.test(inner) ? 'N' : '-')).join('');
};

describe('월 달력 로고 줄', () => {
  it('11월 28일 토요일 15:30: 10월 26일(첫 칸)부터 27일까지 궤적, 28일만 지금, 29일부터 비움', () => {
    const kinds = view(new Date('2026-11-28T15:30:00+09:00'));
    expect(kinds).toHaveLength(42);
    expect(kinds).toBe('T'.repeat(33) + 'N' + '-'.repeat(8));
  });

  it('오늘 줄은 하루 중 지난 몫만큼(15:30 → 64.6%), 시각이 가면 그 줄만 늘어난다', () => {
    const at = (t) => renderToStaticMarkup(createElement(MonthCalendar, { anchor: { y: 2026, m: 11 }, events: [], tasks: [], now: new Date(t), density: () => null, onPrev() {}, onNext() {}, onToday() {}, onDay() {} }));
    expect(at('2026-11-28T15:30:00+09:00')).toContain('class="dp" style="--p:64.6%"');
    expect(at('2026-11-28T00:00:00+09:00')).toContain('class="dp" style="--p:0.0%"');
    const a = view(new Date('2026-11-28T08:00:00+09:00'));
    const b = view(new Date('2026-11-28T22:00:00+09:00'));
    expect(a).toBe(b); // 지난날 · 남은 날은 시각과 상관없이 그대로
  });

  it('지난 달을 보면 모두 궤적, 다음 달을 보면 모두 비움', () => {
    const now = new Date('2026-11-28T15:30:00+09:00');
    expect(view(now, { y: 2026, m: 9 })).toBe('T'.repeat(42)); // 8/31 ~ 10/11
    expect(view(now, { y: 2026, m: 12 })).toBe('-'.repeat(42)); // 11/30 ~ 1/10
  });
});
