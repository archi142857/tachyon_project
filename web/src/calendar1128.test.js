// 11-28 달력 개편의 계산(layout.js): 종류 · D-day · 여러 날 막대 줄 · 마감과 겹친 일정 빼기 · 과목 색
import { describe, expect, it, vi } from 'vitest';
import { categoryOf, dDay, dropDeadlineTwins, packLanes } from './layout.js';
import { termLeft } from './components/AgendaList.jsx';
import { setCourses, tint } from './themeName.js';
import { addDays, dayStartKst } from './time.js';

const at = (s) => new Date(s).getTime();

describe('달력 개편', () => {
  it('종류: 수업 · 내 일정 · 캘린더', () => {
    expect(categoryOf({ source: 'timetable' })).toBe('class');
    expect(categoryOf({ source: 'etl', lecture: 1 })).toBe('class');
    expect(categoryOf({ source: 'memo' })).toBe('mine');
    expect(categoryOf({ source: 'together' })).toBe('mine');
    expect(categoryOf({ source: 'google' })).toBe('ext');
    expect(categoryOf({ source: 'etl' })).toBe('ext');
  });

  it('D-day: 한국 날짜로 센다, 오늘 · 내일 = hot, 3일 안 = warm, 지난 것 = null', () => {
    const now = at('2026-11-28T23:30:00+09:00');
    expect(dDay(at('2026-11-28T23:59:00+09:00'), now)).toEqual({ text: 'D-day', level: 'hot' });
    expect(dDay(at('2026-11-29T00:10:00+09:00'), now)).toEqual({ text: 'D-1', level: 'hot' }); // 40분 뒤지만 내일
    expect(dDay(at('2026-11-30T00:00:00+09:00'), now)).toEqual({ text: 'D-1', level: 'hot' }); // 0:00 마감 = 그 전날(29일) 밤까지(E50)
    expect(dDay(at('2026-12-01T18:00:00+09:00'), now).level).toBe('warm');
    expect(dDay(at('2026-12-05T18:00:00+09:00'), now)).toEqual({ text: 'D-7', level: 'calm' });
    expect(dDay(at('2026-11-28T22:00:00+09:00'), now)).toBeNull();
  });

  it('여러 날 종일 일정은 이어진 막대 하나, 겹치면 다음 줄', () => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(dayStartKst('2026-11-23'), i));
    const ev = (id, s, e) => ({ id, start: `${s}T00:00:00+09:00`, end: `${e}T00:00:00+09:00` });
    const lanes = packLanes([ev(1, '2026-11-24', '2026-11-27'), ev(2, '2026-11-25', '2026-11-26'), ev(3, '2026-11-27', '2026-11-28'), ev(4, '2026-11-20', '2026-11-24')], days);
    const by = Object.fromEntries(lanes.map((x) => [x.ev.id, x]));
    expect(by[1]).toMatchObject({ col: 1, span: 3, lane: 0 });
    expect(by[2]).toMatchObject({ col: 2, span: 1, lane: 1 });
    expect(by[3]).toMatchObject({ col: 4, span: 1, lane: 0 }); // 1번이 끝난 자리
    expect(by[4]).toMatchObject({ col: 0, span: 1, lane: 0 }); // 앞 주에서 이어진 것은 첫 칸부터
  });

  it("마감과 같은 날 · 같은 과제인 'eTL · ' 일정은 빼고, 수업 · 다른 날은 둔다", () => {
    const tasks = [{ id: 1, title: '[화학] 유기화학 문제풀이 3장', due: '2026-11-29T23:59:00+09:00' }];
    const events = [
      { id: 'a', source: 'google', title: 'eTL · 유기화학 문제풀이 3장', start: '2026-11-29T23:00:00+09:00' },
      { id: 'b', source: 'google', title: '유기화학 문제풀이 3장', start: '2026-11-30T23:00:00+09:00' },
      { id: 'c', source: 'timetable', title: '유기화학', start: '2026-11-29T10:00:00+09:00' },
      { id: 'd', source: 'memo', title: '저녁', start: '2026-11-29T19:00:00+09:00' },
    ];
    expect(dropDeadlineTwins(events, tasks).map((e) => e.id)).toEqual(['b', 'c', 'd']);
  });

  it('내가 넣은 일정 · 사본 티가 없는 바깥 일정은 마감과 이름이 겹쳐도 남는다(11-28 같은 이름 사라짐)', () => {
    const tasks = [{ id: 1, title: '토론 글 올리기', due: '2026-12-03T23:59:00+09:00' }];
    const events = [
      { id: 'mine', source: 'memo', title: '토론', start: '2026-12-03T15:30:00+09:00' },
      { id: 'meet', source: 'together', title: '토론', start: '2026-12-03T17:00:00+09:00' },
      { id: 'g', source: 'google', title: '토론', start: '2026-12-03T13:00:00+09:00' },
      { id: 'due', source: 'google', title: '토론 글 올리기', start: '2026-12-03T23:59:00+09:00' },
      { id: 'all', source: 'apple', title: '토론 글 올리기', start: '2026-12-03T00:00:00+09:00', end: '2026-12-04T00:00:00+09:00' },
    ];
    expect(dropDeadlineTwins(events, tasks).map((e) => e.id)).toEqual(['mine', 'meet', 'g']);
  });

  it('바깥 종일 일정 이름이 할 일 이름보다 짧으면(할 일이 품으면) 남는다(11-29 구글 종일 시험)', () => {
    const tasks = [{ id: 1, title: '시험 범위 정리', due: '2026-12-03T23:59:00+09:00' }];
    const events = [{ id: 'exam', source: 'google', title: '시험', start: '2026-12-03T00:00:00+09:00', end: '2026-12-04T00:00:00+09:00' }];
    expect(dropDeadlineTwins(events, tasks).map((e) => e.id)).toEqual(['exam']);
  });

  it('과목 색: 가나다순으로 다섯 색에 나눠 두 과목이 한 색이 되지 않는다', () => {
    setCourses(['유기화학', '생명과학 실험', '미적분학', '일반화학', '공학수학']);
    const colors = ['유기화학', '생명과학', '미적분학', '일반화학', '공학수학 실습'].map(tint);
    expect(new Set(colors).size).toBe(5);
    expect(tint('유기화학 퀴즈')).toBe(tint('유기화학')); // 첫 낱말이 같으면 같은 색
  });

  it('과목 색은 기기에 적어 두어, 다시 열고 새 과목이 생겨도 앞 과목 색이 그대로(여덟 색)', async () => {
    const box = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)) });
    vi.resetModules();
    const first = await import('./themeName.js');
    first.setCourses(['물리학', '화학']);
    const before = first.tint('화학');
    vi.resetModules();
    const again = await import('./themeName.js'); // 다시 연 화면
    again.setCourses(['가정학', '물리학', '화학', '경제학', '논리학', '디자인', '라틴어', '미술사']); // 가나다순 앞에 새 과목
    expect(again.tint('화학')).toBe(before);
    expect(new Set(['가정학', '물리학', '화학', '경제학', '논리학', '디자인', '라틴어', '미술사'].map(again.tint)).size).toBe(8);
    vi.unstubAllGlobals();
  });

  it('종강까지: 2학기 12월 14일, 방학엔 없음', () => {
    expect(termLeft(at('2026-11-28T09:00:00+09:00'))).toBe('종강 D-16');
    expect(termLeft(at('2026-12-14T09:00:00+09:00'))).toBe('종강 D-day');
    expect(termLeft(at('2027-01-10T09:00:00+09:00'))).toBeNull();
  });
});
