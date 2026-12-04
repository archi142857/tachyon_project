// 16. 메신저에서 일정 찾기 (11-26 사람 "카톡 같은 거 자동으로 켜놓으면 수집하게 못하나? 설정으로 켜거나 끌 수 있게 하고")
//
// 안드로이드 앱(app/android-native/.../chat/ChatCaptureService.kt)이 폰 알림에서 일정 같아 보이는 메시지만 폰 안에 모아 둔다.
// 앱을 열면 화면(web/src/chatFind.js)이 그 메시지 글과 받은 시각만 여기로 보낸다
//   → 메모와 같은 길(3_memo_popup.js suggestEvent: 날짜·시각은 규칙, 이름·종류는 AI)로 일정·할 일 후보를 만들어 돌려준다.
// 여기서는 아무것도 저장하지 않는다: 메시지 글은 DB·로그에 남지 않는다(로그에는 몇 개였는지와 AI 사용량만).
// 방 이름 · 보낸 사람 이름은 여기로 오지 않는다(폰 안에서만 화면에 보인다).
// 사람이 후보에서 '넣기'를 누르면 그때 화면이 메모로 넣고(POST /api/memo { suggest: false }) 메모 팝업과 같은 길로 저장한다.
//
//   POST /api/chat/find  { items: [{ text, at }] }  → { found: [{ i, popup }] }
//        text = 메시지 글(같은 방에서 잇달아 온 것은 화면이 줄바꿈으로 이어 붙인다, MAX_TEXT자까지만 읽는다)
//        at   = 받은 시각(밀리초 또는 ISO). '내일'·'모레'는 받은 날 기준으로 읽는다. 없거나 이상하면 지금. 2주보다 오래된 것은 빠진다
//        한 번에 MAX_ITEMS개까지, 10분에 FIND_PER_10MIN번까지(AI 값은 모두가 함께 쓰는 크레딧이라)
//        i = items 안 번호, popup = 메모 팝업과 같은 모양(일정 또는 할 일, 3_memo_popup.js 머리말). 일정·할 일이 아니거나 이미 지난 것은 빠진다
// log: chat_find { n, found } (글은 넣지 않는다)

import { suggestEvent, isoKst } from "./3_memo_popup.js";
import { json, fail } from "./lib/http.js";

export const MAX_ITEMS = 8;
export const MAX_TEXT = 600;
export const FIND_PER_10MIN = 6;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const AHEAD_MS = 5 * 60 * 1000; // 폰 시계가 조금 빨라도 받는다
const AT_ONCE = 3; // AI를 한꺼번에 부르는 수

export async function handle(request, env, ctx, user) {
  if (!user) return fail(401, "로그인이 필요해요");
  const [, , action, extra] = new URL(request.url).pathname.split("/").filter(Boolean); // api / chat / :action
  if (action === "find" && extra === undefined && request.method === "POST") return find(request, env, ctx, user);
  return fail(404, "없는 주소예요");
}

async function find(request, env, ctx, user) {
  const body = (await request.json().catch(() => null)) ?? {};
  if (!Array.isArray(body.items)) return fail(400, "items가 없어요");
  if (body.items.length > MAX_ITEMS) return fail(400, `한 번에 ${MAX_ITEMS}개까지 보낼 수 있어요`);
  const now = Date.now(); // Date.now를 거쳐야 시험의 고정 시각을 따른다(3_memo_popup.js와 같게)
  const items = body.items.map((it, i) => readItem(it, i, now)).filter(Boolean);
  if (!items.length) return json({ found: [] });

  // 10분 한도: 세기와 적기를 한 문장으로(5_timetable_photo.js와 같게). 적지 못하면 오류가 위로 가서 AI를 부르지 않는다
  const turn = await env.DB.prepare(
    "INSERT INTO log (user_id, action, detail) SELECT ?, 'chat_find', ? WHERE (SELECT count(*) FROM log WHERE user_id = ? AND action = 'chat_find' AND at > ?) < ? RETURNING id",
  )
    .bind(user.id, JSON.stringify({ n: items.length }), user.id, isoKst(new Date(now - 10 * 60 * 1000)), FIND_PER_10MIN)
    .first();
  if (!turn) return fail(429, "메시지에서 일정을 너무 자주 찾았어요. 잠시 후 다시 시도해 주세요");

  const today = isoKst(new Date(now)).slice(0, 10);
  const found = [];
  for (let k = 0; k < items.length; k += AT_ONCE) {
    const part = items.slice(k, k + AT_ONCE);
    const popups = await Promise.all(part.map((it) => suggestEvent(env, it.text, new Date(it.at), { ctx, userId: user.id }).catch(() => null)));
    popups.forEach((popup, j) => {
      // 지우기 팝업(메모 '…일정에서 지우기', 12-04)은 남이 쓴 메시지로 내 일정을 지우지 않게 뺀다
      if (popup && popup.kind !== 'delete' && !isPast(popup, today)) found.push({ i: part[j].i, popup });
    });
  }
  if (ctx?.waitUntil)
    ctx.waitUntil(
      env.DB.prepare("UPDATE log SET detail = ? WHERE id = ?")
        .bind(JSON.stringify({ n: items.length, found: found.length }), turn.id)
        .run()
        .catch(() => null),
    );
  return json({ found });
}

/** items 한 칸 → { i, text, at } 또는 null(빈 글 · 너무 오래된 것) */
export function readItem(it, i, now = Date.now()) {
  const text = String(it?.text ?? "").trim().slice(0, MAX_TEXT);
  if (!text) return null;
  const raw = typeof it?.at === "number" ? it.at : Date.parse(it?.at ?? "");
  const at = Number.isFinite(raw) && raw <= now + AHEAD_MS ? Math.min(raw, now) : now;
  if (now - at > MAX_AGE_MS) return null;
  return { i, text, at };
}

/** 지난 일정·할 일: 날짜를 아는데 오늘보다 앞(받은 날 기준 '내일'이 이미 지났을 때). 끝 날짜가 오늘 이후인 여러 날 일정은 남긴다 */
export function isPast(popup, today) {
  const day = popup.end_date && popup.end_date !== "?" ? popup.end_date : popup.date;
  return Boolean(day && day !== "?" && day < today);
}
