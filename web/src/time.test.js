import { describe, expect, it } from 'vitest';
import { addDays, dateInput, dayIndex, dayLabel, dayStart, dayStartKst, daysUntil, deadlineLabel, deadlineShort, fromKst, hhmm, isDateOnly, isoFromInputs, kst, minuteOfDay, monthGrid, plusHourText, popupTime, repeatEnd, sameDay, shiftMonth, timeInput, toKstIso, weekStart, weekTitle, weeksLater } from './time.js';

// 예시 시각: 2026-11-09(월) 16:55 한국 시간
const now = fromKst(2026, 11, 9, 16, 55);

describe('time', () => {
  it('한국 시간으로 읽는다', () => {
    expect(now.toISOString()).toBe('2026-11-09T07:55:00.000Z');
    expect(kst(now)).toEqual({ y: 2026, m: 11, d: 9, wd: 0, h: 16, min: 55 });
  });

  it('주의 시작은 월요일 0시(한국 시간)', () => {
    expect(weekStart(fromKst(2026, 11, 15, 23, 59)).toISOString()).toBe('2026-11-08T15:00:00.000Z');
    expect(weekStart(fromKst(2026, 11, 16, 0, 0)).toISOString()).toBe('2026-11-15T15:00:00.000Z');
  });

  it('주간 달력은 오늘 0시부터 7일(오늘이 맨 앞)', () => {
    // 11-10(화) 15:30 → 그날 0시(한국), 7칸은 화·수·목·금·토·일·월
    const start = dayStart(fromKst(2026, 11, 10, 15, 30));
    expect(start.toISOString()).toBe('2026-11-09T15:00:00.000Z');
    expect(Array.from({ length: 7 }, (_, i) => kst(addDays(start, i)).wd)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekTitle(start)).toBe('11월 10일~16일');
    expect(dayIndex(start, fromKst(2026, 11, 10, 0, 0))).toBe(0);
    expect(dayIndex(start, fromKst(2026, 11, 9, 23, 59))).toBe(-1);
    // 자정 바로 전후
    expect(dayStart(fromKst(2026, 11, 30, 23, 59)).toISOString()).toBe('2026-11-29T15:00:00.000Z');
    expect(weekTitle(dayStart(fromKst(2026, 11, 28, 9)))).toBe('11월 28일~12월 4일');
  });

  it('주 제목과 달이 바뀌는 주', () => {
    expect(weekTitle(weekStart(now))).toBe('11월 9일~15일');
    expect(weekTitle(weekStart(fromKst(2026, 12, 1)))).toBe('11월 30일~12월 6일');
  });

  it('주 안에서 며칠째', () => {
    const start = weekStart(now);
    expect(dayIndex(start, fromKst(2026, 11, 10, 15))).toBe(1);
    expect(dayIndex(start, fromKst(2026, 11, 16, 0))).toBe(-1);
    expect(dayIndex(start, addDays(start, -1))).toBe(-1);
  });

  it('시각 글', () => {
    expect(hhmm(fromKst(2026, 11, 10, 9, 5))).toBe('9:05');
    expect(minuteOfDay(fromKst(2026, 11, 10, 15, 30))).toBe(930);
  });

  it('팝업 시간 칸: 끝을 모르면 1시간(11-13)', () => {
    expect(popupTime(fromKst(2026, 11, 10, 15).toISOString(), null)).toBe('11월 10일(화) 15:00~16:00'); // 끝 없으면 1시간(11-13)
    expect(popupTime(fromKst(2026, 11, 10, 15).toISOString(), fromKst(2026, 11, 10, 17).toISOString())).toBe('11월 10일(화) 15:00~17:00');
    expect(popupTime(fromKst(2026, 11, 25, 23).toISOString(), fromKst(2026, 11, 26, 0).toISOString())).toBe('11월 25일(수) 23:00~24:00'); // 자정에 끝나면 주간 달력처럼 24:00
    expect(popupTime(fromKst(2026, 11, 25, 23).toISOString(), null)).toBe('11월 25일(수) 23:00~24:00');
    expect(popupTime(null, null)).toBe('?');
  });

  it('한 시간 뒤 글 · 남은 날 수 · 같은 날 · 하루 제목(한국 0시 경계)', () => {
    expect(plusHourText('9:30')).toBe('10:30');
    expect(plusHourText('23:30')).toBeNull();
    expect(plusHourText('23:30', true)).toBe('00:30');
    expect(plusHourText('9시')).toBeNull();
    expect(daysUntil(fromKst(2026, 11, 23, 0, 1), fromKst(2026, 11, 22, 23, 59))).toBe(1); // UTC로는 같은 날
    expect(sameDay(fromKst(2026, 11, 22, 23, 59), fromKst(2026, 11, 23, 0, 0))).toBe(false); // UTC로는 같은 날
    expect(sameDay('2026-11-22T00:30:00+09:00', '2026-11-22T23:30:00+09:00')).toBe(true); // UTC로는 다른 날
    expect(weekTitle(fromKst(2026, 11, 22), 1)).toBe('11월 22일 일요일');
  });

  it('입력칸 값과 ISO 사이', () => {
    const iso = fromKst(2026, 11, 10, 9, 5).toISOString();
    expect(dateInput(iso)).toBe('2026-11-10');
    expect(timeInput(iso)).toBe('09:05');
    expect(isoFromInputs('2026-11-10', '09:05')).toBe('2026-11-10T09:05:00+09:00');
    expect(Date.parse(isoFromInputs('2026-11-10', '09:05'))).toBe(Date.parse(iso));
    expect(isoFromInputs('2026-11-10', '')).toBeNull();
  });

  it('서버로 보내는 시각은 +09:00, 종일 일정은 날짜만', () => {
    expect(toKstIso(fromKst(2026, 11, 13, 15))).toBe('2026-11-13T15:00:00+09:00');
    expect(isDateOnly('2026-11-13')).toBe(true);
    expect(isDateOnly('2026-11-13T15:00:00+09:00')).toBe(false);
    expect(dayStartKst('2026-11-13').toISOString()).toBe('2026-11-12T15:00:00.000Z');
  });

  it('채팅 날짜 줄', () => {
    expect(dayLabel(fromKst(2026, 11, 9, 8), now)).toBe('오늘');
    expect(dayLabel(fromKst(2026, 11, 8, 23), now)).toBe('어제');
    expect(dayLabel(fromKst(2026, 11, 7, 12), now)).toBe('11월 7일 (토)');
  });
});

describe('마감 글', () => {
  const now = fromKst(2026, 11, 11, 8, 0); // 수요일 08:00
  const at = (d, h, m = 0) => toKstIso(fromKst(2026, 11, d, h, m));
  it('날짜와 시각을 늘 함께', () => {
    expect(deadlineLabel(null, now)).toBe('마감 없음');
    expect(deadlineLabel(at(11, 23, 59), now)).toBe('마감 오늘 23:59 · 15시간 59분 남음');
    expect(deadlineLabel(at(11, 23, 59), fromKst(2026, 11, 11, 23, 14))).toBe('마감 오늘 23:59 · 45분 남음'); // 한 시간 안은 분만
    expect(deadlineLabel(at(11, 23, 59), fromKst(2026, 11, 11, 20, 59))).toBe('마감 오늘 23:59 · 3시간 남음'); // 딱 떨어지면 분 없이
    expect(deadlineLabel(at(12, 23, 59), now)).toBe('마감 내일 11/12(목) 23:59');
    expect(deadlineLabel(at(14, 18, 0), now)).toBe('마감 11/14(토) 18:00 · D-3');
    expect(deadlineLabel(at(9, 23, 59), now)).toBe('마감 지남 · 11/9(월) 23:59');
    expect(deadlineShort(at(11, 23, 59), now)).toBe('23:59');
    expect(deadlineShort(at(13, 9, 0), now)).toBe('금요일 9:00');
    expect(deadlineShort(at(12, 9, 0), now)).toBe('내일 9:00');
    expect(deadlineShort(at(25, 23, 59), now)).toBe('11/25 23:59');
    expect(deadlineShort(at(10, 9, 0), now)).toBe('지남');
    // 날짜만 마감은 그날 23:59(예전엔 한국 9:00으로 읽혀 오전 중에 '지남')
    expect(deadlineLabel('2026-11-11', fromKst(2026, 11, 11, 10, 0))).toBe('마감 오늘 23:59 · 13시간 59분 남음');
    expect(deadlineShort('2026-11-11', fromKst(2026, 11, 11, 10, 0))).toBe('23:59');
  });
});

describe('월 달력', () => {
  it('1일이 든 주 월요일부터 42칸, 달 옮기기', () => {
    const grid = monthGrid(2026, 11);
    expect(grid).toHaveLength(42);
    expect(kst(grid[0])).toMatchObject({ m: 10, d: 26, wd: 0 }); // 2026-11-01은 일요일
    expect(shiftMonth({ y: 2026, m: 12 }, 1)).toEqual({ y: 2027, m: 1 });
    expect(shiftMonth({ y: 2026, m: 1 }, -1)).toEqual({ y: 2025, m: 12 });
  });
});

describe('매주 반복(11-28 일정 넣기)', () => {
  it('끝 = 종강(2학기 12/14 · 1학기 6/15), 종강 뒤 · 방학이면 6주 뒤. 서버 repeatUntil과 같다', () => {
    expect(repeatEnd('2026-11-25')).toBe('2026-12-14');
    expect(repeatEnd('2026-04-01')).toBe('2026-06-15');
    expect(repeatEnd('2026-12-20')).toBe('2027-01-31');
    expect(repeatEnd('2027-01-10')).toBe('2027-02-21');
    expect(weeksLater('2026-11-25T19:00:00+09:00', 2)).toBe('2026-12-09T19:00:00+09:00');
    expect(weeksLater('2026-12-30', 1)).toBe('2027-01-06');
    expect(weeksLater(null, 1)).toBe(null);
  });
});
