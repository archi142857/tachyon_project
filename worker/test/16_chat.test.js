// worker/16_chat.js 테스트(메신저에서 일정 찾기). 실제 API는 부르지 않는다(가짜 fetch), DB는 schema.sql로 만든 가짜 D1.
// 메시지 글은 모두 지어낸 예시다.
// 실행: node --test "worker/test/*.test.js"

import test from "node:test";
import assert from "node:assert/strict";
import { handle, readItem, isPast, MAX_ITEMS, FIND_PER_10MIN } from "../16_chat.js";
import { handle as memoHandle } from "../3_memo_popup.js";
import { fakeD1, addUser, fakeCtx, withFetch, aiReply } from "./helpers/d1.js";

const NOW = Date.parse("2026-11-26T19:40:00+09:00"); // 목요일 저녁
const HOUR = 60 * 60 * 1000;

function setup(extra = {}) {
  const env = { DB: fakeD1(), ...extra };
  const user = addUser(env.DB);
  return { env, user, ctx: fakeCtx() };
}

function post(path, body) {
  return new Request(`https://tachyon.example/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

async function withNow(ms, fn) {
  const real = Date.now;
  Date.now = () => ms;
  try {
    return await fn();
  } finally {
    Date.now = real;
  }
}

test("로그인 안 함 401 · 없는 주소 404 · items 없으면 400 · 너무 많으면 400", async () => {
  const { env, user, ctx } = setup();
  assert.equal((await handle(post("chat/find", { items: [] }), env, ctx, null)).status, 401);
  assert.equal((await handle(new Request("https://tachyon.example/api/chat/find"), env, ctx, user)).status, 404);
  assert.equal((await handle(post("chat/other", {}), env, ctx, user)).status, 404);
  assert.equal((await handle(post("chat/find/1", {}), env, ctx, user)).status, 404);
  assert.equal((await handle(post("chat/find", {}), env, ctx, user)).status, 400);
  const many = Array.from({ length: MAX_ITEMS + 1 }, () => ({ text: "내일 3시 회의", at: NOW }));
  assert.equal((await handle(post("chat/find", { items: many }), env, ctx, user)).status, 400);
});

test("받은 날 기준으로 읽는다: 어제 받은 '내일 3시'는 오늘 3시, 이틀 전 받은 '내일'은 지나서 빠진다", async () => {
  const { env, user, ctx } = setup(); // AI 키 없음 → 규칙만(3_memo_popup.js)
  const res = await withNow(NOW, () =>
    handle(
      post("chat/find", {
        items: [
          { text: "내일 오후 3시에 301동에서 팀플 회의", at: NOW - 24 * HOUR }, // 어제 저녁 받음 → 오늘(11/26) 15:00
          { text: "내일 2시 스터디", at: NOW - 48 * HOUR }, // 그저께 받음 → 어제(11/25)라 지남
          { text: "ㅋㅋㅋ 알겠어", at: NOW }, // 일정이 아님
          { text: "다음 주 월요일 10시 면담", at: new Date(NOW).toISOString() }, // ISO 시각도 받는다 → 11/30
        ],
      }),
      env,
      ctx,
      user,
    ),
  );
  assert.equal(res.status, 200);
  const { found } = await res.json();
  const byI = Object.fromEntries(found.map((f) => [f.i, f.popup]));
  assert.deepEqual(Object.keys(byI).sort(), ["0", "3"]);
  assert.equal(byI[0].date, "2026-11-26");
  assert.equal(byI[0].time, "15:00");
  assert.equal(byI[3].date, "2026-11-30");
  assert.equal(byI[3].time, "10:00");
});

test("아무것도 저장하지 않는다: 메모 · 일정 · 할 일이 생기지 않고, 로그에는 글 없이 개수만", async () => {
  const { env, user, ctx } = setup();
  await withNow(NOW, () => handle(post("chat/find", { items: [{ text: "내일 오후 3시 회의 (예시 글 비밀)", at: NOW }] }), env, ctx, user));
  await ctx.settle();
  const count = (table) => env.DB.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  assert.equal(count("memos"), 0);
  assert.equal(count("events"), 0);
  assert.equal(count("tasks"), 0);
  const logs = env.DB.sqlite.prepare("SELECT action, detail FROM log").all();
  assert.deepEqual(logs.map((l) => l.action), ["chat_find"]);
  assert.deepEqual(JSON.parse(logs[0].detail), { n: 1, found: 1 });
  assert.ok(!JSON.stringify(logs).includes("비밀"));
});

test("AI가 있으면 메모와 같이 이름을 AI가 정한다", async () => {
  const { env, user, ctx } = setup({ ANTHROPIC_API_KEY: "test-key-예시" });
  const res = await withFetch(
    async () => aiReply({ kind: "event", title: "캡스톤 회의", place: "301동", part: null }),
    () => withNow(NOW, () => handle(post("chat/find", { items: [{ text: "내일 오후 3시 301동에서 보자", at: NOW }] }), env, ctx, user)),
  );
  const { found } = await res.json();
  assert.equal(found.length, 1);
  assert.equal(found[0].popup.title, "캡스톤 회의");
  assert.equal(found[0].popup.date, "2026-11-27");
  assert.equal(found[0].popup.time, "15:00");
});

test(`10분에 ${FIND_PER_10MIN}번까지: 넘으면 429이고 AI를 부르지 않는다`, async () => {
  const { env, user, ctx } = setup();
  const one = { items: [{ text: "내일 3시 회의", at: NOW }] };
  for (let k = 0; k < FIND_PER_10MIN; k++) assert.equal((await withNow(NOW, () => handle(post("chat/find", one), env, ctx, user))).status, 200);
  assert.equal((await withNow(NOW, () => handle(post("chat/find", one), env, ctx, user))).status, 429);
  // 빈 글만 보내면 한도를 쓰지 않는다
  assert.equal((await withNow(NOW, () => handle(post("chat/find", { items: [{ text: "  " }] }), env, ctx, user))).status, 200);
});

test("readItem: 빈 글 · 2주보다 오래된 것은 null, 미래 시각은 지금으로, 글은 600자까지", () => {
  assert.equal(readItem({ text: " " }, 0, NOW), null);
  assert.equal(readItem({ text: "내일 회의", at: NOW - 15 * 24 * HOUR }, 0, NOW), null);
  assert.equal(readItem({ text: "내일 회의", at: NOW + 2 * HOUR }, 1, NOW).at, NOW); // 폰 시계가 크게 틀리면 지금
  assert.equal(readItem({ text: "내일 회의", at: NOW + 60 * 1000 }, 1, NOW).at, NOW); // 조금 빠른 것도 지금으로 맞춘다
  assert.equal(readItem({ text: "내일 회의", at: "이상한 값" }, 2, NOW).at, NOW);
  assert.equal(readItem({ text: "가".repeat(900), at: NOW }, 3, NOW).text.length, 600);
});

test("isPast: 날짜를 모르면 남기고, 여러 날 일정은 끝 날짜로 본다", () => {
  assert.equal(isPast({ date: "?" }, "2026-11-26"), false);
  assert.equal(isPast({ kind: "task", date: "2026-11-25" }, "2026-11-26"), true);
  assert.equal(isPast({ date: "2026-11-25", end_date: "2026-11-27" }, "2026-11-26"), false);
  assert.equal(isPast({ date: "2026-11-26" }, "2026-11-26"), false);
});

test("메모 넣기 suggest: false는 팝업을 만들지 않는다(AI를 부르지 않음)", async () => {
  const { env, user, ctx } = setup({ ANTHROPIC_API_KEY: "test-key-예시" });
  let calls = 0;
  const res = await withFetch(
    async () => {
      calls++;
      return aiReply({ kind: "event", title: "회의" });
    },
    () => withNow(NOW, () => memoHandle(post("memo", { text: "[카카오톡] 내일 3시 회의", suggest: false }), env, ctx, user)),
  );
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.popup, null);
  assert.equal(body.memo.text, "[카카오톡] 내일 3시 회의");
  assert.equal(calls, 0);
});
