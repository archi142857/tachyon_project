// worker/5_timetable_photo.js 테스트. 실제 API는 부르지 않는다(전역 fetch를 잠깐 가짜로), DB는 schema.sql로 만든 가짜 D1,
// R2는 메모리 Map. 사진은 진짜 시간표가 아니라 아무 바이트다. 수업 이름은 지어낸 예시.
// 실행: node --test "worker/test/*.test.js"

import test from "node:test";
import assert from "node:assert/strict";
import { handle, expandWeekly, semesterEnd } from "../5_timetable_photo.js";
import { repeatUntil } from "../3_memo_popup.js";
import { fakeD1, addUser, fakeCtx, withFetch, aiReply } from "./helpers/d1.js"; // withFetch = 전역 fetch를 그 동안만 가짜로

const CLASSES = [
  { title: "[예시] 유기화학", day: "화", start: "9:30", end: "10:45", place: "301-118", sure: true },
  { title: "[예시] 생명과학실험", day: "목", start: "14:00", end: "17:00", place: "?", sure: false },
];

function fakeR2() {
  const files = new Map();
  return { files, put: async (k, v, o) => void files.set(k, { v, o }), delete: async (k) => void files.delete(k) };
}

const post = (env, user, path, { body, type = "application/json", headers = {} } = {}, ctx = fakeCtx()) =>
  handle(new Request(`https://x.test${path}`, { method: "POST", body, headers: { "content-type": type, ...headers } }), env, ctx, user).then(
    async (r) => ({ status: r.status, body: await r.json(), headers: r.headers, ctx }),
  );

test("주마다 펼치기: 요일이 맞는 날마다 한 줄, 장소 '?'는 비움", () => {
  const rows = expandWeekly(
    [
      { title: "유기화학", day: "화", start: "09:30", end: "10:45", place: "301-118" },
      { title: "실험", day: "목", start: "14:00", end: "17:00", place: "?" },
    ],
    "2026-11-09",
    "2026-11-22",
  );
  assert.deepEqual(
    rows.map((r) => [r.title, r.start, r.end, r.place]),
    [
      ["유기화학", "2026-11-10T09:30:00+09:00", "2026-11-10T10:45:00+09:00", "301-118"],
      ["실험", "2026-11-12T14:00:00+09:00", "2026-11-12T17:00:00+09:00", null],
      ["유기화학", "2026-11-17T09:30:00+09:00", "2026-11-17T10:45:00+09:00", "301-118"],
      ["실험", "2026-11-19T14:00:00+09:00", "2026-11-19T17:00:00+09:00", null],
    ],
  );
  assert.equal(rows[0].ext_id, "tt:유기화학|화|09:30|2026-11-10");
});

test("학기 끝 기본값: 종강일(서울대 2026학년도 2학기 12/14, 1학기 6/15)", () => {
  assert.equal(semesterEnd("2026-11-09"), "2026-12-14");
  assert.equal(semesterEnd("2027-03-02"), "2027-06-15");
  assert.equal(semesterEnd("2027-01-04"), "2027-02-15"); // 계절학기는 6주 뒤
  // 사진 읽기 · 저장의 기본 until(repeatUntil): 종강 뒤(12/15~ · 6/16~)면 지난 종강일 대신 6주 뒤
  assert.equal(repeatUntil("2026-11-09"), "2026-12-14");
  assert.equal(repeatUntil("2026-12-20"), "2027-01-31");
  assert.equal(repeatUntil("2027-06-20"), "2027-08-01");
});

test("저장: until 없이 종강 뒤(12/20)부터 저장해도 400이 아니라 6주 뒤까지 넣는다", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const r = await post({ DB }, user, "/api/timetable/save", { body: JSON.stringify({ classes: CLASSES, from: "2099-12-20" }) });
  assert.deepEqual([r.status, r.body], [200, { saved: 12 }]); // 12-20(일)부터 2100-01-31까지 화 · 목 6번씩
});

test("사진 읽기: 사진은 R2에 넣지 않고 Sonnet에게만 보내 수업 칸을 받는다(이상한 칸은 버림)", async () => {
  const DB = fakeD1();
  const PHOTOS = fakeR2();
  const user = addUser(DB);
  const env = { DB, PHOTOS, ANTHROPIC_API_KEY: "k" };
  let sent;
  const fake = async (_u, init) => {
    sent = JSON.parse(init.body);
    return aiReply({
      classes: [
        ...CLASSES,
        { title: "이상한 칸", day: "월", start: "15:00", end: "14:00", place: "?", sure: true },
        { title: "[예시] 요일을 길게", day: "금요일", start: "9:00", end: "10:15", place: "?", sure: true }, // 강제 못 하는 Sonnet이 enum을 어겨도 받음
        { title: "[예시] 영어 요일", day: "(Wed)", start: "13:00", end: "14:15", place: "?", sure: true },
        { title: "두 요일 한 칸", day: "월수", start: "11:00", end: "12:15", place: "?", sure: true }, // 이건 버림
      ],
      note: "",
    });
  };
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const r = await withFetch(fake, () => post(env, user, "/api/timetable", { body: png, type: "image/png" }));
  await r.ctx.settle();

  assert.equal(r.status, 200);
  assert.equal(r.body.photo, null);
  assert.equal(PHOTOS.files.size, 0, "이름 · 학번이 보일 수 있는 사진은 저장하지 않는다");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(sent.model, "claude-sonnet-5-5");
  assert.deepEqual(sent.messages[0].content[0], { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from(png).toString("base64") } });
  assert.deepEqual(r.body.classes, [
    { title: "[예시] 유기화학", day: "화", start: "09:30", end: "10:45", place: "301-118", sure: true },
    { title: "[예시] 생명과학실험", day: "목", start: "14:00", end: "17:00", place: "?", sure: false },
    { title: "[예시] 요일을 길게", day: "금", start: "09:00", end: "10:15", place: "?", sure: true },
    { title: "[예시] 영어 요일", day: "수", start: "13:00", end: "14:15", place: "?", sure: true },
  ]);
  assert.equal(r.body.dropped, 2, "버린 칸 수를 알려 확인 팝업이 빠진 수업을 말할 수 있게");
  assert.match(r.body.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(r.body.until, repeatUntil(r.body.from));
  assert.deepEqual(DB.sqlite.prepare("SELECT action FROM log ORDER BY id").all().map((x) => x.action), ["timetable_read", "llm"]); // 10분 한도 셈 + AI 기록
});

test("사진 읽기: AI 답의 classes가 배열이 아니어도 빈 목록(500 아님), 10분에 5번까지(6번째는 AI를 부르지 않고 429)", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const env = { DB, ANTHROPIC_API_KEY: "k" };
  let calls = 0;
  const fake = async () => (calls++, aiReply({ classes: "없음", note: "글씨가 흐려 읽지 못했어요. 밝은 곳에서 다시 찍어 주세요" }));
  const read = () => withFetch(fake, () => post(env, user, "/api/timetable", { body: new Uint8Array([1]), type: "image/jpeg" }));
  const first = await read();
  assert.deepEqual([first.status, first.body.classes, first.body.dropped], [200, [], 0]);
  for (let i = 0; i < 4; i++) assert.equal((await read()).status, 200);
  const sixth = await read();
  assert.deepEqual([sixth.status, calls], [429, 5]);
  assert.equal(sixth.body.error, "10분에 5번까지만 사진을 읽을 수 있어요. 잠시 후 다시 시도해 주세요");
});

test("사진 읽기를 막는 경우: 사진 아님 415, 3.7MB 넘음 413, 키 없음 503, AI 실패 502", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const env = { DB, ANTHROPIC_API_KEY: "k" };
  // 막는 경우는 AI를 부르지 않는다(잘못 지나가도 실제 API로 나가지 않게 가짜 fetch 안에서)
  await withFetch(
    async () => new Response("AI를 부르면 안 된다", { status: 500 }),
    async () => {
      assert.equal((await post(env, user, "/api/timetable", { body: "hello", type: "text/plain" })).status, 415);
      assert.equal((await post(env, user, "/api/timetable", { body: "hello", type: "constructor" })).status, 415); // 물려받은 이름도 막는다
      // AI 그림 한도 5MB는 base64 기준이라 원래 바이트 3.75MB를 넘으면 413(길이 머리 없이 보내도 읽다가 멈춘다)
      const big = await post(env, user, "/api/timetable", { body: new Uint8Array(4 * 1024 * 1024), type: "image/jpeg" });
      assert.deepEqual([big.status, big.body.error], [413, "사진은 3.7MB까지 올릴 수 있어요. 더 작게 줄여 다시 올려 주세요"]);
    },
  );
  let sentData;
  const edge = await withFetch(
    async (_u, init) => ((sentData = JSON.parse(init.body).messages[0].content[0].source.data), aiReply({ classes: CLASSES, note: "" })),
    () => post(env, user, "/api/timetable", { body: new Uint8Array((5 * 1024 * 1024 * 3) / 4), type: "image/jpeg" }),
  );
  assert.equal(edge.status, 200);
  assert.ok(sentData.length <= 5 * 1024 * 1024, "한도 끝 사진도 base64로 5MB 안");
  assert.equal((await post({ DB }, user, "/api/timetable", { body: new Uint8Array([1]), type: "image/jpeg" })).status, 503);
  const PHOTOS = fakeR2();
  const failed = await withFetch(
    async () => new Response("bad", { status: 400 }), // 다시 시도하지 않는 실패(529면 진짜 1초를 기다린다. 다시 시도는 llm.test.js가 본다)
    () => post({ ...env, PHOTOS }, user, "/api/timetable", { body: new Uint8Array([1]), type: "image/jpeg" }),
  );
  assert.deepEqual([failed.status, failed.body.photo, PHOTOS.files.size], [502, null, 0]); // 실패해도 사진이 남지 않는다
});

// 저장은 오늘 앞 날부터는 바꾸지 않아서(지난 수업은 그대로) 저장 시험의 날짜는 먼 앞날(2099-11-09 = 월요일)로 둔다
test("저장: 학기 끝까지 펼쳐 넣고 옛 사진 열쇠는 지운다. 다시 저장하면 그날부터의 시간표를 바꾼다. 그날부터의 eTL 수업은 지운다", async () => {
  const DB = fakeD1();
  const PHOTOS = fakeR2();
  const user = addUser(DB);
  const env = { DB, PHOTOS };
  const photo = `timetable/${user.id}/1-abcdef01.png`;
  PHOTOS.files.set(photo, {});
  DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '지난 수업', '2099-11-03T09:30:00+09:00', 'timetable', 'old')").run(user.id);
  // eTL API로 들어온 수업: 저장 날짜부터의 것은 지우고(두 번 보이지 않게), 지난 것과 eTL 일정은 그대로
  const etl = (title, start, ext) => DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, ?, ?, 'etl', ?)").run(user.id, title, start, ext);
  etl("[예시] eTL 지난 수업", "2099-11-05T09:30:00+09:00", "api-class-1-20991105-0930");
  etl("[예시] eTL 앞 수업", "2099-11-10T09:30:00+09:00", "api-class-1-20991110-0930");
  etl("[예시] eTL 공지 일정", "2099-11-11T10:00:00+09:00", "api-calendar-7");

  const r = await post(env, user, "/api/timetable/save", { body: JSON.stringify({ photo, classes: CLASSES, from: "2099-11-09", until: "2099-11-22" }) });
  await r.ctx.settle();
  assert.deepEqual(r.body, { saved: 4 });
  assert.equal(PHOTOS.files.size, 0);
  const titles = () => DB.sqlite.prepare("SELECT title, start FROM events ORDER BY start").all().map((e) => `${e.start.slice(0, 10)} ${e.title}`);
  assert.deepEqual(titles(), [
    "2099-11-03 지난 수업",
    "2099-11-05 [예시] eTL 지난 수업",
    "2099-11-10 [예시] 유기화학",
    "2099-11-11 [예시] eTL 공지 일정",
    "2099-11-12 [예시] 생명과학실험",
    "2099-11-17 [예시] 유기화학",
    "2099-11-19 [예시] 생명과학실험",
  ]);

  // 안 바뀐 화요일 수업에 켠 리마인드와 '일정 변경'으로 가린 표시(moved_to)는 다시 저장해도 그대로(지웠다 새로 넣지 않는다)
  const tue = () => DB.sqlite.prepare("SELECT id, remind, moved_to FROM events WHERE title = '[예시] 유기화학' ORDER BY start").all().map((e) => ({ ...e }));
  const [first, second] = tue();
  DB.sqlite.prepare("UPDATE events SET remind = 10 WHERE id = ?").run(first.id);
  DB.sqlite.prepare("UPDATE events SET moved_to = 999 WHERE id = ?").run(second.id);

  // 목요일 실험을 금요일로 고쳐 다시 저장 → 11-09부터는 새 시간표만 남는다
  const changed = [CLASSES[0], { ...CLASSES[1], day: "금" }];
  const again = await post(env, user, "/api/timetable/save", { body: JSON.stringify({ classes: changed, from: "2099-11-09", until: "2099-11-22" }) });
  await again.ctx.settle(); // 기록은 응답 뒤 일(ctx.waitUntil)이라 기다린 뒤 센다
  assert.deepEqual(titles(), [
    "2099-11-03 지난 수업",
    "2099-11-05 [예시] eTL 지난 수업",
    "2099-11-10 [예시] 유기화학",
    "2099-11-11 [예시] eTL 공지 일정",
    "2099-11-13 [예시] 생명과학실험",
    "2099-11-17 [예시] 유기화학",
    "2099-11-20 [예시] 생명과학실험",
  ]);
  assert.deepEqual(tue(), [
    { id: first.id, remind: 10, moved_to: null },
    { id: second.id, remind: null, moved_to: 999 }, // 가린 옛 수업이 다시 보이지 않는다
  ]);
  assert.deepEqual(DB.sqlite.prepare("SELECT action FROM log ORDER BY id").all().map((x) => x.action), ["timetable_save", "timetable_save"]);
});

test("저장 막기와 취소: 빈 목록·거꾸로 된 기간·너무 긴 기간·지난 날·없는 날짜·수업 없는 기간·너무 많은 수업·null 본문, 남의 사진은 안 지움", async () => {
  const DB = fakeD1();
  const PHOTOS = fakeR2();
  const me = addUser(DB);
  const other = addUser(DB, { email: "other@example.com", googleSub: "sub-other" });
  const env = { DB, PHOTOS };
  const bad = (b) => post(env, me, "/api/timetable/save", { body: JSON.stringify(b) }).then((r) => r.status);
  assert.equal(await bad({ classes: [] }), 400);
  assert.equal(await bad({ classes: CLASSES, from: "2099-11-20", until: "2099-11-09" }), 400);
  assert.equal(await bad({ classes: CLASSES, from: "2099-01-01", until: "2099-12-31" }), 400);
  assert.equal(await bad({ classes: CLASSES, from: "2020-01-01", until: "2020-01-31" }), 400); // 지난 날부터는 안 바꾼다(오늘부터로 보면 끝이 앞섬)
  assert.equal(await bad({ classes: Array.from({ length: 61 }, (_, i) => ({ ...CLASSES[0], title: `[예시] 수업 ${i + 1}` })) }), 400); // 60개까지
  // 없는 날짜(12월 32일)는 날짜로 보지 않아 학기 끝 기본값(12-14)까지만 펼친다 — 모양만 보면 140일 한도를 건너뛴다
  const odd = await post(env, me, "/api/timetable/save", { body: JSON.stringify({ classes: CLASSES, from: "2099-11-09", until: "2099-12-32" }) });
  assert.deepEqual(odd.body, { saved: 10 }); // 11-09(월)부터 12-14까지 화 · 목 5번씩
  // 그 기간에 수업 요일이 없으면(월요일 하루, 수업은 화 · 목) 400이고 있던 시간표는 그대로
  assert.equal(await bad({ classes: CLASSES, from: "2099-11-09", until: "2099-11-09" }), 400);
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events WHERE source = 'timetable'").get().n, 10);
  // 본문이 JSON 'null'이어도 500이 아니다(저장은 400, 취소는 됨)
  const nullBody = (path) => post(env, me, path, { body: "null" }).then((r) => r.status);
  assert.deepEqual([await nullBody("/api/timetable/save"), await nullBody("/api/timetable/cancel")], [400, 200]);

  const mine = `timetable/${me.id}/1-aaaaaaaa.png`;
  const theirs = `timetable/${other.id}/1-bbbbbbbb.png`;
  PHOTOS.files.set(mine, {});
  PHOTOS.files.set(theirs, {});
  await post(env, me, "/api/timetable/cancel", { body: JSON.stringify({ photo: theirs }) });
  const c = await post(env, me, "/api/timetable/cancel", { body: JSON.stringify({ photo: mine }) });
  await c.ctx.settle();
  assert.deepEqual([...PHOTOS.files.keys()], [theirs]);
  assert.equal((await handle(new Request("https://x.test/api/timetable"), env, fakeCtx(), me)).status, 404);
  assert.equal((await handle(new Request("https://x.test/api/timetable", { method: "POST" }), env, fakeCtx(), null)).status, 401);
});
