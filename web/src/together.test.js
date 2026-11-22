// 다 같이 빈 시간 예시(11-13 겹쳐 보기): 서버 groupFree와 같은 모양, 내 일정이 있는 칸은 빠진다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { groupFree, makeTogether, meetView } from './togetherExample.js';

describe('예시 groupFree', () => {
  const t = makeTogether(new Date('2026-11-13T09:00:00+09:00'));
  beforeEach(() => vi.setSystemTime(new Date('2026-11-13T09:00:00+09:00'))); // 끝난 칸은 0이라 '지금'을 아래 날짜보다 앞에 고정
  afterEach(() => vi.useRealTimers());
  it('끝난 칸은 0, 다 같이 빈 시간에서도 빠진다(서버처럼 — 두 사람 그룹이면 상대의 지난 일정이 보여서)', () => {
    vi.setSystemTime(new Date('2026-11-16T12:00:00+09:00')); // 월요일 12시
    const r = groupFree(t, 201, { from: '2026-11-16', days: 1, mine: [] });
    expect(r.slots.slice(6, 9).map((s) => [s.start.slice(11, 16), s.free])).toEqual([['11:00', 0], ['11:30', 0], ['12:00', 3]]);
    expect(r.together.map((x) => `${x.start.slice(11, 16)}–${x.end.slice(11, 16)}`)).toEqual(['12:00–14:00', '18:00–21:00']);
  });
  it('30분 칸, 사람 수만, 같은 날 이어진 구간', () => {
    const r = groupFree(t, 201, { from: '2026-11-16', days: 1, mine: [] }); // 월요일
    expect(r.slot).toBe(30);
    expect(r.slots).toHaveLength(32); // 08:00~24:00
    expect(r.known).toBe(3);
    expect(r.together.map((x) => `${x.start.slice(11, 16)}–${x.end.slice(11, 16)}`)).toEqual(['08:00–09:00', '12:00–14:00', '18:00–21:00']);
  });
  it('내 일정(끝 없으면 1시간)이 있는 칸은 다 같이 빈 시간에서 빠지고, 종일 일정은 안 센다', () => {
    const mine = [{ start: '2026-11-16T12:30:00+09:00', end: null }, { start: '2026-11-16', end: null }];
    const r = groupFree(t, 201, { from: '2026-11-16', days: 1, mine });
    expect(r.together.map((x) => `${x.start.slice(11, 16)}–${x.end.slice(11, 16)}`)).toEqual(['08:00–09:00', '12:00–12:30', '13:30–14:00', '18:00–21:00']);
    // 다 같이 비는 일요일에 종일 일정만: 거르기가 없으면 9시(UTC 0시)부터 1시간이 빠져 08:00–09:00 · 10:00–21:00
    const sunday = groupFree(t, 201, { from: '2026-11-22', days: 1, mine: [{ start: '2026-11-22', end: null }] });
    expect(sunday.together.map((x) => `${x.start.slice(11, 16)}–${x.end.slice(11, 16)}`)).toEqual(['08:00–21:00']);
  });
  it('없는 그룹은 404(TogetherPage가 status로 보일 화면을 고른다)', () => {
    let err;
    try {
      groupFree(t, 999, { from: '2026-11-16' });
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ message: '그룹을 찾지 못했어요. 목록에서 다시 골라 주세요', status: 404 });
  });
});

describe('예시 모임 시간표(meetView)', () => {
  it('하루 시작 · 끝의 분도 센다(09:30~11:30, 30분 칸)', () => {
    const t = makeTogether(new Date('2026-11-13T09:00:00+09:00'));
    t.meets.push({ id: 999, groupId: 201, title: '예시', from: '2026-11-16', to: '2026-11-16', dayStart: '09:30', dayEnd: '11:30', slot: 30, length: 60 });
    expect(meetView(t, 999).slots.map((s) => s.start.slice(11, 16))).toEqual(['09:30', '10:00', '10:30', '11:00']);
  });
});
