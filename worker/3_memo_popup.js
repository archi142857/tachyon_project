// 3. 메모(나와의 채팅) → 즉시 팝업
//
// 흐름: 메모를 저장한다 → AI(짧은 메모 = 빠른 모델, 긴 메모 = 똑똑한 모델)에게 '일정·할 일·그냥 메모인지·이름·장소'를 묻는다(날짜·시각은 정규식)
//       → 팝업 후보(이름·날짜·시각·장소, 모르면 '?')를 돌려준다 → 사용자가 저장/고치기/취소 → events.
// 날짜·시각은 코드가 먼저 계산한다(위험 확인 '팝업 1초'의 대처). AI 답이 늦거나 실패하면 규칙만으로 팝업을 만든다.
// 할 일 메모(11-10 사람 "할 일만 딱 적으면 메모가 안 생김")는 '할 일로 넣을까요?' 팝업(popup.kind = 'task', 마감 = 날짜·시각 말).
//   날짜·시각 말이 없는 메모도 AI가 일정·할 일·그냥 메모를 가린다(지난 일은 AI를 부르지 않음). AI가 없거나 실패하면 규칙(looksLikeTodo).
// 그냥 메모(생각·지난 일)와 팝업을 '취소'한 일정 메모는 메모로 남고, 밤 정리(4_night.js)가 읽는다. 할 일 팝업을 취소하면 밤 정리도 할 일로 만들지 않는다.
// 아는 일정으로 채우기(lib/known.js, AI 없이): '공수2 휴강 16일' → 내 '공학수학 2' 수업 시각·장소(popup.from),
//       '12일 늦은 밤에 회의'처럼 시간대만 쓰면 그 시간대의 비어 있는 시간(popup.free), '운동 2시간'처럼 길이를 쓰면 그 길이로(안 쓰면 1시간),
//       '… 16일로 변경' → 옮길 일정(popup.change). 저장 때 change_id를 주면 새 일정을 넣고 옛 일정은 가린다(events.moved_to, 구글 연동 중인 구글 일정은 그 자리에서 고침).
// 일정 지우기(12-04 사람 "‘아큐모, 채플 일정에서 지우기’처럼 넣으면 일정 사라지게"): 끝이 지우기 말이고 앞의 글에 내 일정 이름이 있으면
//       popup.kind = 'delete'(findDeletion, AI 없이). 저장하면 그 일정(반복이면 앞으로 모두 또는 한 번)을 지운다 — lib/series.js.
// 매주 되풀이(11-11 사람 "매주 목요일마다 하는 걸로 메모했는데"): '매주 …'·'목요일마다' → popup.repeat = { until: 학기 끝 }.
//       저장 때 repeat: true를 주면 그날부터 학기 끝까지 같은 요일·시각으로 주마다 한 줄씩 넣는다(ext_id 'memo:<id>', 'memo:<id>:w1' …).
//
// 주소 (worker/index.js가 /api/memo* 를 여기로 보낸다. 응답은 모두 JSON)
//   POST   /api/memo              { text }                    → { memo, popup }   popup은 일정·할 일이 아니면 null
//                                 suggest = false면 팝업을 만들지 않는다(popup null, AI 안 부름) — 메신저에서 찾은 후보(16_chat.js)를 사람이 '넣기'로 저장할 때 화면이 씀(11-26)
//   GET    /api/memo?before=&limit=                           → { memos }         오래된 것부터, event_id·task_id = 이 메모로 만든 일정·할 일
//   POST   /api/memo/:id/save     { title, date, time, end_time, end_date?, place, suggested, change_id, repeat } → { event, repeat? }
//                                 end_date = 끝 날짜(시작 날짜보다 뒤일 때만, 11-15 밤을 넘는 일정 · 여러 날 종일). 매주면 첫 날과의 날 수 그대로
//                                 suggested = 받았던 popup 그대로(고쳤는지 재려고), 없으면 edited(true = 고친 것으로 셈). 모르는 칸은 '?'
//                                 change_id = 옮길 일정(popup.change.id). 주면 그 일정은 달력에서 가려진다(구글 캘린더 연동 중인 구글 일정은 가리지 않고 그 자리에서 고친다 → event = 그 일정)
//                                 remind = 리마인드(시작 몇 분 전 0~1440, 없으면 안 함 — 11-16 사람 "팝업에서 바로 리마인드 할지 말지"). 할 일은 마감 몇 분 전(마감 없으면 안 함)
//                                 repeat = true면 매주 넣는다(학기 끝까지). 응답의 repeat = 넣은 횟수, event = 첫 주 일정
//                                 prep = [{ title, minutes }] 일정 전에 끝낼 할 일(11-14) → 마감 = 일정 시작인 할 일로, 응답 tasks
//                                 할 일: { kind: 'task', title, date, time, minutes, also, suggested, edited? } → { task, tasks }  (마감 날짜만 있으면 그날 23:59, 없으면 마감 없음)
//                                 also = [{ title, minutes }] 같은 메모의 나머지 할 일(마감은 같게, ext_id 'memo:<id>:2' …), tasks = 넣은 할 일 모두
//                                 일정 지우기: { kind: 'delete', items: [{ id, scope: 'one' | 'after' }] } → { ids, hidden, deleted } (lib/series.js removeEvents를 일정마다)
//   POST   /api/memo/:id/cancel   { kind?, app? }             → { ok }            일정 팝업 취소: 메모는 남아서 밤 정리가 읽는다. 할 일 · 지우기 팝업 취소: 메모로만(handled = 1)
//                                 app = true면 앱이 쓴 메모의 팝업('이 시간에 넣기' · 모임 잡기)이라 취소 기록(popup_cancel)을 남기지 않는다
//   PATCH  /api/memo/:id          { text }                    → { memo }          글만 고치기(11-28 달력 비교 시험: 오타 하나에 모두 지우기뿐이었다). 넣은 일정 · 할 일은 그대로
//   DELETE /api/memo/:id                                      → { ok }            붙은 파일도 지운다
//   POST   /api/memo/:id/file?name=  (본문 = 파일 그대로)     → { file }          메모에 파일 · 사진 하나(11-29, 합치기_결정 18 '나와의 채팅처럼'). 10 MB까지, 다시 올리면 바뀐다.
//                                 R2(PHOTOS) memo/<사용자>/<메모>/<이름> — DB 표 바꿈 없음. 글이 '📎 '로 시작하는 파일만 메모는 밤 정리가 읽지 않게 handled = 1
//   GET    /api/memo/:id/file                                 → 파일 그대로(본인만). 목록(GET /api/memo)의 메모마다 file = { name, type, size }(있을 때만)
//   DELETE /api/memo           { confirm: true }           → { ok, deleted }   메모 모두 지우기(11-15 사람). 메모로 만든 일정·할 일은 그대로
//
// 할 일 popup 모양: { kind: "task", title, date: 마감 날짜 또는 "?", time: 마감 시각 또는 "?", minutes?: 어림한 분, also?: [{ title, minutes }], plan?, by }
//   plan = 하기로 한 날·때 { date, from?, to?, said? }(분, taskPlan — 11-15 '월요일 오전에 …'). 화면이 그날 그때 빈 시간으로 추천하고 이 기기에 적어 둔다
//   (11-12 사람 "여러 개 한 메모에 적으면 분리해서 넣게") 이름 오타는 AI가 고친다. AI가 없으면 쉼표로만 나눈다
// 일정 popup 모양: { title, date: "2026-11-10", time: "15:00", end_time: "16:00"(안 썼으면 시작 + 1시간, 시각을 모르면 "?"), end_date(끝이 다음 날일 때만 — '밤 11시~1시'), place: "301동", by: "ai" | "rule",
//               from: "공학수학 2"(시각·장소를 가져온 내 일정, 없으면 없음), free: "늦은 밤"(이 시간대의 빈 시간을 골랐음, 없으면 없음), change: { id, title, start, remind }(옮길 일정, 없으면 없음. remind = 그 일정의 알림 몇 분 전, 없으면 null),
//               repeat: { until: "2026-12-14", term?: false }(매주 되풀이 메모, term: false = 종강일이 아닌 6주 뒤 끝. 넣을 다음 주가 없거나 매주가 아니면 없음), guessed: ["end_time"](사람이 안 쓴 칸, markGuessed),
//               usual: true(free를 AI의 '보통 하는 때'로 골랐음), prep: [{ title, minutes }](일정 전에 끝낼 할 일) — 셋도 없으면 없음 }
// 지우기 popup 모양: { kind: "delete", by: "rule", date: 쓴 날짜(from이면 지울 첫 날) 또는 null, from: true(그날부터 앞으로 끝남 — '오늘부로 종료', 아니면 없음),
//               items: [{ id: 지울 첫 줄, title, start, end, source, count: 그 줄부터 앞으로 몇 번, days: 그 요일들(0 = 일), hide: 다른 캘린더에서 온 것이라 Tachyon에서만 가림 }],
//               missing: [못 찾은 낱말], none: [이름은 있는데 지울 것이 없는 일정('이름(12월 7일)' — 그날 없음 · 앞으로 남은 것 없음)] }
// 표: memos(쓰기·읽기), events·tasks(source='memo', ext_id='memo:<메모 id>' — 밤 정리와 같은 이름), log(popup_save·popup_edit·popup_cancel·llm·llm_fail)

import { askJson, usageDetail } from "./llm.js";
import { SYSTEM, SCHEMA, userMessage } from "./prompts/memo_popup.js";
import { useKnown, suggestFree, lengthOf, useLength, partWindow, squeeze, abbreviates } from "./lib/known.js";
import { SCOPES, hides, removeEvents, sameSeries } from "./lib/series.js";
import { json, fail } from "./lib/http.js";
import { isLinked } from "./12_gcal.js";

export async function handle(request, env, ctx, user) {
  if (!user) return fail(401, "로그인이 필요해요");
  const url = new URL(request.url);
  const [, , idPart, action, extra] = url.pathname.split("/").filter(Boolean); // api / memo / :id / :action
  const id = idPart === undefined ? null : Number(idPart);
  // 메모 번호는 1부터(0을 '번호 없음'으로 보면 DELETE /api/memo/0이 메모 모두 지우기로 간다). 뒤에 더 붙은 주소도 없는 주소
  if (extra !== undefined || (id !== null && !(Number.isInteger(id) && id > 0))) return fail(404, "없는 주소예요");

  if (!id && request.method === "POST") return addMemo(request, env, ctx, user);
  if (!id && request.method === "GET") return listMemos(url, env, user);
  if (id && action === "save" && request.method === "POST") return savePopup(request, env, ctx, user, id);
  if (id && action === "cancel" && request.method === "POST") return cancelPopup(request, env, ctx, user, id);
  if (id && !action && request.method === "PATCH") return editMemo(request, env, user, id);
  if (id && !action && request.method === "DELETE") return deleteMemo(env, user, id);
  if (id && action === "file" && request.method === "POST") return putFile(request, env, user, id, url);
  if (id && action === "file" && request.method === "GET") return getFile(env, user, id);
  if (!id && request.method === "DELETE") return deleteAllMemos(request, env, user);
  return fail(404, "없는 주소예요");
}

const NO_MEMO = "메모를 찾지 못했어요. 메모 목록에서 다시 확인해 주세요";
const EVENT_OUT = `id, title, start, "end", place, source, important, remind, (source = 'memo' AND ext_id LIKE 'edit:%') AS edited`; // 7_items.js EVENT_COLUMNS와 같은 칸

// ── 주소별 처리 ──────────────────────────────────────────────

async function addMemo(request, env, ctx, user) {
  const body = (await request.json().catch(() => null)) ?? {}; // 본문 null도 빈 본문으로(500이 아니라 400)
  const text = String(body.text ?? "").trim();
  if (!text) return fail(400, "메모가 비어 있어요. 내용을 적어 주세요");
  if (text.length > 1000) return fail(400, "메모는 1000자까지 쓸 수 있어요. 줄여서 다시 보내 주세요");

  const now = new Date(Date.now()); // Date.now를 거쳐야 시험의 고정 시각을 따른다(new Date()는 시스템 시계, 7_items.js와 같게)
  // 저장과 팝업 만들기를 함께 돌려서 기다리는 시간을 줄인다.
  const [memo, popup] = await Promise.all([
    env.DB.prepare("INSERT INTO memos (user_id, text, created_at) VALUES (?, ?, ?) RETURNING id, text, created_at, handled")
      .bind(user.id, text, isoKst(now))
      .first(),
    body.suggest === false ? null : suggestEvent(env, text, now, { ctx, userId: user.id }),
  ]);
  return json({ memo, popup });
}

async function listMemos(url, env, user) {
  const limit = Math.trunc(Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200)); // 정수로(LIMIT 2.5는 SQLite가 500)
  const before = Number(url.searchParams.get("before")) || null;
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.text, m.created_at, m.handled, e.id AS event_id, t.id AS task_id
       FROM memos m
       LEFT JOIN events e ON e.user_id = m.user_id AND e.source = 'memo' AND e.ext_id = 'memo:' || m.id
       LEFT JOIN tasks t ON t.user_id = m.user_id AND t.source = 'memo' AND t.ext_id = 'memo:' || m.id
      WHERE m.user_id = ? AND (? IS NULL OR m.id < ?)
      ORDER BY m.id DESC LIMIT ?`,
  )
    .bind(user.id, before, before, limit)
    .all();
  const files = await listFiles(env, user.id).catch(() => new Map()); // 파일 목록을 못 읽어도 메모는 보인다
  for (const m of results) if (files.has(m.id)) m.file = files.get(m.id);
  return json({ memos: results.reverse() }); // 채팅처럼 아래가 최신
}

async function savePopup(request, env, ctx, user, memoId) {
  const body = (await request.json().catch(() => null)) ?? {};
  if (body.kind === "task") return saveTask(body, env, ctx, user, memoId);
  if (body.kind === "delete") return saveDelete(body, env, ctx, user, memoId);
  const f = popupFields(body);
  if (!f.title || !f.date) return fail(400, "이름과 날짜를 넣어 주세요");

  const memo = await env.DB.prepare("SELECT id FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id).first();
  if (!memo) return fail(404, NO_MEMO);

  const changeId = Number.isInteger(body.change_id) ? body.change_id : null;
  // 구글 캘린더를 연동했으면 옮길 구글 일정은 사본을 넣고 가리지 않고 그 자리에서 고친다(7_items.js gcalOwn과 같게) → 구글에 PATCH로 가서
  // 설명 · 참석자 · 알림이 남고 두 벌로 보이지 않는다. 메모 이름표가 붙은 줄이 없어 메모 목록에 '달력에 넣었어요'는 안 붙는다
  const google = changeId && (await env.DB.prepare("SELECT 1 FROM events WHERE id = ? AND user_id = ? AND source = 'google'").bind(changeId, user.id).first());
  const moved = google && (await isLinked(env, user.id)) ? toStartEnd(f) : null; // 그 자리에서 고칠 새 시작 · 끝
  // 매주 되풀이(body.repeat): 첫 주는 'memo:<id>'(메모 목록·밤 정리가 찾는 줄), 다음 주부터 'memo:<id>:w1', ':w2' … 학기 끝까지
  // ponytail: 줄을 주마다 따로 만든다(되풀이 규칙 칸 없음) → 묶음 지우기·고치기는 하나씩. 빈 시간 확인은 첫 주만. 불편해지면 events에 묶음 칸을 둔다
  const weeks = body.repeat === true ? weeksAfter(f.date) : [];
  // 끝 날짜는 첫 날과의 날 수 그대로 주마다 옮긴다(밤을 넘는 일정이 매주 밤을 넘게)
  const gap = f.end_date && f.end_date > f.date ? Math.round((Date.parse(f.end_date) - Date.parse(f.date)) / 86400000) : 0;
  const insert = (date, extId) => {
    const { start, end } = toStartEnd({ ...f, date, end_date: gap ? addDays(date, gap) : null });
    return env.DB.prepare(
      `INSERT INTO events (user_id, title, start, "end", place, source, ext_id, remind) VALUES (?, ?, ?, ?, ?, 'memo', ?, ?)
       ON CONFLICT (user_id, source, ext_id) DO UPDATE
         SET title = excluded.title, start = excluded.start, "end" = excluded."end", place = excluded.place, remind = excluded.remind
       RETURNING ${EVENT_OUT}`,
    ).bind(user.id, f.title, start, end, f.place, extId, remindOf(body.remind));
  };
  // 일정 전에 끝낼 할 일(body.prep, 11-14 "여행 전 항공권·숙박은 여행까지 할 일"): 마감 = 일정 시작, ext_id 'memo:<id>:p1' …
  const prep = alsoOf(body.prep);
  const prepDue = f.time ? toStartEnd(f).start : `${addDays(f.date, -1)}T23:59:00+09:00`; // 하루 종일 일정이면 전날 밤까지
  const prepInsert = (t, i) =>
    env.DB.prepare(
      `INSERT INTO tasks (user_id, title, due, minutes, source, ext_id) VALUES (?, ?, ?, ?, 'memo', ?)
       ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, due = excluded.due, minutes = coalesce(excluded.minutes, tasks.minutes)
       RETURNING id, title, due, minutes, ready, done, source, remind`,
    ).bind(user.id, t.title, prepDue, t.minutes, `memo:${memoId}:p${i + 1}`);
  const [saved, ...rest] = await env.DB.batch([
    moved
      ? env.DB.prepare(`UPDATE events SET title = ?, start = ?, "end" = ?, place = ?, remind = ? WHERE id = ? AND user_id = ? RETURNING ${EVENT_OUT}`)
          .bind(f.title, moved.start, moved.end, f.place, remindOf(body.remind), changeId, user.id)
      : insert(f.date, `memo:${memoId}`),
    ...prep.map(prepInsert),
    ...weeks.map((date, i) => insert(date, `memo:${memoId}:w${i + 1}`)),
    env.DB.prepare("UPDATE memos SET handled = 1 WHERE id = ? AND user_id = ?").bind(memoId, user.id),
    // 일정 변경: 옛 일정은 지우지 않고 가린다(캘린더에서 온 것은 못 고친다). 새 일정을 지우면 다시 보인다(7_items.js)
    ...(changeId && !moved
      ? [
          env.DB.prepare(
            `UPDATE events SET moved_to = (SELECT id FROM events WHERE user_id = ?1 AND source = 'memo' AND ext_id = ?2)
              WHERE id = ?3 AND user_id = ?1 AND (source != 'memo' OR ext_id != ?2)`,
          ).bind(user.id, `memo:${memoId}`, changeId),
        ]
      : []),
    // 다시 저장할 때 이번에 안 넣은 매주 줄·일정 전 할 일은 지운다(매주를 끄거나 할 일을 빼고 다시 저장하면 옛 줄이 남지 않게)
    dropRest(env, "events", user.id, `memo:${memoId}:w*`, weeks.map((_, i) => `memo:${memoId}:w${i + 1}`)),
    dropRest(env, "tasks", user.id, `memo:${memoId}:p*`, prep.map((_, i) => `memo:${memoId}:p${i + 1}`)),
  ]);
  if (!saved.results[0]) return fail(404, "옮길 일정을 찾지 못했어요. 달력에서 다시 확인해 주세요"); // 고르는 사이에 구글에서 지워짐

  // 측정: 고치지 않고 저장한 비율 = AI(또는 규칙) 정확도
  const edited = body.suggested ? !sameFields(f, popupFields(body.suggested)) : Boolean(body.edited);
  const detail = JSON.stringify({ memo_id: memoId, by: byOf(body.suggested), known: Boolean(body.suggested?.from), moved: Boolean(changeId) });
  background(ctx, writeLog(env, user.id, edited ? "popup_edit" : "popup_save", detail));
  const tasks = rest.slice(0, prep.length).map((r) => r.results[0]);
  // ids = 매주 넣은 줄 모두(첫 주 포함) — 화면 '되돌리기'가 한 번에 지운다(11-28 친절 시험 1)
  const ids = [saved.results[0].id, ...rest.slice(prep.length, prep.length + weeks.length).map((r) => r.results[0]?.id)].filter(Boolean);
  return json({ event: saved.results[0], ...(weeks.length ? { repeat: weeks.length + 1, ids } : {}), ...(tasks.length ? { tasks } : {}) }); // repeat = 넣은 횟수, tasks = 일정 전 할 일
}

/** 지우기 팝업 저장: 고른 일정마다 지우기(반복이면 scope 'after' = 그 줄부터 앞으로 모두). 메모는 handled(밤 정리가 할 일로 만들지 않게) */
async function saveDelete(body, env, ctx, user, memoId) {
  const items = (Array.isArray(body.items) ? body.items : []).filter((it) => Number.isInteger(it?.id) && it.id > 0).slice(0, 20);
  if (!items.length) return fail(400, "지울 일정을 골라 주세요");
  const memo = await env.DB.prepare("SELECT id FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id).first();
  if (!memo) return fail(404, NO_MEMO);
  let linked;
  const linkedOf = () => (linked ??= isLinked(env, user.id));
  const out = { ids: [], hidden: [], deleted: 0 };
  for (const it of items) {
    const r = await removeEvents(env, user.id, it.id, SCOPES.has(it.scope) ? it.scope : "one", linkedOf);
    if (!r) continue; // 고르는 사이 지워짐
    out.ids.push(...r.ids);
    out.hidden.push(...r.hidden);
    out.deleted += r.deleted;
  }
  if (!out.ids.length) return fail(404, "지울 일정을 찾지 못했어요. 이미 지웠는지 달력에서 확인해 주세요");
  await env.DB.prepare("UPDATE memos SET handled = 1 WHERE id = ? AND user_id = ?").bind(memoId, user.id).run();
  background(ctx, writeLog(env, user.id, "popup_save", JSON.stringify({ memo_id: memoId, by: "rule", kind: "delete", n: out.ids.length })));
  return json(out);
}

/** 할 일 팝업 저장 → tasks(source 'memo', ext_id 'memo:<id>' — 밤 정리가 만드는 것과 같은 줄이라 두 번 생기지 않는다).
 *  같은 메모의 나머지 할 일(also)은 'memo:<id>:2', ':3' …. 걸리는 시간은 팝업의 어림, 없으면 밤 정리가 채운다 */
async function saveTask(body, env, ctx, user, memoId) {
  const f = taskFields(body);
  if (!f.title) return fail(400, "이름을 넣어 주세요");
  const memo = await env.DB.prepare("SELECT id FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id).first();
  if (!memo) return fail(404, NO_MEMO);
  const due = f.date ? `${f.date}T${f.time ?? "23:59"}:00+09:00` : null;
  const list = [{ title: f.title, minutes: minutesOf(body.minutes) }, ...alsoOf(body.also)];
  const saved = await env.DB.batch([
    ...list.map((t, i) =>
      env.DB.prepare(
        `INSERT INTO tasks (user_id, title, due, minutes, source, ext_id, remind) VALUES (?, ?, ?, ?, 'memo', ?, ?)
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, due = excluded.due, minutes = coalesce(excluded.minutes, tasks.minutes), remind = excluded.remind
         RETURNING id, title, due, minutes, ready, done, source, remind`,
      ).bind(user.id, t.title, due, t.minutes, i ? `memo:${memoId}:${i + 1}` : `memo:${memoId}`, due ? remindOf(body.remind) : null),
    ),
    env.DB.prepare("UPDATE memos SET handled = 1 WHERE id = ? AND user_id = ?").bind(memoId, user.id),
    dropRest(env, "tasks", user.id, `memo:${memoId}:[0-9]*`, list.slice(1).map((_, i) => `memo:${memoId}:${i + 2}`)), // 다시 저장에서 뺀 나머지 할 일
  ]);
  const tasks = saved.slice(0, list.length).map((r) => r.results[0]);
  const edited = body.suggested ? !sameTask(f, taskFields(body.suggested)) : Boolean(body.edited);
  const detail = JSON.stringify({ memo_id: memoId, kind: "task", by: byOf(body.suggested), n: tasks.length });
  background(ctx, writeLog(env, user.id, edited ? "popup_edit" : "popup_save", detail));
  return json({ task: tasks[0], tasks });
}

/** 리마인드: 몇 분 전(0~1440 정수), 아니면 null(안 함). 7_items.js clean('remind')와 같은 범위 */
const remindOf = (v) => (Number.isInteger(v) && v >= 0 && v <= 1440 ? v : null);

/** 걸리는 분: 5분 단위, 5~1440(밤 정리 4_night.js minutesOf · 할 일 고치기 7_items.js와 같은 위 한계). 모르면 null */
function minutesOf(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(Math.round(n / 5) * 5, 5), 1440) : null;
}

/** 같은 메모의 나머지 할 일: [{ title, minutes }] 이름 있는 것만, 9개까지 */
function alsoOf(v) {
  if (!Array.isArray(v)) return [];
  return v.map((t) => ({ title: nameOf(t?.title), minutes: minutesOf(t?.minutes) })).filter((t) => t.title).slice(0, 9);
}

/** 측정 기록의 by: 'ai' · 'rule'만(아무 값이나 log에 쌓이지 않게) */
const byOf = (suggested) => (["ai", "rule"].includes(suggested?.by) ? suggested.by : null);

/** 같은 메모를 다시 저장할 때 이번에 안 넣은 줄(매주 ':wN' · 일정 전 할 일 ':pN' · 나머지 할 일 ':N')을 지운다. pattern = GLOB */
const dropRest = (env, table, userId, pattern, keep) =>
  env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ? AND source = 'memo' AND ext_id GLOB ? AND ext_id NOT IN (SELECT value FROM json_each(?))`)
    .bind(userId, pattern, JSON.stringify(keep));

async function cancelPopup(request, env, ctx, user, memoId) {
  const body = (await request.json().catch(() => null)) ?? {};
  const memo = await env.DB.prepare("SELECT id FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id).first();
  if (!memo) return fail(404, NO_MEMO);
  // 할 일로 넣지 않겠다고 했으니 밤 정리도 할 일로 만들지 않는다(메모로만 남음)
  // 지우기 팝업(kind 'delete')도 같다 — '…일정에서 지우기'를 밤 정리가 할 일로 만들지 않게
  if (body.kind === "task" || body.kind === "delete") await env.DB.prepare("UPDATE memos SET handled = 1 WHERE id = ? AND user_id = ?").bind(memoId, user.id).run();
  // 앱이 쓴 메모의 팝업(app: true — '이 시간에 넣기' · 모임 잡기)은 AI가 고른 게 아니라 팝업 정확도(popup_cancel)에 넣지 않는다
  if (body.app !== true) background(ctx, writeLog(env, user.id, "popup_cancel", JSON.stringify({ memo_id: memoId, kind: body.kind === "task" || body.kind === "delete" ? body.kind : "event" })));
  return json({ ok: true });
}

// 메모를 지워도 그 메모로 만든 일정·할 일은 남기고, 이름표(ext_id 'memo:<id>' · ':w1' · ':p1' · ':2')만 뗀다(직접 넣은 것처럼 NULL).
// memos.id는 AUTOINCREMENT가 아니라 가장 최근 메모를 지우면 다음 메모가 같은 id를 받는다 → 남은 줄이 새 메모에 붙어
// 목록에 '달력에 넣었어요'가 뜨고, 새 팝업을 저장하면 옛 일정을 덮어쓰고, 밤 정리는 새 할 일을 못 넣는다
async function editMemo(request, env, user, memoId) {
  const body = (await request.json().catch(() => null)) ?? {};
  const text = String(body.text ?? "").trim();
  if (!text) return fail(400, "메모가 비어 있어요. 내용을 적어 주세요");
  if (text.length > 1000) return fail(400, "메모는 1000자까지 쓸 수 있어요. 줄여서 다시 보내 주세요");
  const memo = await env.DB.prepare("UPDATE memos SET text = ? WHERE id = ? AND user_id = ? RETURNING id, text").bind(text, memoId, user.id).first();
  return memo ? json({ memo }) : fail(404, NO_MEMO);
}

async function deleteMemo(env, user, memoId) {
  const [r] = await env.DB.batch([
    env.DB.prepare("DELETE FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id),
    ...["events", "tasks"].map((table) =>
      env.DB.prepare(`UPDATE ${table} SET ext_id = NULL WHERE user_id = ? AND source = 'memo' AND (ext_id = ? OR ext_id GLOB ?)`).bind(user.id, `memo:${memoId}`, `memo:${memoId}:*`),
    ),
  ]);
  if (r.meta.changes) await dropFiles(env, `${FILE_DIR}/${user.id}/${memoId}/`);
  return r.meta.changes ? json({ ok: true }) : fail(404, NO_MEMO);
}

async function deleteAllMemos(request, env, user) {
  const body = await request.json().catch(() => null);
  if (!body || body.confirm !== true) return fail(400, "정말 지우려면 confirm: true를 보내 주세요");
  const [r] = await env.DB.batch([
    env.DB.prepare("DELETE FROM memos WHERE user_id = ?").bind(user.id),
    ...["events", "tasks"].map((table) => env.DB.prepare(`UPDATE ${table} SET ext_id = NULL WHERE user_id = ? AND source = 'memo' AND ext_id GLOB 'memo:*'`).bind(user.id)),
  ]);
  await dropFiles(env, `${FILE_DIR}/${user.id}/`);
  return json({ ok: true, deleted: r.meta.changes });
}

// ── 메모에 붙은 파일 · 사진(11-29) ─────────────────────────────
// 메모 하나에 파일 하나. 열쇠 = memo/<사용자>/<메모>/<이름>. 주소는 로그인한 본인만 열린다(공개 저장소 · 공개 주소 없음)
export const FILE_DIR = "memo";
const FILE_MAX = 10 * 1024 * 1024;
const cleanName = (name) => String(name || "").replace(/[\/\u0000-\u001f\u007f]/g, "_").trim().slice(-120) || "파일";

async function putFile(request, env, user, memoId, url) {
  if (!env.PHOTOS) return fail(503, "파일 넣기는 아직 준비 중이에요. 나중에 다시 시도해 주세요");
  const memo = await env.DB.prepare("SELECT id, text FROM memos WHERE id = ? AND user_id = ?").bind(memoId, user.id).first();
  if (!memo) return fail(404, NO_MEMO);
  if (Number(request.headers.get("content-length")) > FILE_MAX) return fail(413, "파일은 10 MB까지 넣을 수 있어요");
  const body = await request.arrayBuffer();
  if (!body.byteLength) return fail(400, "빈 파일이에요. 다른 파일을 골라 주세요");
  if (body.byteLength > FILE_MAX) return fail(413, "파일은 10 MB까지 넣을 수 있어요");
  const name = cleanName(url.searchParams.get("name"));
  const type = (request.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().slice(0, 100);
  const dir = `${FILE_DIR}/${user.id}/${memoId}/`;
  await dropFiles(env, dir); // 다시 올리면 바뀐다(메모 하나에 파일 하나)
  await env.PHOTOS.put(dir + name, body, { httpMetadata: { contentType: type } });
  if (memo.text.startsWith("📎 ")) await env.DB.prepare("UPDATE memos SET handled = 1 WHERE id = ? AND user_id = ?").bind(memoId, user.id).run();
  return json({ file: { name, type, size: body.byteLength } });
}

async function getFile(env, user, memoId) {
  if (!env.PHOTOS) return fail(404, "파일을 찾지 못했어요");
  const dir = `${FILE_DIR}/${user.id}/${memoId}/`;
  const { objects } = await env.PHOTOS.list({ prefix: dir });
  const obj = objects[0] && (await env.PHOTOS.get(objects[0].key));
  if (!obj) return fail(404, "파일을 찾지 못했어요");
  const name = objects[0].key.slice(dir.length);
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}

// 이 사람의 메모 파일 목록 → Map(메모 번호 → { name, type, size })
async function listFiles(env, userId) {
  const files = new Map();
  if (!env.PHOTOS) return files;
  const prefix = `${FILE_DIR}/${userId}/`;
  let cursor;
  do {
    const listed = await env.PHOTOS.list({ prefix, cursor, include: ["httpMetadata"] });
    for (const o of listed.objects) {
      const [id, ...rest] = o.key.slice(prefix.length).split("/");
      files.set(Number(id), { name: rest.join("/"), type: o.httpMetadata?.contentType || "application/octet-stream", size: o.size ?? null });
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return files;
}

async function dropFiles(env, prefix) {
  if (!env.PHOTOS) return;
  let cursor;
  do {
    const listed = await env.PHOTOS.list({ prefix, cursor });
    if (listed.objects.length) await env.PHOTOS.delete(listed.objects.map((o) => o.key));
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

// ── 팝업 후보 만들기 ─────────────────────────────────────────

/**
 * 메모 한 줄 → 팝업 후보(일정 또는 할 일) 또는 null(그냥 메모).
 * 날짜·시각 말이 없어도 할 일일 수 있어 AI에게 묻는다. 다만 지난 일(지난 날짜 · ~했다)·너무 짧은 메모는 묻지 않는다(비용 0).
 * 지난 날짜 메모는 규칙(looksLikeSchedule · looksLikeTodo)처럼 그냥 메모 — 밤 정리가 읽는다.
 */
export async function suggestEvent(env, text, now = new Date(), { ctx, userId, fetch } = {}) {
  const del = await findDeletion(env, userId, text, now).catch(() => null); // 일정을 못 읽으면 여느 메모처럼
  if (del) return del;
  const when = findWhen(text, now);
  if (when?.past || (!when && !worthAsking(text))) return null;

  const askAi = async () => {
    if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_API_KEY_2) return null; // llm.js는 둘째 키만 있어도 부른다
    try {
      const long = isLongMemo(text);
      const r = await askPopupAi(env, text, now, { fetch, long, timeoutMs: long ? Number(env.POPUP_AI_LONG_MS) || 8000 : Number(env.POPUP_AI_MS) || 2500 });
      background(ctx, writeLog(env, userId, "llm", usageDetail("memo_popup", r)));
      return r.data;
    } catch (e) {
      background(ctx, writeLog(env, userId, "llm_fail", JSON.stringify({ use: "memo_popup", error: e.message.slice(0, 160) })));
      return null;
    }
  };
  // AI에게 묻는 동안 내 일정을 읽는다(기다리는 시간이 안 늘고, AI에게는 일정을 안 보낸다 = 토큰 그대로)
  const [ai, known, busy, numbered] = await Promise.all([
    askAi(),
    when ? loadKnown(env, userId, text, now) : [],
    when && !when.time ? loadDay(env, userId, when.date) : [], // 시각을 안 썼을 때만: 빈 시간 고르기에 쓴다
    loadNumbered(env, userId, text, now),
  ]);
  const read = mergePopup(text, when, ai, now);
  const popup = read && numbered.length ? { ...read, title: numberTitle(read.title, numbered) } : read;
  if (!popup || popup.kind === "task") return popup;
  const len = lengthOf(text); // '2시간'이라고 썼으면 그 길이로
  const nowIso = isoKst(now);
  const fromKnown = useKnown(popup, text, known, nowIso.slice(0, 10)); // 내 일정의 시각·장소
  const freed = suggestFree(fromKnown, text, busy, nowIso, len?.minutes, clean(ai?.part)); // 시각을 안 썼으면 빈 시간
  const filled = markGuessed(popup, withHour(useLength(freed, len)), when, len);
  if (!WEEKLY.test(text) || NOT_WEEKLY.test(text)) return filled;
  // 매주 되풀이: 저장할 때 { repeat: true }를 보내면 학기 끝까지 같은 요일·시각으로 넣는다(savePopup). 화면에서 끌 수 있다
  const title = filled.title.replace(/매주|(?<![가-힣])마다(?![가-힣])/g, " ").replace(/\s+/g, " ").trim() || filled.title;
  if (!weeksAfter(filled.date).length) return { ...filled, title }; // 종강 날(12/14 · 6/15): 넣을 다음 주가 없어 되풀이를 묻지 않는다
  const until = repeatUntil(filled.date);
  // term: false = 종강일이 아니라 6주 규칙으로 정한 끝(1 · 7월 · 종강 뒤 메모) → 화면이 '(학기 끝)'을 붙이지 않는다
  return { ...filled, title, repeat: { until, ...(semesterEnd(until) === until ? {} : { term: false }) } };
}

// ── 일정 지우기 메모 ─────────────────────────────────────────────
// '아큐모, 채플 일정에서 지우기' · '채플 삭제해 줘' · '내일 회의 취소'. 끝의 지우기 말 앞 글에 든 내 일정 이름(띄어쓰기 · 쉼표 무시, 줄임말 '공수2'도)을 찾는다.
// 날짜를 썼으면 그날 것(저장 기본 = 그날 하나), 안 썼으면 앞으로의 것(기본 = 앞으로 모두). 이름이 다 맞지 않으면:
// '일정'이라는 말을 썼으면 못 찾은 이름을 알리는 팝업, 안 썼으면 null(여느 메모 — '사진 지우기'는 할 일)
// 12-07 사람: '에클레샤 기도회, 아큐모 오늘부로 종료'도. 끝남 말(종료 · 종강 · 그만 · 중단 · 폐지 · 없어짐)이나 날짜 뒤 '부터 · 부로 · 까지(만)'는
// 반복이 그날부터 끝난다는 말이다 → 그날(까지면 다음 날)부터 앞으로 모두가 기본. '끝'은 '오늘 것 끝남'일 수 있어 넣지 않는다
const DELETE_END = /(?:지우기|지워\s*(?:줘|주세요|줄래|라)?|지움|삭제(?:\s*(?:하기|해\s*(?:줘|주세요)?|해|함))?|빼\s*(?:기|줘|주세요)|없애\s*(?:기|줘|주세요)|취소(?:\s*(?:하기|해\s*(?:줘|주세요)?|함))?)\s*[.!~]*\s*$/;
const STOP_END = /(?:종료|종강|중단|폐지|해산)(?:\s*(?:됨|됐어|됐음|했어|함|해|돼|된대|래|예정|이야|임))?\s*[.!~]*\s*$|(?:그만(?:\s*(?:둠|뒀어|두기|함|할래|둘래|해))?|없어짐|없어졌어|없어진대)\s*[.!~]*\s*$/;
const FROM_MARK = /^\s*(?:에서\s*)?(?:부로|부터)/; // 날짜 바로 뒤
const UNTIL_MARK = /^\s*(?:까지(?:만|는)?|(?:이|가)\s*마지막(?:이고|으로|이야|임)?)(?:\s*하고)?/;
const WEEK = /(이번|다음|담)\s*주(?=\s|,|부|까|가|이|$)/; // findWhen이 읽지 않는 '이번 주 · 다음 주'(요일 없이)
const DELETE_WHERE = /\s*(?:일정|약속|스케줄|달력|캘린더)\s*(?:에서|에|은|는|을|를|도)?\s*$/;
const DELETE_SPLIT = /[,，、·/+&]|\s+/;
const DELETE_TAIL = /(?:이랑|랑|하고|와|과|이|가|은|는|을|를|도|좀|및|그리고)$/;
const DELETE_DAYS = 183; // 앞으로 이만큼(폰 · 주소 캘린더 수집 기간과 같게)
const NAME_DAYS = 60; // 이름은 지난 일정에서도 찾는다(이미 앞으로의 것을 지운 이름을 '못 찾음'이라 하지 않게)

export async function findDeletion(env, userId, text, now = new Date()) {
  const m = DELETE_END.exec(text) ?? STOP_END.exec(text);
  if (!m || !env.DB || !userId) return null;
  const stop = !DELETE_END.test(text);
  let head = text.slice(0, m.index).replace(/\s*(?:을|를|은|는|도|좀)\s*$/, "");
  const said = DELETE_WHERE.test(head);
  head = head.replace(DELETE_WHERE, "").replace(/\s*(?:을|를|은|는|도|좀)\s*$/, "");

  const nowIso = isoKst(now);
  const today = nowIso.slice(0, 10);
  // 날짜와 그 뒤 말: on = 그날 하나, from = 그날부터 앞으로(첫 지울 날)
  let on = null;
  let from = null;
  const spans = [];
  const when = findWhen(head, now);
  const week = !when?.dateExplicit && WEEK.exec(head);
  if (when?.dateExplicit || week) {
    const end = week ? week.index + week[0].length : Math.max(...when.spans.map((sp) => sp[1]));
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const day = week ? addDays(monday, week[1] === "이번" ? 0 : 7) : when.date;
    const after = head.slice(end);
    const fm = FROM_MARK.exec(after);
    const um = !fm && UNTIL_MARK.exec(after);
    if (um) from = addDays(day, week ? 7 : 1);
    else if (fm || stop) from = day;
    else if (!week) on = day;
    spans.push(...(week ? [[week.index, end]] : when.spans), [end, end + (fm ?? um ?? [""])[0].length]);
  } else if (when) spans.push(...when.spans);
  const names = cutSpans(head, spans);
  const tokens = names.split(DELETE_SPLIT).filter((w) => squeeze(w).length >= 2);
  if (!tokens.length) return null;
  const range = stop || from !== null;

  const { results } = await env.DB.prepare(
    `SELECT id, title, start, "end", source, ext_id, gcal_id FROM events
      WHERE user_id = ? AND moved_to IS NULL AND start >= ? AND start < ? ORDER BY start LIMIT 3000`,
  )
    .bind(userId, addDays(on && on < today ? on : today, -NAME_DAYS), addDays(today, DELETE_DAYS))
    .all();
  // 이름 찾기: 글에 통째로 든 일정 이름(긴 이름 안의 짧은 이름은 뺀다 — '고3 초청채플'이면 '채플'은 아님), 남은 낱말은 줄임말로
  const flat = squeeze(names);
  const titles = [...new Set(results.map((r) => r.title))];
  let hit = titles.filter((t) => squeeze(t).length >= 2 && flat.includes(squeeze(t)));
  hit = hit.filter((t) => !hit.some((o) => o !== t && squeeze(o).includes(squeeze(t))));
  const missing = [];
  for (const w of tokens) {
    // 낱말 그대로, 안 맞으면 끝의 '랑 · 과 · 를' 같은 토씨를 뗀 것으로('요가'의 '가'처럼 이름 끝일 수도 있어 그대로 먼저)
    const forms = [...new Set([w, w.replace(DELETE_TAIL, "")])].map(squeeze).filter((x) => x.length >= 2);
    if (forms.some((sw) => hit.some((t) => squeeze(t).includes(sw) || sw.includes(squeeze(t))))) continue;
    const short = forms.map((sw) => titles.filter((t) => abbreviates(sw, squeeze(t)))).find((list) => list.length === 1);
    if (short) hit.push(short[0]);
    else missing.push(w);
  }
  if (missing.length && !said) return null;

  // 지울 수 있는 줄: 그날 것(on), 아니면 아직 시작 안 한 것(그날부터면 그날 0시 뒤). 반복 일정은 묶음 하나로(lib/series.js sameSeries —
  // 같은 이름 · 시각이면 다른 캘린더에서 온 것도 함께)
  const open = (r) => (on ? r.start.slice(0, 10) === on : r.start >= (r.start.length > 10 ? nowIso : today) && (!from || r.start >= from));
  const groups = [];
  for (const r of results) {
    if (!hit.includes(r.title) || !open(r)) continue;
    const g = groups.find((rows) => sameSeries(rows[0], r));
    if (g) g.push(r);
    else groups.push([r]);
  }
  const linked = groups.some((g) => g.some((r) => r.source === "google")) && (await isLinked(env, userId));
  const items = groups.map((rows) => {
    const first = rows[0];
    // 날짜 하나를 썼으면 그날 것 하나, 아니면 그날부터 앞으로 몇 번(같은 묶음의 그 뒤 줄, 그날 밖 것까지)
    const next = on ? results.filter((r) => r.start >= first.start && sameSeries(first, r)) : rows;
    const days = [...new Set(next.map((r) => new Date(`${r.start.slice(0, 10)}T00:00:00Z`).getUTCDay()))].sort();
    return { id: first.id, title: first.title, start: first.start, end: first.end, source: first.source, count: next.length, days, hide: hides(first, linked) };
  });
  items.sort((a, b) => (a.start < b.start ? -1 : 1));
  // 이름은 찾았는데 지울 것이 없음(그날 없음 · 앞으로 남은 것 없음)
  const md = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
  const none = hit.filter((t) => !items.some((it) => it.title === t)).map((t) => (on ? `${t}(${md(on)})` : from && from > today ? `${t}(${md(from)}부터)` : t));
  return { kind: "delete", by: "rule", date: on ?? from, ...(range ? { from: true } : {}), items: items.slice(0, 10), missing, none };
}

/**
 * 사람이 쓰지 않았는데 앱이 채운 칸 → popup.guessed = ['date', 'time', 'end_time', 'place'] 중 그런 것(없으면 칸 없음).
 * 화면은 이 칸을 '추천'처럼(점선·연하게) 보이고, 쓴 칸은 '정한 것'처럼 보인다(11-13 사람 피드백 5 '추천/고르기 명확하게').
 * - date: 날짜 말 없이 시각만 써서 오늘·내일로 짐작했을 때
 * - time·end_time·place: 메모(규칙·AI가 읽은 것)에는 없었는데 내 일정에서 가져왔거나(useKnown, popup.from) 빈 시간을 골랐거나
 *   (suggestFree, popup.free) 끝을 1시간으로 잡았을 때(withHour). 단 쓴 길이('2시간')로 낸 끝은 시작이 쓴 시각이면 정한 것
 */
function markGuessed(read, popup, when, len) {
  const guessed = [];
  if (when && !when.dateExplicit) guessed.push("date");
  if (read.time === "?" && popup.time !== "?") guessed.push("time");
  if (read.end_time === "?" && popup.end_time !== "?" && !(len && !guessed.includes("time"))) guessed.push("end_time");
  if (read.place === "?" && popup.place !== "?") guessed.push("place");
  return guessed.length ? { ...popup, guessed } : popup;
}

/**
 * 끝을 안 정했으면 1시간(11-13 사람 요청 "일정이나 메모는 끝나는 시간을 따로 정하지 않았으면 1시간을 기본으로").
 * 쓴 끝·쓴 길이('2시간', useLength)·내 일정에서 찾은 끝(useKnown)·빈 1시간(suggestFree)이 먼저고, 그래도 '?'일 때만.
 * 시작을 모르면(종일) 그대로. 자정을 넘으면 23:59(useLength와 같게 — 팝업은 날짜 칸이 하나라서)
 */
export function withHour(popup) {
  if (!popup || popup.kind === "task" || !popup.time || popup.time === "?" || (popup.end_time && popup.end_time !== "?")) return popup;
  return { ...popup, end_time: hhmm(Math.min(toMin(popup.time) + 60, 24 * 60 - 1)) };
}

// ponytail: 매주만 읽는다('매주', '목요일마다'). 격주·'2주마다'·매일·매달은 한 번짜리로 남는다 → 필요해지면 되풀이 종류를 늘린다
const WEEKLY = /매주|[월화수목금토일]\s*(?:요일|욜)\s*마다/;
const NOT_WEEKLY = /격주|\d+\s*주일?\s*(?:마다|에\s*(?:한|1)|간격|씩)/; // '2주마다'·'3주에 한 번'('매주 화 18:00 주간 회의'의 '00 주'는 아님)

/** 매주 되풀이의 끝: 학기 끝. 종강 뒤(12/15~ · 6/16~, 보강·계절학기·방학)에 쓴 메모는 학기 끝이 지났으니 6주 뒤(semesterEnd의 '그 밖'과 같게).
 *  그날부터 새로 매주 펼칠 끝이 필요한 곳(시간표 사진 5번 파일)도 이것을 쓴다 */
export function repeatUntil(date) {
  const end = semesterEnd(date);
  return end >= date ? end : addDays(date, 42);
}

/** 매주 되풀이: 첫 날 다음 주부터 학기 끝까지의 같은 요일 날짜들 */
function weeksAfter(date) {
  const out = [];
  for (let d = addDays(date, 7), until = repeatUntil(date); d <= until; d = addDays(d, 7)) out.push(d);
  return out;
}

/** 날짜·시각 말이 없는 메모를 AI에게 물을 만한가: 글자가 있고(2자 이상), 지난 일(~했다·~었음)이 아니면 */
function worthAsking(text) {
  const t = text.trim();
  return t.length >= 2 && /[가-힣A-Za-z]/.test(t) && !PAST.test(t);
}

/** 메모의 낱말과 첫 글자가 같은 내 일정(2주 전 ~ 6달 뒤, 옮긴 것 빼고). 줄임말은 첫 글자가 같다(lib/known.js). remind = 옮길 일정의 알림이 따라오게 */
async function loadKnown(env, userId, text, now) {
  if (!env.DB || !userId) return [];
  const today = isoKst(now).slice(0, 10);
  const firsts = [...new Set(text.split(/\s+/).filter(Boolean).map((w) => w[0]))];
  return env.DB.prepare(
    `SELECT id, title, start, "end", place, remind FROM events
      WHERE user_id = ? AND moved_to IS NULL AND start >= ? AND start < ?
        AND substr(title, 1, 1) IN (SELECT value FROM json_each(?))
      ORDER BY start LIMIT 400`,
  )
    .bind(userId, addDays(today, -14), addDays(today, 180), JSON.stringify(firsts))
    .all()
    .then((r) => r.results)
    .catch(() => []); // 일정을 못 읽어도 팝업은 뜬다
}

/** 그날에 걸친 내 일정의 시작·끝(옮긴 것 빼고) */
async function loadDay(env, userId, date) {
  if (!env.DB || !userId) return [];
  // ponytail: 2주 넘게 이어지는 긴 일정은 안 본다(아래 끝이 없으면 그날 전의 일정을 다 훑는다). 여러 날 종일 일정이 늘면 "end" 색인
  return env.DB.prepare(
    `SELECT start, "end" FROM events WHERE user_id = ?1 AND moved_to IS NULL AND start < ?2 AND start >= ?4 AND (start >= ?3 OR "end" > ?3)`,
  )
    .bind(userId, addDays(date, 1), date, addDays(date, -14))
    .all()
    .then((r) => r.results)
    .catch(() => []);
}

// 번호가 붙는 것(한 줄 = 같은 것). 11-19 사람 "퀴즈가 지금까지 2개가 있었는데, 내가 새로 추가하면 퀴즈 3이라고 저장"
const NUMBERED = [["퀴즈", "quiz", "쪽지시험"], ["과제", "숙제", "hw", "homework", "assignment"], ["실습", "lab"]];
const wordRe = (words, flags = "i") => new RegExp(`(?<![a-z])(?:${words.join("|")})(?![a-z])`, flags);
const NUM_AFTER = /^\s*(?:#|no\.?)?\s*\d/i;

/** 번호 없이 쓴 번호 붙는 말의 줄(NUMBERED 한 줄) 또는 null. '퀴즈 3'처럼 번호를 썼으면 null */
function numberedKind(text) {
  return NUMBERED.find((words) => {
    const m = text.match(wordRe(words));
    return m && !NUM_AFTER.test(text.slice(m.index + m[0].length));
  }) || null;
}

/**
 * '심수기 퀴즈' + 내 할 일·일정 이름들 → '심수기 퀴즈 3'(같은 말에 붙은 가장 큰 번호 + 1). 번호 붙은 게 없으면 그대로.
 * 과목 줄임말처럼 다른 낱말이 겹치는 것('심수기')이 있으면 그것들만 센다.
 * ponytail: eTL 과제(tasks)에는 과목 칸이 없어 이름에 과목이 없으면 모든 과목의 퀴즈를 센다 — 두 과목에 퀴즈가 있으면
 *   번호가 틀릴 수 있다(팝업에서 고침). 과목별로 정확히 하려면 eTL 받을 때 tasks에 과목을 적는다
 */
export function numberTitle(title, titles) {
  const words = numberedKind(title);
  if (!words) return title;
  // 숫자 뒤에 날짜·시각이 붙으면 번호가 아니다('퀴즈 11월 공지'·'과제 11/20 마감')
  const num = new RegExp(`${wordRe(words).source}\\s*(?:#|no\\.?)?\\s*(\\d{1,3})(?![\\d./]|월|일|시|분)`, "gi");
  const found = titles.map((t) => ({ t, n: Math.max(0, ...[...t.matchAll(num)].map((m) => Number(m[1]))) })).filter((x) => x.n);
  const others = title.split(/\s+/).filter((w) => w.length >= 2 && !wordRe(words).test(w));
  const same = found.filter((x) => others.some((w) => x.t.includes(w)));
  const pool = same.length ? same : found;
  if (!pool.length) return title;
  const m = title.match(wordRe(words));
  const at = m.index + m[0].length;
  if (/[가-힣]/.test(title[at] ?? "")) return title; // '실습실 청소'·'과제를 제출'·'과제하기': 낱말 속에 번호를 끼우지 않는다
  return `${title.slice(0, at)} ${Math.max(...pool.map((x) => x.n)) + 1}${title.slice(at)}`;
}

/** 메모에 번호 없는 '퀴즈'·'과제' 같은 말이 있으면, 그 말이 든 이번 학기 내 할 일·일정 이름들(끝낸 것 · 마감 없는 할 일도) */
async function loadNumbered(env, userId, text, now) {
  const words = numberedKind(text);
  if (!words || !env.DB || !userId) return [];
  // ponytail: 학기 시작을 학기 끝 120일 전으로 어림(11-09 → 08-16, 04-01 → 02-15) — 지난 학기 '퀴즈 7'을 세지 않게. 학사 일정 표가 생기면 그 날짜로
  const since = addDays(semesterEnd(isoKst(now).slice(0, 10)), -120);
  const has = "EXISTS (SELECT 1 FROM json_each(?2) WHERE instr(lower(title), value) > 0)";
  return env.DB.prepare(`SELECT title FROM tasks WHERE user_id = ?1 AND (due IS NULL OR due >= ?3) AND ${has} UNION SELECT title FROM events WHERE user_id = ?1 AND moved_to IS NULL AND start >= ?3 AND ${has} LIMIT 500`)
    .bind(userId, JSON.stringify(words), since)
    .all()
    .then((r) => r.results.map((x) => x.title))
    .catch(() => []); // 못 읽어도 팝업은 뜬다
}

// 메모 길이로 모델 고르기(11-14 피드백 "메모 길이에 따라 작은 모델 / 긴 메모만 서버 큰 모델"):
// 짧은 메모(대부분)는 빠른 모델 그대로 — 팝업이 바로 떠야 해서. 긴 메모(여러 줄·여러 일)는 똑똑한 모델이 더 잘 가르고, 기다리는 시간도 조금 더 준다.
// ponytail: 글자 수 하나로만 가른다. 기기 안 작은 모델(SLM)은 웹앱에서 못 돌려 아직 없음 — 정식 앱이 생기면 그때
export const LONG_MEMO = 120;
export const isLongMemo = (text) => text.trim().length >= LONG_MEMO || text.trim().split(/\n/).length >= 3;

/** 메모 팝업 AI 묻기 (위험 확인 스크립트 worker/check/haiku_latency.js도 이걸 쓴다). long = 긴 메모 → 똑똑한 모델 */
export function askPopupAi(env, text, now, { fetch, timeoutMs = 2500, long = false } = {}) {
  return askJson(env, {
    model: long ? "smart" : "fast",
    system: SYSTEM,
    content: userMessage(text, nowLabel(now)),
    schema: SCHEMA,
    maxTokens: long ? 640 : 320, // 11-12: 할 일 여러 개(also)·minutes 칸이 늘어서 200 → 320, 긴 메모는 할 일이 더 많을 수 있어 두 배
    timeoutMs,
    fetch,
  });
}

/**
 * 정규식 결과(when)와 AI 답(ai, 없으면 null)을 합친다.
 * - 일정인지·이름·장소는 AI가 먼저, 없으면 규칙.
 * - 날짜·시각은 정규식이 먼저. 오전·오후를 짐작한 경우에만 AI의 같은 시각(3시 ↔ 15시)을 따른다.
 */
export function mergePopup(text, when, ai, now = new Date()) {
  let kind = (ai && aiKind(ai)) ?? (when && looksLikeSchedule(text, when) ? "schedule" : looksLikeTodo(text, when) ? "task" : "note");
  const prep = alsoOf(ai?.prep);
  // 11-16 사람 "11시 빨래는 일정, 11시까지 빨래는 할 일 — 모호함을 없애줘": 시각을 쓴 메모는 AI보다 이 규칙이 먼저.
  // 마감 말(까지·전에·마감·제출·내기·기한)이 붙으면 그 시각이 마감인 할 일, 없으면 그 시각에 하는 일정. '2시부터 4시까지'의 까지는 시각 말이라 뺀다
  // 단 AI가 일정과 그 전에 할 일(prep)로 나눴으면 '전에'는 prep의 마감이라 일정 그대로('토요일 2시 합주 전에 2악장 연습')
  if (kind !== "note" && when?.time && !when.past && !(kind === "schedule" && prep.length)) kind = DEADLINE_WORD.test(cutSpans(text, when.spans)) ? "task" : "schedule";
  if (kind === "task") return taskPopup(text, when, ai, now);
  if (kind !== "schedule" || !when) return null; // 날짜·시각 말이 없는 일정은 팝업에 날짜를 못 채운다 → 메모로(밤 정리)

  const { date, time, end, endDate } = clockOf(when, ai, now);
  const guess = guessTitlePlace(text, when);
  return {
    title: clean(ai?.title) ?? guess.title,
    date,
    time: time ?? "?",
    end_time: end ?? "?",
    ...(endDate ? { end_date: endDate } : {}), // 끝이 다음 날일 때만('밤 11시~1시')
    place: clean(ai?.place) ?? guess.place ?? "?",
    ...(prep.length ? { prep } : {}), // 일정 전에 끝낼 할 일(11-14) — 저장하면 마감 = 일정 시작
    by: ai ? "ai" : "rule",
  };
}

/** AI 없이 판단할 때: 시각이 있고, 마감·지난 일이 아니면 일정 ("2시부터 4시까지"의 까지는 시각 말이라 뺀다) */
function looksLikeSchedule(text, when) {
  if (when.past) return false;
  const rest = cutSpans(text, when.spans);
  // 시각이 없으면 시간대 말이 있고 할 일 끝말이 아닐 때만: '내일 점심 밥약'은 일정(빈 시간은 lib/known.js), '내일 저녁에 장보기'는 할 일
  if (!when.time && (!PART_OF_DAY.test(rest) || TODO_END.test(tidy(rest)))) return false;
  if (DEADLINE_WORD.test(rest)) return false;
  if (PAST.test(rest)) return false;
  return true;
}

// 지난 일 말: '먹었다'·'했음'과 줄임꼴 '봤다'·'샀음'·'만났다'·'됐다'. '은행 갔다 오기'·'갔다 와야 함'은 할 일이라 뺀다
const PAST = /(?:었|았|였|했|왔|봤|샀|났|냈|됐|줬|썼|졌|쳤|갔(?!다\s*[가오-왛]))(?:다|음|어)/;
// 시각 없이 시간대만 쓴 말(낱말로 떨어져 있을 때만, '아침밥'은 아님). 그 시간대의 빈 시간은 lib/known.js suggestFree가 고른다
// 뒤에 '엔'·'때'·'부터'·쉼표가 와도 본다('저녁엔'·'점심때', lib/known.js PARTS와 같은 모양). '저녁까지'는 마감이라 아님
const PART_OF_DAY = /(?<![가-힣])(?:늦은\s*밤|밤\s*늦게|심야|한밤중?|아침|오전|점심|낮|오후|저녁|밤)(?=에|엔|쯤|때|부터|[\s,.!?~)]|$)/;
const LEADING_PART = /^\s*(?:늦은\s*밤|밤\s*늦게|심야|한밤중?|아침|오전|점심|낮|오후|저녁|밤)(?:에|엔|쯤에?|때|부터)?,?\s+/;
// 할 일 끝말: '풀기'·'물어보기'처럼 -기, '할 것'·'해야 함', 또는 끝내면 되는 일 낱말(제출·신청·예약·연락·전화…)
const TODO_END = /(?:기|할\s*것|할것|해야\s*(?:함|됨|돼|해|지|할\s*듯)?|하자|제출|신청|예약|연락|전화|구매|결제|준비|정리|확인|복습|예습|공부|등록|납부|반납|수정|출력|인쇄)$/;

/** AI 없이 할 일인지: 지난 일이 아니고, 마감 말(DEADLINE_WORD)이 있거나 끝말이 할 일 모양 */
export function looksLikeTodo(text, when) {
  const rest = when ? cutSpans(text, when.spans) : text;
  if (when?.past || PAST.test(rest)) return false;
  if (when && DEADLINE_WORD.test(rest)) return true;
  return TODO_END.test(rest.trim().replace(/[\s.!~,;:]+$/, ""));
}

/** AI 답의 종류: 새 칸 kind가 먼저, 없으면 예전 칸 is_schedule, 둘 다 모르면 null(규칙으로 정한다) */
function aiKind(ai) {
  if (["schedule", "task", "note"].includes(ai.kind)) return ai.kind;
  if (typeof ai.is_schedule === "boolean") return ai.is_schedule ? "schedule" : "note";
  return null;
}

/** 할 일 팝업: 이름은 날짜·시각 말과 그 조사('~까지')를 뺀 나머지 그대로(AI가 있으면 AI).
 *  마감은 정규식이 읽은 날짜·시각(오전·오후만 AI, 일정과 같은 규칙). 날짜·시각 말이 없으면 마감 없음 */
function taskPopup(text, when, ai, now) {
  const left = tidy(when ? cutSpans(text, when.spans) : text);
  // '금요일 23:59 마감 과제 제출' → '과제 제출'(마감은 날짜 칸에), '오늘 밤 과제 하기' → '과제 하기'(날짜 말에 붙은 시간대)
  const rest = tidy(left.replace(/(?:^|\s)마감(?=\s|$)/g, " ").replace(LEADING_PART, "")) || left;
  const due = when ? clockOf(when, ai, now) : {};
  // AI가 없으면 쉼표로만 나눈다(이름 오타는 못 고침). 숫자 속 쉼표('10,000원'·'2,3번')는 자르지 않는다
  const parts = ai ? [] : rest.split(/\s*(?:[，、]|,(?!\d))\s*/).filter((x) => x.length >= 2);
  const [first, ...also] = parts.length > 1 ? parts.map((title) => ({ title, minutes: null })) : [{ title: clean(ai?.title) ?? (rest || "?"), minutes: minutesOf(ai?.minutes) }, ...alsoOf(ai?.also)];
  const plan = taskPlan(text, when, now);
  return { kind: "task", title: first.title, date: due.date ?? "?", time: due.time ?? "?", ...(first.minutes ? { minutes: first.minutes } : {}), ...(also.length ? { also } : {}), ...(plan ? { plan } : {}), by: ai ? "ai" : "rule" };
}

// 마감 말이 있으면 '그때까지'라서 하는 때를 정하지 않는다('수업 전에'·'과제 내기'는 마감 말, '오전에'·'메일 보내기'는 아님)
const DEADLINE_WORD = /까지|마감|제출|(?<![가-힣])내기|(?<!오)전에|기한/;

/**
 * 할 일을 하기로 한 날·때(11-15 사람 "월요일 오전에 국축연 전화해보기" → 추천이 오늘 16:50이던 것).
 * 마감 말(까지·마감·제출·내기·전에·기한) 없이 날짜·시간대를 쓴 할 일은 '그때 하겠다'는 뜻 → popup.plan
 * { date, from?, to?, said? }(분, said = 화면에 보일 말 '오전'·'10:00'). 화면이 그날 그때의 빈 시간으로 추천하고, 그날 전에는 오늘 자리를 안 잡는다.
 * 시간대를 썼으면 그 시간대(lib/known.js PARTS). 시각을 쓴 메모는 할 일이 아니라 일정이다(mergePopup, 11-16). 날짜 없이 시간대만 쓰면 오늘 그때가 남았으면 오늘, 지났으면 내일.
 * 오늘이고 때도 없으면 null(오늘 추천 그대로). 지난 날도 null.
 */
export function taskPlan(text, when, now = new Date()) {
  if (DEADLINE_WORD.test(text) || when?.past) return null;
  const iso = isoKst(now);
  const today = iso.slice(0, 10);
  const win = partWindow(text);
  let date = when?.date ?? null;
  if (!date) {
    if (!win) return null;
    date = toMin(iso.slice(11, 16)) < win.to ? today : addDays(today, 1);
  }
  if (date < today || (date === today && !win)) return null;
  return win ? { date, from: win.from, to: win.to, said: win.said } : { date };
}

/** 날짜·시각은 정규식이 먼저. 오전·오후를 짐작한 시각만 AI의 같은 시각(3시 ↔ 15시)을 따른다 */
function clockOf(when, ai, now) {
  let date = when.date;
  let time = when.time;
  let end = when.end;
  const aiTime = cleanTime(ai?.time);
  if (time && when.guessed && aiTime && aiTime !== time && sameClock(aiTime, time)) {
    // 오전·오후를 짐작한 시각은 AI를 따른다(3시 ↔ 15시). 끝 시각도 같이 12시간 옮긴다
    const shift = toMin(aiTime) - toMin(time);
    time = aiTime;
    if (end) end = hhmm((toMin(end) + shift + 1440) % 1440);
    if (!when.dateExplicit) date = nextDayAt(aiTime, now); // "9시 영화"처럼 날짜를 안 썼으면 그 시각이 다음에 오는 날
  }
  if (!time && aiTime) time = aiTime;
  // 끝이 시작보다 이르면 다음 날에 끝난다('밤 11시~1시', 짐작한 '11시~1시'를 AI가 23시로 옮긴 것)
  return { date, time, end, endDate: end && end < time ? addDays(date, 1) : null };
}

// ── 날짜·시각 읽기 (정규식) ──────────────────────────────────

const PERIOD = "(오전|오후|아침|점심|저녁|밤|새벽|낮)?\\s*";
const KO_HOUR = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
const WEEKDAY = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const WEEK_OFFSET = { 이번: 0, 금: 0, 다음: 1, 담: 1, 차: 1, 다다음: 2, 저번: -1, 지난: -1 };
const REL_DAYS = { 오늘: 0, 금일: 0, 이따: 0, 이따가: 0, 내일: 1, 낼: 1, 명일: 1, 내일모레: 2, 모레: 2, 글피: 3, 어제: -1, 그제: -2, 그저께: -2 };

// 날짜: 위에 있는 것이 먼저다.
const DATE_RULES = [
  { kind: "ymd", re: /(?<!\d)(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?/g }, // 2026-11-13, 2026년 11월 13일
  { kind: "md", re: /(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/g }, // 11월 13일
  // 11/13, 11.13 ('11/13 시험'·'12/3 점심'은 날짜). 숫자에 붙은 단위('3.5시간'·'2.5km'·'4.5점'·'4.2절')나 '평점 4.3'·'ch3.4'는 아님. 점 꼴은 readDate가 두 달 안쪽만('연습문제 2.13')
  { kind: "md", re: /(?<![\d./A-Za-z]|(?:평점|학점|점수|버전)\s*)(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d./%A-Za-z]|시간|배|점(?!심)|퍼|절|장|쪽|번|단원|문제|페이지|\s*버전)/g },
  { kind: "rel", re: /(?<![가-힣])(오늘|금일|이따가?|내일모레|내일|낼|명일|모레|글피|어제|그저께|그제)/g }, // '보낼'의 낼은 아님
  { kind: "month", re: /(다음\s*달|담달|이번\s*달|이달)\s*(\d{1,2})\s*일/g }, // 다음 달 20일 (그냥 '20일'은 지났으면 다음 달)
  { kind: "later", re: /(?<![\d.])(?:(\d{1,2})\s*(일|주일|주)|(일주일))\s*(?:뒤|후)(?=에|쯤|$|[^가-힣])/g }, // 3일 뒤, 2주 후에, 일주일 뒤 ('뒤풀이'는 아님)
  { kind: "weekend", re: /(?:(다다음|이번|다음|저번|지난|담)\s*)?주말(?=에|엔|쯤|까지|$|[^가-힣])/g }, // (다음) 주말 = 토요일, '주말까지'는 일요일
  { kind: "wd", re: /(?:(다다음|이번|다음|저번|지난|금|담|차)\s*주\s*)?([월화수목금토일])\s*(?:요일|욜)/g }, // (다음주) 금요일
  { kind: "wd", re: /(다다음|이번|다음|저번|지난|금|담|차)\s*주\s*([월화수목금토일])(?![가-힣])/g }, // 담주 화 3시 ('다음 주 수업'은 아님)
  { kind: "wd", re: /(?<![가-힣\d])(?<!(?:할|한|남은|볼|밀린|급한|큰|중요한)\s+)()([월화수목금토일])(?=\s*(?:\d{1,2}\s*시|\d{1,2}:\d{2}|오전|오후|아침|점심|저녁|밤|새벽))/g }, // 금 7시, 수 18:30 ('할 일 3시까지'의 일은 아님)
  { kind: "day", re: /(?<!\d)(\d{1,2})\s*일(?!\s*(?:간|동안|째|차|정도|마다|뒤|후|전|에\s*한))/g }, // 13일 (3일간 아님)
];
const AFTER_DATE_WEEKDAY = /^\s*\(?\s*[월화수목금토일](?:요일|욜)?(?![가-힣])\s*\)?/; // 11/13(금) 의 (금). '11/13 수업'의 수는 아님

// 3~5시, 그리고 시 없이 '7-9 합주'(11-15 사람). 시가 없으면 뒤에 단위 말('3-1반'·'2-3명'·'1-2주')이 오지 않고 6시간 안쪽일 때만(findTime)
// 단위 말은 숫자에 붙었거나, 띄어 썼으면 낱말 하나(조사만 붙은 '2-3 명이')일 때만 — '7-9 회식'·'2-4 세미나'는 시각
const NOT_HOUR = "일|월|년|주|번|쪽|장|명|개|층|호|반|강|과|회|교시|차|등|위|살|세|점|분|시간|학년|권|문제|페이지|절|조|단원|학기|부|편|챕터|과제|주일|개월|%|[A-Za-z]";
const HOUR_RANGE = new RegExp(
  PERIOD +
    `(?<![\\d.:/~\\-A-Za-z])(\\d{1,2})\\s*[~\\-–]\\s*(\\d{1,2})(?:\\s*시(?![간작험])|(?![\\d.:/~\\-]|(?:${NOT_HOUR})|\\s+(?:${NOT_HOUR})(?:에서|까지|부터|씩|[이가은는을를에도만별])?(?![가-힣])))`,
  "g",
);
const TIME_RULES = [
  new RegExp(PERIOD + "(?<!\\d)(\\d{1,2}):(\\d{2})", "g"), // 18:30
  new RegExp(PERIOD + "(?<![\\d/.])(\\d{1,2})\\s*시(?![간작험])(?:\\s*(반|\\d{1,2}\\s*분))?", "g"), // 3시, 3시 반, 3시 20분 (3시간·시험, '11/13 시청'의 13은 아님)
  // 세 시 반, 네시에 ('한시적', '한 시점', '세 시간'은 아님: 시 뒤에 다른 글자가 붙으면 버린다)
  new RegExp(PERIOD + "(?<![가-힣])(열두|열한|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\\s*시(?=$|[^가-힣]|반|에|까지|부터|쯤|경|정각|전|후)(?:\\s*(반|\\d{1,2}\\s*분))?", "g"),
  new RegExp(PERIOD + "(정오|자정)", "g"),
];
const RANGE_GLUE = /^\s*(?:~|-|–|부터)\s*/;
// 지금부터 얼마 뒤: 2시간 뒤, 1시간 반 후에, 한 시간 뒤, 30분 있다가 ('2시간 동안'·'30분 전'은 아님 — 길이는 lib/known.js lengthOf)
const LATER_TIME =
  /(?<![\d.])(?:(\d{1,2})(\.5)?\s*시간(?:\s*(반|\d{1,2}\s*분))?|(한|두|세|네|다섯|여섯)\s*시간(?:\s*(반))?|(\d{1,3})\s*분)\s*(?:뒤|후|있다가)(?=에|쯤|$|[^가-힣])/;

/**
 * 메모에서 날짜·시각을 읽는다. 둘 다 없으면 null.
 * @returns {{date: string, time: string|null, end: string|null, guessed: boolean, dateExplicit: boolean, past: boolean, spans: number[][]}|null}
 *   guessed = 오전·오후를 짐작함, dateExplicit = 날짜를 썼음(아니면 시각만 보고 오늘·내일로 정함), spans = 읽은 글자 범위(이름을 뽑을 때 뺀다)
 *   end = 끝 시각, 시작보다 이르면 다음 날에 끝난다('밤 11시~1시')
 */
export function findWhen(text, now = new Date()) {
  const k = kst(now);
  const today = ymd(k.y, k.m, k.d);
  const nowMin = k.hh * 60 + k.mi;
  const spans = [];

  const d = findDate(text, k, today);
  if (d) spans.push(d.span);
  const t = findTime(text);
  if (t) spans.push(...t.spans);
  if (!t && (!d || d.date === today)) {
    // '2시간 뒤 빨래 걷기'·'오늘 30분 뒤 회의': 지금(메모를 쓴 때)부터 센 시각. 5분 단위로 올린다
    const later = findLaterTime(text, now);
    if (later) return { date: later.date, time: later.time, end: null, guessed: false, dateExplicit: true, past: false, spans: [...spans, later.span] };
  }
  if (!d && !t) return null;

  let date = d?.date ?? null;
  let time = null;
  let end = null;
  let guessed = false;
  if (t) {
    const isToday = date === today;
    const s = to24(t.start, isToday ? nowMin : null);
    if (!date) {
      // 날짜 없이 시각만: 아직 안 지났으면 오늘, 지났으면 내일
      date = s.min + s.addDays * 1440 > nowMin ? today : addDays(today, 1);
    }
    if (s.addDays) date = addDays(date, s.addDays);
    time = hhmm(s.min);
    guessed = s.guessed;
    if (t.end) {
      const e = to24({ ...t.end, period: t.end.period ?? t.start.period }, null);
      let endMin = e.min;
      // 끝에 오전·오후를 안 썼으면 12시간 뒤로도 본다: 11시~1시, 오전 10시~12시
      if ((e.guessed || t.end.period == null) && endMin <= s.min && endMin + 720 > s.min && endMin + 720 < 1440) endMin += 720;
      if (endMin > s.min || endMin + 1440 - s.min <= 720) end = hhmm(endMin); // 그래도 시작보다 이르면 12시간 안쪽의 다음 날('밤 11시~1시')
    }
  }
  return { date, time, end, guessed, dateExplicit: Boolean(d), past: Boolean(d?.past), spans };
}

/** '2시간 뒤' → 지금 + 2시간의 { date, time, span } (1분 ~ 72시간만) */
function findLaterTime(text, now) {
  const m = LATER_TIME.exec(text);
  if (!m) return null;
  const minutes = m[1]
    ? +m[1] * 60 + (m[2] ? 30 : 0) + (m[3] === "반" ? 30 : m[3] ? parseInt(m[3]) : 0)
    : m[4]
      ? KO_HOUR[m[4]] * 60 + (m[5] ? 30 : 0)
      : +m[6];
  if (minutes < 1 || minutes > 72 * 60) return null;
  const at = kst(new Date(Math.ceil((now.getTime() + minutes * 60000) / 300000) * 300000));
  return { date: ymd(at.y, at.m, at.d), time: hhmm(at.hh * 60 + at.mi), span: [m.index, m.index + m[0].length] };
}

function findDate(text, k, today) {
  const past = []; // 지난 날("어제")보다 앞으로 올 날을 먼저 고른다 — 뒤 순위 규칙의 날('어제 못 한 과제 금요일까지')도
  for (const rule of DATE_RULES) {
    for (const m of text.matchAll(rule.re)) {
      // 지난 날로 읽은 글자를 뒤 규칙이 다시 읽은 것('이번 달 5일'의 '5일' → 다음 달 5일)은 건너뛴다
      if (past.some(({ span }) => m.index < span[1] && m.index + m[0].length > span[0])) continue;
      const r = readDate(rule.kind, m, k, today);
      if (!r) continue;
      let endAt = m.index + m[0].length;
      if (rule.kind === "ymd" || rule.kind === "md" || rule.kind === "day") {
        const wd = text.slice(endAt).match(AFTER_DATE_WEEKDAY);
        if (wd) endAt += wd[0].length;
      }
      const hit = { ...r, span: [m.index, endAt] };
      if (!hit.past) return hit;
      past.push(hit);
    }
  }
  return past[0] ?? null;
}

function readDate(kind, m, k, today) {
  if (kind === "ymd") {
    const r = validDate(+m[1], +m[2], +m[3]);
    return r && { ...r, past: r.date < today };
  }
  if (kind === "md") {
    // 한 달 넘게 지난 날이면 내년으로 본다 (12월에 쓴 "1/5")
    let r = validDate(k.y, +m[1], +m[2]);
    if (r && r.date < addDays(today, -30)) r = validDate(k.y + 1, +m[1], +m[2]);
    // 점 꼴('11.13')은 두 달 안쪽 날짜만: '연습문제 2.13'·'챕터 3.4' 같은 번호를 날짜로 읽지 않게
    if (!r || (m[0].includes(".") && r.date > addDays(today, 60))) return null;
    return { ...r, past: r.date < today };
  }
  if (kind === "day") {
    const day = +m[1];
    if (day < 1 || day > 31) return null;
    return day >= k.d ? validDate(k.y, k.m, day) : nextMonthDate(k, day);
  }
  if (kind === "rel") {
    const n = REL_DAYS[m[1]];
    return { date: addDays(today, n), past: n < 0 };
  }
  if (kind === "later") return { date: addDays(today, m[3] ? 7 : +m[1] * (m[2] === "일" ? 1 : 7)), past: false };
  if (kind === "month") {
    if (!/^(?:이번|이달)/.test(m[1])) return nextMonthDate(k, +m[2]);
    const r = validDate(k.y, k.m, +m[2]);
    return r && { ...r, past: r.date < today };
  }
  if (kind === "weekend") {
    const offset = m[1] ? WEEK_OFFSET[m[1]] : 0;
    const saturday = addDays(today, -((k.wd + 6) % 7) + offset * 7 + 5);
    const byEnd = m.input.slice(m.index + m[0].length).startsWith("까지");
    const date = byEnd ? addDays(saturday, 1) : offset === 0 && saturday < today ? today : saturday; // 일요일에 쓴 '주말'은 오늘
    return { date, past: offset < 0 };
  }
  if (kind === "wd") {
    const target = WEEKDAY[m[2]];
    if (!m[1]) {
      return { date: addDays(today, (target - k.wd + 7) % 7), past: false }; // 오늘을 포함해 가장 가까운 그 요일
    }
    const offset = WEEK_OFFSET[m[1]];
    const monday = addDays(today, -((k.wd + 6) % 7));
    const date = addDays(monday, offset * 7 + ((target + 6) % 7));
    return { date, past: date < today }; // 지난주 것과 이번 주의 지난 요일('수요일에 쓴 이번주 월요일')
  }
  return null;
}

/** 다음 달의 그날 (12월이면 내년 1월) — 12월에 쓴 '5일'·'다음 달 5일' */
function nextMonthDate(k, d) {
  return k.m === 12 ? validDate(k.y + 1, 1, d) : validDate(k.y, k.m + 1, d);
}

function validDate(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = ymd(y, mo, d);
  return date.endsWith(`-${pad(d)}`) ? { date, past: false } : null; // 2월 30일 같은 날 거르기
}

function findTime(text) {
  let best = null;
  for (const m of text.matchAll(HOUR_RANGE)) {
    const [a, b] = [+m[2], +m[3]];
    const span = a <= 12 && b <= 12 ? (b - a + 12) % 12 : b - a; // 11-1 = 2시간
    if (!m[0].includes("시") && (a > 24 || b > 24 || span < 1 || span > 6)) continue; // '11-24'는 시각이 아님
    let endAt = m.index + m[0].length;
    if (text.slice(endAt).startsWith("까지")) endAt += 2; // '3~5시까지'의 까지도 시각 말(마감 아님), 아래 '2시부터 4시까지'와 같게
    best = {
      start: { period: m[1], h: +m[2], min: 0 },
      end: { period: undefined, h: +m[3], min: 0 },
      spans: [[m.index, endAt]],
    };
    break;
  }
  for (const rule of TIME_RULES) {
    for (const m of text.matchAll(rule)) {
      if (best && best.spans[0][0] <= m.index) break;
      const t = readTime(m);
      if (!t) continue;
      const startSpan = [m.index, m.index + m[0].length];
      best = { start: t, end: null, spans: [startSpan] };
      // 범위: "2시부터 4시까지", "14:00~16:00"
      const rest = text.slice(startSpan[1]);
      const glue = rest.match(RANGE_GLUE);
      if (glue) {
        const after = startSpan[1] + glue[0].length;
        for (const r2 of TIME_RULES) {
          const m2 = new RegExp(r2.source, "y");
          m2.lastIndex = after;
          const hit = m2.exec(text);
          const t2 = hit && readTime(hit);
          if (t2) {
            best.end = t2;
            let endAt = after + hit[0].length;
            if (text.slice(endAt).startsWith("까지")) endAt += 2;
            best.spans = [[startSpan[0], endAt]];
            break;
          }
        }
      }
      break;
    }
  }
  return best;
}

function readTime(m) {
  const period = m[1];
  if (m[2] === "정오") return { period: undefined, h: 12, min: 0, fixed: true };
  if (m[2] === "자정") return { period: "자정", h: 0, min: 0, fixed: true };
  const h = KO_HOUR[m[2]] ?? Number(m[2]);
  let min = 0;
  if (m[3] === "반") min = 30;
  else if (m[3]) min = Number(m[3].replace(/\D/g, ""));
  if (!(h >= 0 && h <= 24 && min >= 0 && min < 60)) return null;
  // "06:30", "10:30"처럼 두 자리 시는 24시간제로 본다. "6:30"은 짐작한다.
  return { period, h, min, fixed: m[0].includes(":") && /\d{2}:/.test(m[0]) };
}

/**
 * 시·분 → 0시부터 분. 오전·오후가 없으면 짐작한다(guessed):
 * 1~8시는 오후, 9~11시는 오전, 12시는 낮 12시. 오늘인데 짐작한 시각이 지났고 반대쪽이 남았으면 반대쪽.
 */
function to24({ period, h, min, fixed }, nowMinIfToday) {
  let hh = h;
  let addDays = 0;
  let guessed = false;
  if (period === "자정") return { min: 0, addDays: 1, guessed: false };
  if (h === 24) return { min, addDays: 1, guessed: false }; // '금요일 24시까지' = 그날 밤 12시 = 다음 날 0시(자정과 같게)
  if (h === 0 || h >= 13) hh = h % 24;
  else if (!period && fixed) hh = h;
  else if (period === "오전" || period === "아침" || period === "새벽") hh = h === 12 ? 0 : h;
  else if (period === "오후") hh = h === 12 ? 12 : h + 12;
  else if (period === "낮") hh = h === 12 || h >= 7 ? h : h + 12;
  else if (period === "점심") hh = h >= 10 ? h : h + 12;
  else if (period === "저녁") {
    if (h === 12) [hh, addDays] = [0, 1];
    else hh = h + 12;
  } else if (period === "밤") {
    if (h === 12 || h <= 4) [hh, addDays] = [h % 12, 1]; // 밤 12시·밤 1시 = 다음 날 새벽
    else hh = h + 12;
  } else {
    guessed = true;
    hh = h === 12 ? 12 : h <= 8 ? h + 12 : h;
    if (nowMinIfToday != null && h !== 12) {
      const other = hh >= 12 ? hh - 12 : hh + 12;
      if (hh * 60 + min <= nowMinIfToday && other * 60 + min > nowMinIfToday) hh = other;
    }
  }
  return { min: hh * 60 + min, addDays, guessed };
}

// ── AI 없이 이름·장소 짐작 ───────────────────────────────────

const PLACE_RULES = [
  /(\S+역\s*\d{1,2}\s*번\s*출구|\S+(?:\s+(?:앞|뒤|옆|안|입구|\d+층))?)\s*에서(?=\s|$)/, // 학관에서, 자하연 앞에서, 낙성대역 4번 출구에서
  /((?<!\d)\d{2,3}(?:-\d)?\s*동(?:\s*\d{1,4}\s*호)?(?:\s*\d+층)?)/, // 301동, 220동 302호
  /((?<![\d:-])(?!0)\d{2,3}-\d{3,4}(?:호)?)(?![\d:-]|\s*시)/, // 301-118 (전화번호 '010-1234-5678'·'02-880-1234'는 아님)
  /((?:학관|학생회관|중도|중앙도서관|관정도서관|도서관|자하연|버들골|체육관|기숙사|관악사|행정관|아크로|동방|과방|강의실|실험실|카페)(?:\s+(?:앞|뒤|옆|입구|\d+층))?)/,
  /(\S+\s+(?:입구|앞|정문|후문))(?=\s|$)/, // 관악산 입구
  /(\S+역(?:\s*\d{1,2}\s*번\s*출구)?)(?=\s|$)/, // 강남역, 낙성대역, 홍대입구역 4번 출구
];
const PARTICLE = "(?:에서|에는|에|까지|부터|쯤|경|으로|로)";

/** 이름 = 메모에서 날짜·시각·장소 말을 뺀 나머지 그대로. 남는 게 없으면 장소, 그것도 없으면 '?' */
export function guessTitlePlace(text, when) {
  let rest = cutSpans(text, when.spans);
  let place = null;
  for (const re of PLACE_RULES) {
    const m = rest.match(re);
    if (m) {
      place = m[1].trim();
      rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
      break;
    }
  }
  return { title: tidy(rest) || place || "?", place };
}

/** 읽은 글자 범위를 빈칸으로 바꾼다 (자리는 그대로 둬서 다른 범위가 안 흐트러지게) */
function cutSpans(text, spans) {
  let rest = text;
  for (const [s, e] of [...spans].sort((a, b) => b[0] - a[0])) rest = rest.slice(0, s) + " ".repeat(e - s) + rest.slice(e);
  return rest;
}

function tidy(s) {
  return s
    .replace(/\s+/g, " ")
    .trim()
    .replace(new RegExp(`^(?:${PARTICLE}|[,.:~\\-])(?=\\s|$)\\s*`), "")
    .replace(new RegExp(`(?:^|\\s)${PARTICLE}$`), "")
    .replace(/[\s,.:~\-]+$/, "")
    .trim();
}

// ── 작은 도구들 ──────────────────────────────────────────────

const KST_MS = 9 * 60 * 60 * 1000;
const WEEKDAY_NAMES = "일월화수목금토";
const pad = (n) => String(n).padStart(2, "0");

/** Date → 한국 시각의 년·월·일·시·분·요일(0=일) */
export function kst(date) {
  const t = new Date(date.getTime() + KST_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mi: t.getUTCMinutes(), wd: t.getUTCDay() };
}
/** 년·월·일 → "YYYY-MM-DD" (넘치는 날은 다음 달로) */
export function ymd(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return ymd(y, m, d + n);
}
/**
 * 학기 끝 기본값: 정규 수업 마지막 날(종강)까지 매주 펼친다(시간표 5번 파일, 매주 메모). 보강기간은 매주 수업이 아니라 넣지 않는다.
 * 서울대 2026학년도 학사일정: 2학기 종강 12/14(월, 보강 12/15~21), 1학기 종강 6/15(월).
 * 다른 해도 같은 날을 기본값으로 둔다(시간표는 화면에서 고칠 수 있다). 그 밖(1월·7월, 계절학기·방학)은 6주 뒤.
 * 종강 뒤(12/15~ · 6/16~)에도 그 학기 종강일을 그대로 준다(eTL 수업 펼치기 9_etl.js는 종강 뒤 빈 기간이 맞다) —
 * 그날부터 새로 펼칠 끝이 필요하면 repeatUntil(지났으면 6주 뒤).
 */
export function semesterEnd(from) {
  const [y, m] = from.split("-").map(Number);
  if (m >= 8 && m <= 12) return `${y}-12-14`;
  if (m >= 2 && m <= 6) return `${y}-06-15`;
  return addDays(from, 42);
}
/** Date → "2026-11-09T17:02:33+09:00" (schema.sql의 시각 모양) */
export function isoKst(date) {
  const t = new Date(date.getTime() + KST_MS);
  return t.toISOString().slice(0, 19) + "+09:00";
}
/** Date → "2026-11-09 (월) 17:02" (AI에게 지금 시각을 알려 줄 때) */
export function nowLabel(date) {
  const k = kst(date);
  return `${ymd(k.y, k.m, k.d)} (${WEEKDAY_NAMES[k.wd]}) ${pad(k.hh)}:${pad(k.mi)}`;
}
const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** 그 시각이 아직 안 지났으면 오늘, 지났으면 내일 (한국 날짜) */
function nextDayAt(time, now) {
  const k = kst(now);
  const today = ymd(k.y, k.m, k.d);
  return toMin(time) > k.hh * 60 + k.mi ? today : addDays(today, 1);
}

const clean = (v) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s && s !== "?" ? s : null;
};
const cleanTime = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(clean(v) ?? "") ? v.trim() : null);
// 있는 날만: '2026-02-30'·'2026-13-01'은 addDays(…, 0)이 다른 날로 넘겨 버린다(그대로 두면 없는 날이 저장되거나 500)
const cleanDate = (v) => {
  const s = clean(v);
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s ? s : null;
};
/** 이름·장소: 줄바꿈·겹친 빈칸은 한 칸으로, 200자까지(7_items.js와 같은 길이. 팝업은 막지 않고 자른다) */
const nameOf = (v) => clean(v)?.replace(/\s+/g, " ").slice(0, 200).trim() ?? null;
const sameClock = (a, b) => Number(a.slice(0, 2)) % 12 === Number(b.slice(0, 2)) % 12 && a.slice(3) === b.slice(3);

/** 팝업 칸 정리: '?'·빈칸 → null */
function popupFields(o = {}) {
  return {
    title: nameOf(o.title),
    date: cleanDate(o.date),
    time: cleanTime(o.time),
    end_time: cleanTime(o.end_time),
    end_date: cleanDate(o.end_date), // 끝 날짜가 시작 날짜와 다를 때만(11-15 사람 "시작하고 끝나는 날짜가 다를 수도") — 화면 '고치기'의 끝 날짜 칸
    place: nameOf(o.place),
  };
}
const sameFields = (a, b) => ["title", "date", "time", "end_time", "end_date", "place"].every((key) => a[key] === b[key]);
/** 할 일 팝업 칸 정리: 이름·마감 날짜·마감 시각('?'·빈칸 → null) */
const taskFields = (o = {}) => ({ title: nameOf(o.title), date: cleanDate(o.date), time: cleanTime(o.time) });
const sameTask = (a, b) => ["title", "date", "time"].every((key) => a[key] === b[key]);

/** 팝업 칸 → events.start/end. 시각이 없으면 종일 일정: schema.sql대로 start = 그날, end = 다음 날(ICS 방식).
 *  end_date(끝 날짜, 시작보다 뒤일 때만)가 있으면 밤을 넘는 일정·여러 날 종일 일정(11-15) */
export function toStartEnd(f) {
  const endDay = f.end_date && f.end_date > f.date ? f.end_date : f.date;
  if (!f.time) return { start: f.date, end: addDays(endDay, 1) };
  const start = `${f.date}T${f.time}:00+09:00`;
  // 끝을 안 정했거나(시작보다 이르면 잘못 쓴 것으로 본다) → 시작 + 1시간(11-13 사람 요청, 자정을 넘으면 다음 날)
  const asked = f.end_time ? `${endDay}T${f.end_time}:00+09:00` : null;
  const end = asked && asked > start ? asked : isoKst(new Date(Date.parse(start) + 3600000));
  return { start, end };
}

// lib/log.js logAction은 detail을 한 번 더 JSON으로 싸서(usageDetail은 이미 JSON 글) 여기서는 글 그대로 적는다(4_night.js · 5_timetable_photo.js와 같게)
function writeLog(env, userId, action, detail) {
  if (!env.DB) return Promise.resolve();
  return env.DB.prepare("INSERT INTO log (user_id, action, detail) VALUES (?, ?, ?)")
    .bind(userId ?? null, action, detail ?? null)
    .run()
    .catch(() => {}); // 기록 실패가 사용자 요청을 막지 않게
}

/** 응답을 보낸 뒤에 마저 할 일 (Cloudflare ctx.waitUntil) */
function background(ctx, promise) {
  if (ctx?.waitUntil) ctx.waitUntil(promise);
}
