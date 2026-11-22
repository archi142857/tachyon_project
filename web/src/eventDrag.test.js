// 달력 일정 끌기 계산(components/useEventDrag.js): 손 위치 → 칸·분, 놓일 자리(15분 눈금, 맨 위·아래를 넘지 않게)
import { describe, expect, it } from 'vitest';
import { dropTarget, pointAt } from './components/useEventDrag.js';

const box = { left: 0, top: 0, width: 300, height: 600 }; // 3일, 9–19시(10시간) → 한 시간 60px

describe('useEventDrag', () => {
  it('손 위치를 칸 번호와 분으로', () => {
    expect(pointAt(150, 60, box, 3, 9, 19)).toEqual({ day: 1, min: 600 });
    expect(pointAt(-20, 0, box, 3, 9, 19).day).toBe(0); // 바깥은 끝 칸
    expect(pointAt(999, 0, box, 3, 9, 19).day).toBe(2);
  });

  it('옮기기: 길이 그대로, 잡은 곳 기준, 15분 눈금, 범위 안', () => {
    const item = { day: 0, from: 600, to: 660, grab: 10 };
    expect(dropTarget('move', { day: 2, min: 737 }, item, 9, 19)).toEqual({ day: 2, from: 720, to: 780 });
    expect(dropTarget('move', { day: 0, min: 400 }, item, 9, 19)).toEqual({ day: 0, from: 540, to: 600 }); // 9시 위로 못 감
    expect(dropTarget('move', { day: 0, min: 1200 }, item, 9, 19)).toEqual({ day: 0, from: 1080, to: 1140 }); // 19시 아래로 못 감
  });

  it('길이 바꾸기: 시작은 그대로, 적어도 15분, 맨 아래까지', () => {
    const item = { day: 1, from: 600, to: 660, grab: 0 };
    expect(dropTarget('resize', { day: 2, min: 716 }, item, 9, 19)).toEqual({ day: 1, from: 600, to: 720 });
    expect(dropTarget('resize', { day: 1, min: 500 }, item, 9, 19)).toEqual({ day: 1, from: 600, to: 615 });
    expect(dropTarget('resize', { day: 1, min: 9999 }, item, 9, 19)).toEqual({ day: 1, from: 600, to: 1140 });
  });

  it('자정을 넘는 일정: 옮겨도 그날 안으로 줄이지 않고, 손잡이를 맨 아래에 두면 원래 끝', () => {
    const item = { day: 0, from: 1380, to: 1560, grab: 30 }; // 23시 ~ 다음 날 2시, 0–24시 축
    expect(dropTarget('move', { day: 0, min: 1412 }, item, 0, 24)).toEqual({ day: 0, from: 1380, to: 1560 });
    expect(dropTarget('move', { day: 1, min: 1230 }, item, 0, 24)).toEqual({ day: 1, from: 1200, to: 1380 });
    expect(dropTarget('resize', { day: 0, min: 1438 }, item, 0, 24).to).toBe(1560);
    expect(dropTarget('resize', { day: 0, min: 1412 }, item, 0, 24).to).toBe(1410); // 위로 끌면 그날 안으로
  });

  it('주간 달력의 0–24시 축: 0시 · 24시에서 멈추고, 밤을 넘는 일정은 길이 그대로 늦춘다', () => {
    const item = { day: 0, from: 600, to: 660, grab: 0 };
    expect(pointAt(0, 300, box, 3, 0, 24)).toEqual({ day: 0, min: 720 }); // 칸 가운데 = 12시
    expect(dropTarget('move', { day: 0, min: 1430 }, item, 0, 24)).toEqual({ day: 0, from: 1380, to: 1440 }); // 24시 아래로 못 감
    expect(dropTarget('move', { day: 0, min: -30 }, item, 0, 24)).toEqual({ day: 0, from: 0, to: 60 }); // 0시 위로 못 감
    expect(dropTarget('resize', { day: 0, min: 9999 }, item, 0, 24).to).toBe(1440); // 밤을 넘지 않던 일정은 24시까지만
    expect(dropTarget('move', { day: 0, min: 1395 }, { day: 0, from: 1380, to: 1560, grab: 0 }, 0, 24)).toEqual({ day: 0, from: 1395, to: 1575 }); // 23시–2시를 15분 늦춤
  });
});

describe('달력 한 시간 높이(11-15)', () => {
  it('기본 높이(짧은 일정 때문에 늘리지 않음), 배율은 하루 한 화면 ~ 160px 안', async () => {
    const { autoHour, clampZoom } = await import('./components/WeekCalendar.jsx');
    expect(autoHour({ fit: 30, base: 52 })).toBe(52); // 11-20: 짧은 일정은 한 줄로 그리고 한 시간은 늘 기본
    expect(autoHour({ fit: 60, base: 52 })).toBe(60); // 화면이 넉넉하면 하루를 꽉 채움
    expect(clampZoom(0.01, 46, 30) * 46).toBeCloseTo(30); // 하루 한 화면보다 작게는 안 됨
    expect(clampZoom(10, 46, 30) * 46).toBeCloseTo(160);
    expect(clampZoom(1, 46, 30)).toBe(1);
  });
});

describe('주간 달력 굴릴 몫', () => {
  it('보이는 날 앞뒤로 더 그려 둘 날 수(calPad)', async () => {
    const { calPad } = await import('./components/WeekCalendar.jsx');
    expect(calPad(3)).toBe(7);
    expect(calPad(7)).toBe(14);
  });
});
