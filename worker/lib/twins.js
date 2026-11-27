// 겹친 일정 합치기 (담당: 서버 세션)
//
// 같은 일을 여러 캘린더(eTL 수업 · 폰 캘린더 · eTL 공지 · 메모)가 따로 가져와 달력에 두세 번 보이던 것을 하나로 보여 준다
// (11-19 사람 "달력 중복되는게 너무 많은데, 알아서 통합해줘"). DB는 지우지 않는다 — 캘린더 수집이 다시 넣어도 그대로 합쳐진다.
// 같은 일 = 같은 날 + 제목이 같은 일(공백 · 기호를 빼고 한쪽이 다른 쪽을 품거나 두 글자 조각이 60 % 이상 겹침) +
//   시각 일정끼리는 시작이 30분 안(같은 캘린더끼리는 같은 시각만), 종일끼리는 같은 날 · 같은 길이(하루짜리끼리 · 여러 날끼리),
//   하루짜리 종일 + 그날 첫 시각 일정은 시각 일정으로.
// 남는 것: 시각 일정 > 여기서 고칠 수 있는 것(메모 · 시간표 · 공지) > eTL > 구글 등 > 폰. 제목은 가장 자세한(긴) 것, 장소 · 끝은 빈칸을 다른 것에서.
// ponytail: 합친 것을 고치거나 지우면 남는 것 하나만 바뀐다 — 시각 · 제목이 달라지면 가려 있던 다른 캘린더 것이 다시 보인다.
//   자주 그러면 합친 id들을 화면에 넘겨 같이 고치기.

import { DAY_MS, kstDate, kstIso } from './time.js';
import { semesterEnd } from '../3_memo_popup.js';

const RANK = { etl: 1, google: 2, apple: 2, naver: 2, device: 3 };
const WINDOW_MS = 30 * 60000;

const key = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const pairs = (s) => Array.from({ length: Math.max(s.length - 1, 0) }, (_, i) => s.slice(i, i + 2));
const allDay = (e) => e.start.length === 10;
const nextDay = (d) => kstDate(Date.parse(`${d}T00:00:00+09:00`) + DAY_MS);
const oneDay = (e) => !e.end || e.end <= nextDay(e.start);

/** 두 제목이 같은 일을 가리키나 */
export function sameTitle(a, b) {
  const [x, y] = [key(a), key(b)];
  if (x && x === y) return true; // 한 글자 제목('밥')도 같으면 같은 일
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 2 && long.includes(short)) return true;
  const p = pairs(x);
  const q = pairs(y);
  const n = p.length + q.length;
  if (!p.length || !q.length) return false;
  let hit = 0;
  for (const g of p) {
    const i = q.indexOf(g);
    if (i >= 0) hit++, q.splice(i, 1);
  }
  return (2 * hit) / n >= 0.6;
}

function sameTime(a, b) {
  if (allDay(a) && allDay(b)) return a.start === b.start && oneDay(a) === oneDay(b); // 시험 날 + 시험 기간은 따로
  if (allDay(a) || allDay(b)) {
    const [d, t] = allDay(a) ? [a, b] : [b, a];
    return oneDay(d) && t.start.startsWith(d.start);
  }
  const gap = Math.abs(Date.parse(a.start) - Date.parse(b.start));
  return a.source === b.source ? gap === 0 : gap < WINDOW_MS; // 같은 캘린더에 이어 넣은 블록(공부 13:00 · 13:30)은 따로
}

const better = (a, b) => allDay(a) - allDay(b) || (RANK[a.source] ?? 0) - (RANK[b.source] ?? 0) || a.id - b.id;

function merge(group) {
  if (group.length === 1) return group[0];
  const all = [...group].sort(better);
  const [keep] = all;
  const title = all.reduce((t, e) => (key(e.title).length > key(t).length ? e.title : t), keep.title);
  const end = keep.end ?? (allDay(keep) ? null : (all.find((e) => !allDay(e) && e.end > keep.start)?.end ?? null));
  return {
    ...keep,
    title,
    end,
    place: all.find((e) => e.place)?.place ?? null,
    important: all.some((e) => e.important) ? 1 : 0,
    remind: all.find((e) => e.remind != null)?.remind ?? null,
  };
}

/** 일정 목록(start · id 순) → 같은 일끼리 묶은 무리들 [[줄, …], …]. 합친 것을 고칠 때 무리의 다른 줄도 찾으려면 이것을 쓴다 */
export function twinGroups(events) {
  const days = new Map();
  for (const e of events) {
    const d = e.start.slice(0, 10);
    if (!days.has(d)) days.set(d, []);
    const groups = days.get(d);
    // 무리의 첫 시각 일정(없으면 첫 줄)과만 견준다: 종일 공지 하나가 그날 같은 이름 수업 둘을, 이어진 일정이 사슬처럼 묶지 않게
    const g = groups.find((g) => {
      const ref = (!allDay(e) && g.find((m) => !allDay(m))) || g[0];
      return sameTime(ref, e) && sameTitle(ref.title, e.title);
    });
    if (g) g.push(e);
    else groups.push([e]);
  }
  return [...days.values()].flat();
}

/** 일정 목록(start · id 순) → 겹친 것을 하나로 합친 목록(start · id 순). 행 모양은 그대로 */
export function mergeTwins(events) {
  return twinGroups(events)
    .map(merge)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id - b.id));
}

// ── 보이지 않게 할 일정 ──────────────────────────────────────────

const STALE_DEVICE_MS = 3 * DAY_MS;
const OUTSIDE = new Set(['device', 'google', 'apple', 'naver']);

/**
 * 달력 · 브리핑 · 알림에서 뺄 일정을 고르는 함수 → (row) => 보이면 true. DB는 그대로 둔다(다시 받으면 바로 맞는다). 11-28 수집 감사:
 * 1. 구글을 연동했는데 폰 캘린더를 3일 넘게 못 받았으면 폰 사본(device)을 뺀다. 구글에서 옮기거나 끝낸 일정이 폰 사본으로 옛 자리에 남았다
 *    (한 계정 362줄 — 폰은 앱을 열 때만 올린다). 구글 연동이 같은 일정을 새로 받는다.
 * 2. eTL 수업(api-class)과 이름이 같은 바깥 캘린더(폰 · 구글 · 애플 · 네이버) 일정은 그 학기 종강 뒤면 뺀다. 그쪽 매주 반복은 종강을 몰라
 *    5월까지 이어졌다(124줄). 종강 = 그 과목 마지막 eTL 수업 날의 학기 끝(3_memo_popup.js semesterEnd, 2026-2학기 12-14).
 * 사람이 리마인드 · 중요를 고른 줄은 남긴다. row에는 title · start · source · remind · important가 있어야 한다
 */
export async function visibleFilter(env, userId, now = Date.now()) {
  const [stale, lectures] = await env.DB.batch([
    env.DB.prepare(
      "SELECT EXISTS (SELECT 1 FROM gcal WHERE user_id = ?1) AND NOT EXISTS (SELECT 1 FROM log WHERE action = 'device_sync' AND at >= ?2 AND user_id = ?1) AS hide",
    ).bind(userId, kstIso(now - STALE_DEVICE_MS)),
    env.DB.prepare("SELECT title, max(start) AS last FROM events WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'api-class-%' GROUP BY title").bind(userId),
  ]);
  const hideDevice = Boolean(stale.results[0]?.hide);
  const endOf = new Map(lectures.results.map((r) => [key(r.title), semesterEnd(r.last.slice(0, 10))]));
  return (row) => {
    if (row.remind != null || row.important) return true;
    if (hideDevice && row.source === 'device') return false;
    if (!OUTSIDE.has(row.source)) return true;
    const end = endOf.get(key(row.title));
    return !end || row.start.slice(0, 10) <= end;
  };
}
