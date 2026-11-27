// 개발자 보기(사람 11-13 01:03, AdminSheet.jsx): 예시 합계의 모양(서버 11_admin.js summary와 같게)과 그리기 — 사람을 알 수 없는 합계만
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { exampleAdmin } from './adminExample.js';
import { AdminView } from './components/AdminSheet.jsx';

const NOW = Date.parse('2026-11-28T01:30:00+09:00');

describe('개발자 보기', () => {
  it('예시 합계: 고른 날 수만큼 날마다 줄, 기능은 많은 순, 사람을 가리키는 칸은 없음', () => {
    const r = exampleAdmin(7, NOW);
    expect(r.daily.map((d) => d.day)).toEqual(['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
    expect([r.from, r.to, r.days]).toEqual(['2026-11-22', '2026-11-28', 7]);
    const totals = r.actions.map((a) => a.total);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    expect(r.popup.saved).toBe(r.actions.find((a) => a.action === 'popup_save').total);
    expect(JSON.stringify(r)).not.toMatch(/email|user_id|"name"|title/);
    expect(exampleAdmin(30, NOW).daily).toHaveLength(30);
  });

  it('그리기: 기간 · 쓴 사람 · 기능 이름 · 비용, 달이 바뀌는 기간은 두 달 다', () => {
    const html = renderToStaticMarkup(createElement(AdminView, { r: exampleAdmin(14, NOW), days: 14, onDays: () => {}, onReload: () => {} }));
    expect(html).toContain('예시 합계 · 11월 15일~28일 · 쓴 사람');
    expect(html).toContain('날마다 쓴 사람');
    expect(html).toContain('ics_sync');
    expect(html).toMatch(/비용 \$\d+\.\d\d\(어림\)/);
    expect(html).toContain('다시 불러오기');
    const two = renderToStaticMarkup(createElement(AdminView, { r: exampleAdmin(30, NOW), days: 30, onDays: () => {}, onReload: () => {} }));
    expect(two).toContain('10월 30일~11월 28일');
  });

  it('개발자가 아니면(404) 한 줄만, 못 받으면 오류 줄과 다시 불러오기, 받는 중에는 기간만', () => {
    const no = renderToStaticMarkup(createElement(AdminView, { r: 'no', days: 14, onDays: () => {}, onReload: () => {} }));
    expect(no).toContain('개발자 계정으로 로그인했을 때만 볼 수 있어요');
    expect(no).not.toContain('다시 불러오기');
    const bad = renderToStaticMarkup(createElement(AdminView, { r: null, days: 14, onDays: () => {}, onReload: () => {} }));
    expect(bad).toContain('합계를 불러오지 못했어요');
    expect(bad).toContain('다시 불러오기');
    const wait = renderToStaticMarkup(createElement(AdminView, { r: undefined, days: 14, onDays: () => {}, onReload: () => {} }));
    expect(wait).toContain('불러오는 중');
    expect(wait).toContain('aria-pressed="true">14일');
  });

  it('옛 서버 답처럼 칸이 빠져도 그린다(물음표로)', () => {
    const html = renderToStaticMarkup(createElement(AdminView, { r: { ok: true, from: '2026-11-28', to: '2026-11-28', days: 1, activeUsers: 1, daily: [], actions: [] }, days: 7, onDays: () => {}, onReload: () => {} }));
    expect(html).toContain('기록이 없어요');
    expect(html).toContain('저장 ?');
  });
});
