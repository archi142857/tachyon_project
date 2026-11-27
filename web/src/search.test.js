import { describe, expect, it } from 'vitest';
import { findAll } from './components/SearchSheet.jsx';

describe('찾기(11-28)', () => {
  it('일정 이름 · 장소, 할 일, 메모 글에서 띄어쓰기 · 대소문자 없이 찾고, 같은 일정은 한 번만', () => {
    const events = [
      { id: 1, title: '치과 예약', place: '서울대입구', start: '2026-12-01T10:00:00+09:00' },
      { id: 1, title: '치과 예약', place: '서울대입구', start: '2026-12-01T10:00:00+09:00' },
      { id: 2, title: '스터디', place: '301동 치과대학', start: '2026-12-02T10:00:00+09:00' },
      { id: 3, title: '알바', start: '2026-12-03T10:00:00+09:00' },
    ];
    const tasks = [{ id: 9, title: '동아리 회비 걷기' }];
    const memos = [{ id: 5, text: '동아리 회비 물어보기', created_at: '2026-11-25T10:00:00+09:00' }, { id: 'tmp-1', text: '회비' }];
    const now = new Date('2026-12-01T12:00:00+09:00');
    const r = findAll('치 과', { events, tasks, memos, now });
    expect(r.events.map((e) => e.id)).toEqual([2, 1]); // 다가오는 것 먼저, 지난 것은 뒤
    expect(findAll('회비', { events, tasks, memos }).tasks.map((t) => t.id)).toEqual([9]);
    expect(findAll('회비', { events, tasks, memos }).memos.map((m) => m.id)).toEqual([5]); // 보내는 중(tmp)은 빼고
    expect(findAll('  ', { events, tasks, memos }).events).toEqual([]);
  });
});
