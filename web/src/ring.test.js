// 하루 고리: 붙어 보이는 구간 가르기(사람 11-13 "같은 모양이나 색깔로 연속된 일정이 표시되면 분간이 안 됨", 디자인 '11-13' ④)
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DayRing, { ringRuns } from './components/DayRing.jsx';
import DensityRing from './components/DensityRing.jsx';
import TaskList, { subjectOf } from './components/TaskList.jsx';
import { TaskRow } from './components/TasksCard.jsx';
import TodayView from './components/TodayView.jsx';
import { keepInMemory, snoozeTask } from './taskLocal.js';

const arc = (key, from, to, kind) => ({ key, from, to, kind });

describe('ringRuns', () => {
  it('붙어 있는 수업 둘: 뒤 시작에 금, 둘째를 뒤집어 그림', () => {
    const r = ringRuns([arc('a', 540, 600, 'timetable'), arc('b', 600, 690, 'timetable')]);
    expect(r.seps).toEqual([600]);
    expect([...r.alt]).toEqual(['b']);
  });
  it('쉬는 시간 15분(예시 16:30–17:20, 17:35–18:25, 18:40–19:30)도 붙어 보이니 금 둘, 번갈아(가운데만)', () => {
    const r = ringRuns([arc('c', 1120, 1170, 'timetable'), arc('a', 990, 1040, 'timetable'), arc('b', 1055, 1105, 'timetable')]);
    expect(r.seps).toEqual([1055, 1120]);
    expect([...r.alt]).toEqual(['b']);
  });
  it('넣어 본 자리 둘도 같은 규칙', () => {
    const r = ringRuns([arc('t1', 1180, 1300, 'slot'), arc('t2', 1310, 1430, 'slot')]);
    expect(r.seps).toEqual([1310]);
    expect([...r.alt]).toEqual(['t2']);
  });
  it('모양이 달라도 금은 긋고(디자인 규칙 하나), 뒤집기는 같은 모양끼리만', () => {
    const r = ringRuns([arc('a', 540, 600, 'timetable'), arc('b', 600, 660, 'ics')]);
    expect(r.seps).toEqual([600]);
    expect([...r.alt]).toEqual([]);
  });
  it('달력 일정과 메모 일정은 같은 □라 이어진 것으로 본다', () => {
    expect([...ringRuns([arc('i', 600, 660, 'ics'), arc('m', 660, 720, 'memo')]).alt]).toEqual(['m']);
  });
  it('30분 넘게 떨어지면 그대로', () => {
    const r = ringRuns([arc('a', 540, 600, 'timetable'), arc('b', 630, 660, 'timetable')]);
    expect(r.seps).toEqual([]);
    expect([...r.alt]).toEqual([]);
  });
  it('겹치면 앞 구간이 끝나는 곳에 금, 안에 다 들어간 구간은 건너뜀', () => {
    expect(ringRuns([arc('a', 540, 660, 'ics'), arc('b', 600, 720, 'ics')]).seps).toEqual([660]);
    const r = ringRuns([arc('a', 540, 720, 'ics'), arc('m', 600, 630, 'memo'), arc('c', 730, 780, 'ics')]);
    expect(r.seps).toEqual([730]);
    expect([...r.alt]).toEqual(['c']);
  });
});

// 기본(바우하우스) 고리 그림: 테마 없는 node에서는 ShapeRing을 그린다
describe('하루 고리 · 밀도 고리 그림', () => {
  const ring = (props) => renderToStaticMarkup(createElement(DayRing, { arcs: [arc('e1', 600, 660, 'timetable')], nowMin: 480, onPick: () => {}, loose: [], ...props }));
  const hasHour = (html, h) => new RegExp(`>${h}(<!-- -->)?시<`).test(html);
  it('고른 것이 고리에 있을 때만 나머지를 흐린다(끝낸 할 일 sel은 흐리게 두지 않음)', () => {
    expect(ring({ sel: 'e1' })).toContain('ring has-sel');
    expect(ring({ sel: 't9' })).not.toContain('has-sel');
  });
  it('바깥 메모 점과 30분 안의 시각 글자는 뺀다', () => {
    expect(hasHour(ring({}), 15)).toBe(true);
    expect(hasHour(ring({ loose: [15 * 60 + 10] }), 15)).toBe(false);
    expect(hasHour(ring({ loose: [15 * 60 + 40] }), 15)).toBe(true);
  });
  it('밀도 고리는 그날 awake로 나눈다', () => {
    const C = (2 * Math.PI * 12).toFixed(2);
    expect(renderToStaticMarkup(createElement(DensityRing, { day: { eventMin: 450, taskMin: 0, over: 0, awake: 900 } }))).toContain(`${(0.5 * C).toFixed(2)} ${C}`);
    expect(renderToStaticMarkup(createElement(DensityRing, { day: { eventMin: 950, taskMin: 0, over: 0, awake: 900 } }))).toContain('dring over');
    expect(renderToStaticMarkup(createElement(DensityRing, { day: { eventMin: 950, taskMin: 0, over: 0, awake: 1020 } }))).not.toContain('dring over');
  });
});

describe('할 일 줄 · 과목 묶음', () => {
  const taskRow = (due, now) => renderToStaticMarkup(createElement(TaskRow, { task: { id: 1, title: '예시 과제', due }, now: new Date(now), onDone: () => {}, onEdit: () => {}, onLater: () => {} }));
  it('날짜만 마감은 그날 23:59까지 지나지 않았다(9시부터 붉지 않음)', () => {
    expect(taskRow('2026-11-21', '2026-11-21T15:00:00+09:00')).not.toContain('late-due');
    expect(taskRow('2026-11-21', '2026-11-22T00:30:00+09:00')).toContain('late-due'); // 지난 마감은 붉게(위 줄의 짝)
    expect(taskRow('2026-11-21', '2026-11-22T00:30:00+09:00')).toContain('마감 내일로');
  });
  const list = (props) => renderToStaticMarkup(createElement(TaskList, { tasks: [], now: new Date('2026-11-22T14:00:00+09:00'), plan: [], onDone: () => {}, onEdit: () => {}, onDoneList: () => {}, ...props }));
  it('할 일 쪽: 처음 받기를 못 하면 한 줄 + [다시 시도], 내일로 미룬 것은 그렇다고', () => {
    expect(list({ loading: true })).toContain('불러오는 중');
    expect(list({ loading: true, failed: true, onRetry: () => {} })).toContain('다시 시도');
    keepInMemory(); // 이 기기에 적지 않고
    snoozeTask(5, '2026-11-23');
    expect(list({ tasks: [{ id: 5, title: '예시 미룬 과제' }, { id: 6, title: '예시 과제' }] }).match(/내일로 미룸/g)).toHaveLength(1);
  });
  it('제목 맨 앞 괄호가 붙어 있어도 괄호 안이 과목', () => {
    expect(subjectOf({ title: '[실험]보고서 쓰기' }, [])).toBe('실험');
    expect(subjectOf({ title: '[실험] 결과 정리' }, [])).toBe('실험');
  });
});

// 오늘 화면(예시 자료, 11-22 일요일 14:00)
describe('오늘 화면', () => {
  const view = (props) => renderToStaticMarkup(createElement(TodayView, { today: '2026-11-21T15:00:00.000Z', events: [], tasks: [], total: 0, now: new Date('2026-11-22T14:00:00+09:00'), ...props }));
  const task = (more) => ({ id: 3, title: '예시 과제', minutes: 120, ready: 1, ...more });
  const lecture = [{ id: 2, title: '예시 수업', start: '2026-11-22T14:00:00+09:00', end: '2026-11-22T17:00:00+09:00' }];
  it('0시~다음 날 0시 시각 일정은 종일 칩으로', () => {
    expect(view({ events: [{ id: 1, title: '예시 종일', start: '2026-11-22T00:00:00+09:00', end: '2026-11-23T00:00:00+09:00' }] })).toContain('chip allday');
  });
  it('오늘 마감이면 마감 뒤에 끝나는 자리는 추천하지 않고, 수업·자료 뒤면 그 까닭부터', () => {
    expect(view({ events: lecture, tasks: [task({ due: '2026-11-22T18:00:00+09:00' })], total: 1 })).toContain('마감 전에 넣을 빈 시간이 없어요');
    expect(view({ events: lecture, tasks: [task({ due: '2026-11-22T21:00:00+09:00' })], total: 1 })).toContain('어때요?');
    expect(view({ tasks: [task({ minutes: null, ready: 0 })], total: 1 })).toContain('수업을 듣거나 자료가 나온 뒤에 할 수 있어요');
  });
  it('다 미룬 날은 미뤘다고, 불러오는 동안은 하루가 비었다고 하지 않음', () => {
    expect(view({ total: 2 })).toContain('모두 미뤘어요');
    expect(view({ loading: true })).not.toContain('오늘 남은 빈 시간');
    expect(view({})).toContain('오늘 남은 빈 시간'); // 다 불러오면 보인다(위 줄의 짝)
  });
  it('처음 받기를 못 하면 할 일 칸에 한 줄 + [다시 시도](불러오는 중에 머물지 않음)', () => {
    const html = view({ loading: true, failed: true, onRetry: () => {} });
    expect(html).toContain('불러오지 못했어요');
    expect(html).toContain('다시 시도');
    expect(html).not.toContain('불러오는 중');
  });
  it('마감 뒤라 안 잡은 자리는 다음 할 일이 쓴다(17:10은 오늘 18:00 마감인 2시간짜리가 못 쓴 자리)', () => {
    expect(view({ events: lecture, tasks: [task({ due: '2026-11-22T18:00:00+09:00' }), task({ id: 4, minutes: 60 })], total: 2 })).toContain('17:10');
  });
});
