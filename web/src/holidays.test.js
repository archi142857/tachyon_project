import { expect, it } from 'vitest';
import { HOLIDAYS, holidayOf } from './holidays.js';

it('공휴일만 담고(기념일 뺌), 대체공휴일은 그 이름으로', () => {
  expect(holidayOf('2026-12-25')).toBe('크리스마스');
  expect(holidayOf('2026-10-05')).toBe('대체공휴일');
  expect(holidayOf('2026-05-08')).toBeUndefined(); // 어버이날(기념일 — 쉬는 날 아님)
  expect(holidayOf('2026-12-24')).toBeUndefined();
  expect(Object.keys(HOLIDAYS).every((k) => /^202[67]-\d{2}-\d{2}$/.test(k))).toBe(true);
});
