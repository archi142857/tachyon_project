// 5. 시간표 사진 → 학기 반복 일정
//
// 흐름: 사진을 올린다 → 똑똑한 모델(Sonnet)이 사진을 바로 읽어 수업 칸 목록을 만든다
//       → 화면이 확인 팝업으로 보여 주고 사용자가 고친다(그 화면은 아직 없음 — web/API.md '아직 화면이 없는 것') → 저장하면 학기 끝까지 주마다 events로 펼친다.
// 앱에 OCR을 넣지 않는다. 사진에 이름·학번이 있을 수 있어서 사진은 저장하지 않는다(읽고 나면 버린다).
// 다시 올려 저장하면 그날부터의 시간표 일정을 새것으로 바꾼다(지난 수업은 그대로, 안 바뀐 수업은 리마인드 · 중요 표시째 그대로).
//
// 주소 (worker/index.js가 /api/timetable* 를 여기로 보낸다. 응답은 JSON)
//   POST /api/timetable          본문 = 사진 바이트 그대로(Content-Type: image/jpeg · png · webp · gif, 3.7MB까지 —
//                                AI 그림 한도 5MB가 base64 글 기준이라. 화면에서 긴 변 1600px 안팎으로 줄여 보내면 빠르다). 10분에 5번까지
//                                → { photo, classes: [{title, day: "월", start: "09:30", end: "10:45", place, sure}], dropped, note, from, until }
//                                   photo = 늘 null(사진을 저장하지 않는다. 응답 모양만 그대로), dropped = 요일 · 시각이 이상해 뺀 칸 수(확인 팝업에서 알리게),
//                                   until = 학기 끝 기본값(종강 뒤면 6주 뒤. 짐작, 화면에서 고칠 수 있게)
//   POST /api/timetable/save     { photo?, classes(60개까지), from?(오늘 앞이면 오늘), until? } → { saved: 그 기간의 시간표 일정 수 }
//   POST /api/timetable/cancel   { photo? } → { ok }
// 바인딩(선택): R2 env.PHOTOS. 사진을 저장하던 때의 옛 열쇠(photo)가 오면 save · cancel에서 지운다(새로 넣지는 않는다).

import { askJson, imageBlock, usageDetail } from "./llm.js";
import { SYSTEM, SCHEMA, USER_TEXT } from "./prompts/timetable_photo.js";
import { addDays, repeatUntil, semesterEnd } from "./3_memo_popup.js"; // 날짜 더하기·학기 끝은 3번 파일에 한 번만 둔다
import { json, readJson } from "./lib/http.js"; // 응답에 no-store를 붙이는 서버 공통 json · 크기를 보는 본문 읽기
import { DAY_MS, kstDate, kstIso } from "./lib/time.js";
export { semesterEnd };

const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]); // Set: 'constructor' 같은 물려받은 이름은 통과하지 않게
// AI 그림 한도 5MB는 base64 글(원래의 4/3배) 기준이라 원래 바이트는 그 3/4(약 3.75MB)까지. 넘으면 다시 해도 늘 실패한다
const MAX_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);
const TOO_BIG = "사진은 3.7MB까지 올릴 수 있어요. 더 작게 줄여 다시 올려 주세요";
const MAX_DAYS = 140; // 한 번에 펼치는 기간(20주)
const MAX_CLASSES = 60; // 한 번에 저장하는 수업 칸(한 학기는 보통 20칸 안). 60칸 × 20주 = 1,260줄이 한 저장의 끝
const READ_PER_10MIN = 5; // 사진 읽기(Sonnet 그림) 10분 한도 — AI 값은 모두가 함께 쓰는 크레딧이라
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

export async function handle(request, env, ctx, user) {
  if (!user) return json({ error: "로그인이 필요해요. 다시 로그인해 주세요" }, 401);
  const [, , action] = new URL(request.url).pathname.split("/").filter(Boolean); // api / timetable / :action
  if (request.method !== "POST") return json({ error: "없는 주소예요" }, 404);
  if (!action) return readPhoto(request, env, ctx, user);
  if (action === "save") return saveClasses(request, env, ctx, user);
  if (action === "cancel") return cancelPhoto(request, env, ctx, user);
  return json({ error: "없는 주소예요" }, 404);
}

// ── 주소별 처리 ──────────────────────────────────────────────

async function readPhoto(request, env, ctx, user) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!TYPES.has(type)) return json({ error: "사진(jpeg · png · webp · gif)만 올릴 수 있어요. 다른 사진으로 다시 올려 주세요" }, 415);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return json({ error: TOO_BIG }, 413);
  const bytes = await readBytes(request, MAX_BYTES); // 길이 머리가 없어도(chunked) 넘는 순간 멈춘다
  if (!bytes) return json({ error: TOO_BIG }, 413);
  if (!bytes.length) return json({ error: "사진이 비어 있어요. 다시 올려 주세요" }, 400);
  if (!env.ANTHROPIC_API_KEY) return json({ error: "지금은 AI를 쓸 수 없어 사진을 읽지 못했어요. 잠시 후 다시 시도해 주세요" }, 503);
  // 사진은 R2에 넣지 않는다(다시 읽는 곳이 없고, 저장 · 취소를 안 부르면 이름 · 학번이 보이는 사진이 남는다)
  // 10분 한도: 세기와 적기를 한 문장으로(4_night.js 지금 정리와 같게, 한꺼번에 보내도 못 넘게). 적지 못하면 오류가 위로 가서 AI를 부르지 않는다
  const turn = await env.DB.prepare(
    "INSERT INTO log (user_id, action) SELECT ?, 'timetable_read' WHERE (SELECT count(*) FROM log WHERE user_id = ? AND action = 'timetable_read' AND at > ?) < ? RETURNING id",
  )
    .bind(user.id, user.id, kstIso(Date.now() - 10 * 60 * 1000), READ_PER_10MIN)
    .first();
  if (!turn) return json({ error: `10분에 ${READ_PER_10MIN}번까지만 사진을 읽을 수 있어요. 잠시 후 다시 시도해 주세요` }, 429);

  let r;
  try {
    r = await askJson(env, {
      model: "smart",
      system: SYSTEM,
      schema: SCHEMA,
      content: [imageBlock(bytes, type), { type: "text", text: USER_TEXT }],
      maxTokens: 6000, // 수업 15개면 약 1천 토큰. 앞 생각을 못 끄는 모델로 바꿔도 잘리지 않게 넉넉히(쓴 만큼만 값을 낸다)
      timeoutMs: 60000,
      retries: 1,
    });
  } catch (e) {
    background(ctx, writeLog(env, user.id, "llm_fail", JSON.stringify({ use: "timetable_photo", error: e.message.slice(0, 160) })));
    return json({ error: "사진을 읽지 못했어요. 잠시 후 다시 시도해 주세요", photo: null }, 502);
  }
  background(ctx, writeLog(env, user.id, "llm", usageDetail("timetable_photo", r)));

  const raw = Array.isArray(r.data?.classes) ? r.data.classes : []; // 도구를 강제하지 못하는 모델이라(아래 dayOf) 배열이 아닐 수도 있다
  const classes = raw.map(cleanClass).filter(Boolean);
  const from = kstDate();
  return json({ photo: null, classes, dropped: raw.length - classes.length, note: String(r.data?.note ?? ""), from, until: repeatUntil(from) });
}

async function saveClasses(request, env, ctx, user) {
  const body = await readJson(request); // 64KB까지. 깨졌거나 'null'이면 null
  if (!body) return json({ error: "요청을 읽지 못했어요. 다시 시도해 주세요" }, 400);
  const classes = (Array.isArray(body.classes) ? body.classes : []).map(cleanClass).filter((c) => c && c.title !== "?");
  if (!classes.length) return json({ error: "저장할 수업이 없어요. 수업을 하나 이상 넣어 주세요" }, 400);
  if (classes.length > MAX_CLASSES) return json({ error: `수업은 한 번에 ${MAX_CLASSES}개까지 저장할 수 있어요. 목록을 확인해 주세요` }, 400);
  const today = kstDate();
  const from = isDate(body.from) && body.from > today ? body.from : today; // 지난 날부터는 바꾸지 않는다(지난 수업은 그대로)
  const until = isDate(body.until) ? body.until : repeatUntil(from); // 종강 뒤(12/15~ · 6/16~)면 6주 뒤 — 지난 종강일이면 늘 400이 난다
  if (until < from) return json({ error: "학기 끝 날짜가 시작보다 빨라요. 날짜를 확인해 주세요" }, 400);
  if (dayDiff(from, until) > MAX_DAYS) return json({ error: `한 번에 ${MAX_DAYS}일까지만 넣을 수 있어요. 학기 끝 날짜를 확인해 주세요` }, 400);

  const rows = expandWeekly(classes, from, until);
  if (!rows.length) return json({ error: "그 기간에는 넣을 수업이 없어요. 학기 끝 날짜를 확인해 주세요" }, 400); // 있던 시간표를 지우기만 하고 끝나지 않게
  // 그날부터의 시간표 일정을 새 목록으로 바꾼다(다시 올린 시간표가 이긴다). 새 목록에 없는 줄만 지우고 있는 줄은 바뀐 칸만 고친다 —
  // 안 바뀐 수업의 리마인드 · 중요 · 구글 짝과 '일정 변경'으로 가린 표시(moved_to)가 남게(9_etl.js eTL 일정 넣기와 같은 꼴). 한 문장에 12줄씩.
  // eTL API로 넣었던 그날부터의 수업(api-class-)도 지운다 — 시간표가 생기면 eTL 동기화는 수업을 더 넣지 않을 뿐 있던 것은 안 지워서,
  // 남겨 두면 같은 수업이 두 번 보인다(TT Wizard 넣기 9_etl.js와 같게, 11-11).
  const statements = [
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND source = 'timetable' AND start >= ? AND ext_id NOT IN (SELECT value FROM json_each(?))").bind(
      user.id,
      from,
      JSON.stringify(rows.map((e) => e.ext_id)),
    ),
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'api-class-%' AND start >= ?").bind(user.id, from),
  ];
  for (let i = 0; i < rows.length; i += 12) {
    const chunk = rows.slice(i, i + 12);
    statements.push(
      env.DB.prepare(
        `INSERT INTO events (user_id, title, start, "end", place, source, ext_id) VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, 'timetable', ?)").join(", ")}
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, start = excluded.start, "end" = excluded."end", place = excluded.place
         WHERE events.title IS NOT excluded.title OR events.start IS NOT excluded.start OR events."end" IS NOT excluded."end" OR events.place IS NOT excluded.place`,
      ).bind(...chunk.flatMap((e) => [user.id, e.title, e.start, e.end, e.place, e.ext_id])),
    );
  }
  await env.DB.batch(statements);
  await removePhoto(env, user, body.photo);
  background(ctx, writeLog(env, user.id, "timetable_save", JSON.stringify({ classes: classes.length, events: rows.length })));
  return json({ saved: rows.length });
}

async function cancelPhoto(request, env, ctx, user) {
  const body = (await readJson(request)) ?? {}; // 깨졌거나 'null'이어도 취소는 된다
  await removePhoto(env, user, body.photo);
  background(ctx, writeLog(env, user.id, "timetable_cancel", null));
  return json({ ok: true });
}

// ── 펼치기와 정리 ────────────────────────────────────────────

/** 수업 목록 → from~until 사이 그 요일마다 일정 한 줄 */
export function expandWeekly(classes, from, until) {
  const rows = [];
  for (let d = from; d <= until; d = addDays(d, 1)) {
    const day = DAYS[weekday(d)];
    for (const c of classes) {
      if (c.day !== day) continue;
      rows.push({
        title: c.title,
        start: `${d}T${c.start}:00+09:00`,
        end: `${d}T${c.end}:00+09:00`,
        place: c.place === "?" ? null : c.place,
        ext_id: `tt:${c.title}|${c.day}|${c.start}|${d}`,
      });
    }
  }
  return rows;
}

/** AI 답이나 화면에서 온 수업 칸 하나를 다듬는다. 요일·시각이 이상하면 버린다(null). */
function cleanClass(c) {
  if (!c || typeof c !== "object") return null;
  const day = dayOf(c.day);
  const start = hhmm(c.start);
  const end = hhmm(c.end);
  if (!day || !start || !end || end <= start) return null;
  const text = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : "?");
  return { title: text(c.title), day, start, end, place: text(c.place), sure: c.sure !== false };
}

// 요일 한 글자로: '월', '월요일', '(월)', 'Mon'. Sonnet 5.5는 도구를 강제하지 못해(llm.js) 스키마의 enum을 드물게 어길 수 있어서 받아 준다
const EN_DAYS = { sun: "일", mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토" };
function dayOf(v) {
  const s = String(v ?? "").trim().replace(/^\((.*)\)$/, "$1");
  if (/^[일월화수목금토](?:요일|욜)?$/.test(s)) return s[0];
  return EN_DAYS[s.slice(0, 3).toLowerCase()] ?? null;
}

function hhmm(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** 사진을 저장하던 때의 옛 열쇠 정리(내 것만) */
async function removePhoto(env, user, key) {
  if (!env.PHOTOS || typeof key !== "string" || !key.startsWith(`timetable/${user.id}/`)) return;
  await env.PHOTOS.delete(key).catch(() => {});
}

// ── 작은 도구들 ──────────────────────────────────────────────

// 있는 날짜만('2026-02-31' · '9999-99-99'는 아님 — 모양만 보면 140일 한도를 건너뛰어 펼치기가 끝나지 않는다)
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v;
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** 본문을 max 바이트까지만 읽는다. 넘으면 그 자리에서 멈추고 null(lib/http.js readJson과 같은 방식) */
async function readBytes(request, max) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

// lib/log.js logAction은 detail을 한 번 더 JSON으로 싸서(usageDetail은 이미 JSON 글) 여기서는 글 그대로 적는다(4_night.js와 같게)
function writeLog(env, userId, action, detail) {
  if (!env.DB) return Promise.resolve();
  return env.DB.prepare("INSERT INTO log (user_id, action, detail) VALUES (?, ?, ?)")
    .bind(userId ?? null, action, detail ?? null)
    .run()
    .catch(() => {});
}

function background(ctx, promise) {
  if (ctx?.waitUntil) ctx.waitUntil(promise);
}
