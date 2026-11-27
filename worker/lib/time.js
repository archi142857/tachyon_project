// 시각 글자 (담당: 서버 세션)
//
// schema.sql 머리말대로 DB의 시각은 '2026-11-13T15:00:00+09:00', 종일 일정은 날짜만 '2026-11-13'.
// 모두 한국 시간(+09:00) 한 모양이라 글자 비교만으로 순서·기간을 맞게 잴 수 있다.
// 종일 일정의 end는 ICS처럼 '끝난 다음 날'(그날은 포함 안 함)이다: 11/12 하루짜리 = start 11-12, end 11-13.

export const KST_MS = 9 * 3600000;
export const DAY_MS = 86400000;

/** 밀리초 → '2026-11-13T15:00:00+09:00' */
export function kstIso(ms = Date.now()) {
  return `${new Date(ms + KST_MS).toISOString().slice(0, 19)}+09:00`;
}

/** 밀리초 → 한국 날짜 '2026-11-13' */
export function kstDate(ms = Date.now()) {
  return new Date(ms + KST_MS).toISOString().slice(0, 10);
}

/** 그날 한국 0시의 밀리초 */
export function kstMidnight(ms = Date.now()) {
  return Math.floor((ms + KST_MS) / DAY_MS) * DAY_MS - KST_MS;
}

/**
 * 이번 정규 학기 개강 '2026-09-01'(서울대 2026학년도: 1학기 3월 2일 · 2학기 9월 1일, 11-28 학사일정으로 확인).
 * 1 · 2월은 지난해 2학기, 7 · 8월은 그해 1학기. 수집 기간의 앞쪽 끝을 여기까지 넓힌다(11-28: 9월 일정이 0줄이었다)
 */
export function termStart(ms = Date.now()) {
  const [y, m] = kstDate(ms).split('-').map(Number);
  if (m >= 9) return `${y}-09-01`;
  if (m >= 3) return `${y}-03-02`;
  return `${y - 1}-09-01`;
}

/** 수집 기간의 시작(밀리초): 지난 30일과 이번 학기 개강 가운데 이른 쪽 */
export function pastFrom(ms = Date.now(), days = 30) {
  return Math.min(kstMidnight(ms) - days * DAY_MS, Date.parse(`${termStart(ms)}T00:00:00+09:00`));
}
