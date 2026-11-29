// 메모 '월요일 오전에 국축연 전화해보기'(사람 11-15 16:49 "추천 시간대가 오전이 아닌 것 같은데"):
// 팝업 추천은 그날 그때(서버 popup.plan)의 빈 시간, 이름표는 '내일 오전'처럼
import { describe, expect, it } from 'vitest';
import { clashOf, planText } from './components/MemoPopup.jsx';
import { planLabel } from './tasks.js';
import { dayStart, fromKst, toKstIso } from './time.js';

const now = fromKst(2026, 11, 15, 16, 49); // 일요일 16:49
const plan = { events: [], tasks: [], today: dayStart(now).toISOString(), now };

describe('하기로 한 날·때', () => {
  it('이름표: 오늘 · 내일 · 모레, 그 뒤는 날짜', () => {
    expect(planLabel({ date: '2026-11-16', said: '오전' }, now)).toBe('내일 오전');
    expect(planLabel({ date: '2026-11-15', said: '저녁' }, now)).toBe('오늘 저녁');
    expect(planLabel({ date: '2026-11-17' }, now)).toBe('모레');
    expect(planLabel({ date: '2026-11-18', said: '오후' }, now)).toBe('11/18(수) 오후');
  });

  it('팝업 추천은 그날 그때: 오늘 16:50이 아니라 내일 오전', () => {
    const when = { date: '2026-11-16', from: 540, to: 720, said: '오전' };
    expect(planText([{ title: '국축연 전화해보기', minutes: 15 }], plan, when)).toEqual(['예상 15분 · 추천 내일 9:00~9:15']);
    // 그날 오전에 일정이 있으면 비켜서(9:00–10:30 수업 → 10:40)
    const busy = { ...plan, events: [{ id: 1, title: '수업', start: toKstIso(fromKst(2026, 11, 16, 9)), end: toKstIso(fromKst(2026, 11, 16, 10, 30)) }] };
    expect(planText([{ title: '국축연 전화해보기', minutes: 15 }], busy, when)).toEqual(['예상 15분 · 추천 내일 10:40~10:55']);
    // 때가 없는 할 일은 예전처럼 오늘 지금 뒤
    expect(planText([{ title: '보고서', minutes: 15 }], plan, undefined)).toEqual(['예상 15분 · 추천 오늘 16:50~17:05']);
  });

  it('오늘 화면과 같은 셈: 정한 자리는 비키고, 정한 것 · 다른 날 하기로 한 할 일은 자리를 안 잡는다', () => {
    const item = [{ title: '보고서', minutes: 15 }];
    // 오늘 16:50–17:50에 '이 시간에 넣기'로 정한 할 일이 있으면 그 뒤
    expect(planText(item, { ...plan, fixed: { 9: { from: 1010, to: 1070 } } }, undefined)).toEqual(['예상 15분 · 추천 오늘 18:00~18:15']);
    // 앞의 두 할 일: 하나는 저녁에 정했고 하나는 내일 하기로 했으면 지금 바로
    const two = { ...plan, tasks: [{ id: 1, minutes: 60 }, { id: 2, minutes: 60 }], fixed: { 1: { from: 1200, to: 1260 } }, plans: { 2: { date: '2026-11-16' } } };
    expect(planText(item, two, undefined)).toEqual(['예상 15분 · 추천 오늘 16:50~17:05']);
  });
});

describe('새 일정 팝업: 겹치는 일정(E55)', () => {
  const ev = (id, start, end) => ({ id, title: id, start, end });
  const events = [ev('수업', '2026-11-30T14:00:00+09:00', '2026-11-30T15:15:00+09:00'), ev('종일', '2026-11-30T00:00:00+09:00', '2026-12-01T00:00:00+09:00'), ev('저녁', '2026-11-30T18:00:00+09:00', '2026-11-30T19:00:00+09:00')];
  it('시각이 걸치는 시각 일정만, 종일 · 옮길 일정 · 시각 모름은 빼고', () => {
    expect(clashOf({ date: '2026-11-30', time: '15:00' }, events).map((e) => e.id)).toEqual(['수업']); // 끝을 모르면 1시간
    expect(clashOf({ date: '2026-11-30', time: '15:15', end_time: '18:00' }, events)).toEqual([]); // 맞닿기만 하면 안 겹침
    expect(clashOf({ date: '2026-11-30', time: '14:30', change: { id: '수업' } }, events)).toEqual([]);
    expect(clashOf({ date: '2026-11-30', time: '?' }, events)).toEqual([]);
  });
});
