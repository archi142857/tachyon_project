// 반복 일정 묶음 · 지우기 (12-04 사람: "반복되는 일정 지울 때 전체/일부 지울 수 있게", 메모 '…일정에서 지우기'로도 — 3_memo_popup.js)
//
// DB에는 되풀이 규칙 칸이 없다. 반복 일정은 날마다 한 줄씩이다. 묶음 = 같은 이름이고, 같은 출처면 같은 열쇠(seriesKey),
// 다른 출처면 같은 시작 시각(12-07: 구글 일정이 끝난 뒤 같은 이름 · 시각의 폰 캘린더 일정이 이어져, 구글 것만 지우고 폰 것이 남았다):
//   폰 캘린더 '<폰 일정 id>@<시작>' → 폰 일정 id          주소 캘린더(ICS) '<UID>#<반복 열쇠>' → UID
//   구글 연동 '<id>_<날짜>' → id                          eTL API 수업 'api-class-<과목>-<날>-<시각>' → 'api-class-<과목>'
//   메모 매주 'memo:<id>:w3' → 'memo:<id>'                달력에서 넣은 매주 'add:<열쇠>:w3' → 'add:<열쇠>'(7_items.js createEvent)
//   시간표 사진 'tt:<이름>|…' → 'tt:<이름>'                ext_id가 없는 줄(12-04 전에 달력에서 넣은 매주 등) → 같은 요일 · 시각
// 지우기 범위(scope): one = 이 줄만, after = 이 줄과 그 뒤, all = 묶음 모두(지난 것도).
// Tachyon 것(메모 · 시간표 · 공지 · 고친 사본)과 구글 연동 일정은 줄을 지운다. 구글 연동은 트리거(gcal_gone)로 구글에서도 지우고,
//   all이면 반복 원본 id도 넣어 구글의 반복 전체를 지운다.
// 다른 캘린더(eTL · 애플 · 네이버 · 폰 · 주소로 붙인 구글)에서 온 것은 그 캘린더가 원본이라 지우면 다음 수집 때 다시 생긴다 →
//   Tachyon에서만 가린다(events.moved_to): HIDE_ONE = 이 줄만, HIDE_ON = 이 줄부터(수집이 나중에 넣는 같은 묶음의 새 줄도 가린다,
//   2_collect_ics.js eventStatements). 가린 줄은 POST /api/events/show로 다시 보인다(되돌리기).

export const HIDE_ONE = 0;
export const HIDE_ON = -1;
export const SCOPES = new Set(['one', 'after', 'all']);
const FEEDS = new Set(['etl', 'google', 'apple', 'naver', 'device']);

/** 지우면 다시 생기는 출처라 가리기만 하는가(구글은 연동했으면 지운다) */
export const hides = (row, linked) => FEEDS.has(row.source) && !(row.source === 'google' && linked);

const weekday = (start) => new Date(`${start.slice(0, 10)}T00:00:00Z`).getUTCDay();

const clock = (start) => (start.length > 10 ? start.slice(11, 16) : '');
/** 같은 묶음인가(위 규칙) */
export const sameSeries = (a, b) =>
  a.id === b.id || (a.title === b.title && (a.source === b.source ? !a.ext_id === !b.ext_id && seriesKey(a) === seriesKey(b) : clock(a.start) === clock(b.start)));

/** 묶음 열쇠(같은 출처 · 같은 이름 안에서 비교한다). 위 표 그대로 */
export function seriesKey({ source, ext_id: ext, gcal_id, start }) {
  if (!ext) return `~${weekday(start)}|${start.slice(11, 16)}`;
  if (source === 'device') return ext.split('@')[0];
  if (source === 'google' && ext === gcal_id) return ext.split('_')[0];
  if (ext.startsWith('api-class-')) return ext.split('-').slice(0, 3).join('-');
  if (source === 'timetable') return ext.split('|')[0];
  if (source === 'memo') return ext.replace(/:w\d+$/, '');
  return ext.split('#')[0];
}

const COLS = 'id, title, start, "end", source, ext_id, gcal_id, moved_to';

/**
 * 그 일정과 같은 묶음의 줄(시작 순). 고친 사본에 가려 둔 원본(moved_to > 0)도 넣는다 — 함께 지우려고. 이미 가린 줄(0 · -1)은 뺀다.
 * 없는 일정이면 null. 같은 이름만 읽는다((user_id, start) 색인 안에서 그 사람 일정을 한 번 훑는다)
 */
export async function seriesOf(env, userId, id) {
  const row = await env.DB.prepare(`SELECT ${COLS} FROM events WHERE id = ? AND user_id = ?`).bind(id, userId).first();
  if (!row) return null;
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM events WHERE user_id = ? AND title = ? AND (moved_to IS NULL OR moved_to > 0) ORDER BY start`)
    .bind(userId, row.title)
    .all();
  return { row, rows: results.filter((r) => sameSeries(row, r)) };
}

/** 화면에 보이는 줄 수: count = 묶음 모두, after = 이 줄과 그 뒤 */
export function seriesCount({ row, rows }) {
  const seen = rows.filter((r) => r.moved_to == null);
  return { count: seen.length, after: seen.filter((r) => r.start >= row.start).length };
}

/**
 * 지우기 · 가리기. linkedOf = 구글 연동 여부를 묻는 함수(구글 일정일 때만 부른다).
 * → { ids: 화면에서 뺄 줄, hidden: 가린 줄(되돌리기 = 다시 보이기), deleted: 지운 줄 수, restored: 지운 줄에 가려 있던 옛 일정이 다시 보임 } 또는 null(없는 일정)
 */
export async function removeEvents(env, userId, id, scope, linkedOf) {
  const found = scope === 'one'
    ? await env.DB.prepare(`SELECT ${COLS} FROM events WHERE id = ? AND user_id = ?`).bind(id, userId).first().then((row) => row && { row, rows: [row] })
    : await seriesOf(env, userId, id);
  if (!found) return null;
  const { row, rows } = found;
  const linked = rows.some((r) => r.source === 'google') && (await linkedOf());
  const picked = scope === 'after' ? rows.filter((r) => r.start >= row.start) : scope === 'all' ? rows : [row];
  const hide = picked.filter((r) => hides(r, linked));
  const drop = picked.filter((r) => !hides(r, linked));
  // 고친 사본(source memo, 'edit:<원본 id>')은 원본과 함께 지운다. 한 줄만 지울 때는 그 줄 그대로(사본을 지우면 원본이 다시 보이는 길, 7_items.js)
  const copies = scope === 'one' ? [] : picked.filter((r) => r.moved_to > 0).map((r) => r.moved_to);
  const gone = [...drop.map((r) => r.id), ...copies];
  // 구글 반복 전체: 원본 id를 지우면 구글이 반복을 통째로 지운다(날마다 줄은 트리거가 따로 보내고, 이미 없으면 넘어간다 — 12_gcal.js)
  const g = scope === 'all' && linked && picked.find((r) => r.source === 'google' && r.ext_id === r.gcal_id && r.ext_id?.includes('_'));
  const base = g ? seriesKey(g) : null;
  const json = (list) => JSON.stringify(list);
  const done = await env.DB.batch([
    env.DB.prepare('UPDATE events SET moved_to = ? WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))').bind(scope === 'one' ? HIDE_ONE : HIDE_ON, userId, json(hide.map((r) => r.id))),
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND (id IN (SELECT value FROM json_each(?)) OR (source = 'memo' AND ext_id LIKE 'edit:%' AND id IN (SELECT value FROM json_each(?))))")
      .bind(userId, json(drop.map((r) => r.id)), json(copies)),
    ...(base ? [env.DB.prepare('INSERT OR IGNORE INTO gcal_gone (user_id, gcal_id) VALUES (?, ?)').bind(userId, base)] : []),
    // 지운 줄에 가려 있던 옛 일정('일정 변경' · 고친 사본의 원본)은 다시 보인다(전의 한 줄 지우기와 같게)
    env.DB.prepare('UPDATE events SET moved_to = NULL WHERE user_id = ? AND moved_to IN (SELECT value FROM json_each(?))').bind(userId, json(gone)),
  ]);
  return { ids: [...picked.map((r) => r.id), ...copies], hidden: hide.map((r) => r.id), deleted: done[1].meta?.changes ?? 0, restored: (done.at(-1).meta?.changes ?? 0) > 0 };
}
