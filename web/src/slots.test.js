import { describe, expect, it } from 'vitest';
import { dayEvents, daySlots, freeMinutes, hm } from './slots.js';
import { fromKst, toKstIso } from './time.js';

const day = fromKst(2026, 11, 11);
const at = (h, min = 0, d = 11) => toKstIso(fromKst(2026, 11, d, h, min));
const ev = (start, end) => ({ id: start, title: '수업', start, end });

describe('오늘 넣어 본 자리', () => {
  const busy = dayEvents([ev(at(13), at(14, 15)), ev(at(10), at(11, 15)), ev(at(9, 0, 12), at(10, 0, 12)), ev(at(23), at(1, 0, 12))], day);

  it('오늘 일정만 시작 순서로, 자정을 넘으면 자른다', () => {
    expect(busy.map((b) => [b.from, b.to])).toEqual([[600, 675], [780, 855], [1380, 1440]]);
    expect(dayEvents([{ id: 1, title: '종일', start: at(0), end: at(0, 0, 12) }], day)).toEqual([]); // 종일 일정은 하루를 다 막지 않는다
  });

  it('일정과 10분 띄우고, 앞 할 일이 잡은 자리를 비켜 간다', () => {
    const tasks = [{ minutes: 60, ready: 1 }, { minutes: 120, ready: 1 }, { minutes: 30, ready: 1 }];
    // 9:00부터: 60분은 9:00–10:00(10시 수업과 붙어 있어 안 됨) → 11:30–12:30, 120분은 14:30–16:30, 30분은 9:00–9:30
    expect(daySlots(tasks, busy, 9 * 60).map((s) => s && s.map(hm))).toEqual([['11:30', '12:30'], ['14:30', '16:30'], ['9:00', '9:30']]);
  });

  it('못 넣는 할 일은 null', () => {
    const tasks = [{ minutes: null, ready: 1 }, { minutes: 60, ready: 0 }, { minutes: 60, ready: 1, done: 1 }, { minutes: 600, ready: 1 }];
    expect(daySlots(tasks, busy, 20 * 60)).toEqual([null, null, null, null]);
  });

  it('일어나기 전에는 넣지 않는다', () => {
    expect(daySlots([{ minutes: 30, ready: 1 }], [], 3 * 60)).toEqual([[420, 450]]);
  });

  it('오늘 마감(dueMin)까지 못 끝내는 자리는 추천하지 않는다', () => {
    // 9:00부터 60분 자리는 11:30–12:30(10시 수업 뒤) → 12시 마감이면 없음, 13시 마감이면 그 자리
    const tasks = [{ minutes: 60, ready: 1, dueMin: 12 * 60 }, { minutes: 60, ready: 1, dueMin: 13 * 60 }];
    expect(daySlots(tasks, busy, 9 * 60).map((s) => s && s.map(hm))).toEqual([null, ['11:30', '12:30']]);
  });

  // 메모 '월요일 오전에 국축연 전화해보기'(11-15): 하기로 한 시간대 안에서 먼저, 없으면 예전처럼
  it('하기로 한 시간대(window)가 있으면 그 안에서 먼저 찾는다', () => {
    const morning = [540, 720];
    // 오전(9~12시): 9:00–9:15 → 둘째는 앞 할 일과도 10분 띄워 9:30–9:45(10시 수업 10분 앞까지 됨)
    expect(daySlots([{ minutes: 15, ready: 1, window: morning }, { minutes: 15, ready: 1, window: morning }], busy, 0).map((s) => s.map(hm))).toEqual([['9:00', '9:15'], ['9:30', '9:45']]);
    // 오전이 다 지났으면(지금 13:30) 예전처럼 지금 뒤
    expect(daySlots([{ minutes: 15, ready: 1, window: morning }], busy, 13 * 60 + 30).map((s) => s.map(hm))).toEqual([['14:30', '14:45']]);
    // 시간대 없는 할 일은 그대로
    expect(daySlots([{ minutes: 15, ready: 1 }], busy, 16 * 60 + 50).map((s) => s.map(hm))).toEqual([['16:50', '17:05']]);
    // 처음 1시간만 시간대 안이면 된다(9~10시에 90분 → 9:00–10:30). 다 들어가야 하는 규칙이면 시간대 밖 7시로 밀린다
    expect(daySlots([{ minutes: 90, ready: 1, window: [540, 600] }], [], 0)).toEqual([[540, 630]]);
  });

  it('남은 빈 시간', () => {
    expect(freeMinutes(busy, 12 * 60)).toBe(60 + 525);
    expect(freeMinutes(busy, 13 * 60 + 30)).toBe(525);
    expect(freeMinutes(busy, 2 * 60)).toBe(180 + 105 + 525); // 새벽 2시: 자는 시간은 빼고 일어나는 7시부터
  });
});
