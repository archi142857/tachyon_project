// worker/3_memo_popup.js 테스트. 실제 API는 부르지 않는다(가짜 fetch), DB는 schema.sql로 만든 가짜 D1.
// 실행: node --test "worker/test/*.test.js"

import test from "node:test";
import assert from "node:assert/strict";
import { handle, findWhen, mergePopup, suggestEvent, isoKst, nowLabel, looksLikeTodo, withHour, isLongMemo, taskPlan, numberTitle } from "../3_memo_popup.js";
import { CASES, NOW } from "./fixtures/memo_cases.js";
import { fakeD1, addUser, fakeCtx, aiReply } from "./helpers/d1.js";
import { fakeR2 } from "./helpers/r2.js";

// ── 날짜·시각 읽기 ──

test("위험 확인 문장 10개: 정규식이 날짜·시각을 기대값대로 읽는다", () => {
  for (const c of CASES) {
    const w = findWhen(c.text, NOW);
    assert.ok(w, c.text);
    if (c.want.date && c.want.date !== "?") {
      // 일정의 시작 · 할 일의 마감
      assert.equal(w.date, c.want.date, c.text);
      assert.equal(w.time ?? "?", c.want.time, c.text);
    }
  }
  assert.equal(findWhen("오늘 점심 맛있었다", NOW).time, null);
});

test("여러 모양의 날짜·시각 (지금 = 11/9 월 17:00)", () => {
  const cases = [
    // [메모, 날짜, 시각, 끝 시각]
    ["담주 수욜 저녁 6시 반 회식", "2026-11-18", "18:30", null],
    ["2026-11-20 14:00 발표", "2026-11-20", "14:00", null],
    ["11월 20일(금) 2시~4시 세미나", "2026-11-20", "14:00", "16:00"],
    ["11.13(금) 7시 동아리", "2026-11-13", "19:00", null],
    ["3-5시 실험", "2026-11-10", "15:00", "17:00"],
    ["7시~9시 알바", "2026-11-09", "19:00", "21:00"],
    ["오후 2시부터 4시까지 봉사", "2026-11-10", "14:00", "16:00"],
    ["세 시 반 커피", "2026-11-10", "15:30", null],
    ["정오에 점심 약속", "2026-11-10", "12:00", null],
    ["밤 12시 마감", "2026-11-10", "00:00", null],
    ["오늘 밤 11시 통화", "2026-11-09", "23:00", null],
    ["새벽 2시 야간 실험", "2026-11-10", "02:00", null],
    ["이따 9시 반에 도서관", "2026-11-09", "21:30", null], // 오늘 9시는 지났으니 저녁
    ["06:30 기상", "2026-11-10", "06:30", null],
    ["3일 뒤 발표", "2026-11-12", null, null],
    ["13일 시험", "2026-11-13", null, null],
    ["1/5 신년회", "2027-01-05", null, null], // 한 달 넘게 지난 날은 내년
    ["이번주 일요일 3시 교회", "2026-11-15", "15:00", null],
    ["다다음주 월요일 10시 면접", "2026-11-23", "10:00", null],
    ["토 2시 영화", "2026-11-14", "14:00", null], // '요일' 없이 요일 한 글자 + 시각
    ["수 18:30 배드민턴", "2026-11-11", "18:30", null],
    ["담주 화 3시 팀플", "2026-11-17", "15:00", null],
    ["다음주 금 오전 10시 면접", "2026-11-20", "10:00", null],
    ["내일모레 4시 회의", "2026-11-11", "16:00", null],
    ["15일 7시 동기 모임", "2026-11-15", "19:00", null],
    // 11-15 사람 "7-9 합주라고 했는데 7-8": 시 없이 쓴 범위도 시각(오전·오후는 짐작 → AI가 그 일을 보고 바꿀 수 있다)
    ["11월 24일 [예시] 합주 7-9", "2026-11-24", "19:00", "21:00"],
    ["토요일 7~9 [예시] 스터디", "2026-11-14", "19:00", "21:00"],
    ["내일 저녁 6-8 [예시] 밥약", "2026-11-10", "18:00", "20:00"],
    ["내일 11-1 [예시] 봉사", "2026-11-10", "11:00", "13:00"],
    ["내일 14-16 [예시] 실험", "2026-11-10", "14:00", "16:00"],
    // 날짜 뒤 '시험'·'점심'은 날짜를 막지 않고, '11/13 시청'의 13은 시각이 아니다. '할 일 3시까지'의 일은 일요일이 아니다
    ["11/13 시험 3시", "2026-11-13", "15:00", null],
    ["12/3 점심 약속", "2026-12-03", null, null],
    ["11/13 시청 견학", "2026-11-13", null, null],
    ["할 일 3시까지 장보기", "2026-11-10", "15:00", null],
    // 시 없는 범위 뒤 낱말의 첫 글자만 보지 않는다('회식'의 회, '세미나'의 세). 끝에 때를 안 쓴 '오전 10시~12시'는 낮 12시
    ["내일 7-9 회식", "2026-11-10", "19:00", "21:00"],
    ["내일 2-4 세미나", "2026-11-10", "14:00", "16:00"],
    ["오전 10시~12시 수업", "2026-11-10", "10:00", "12:00"],
    ["토요일 밤 11시~1시 술자리", "2026-11-14", "23:00", "01:00"], // 끝이 시작보다 이르면 다음 날(팝업 end_date)
  ];
  for (const [text, date, time, end] of cases) {
    const w = findWhen(text, NOW);
    assert.ok(w, text);
    assert.deepEqual([w.date, w.time, w.end], [date, time, end], text);
  }
});

test("지금부터 얼마 뒤: '3일 뒤에'·'2주 후'·'2시간 뒤'·'30분 있다가' (지금 = 11/9 월 17:00, 시각은 5분 단위로 올림)", () => {
  const cases = [
    // [메모, 날짜, 시각]
    ["3일 뒤에 발표", "2026-11-12", null], // 전엔 '에'가 붙으면 못 읽었다
    ["3일 후에 발표", "2026-11-12", null],
    ["2주 뒤 발표", "2026-11-23", null],
    ["일주일 뒤 시험", "2026-11-16", null],
    ["2시간 뒤에 빨래 걷기", "2026-11-09", "19:00"],
    ["30분 뒤 회의", "2026-11-09", "17:30"],
    ["1시간 반 후 출발", "2026-11-09", "18:30"],
    ["한 시간 뒤에 전화", "2026-11-09", "18:00"],
    ["40분 있다가 출발", "2026-11-09", "17:40"],
    ["오늘 30분 뒤 회의", "2026-11-09", "17:30"],
    ["8시간 후 알람", "2026-11-10", "01:00"], // 자정을 넘으면 다음 날
  ];
  for (const [text, date, time] of cases) {
    const w = findWhen(text, NOW);
    assert.ok(w, text);
    assert.deepEqual([w.date, w.time, w.guessed], [date, time, false], text);
  }
  const odd = findWhen("10분 뒤 출발", new Date("2026-11-09T17:02:30+09:00"));
  assert.equal(odd.time, "17:15"); // 17:12:30 → 17:15
  // 이름에서는 그 말을 뺀다
  assert.equal(mergePopup("30분 뒤 회의", findWhen("30분 뒤 회의", NOW), null, NOW).title, "회의");
  // 시각을 쓴 메모의 '2시간 뒤'는 따로 세지 않는다(시각이 먼저), 날짜가 오늘이 아니어도 그렇다
  assert.deepEqual(pick(findWhen("내일 3시 회의 2시간 뒤 저녁", NOW)), ["2026-11-10", "15:00"]);
  assert.deepEqual(pick(findWhen("내일 2시간 뒤", NOW)), ["2026-11-10", null]);
  for (const text of ["3일 뒤풀이", "30분 전에 출력", "운동 2시간", "2시간 동안 회의"]) assert.equal(findWhen(text, NOW), null, text);
});
const pick = (w) => [w.date, w.time];

test("주말·다음 달 N일 (지금 = 11/9 월 17:00), 12월에 쓴 '5일'은 내년 1월", () => {
  const cases = [
    ["이번 주말 MT", "2026-11-14"], // 토요일
    ["다음 주말 본가", "2026-11-21"],
    ["주말에 빨래", "2026-11-14"],
    ["주말까지 과제", "2026-11-15"], // '까지'는 일요일
    ["다음 달 20일 발표", "2026-12-20"], // 전엔 이번 달 20일로 읽었다
    ["담달 3일 생일파티", "2026-12-03"],
  ];
  for (const [text, date] of cases) assert.equal(findWhen(text, NOW)?.date, date, text);
  const sunday = new Date("2026-11-15T10:00:00+09:00");
  assert.equal(findWhen("주말에 빨래", sunday).date, "2026-11-15"); // 일요일에 쓴 '주말'은 오늘
  assert.equal(findWhen("지난 주말 MT 사진", NOW).past, true);
  assert.equal(findWhen("이번 달 5일 회비", NOW).past, true);
  const december = new Date("2026-12-20T10:00:00+09:00");
  assert.equal(findWhen("5일 시험", december).date, "2027-01-05"); // 전엔 13월이라 못 읽었다
  assert.equal(findWhen("다음 달 3일 개강 준비", december).date, "2027-01-03");
  assert.equal(findWhen("13/5 회의", NOW), null);
});

test("AI 없이: 날짜 + 시간대 말이면 일정(빈 시간 채움), 할 일 끝말이면 할 일. 역 출구, 할 일 이름의 '마감'", async () => {
  const at = new Date("2026-11-11T14:50:00+09:00"); // 예시 시각
  const lunch = await suggestEvent({}, "내일 점심 밥약", at);
  assert.deepEqual([lunch.title, lunch.date, lunch.time, lunch.end_time, lunch.by], ["밥약", "2026-11-12", "12:00", "13:00", "rule"]);
  assert.equal((await suggestEvent({}, "금요일 오전 실험", at)).time, "09:00");
  const errand = await suggestEvent({}, "내일 저녁에 장보기", at);
  assert.deepEqual([errand.kind, errand.title, errand.date], ["task", "장보기", "2026-11-12"]);
  assert.equal((await suggestEvent({}, "오늘 밤 과제 하기", at)).title, "과제 하기");
  // 시간대 말 뒤에 '엔'·'때'·'부터'·쉼표가 와도 시간대(lib/known.js와 같게). '저녁밥'은 아님
  const gym = await suggestEvent({}, "내일 저녁엔 운동", at);
  assert.deepEqual([gym.title, gym.time, gym.free], ["운동", "18:00", "저녁"]);
  assert.equal((await suggestEvent({}, "내일 아침, 친구 만남", at)).time, "08:00");
  assert.equal((await suggestEvent({}, "내일 저녁부터 스터디", at)).time, "18:00");
  const bank = await suggestEvent({}, "내일 점심때 은행 가기", at);
  assert.deepEqual([bank.kind, bank.title], ["task", "은행 가기"]);
  assert.equal(await suggestEvent({}, "내일 저녁밥", at), null);
  assert.equal(await suggestEvent({}, "내일 1교시 휴강", at), null); // 시간대 말이 없으면 그대로 팝업 없음
  const exit = await suggestEvent({}, "토요일 오후 2시 홍대입구역 4번 출구에서 만나기", at);
  assert.equal(exit.place, "홍대입구역 4번 출구");
  const due = await suggestEvent({}, "금요일 23:59 마감 과제 제출", at);
  assert.deepEqual([due.kind, due.title, due.time], ["task", "과제 제출", "23:59"]);
  assert.equal((await suggestEvent({}, "금요일 마감", at)).title, "마감"); // 남는 게 없으면 그대로
});

test("날짜·시각이 아닌 말은 읽지 않는다", () => {
  for (const text of ["3시간 공부", "3.5시간 걸림", "한시적으로 운영", "한 시점에서 보면", "메일 보낼 것", "저녁에 장보기", "과제 아이디어 정리", "다음 주 수업 자료 읽기", "토익 2시간 공부", "3-1반 모임 공지", "2-3명 모일 듯", "1-2주 걸림", "11-24 메모", "ch3-4 풀기", "10-15분 걸림", "7-9시간 잠", "연습문제 2.13 풀기", "4.2절 읽기", "ch3.4 복습", "평점 4.3 넘기기", "2.5km 달리기", "1-3절 읽기", "3-4조 발표 준비", "남은 일 3시간 걸림"]) {
    assert.equal(findWhen(text, NOW), null, text);
  }
});

test("'어제'보다 앞으로 올 날을 먼저 고르고, 지난 날만 있으면 past", () => {
  assert.equal(findWhen("어제 못 간 스터디 내일 3시로", NOW).date, "2026-11-10");
  assert.equal(findWhen("어제 3시 회의", NOW).past, true);
  assert.equal(findWhen("지난주 금요일 7시 회식", NOW).past, true);
  // 앞 순위 규칙의 지난 날(어제 · 지난 연월일)이 뒤 순위 규칙의 앞날(요일 · 내일)을 가리지 않는다
  assert.equal(findWhen("어제 받은 과제 금요일까지 제출", NOW).date, "2026-11-13");
  assert.deepEqual(pick(findWhen("어제 말한 거 금요일 2시 회의", NOW)), ["2026-11-13", "14:00"]);
  assert.equal(findWhen("2026-11-01 회의 내용 내일까지 정리", NOW).date, "2026-11-10");
  assert.equal(findWhen("어제(11/8) 3시 회의", NOW).past, true); // 지난 M/D도 past
});

// ── 팝업 후보 합치기 ──

test("AI 없이(규칙만): 이름·장소를 쓴 말 그대로 뽑고, 시각 없는 일정 메모·지난 일은 팝업 없음, 마감은 할 일 팝업", () => {
  for (const c of CASES) {
    const p = mergePopup(c.text, findWhen(c.text, NOW), null);
    if (c.want.kind === "task") {
      assert.deepEqual(p, { kind: "task", title: c.want.title, date: c.want.date, time: c.want.time, by: "rule" }, c.text);
      continue;
    }
    if (c.want.kind !== "schedule" || c.want.time === "?") {
      assert.equal(p, null, c.text);
      continue;
    }
    assert.equal(p.by, "rule");
    assert.deepEqual([p.title, p.place, p.date, p.time, p.end_time], [c.want.title, c.want.place, c.want.date, c.want.time, "?"], c.text);
  }
  assert.equal(mergePopup("오늘 4시", findWhen("오늘 4시", NOW), null).title, "?"); // 이름이 없으면 '?'
  const station = mergePopup("금 7시 회식 강남역", findWhen("금 7시 회식 강남역", NOW), null);
  assert.deepEqual([station.title, station.place], ["회식", "강남역"]);
  // 날짜 뒤 요일 꾸밈 "(금)"은 빼지만, '수업'·'토론'의 첫 글자는 요일로 먹지 않는다
  for (const [text, title] of [["11/13 수업 발표 3시", "수업 발표"], ["13일 토론 2시", "토론"], ["11/13(금) 7시 동아리", "동아리"], ["11월 20일 금요일 2시 세미나", "세미나"]]) {
    assert.equal(mergePopup(text, findWhen(text, NOW), null).title, title, text);
  }
});

test("AI 답과 합치기: 일정 아님 → null, 오전·오후 짐작은 AI, 날짜·끝 시각은 코드", () => {
  const w = (t) => findWhen(t, NOW);
  const ai = (title, time, place = "?") => ({ kind: "schedule", title, time, place }); // SCHEMA 필수 4칸만(옛 is_schedule 답은 아래 '예전 답 모양')
  assert.equal(mergePopup("내일 3시 스터디", w("내일 3시 스터디"), { kind: "note", title: "?", time: "?", place: "?" }, NOW), null);

  // 날짜를 안 쓴 "9시 영화": 규칙은 내일 09:00, AI가 21:00이라 하면 따르고 날짜는 코드가 다시 센다(지금 17:00 → 오늘)
  const movie = mergePopup("9시 영화", w("9시 영화"), ai("영화", "21:00"), NOW);
  assert.deepEqual([movie.date, movie.time, movie.by], ["2026-11-09", "21:00", "ai"]);
  // 끝 시각도 같이 12시간 옮긴다
  const range = mergePopup("9시~11시 영화", w("9시~11시 영화"), ai("영화", "21:00"), NOW);
  assert.deepEqual([range.date, range.time, range.end_time], ["2026-11-09", "21:00", "23:00"]);
  // 오후로 짐작한 "3시"를 AI가 03:00이라 하면 따르되, 날짜를 안 썼으니 다음에 오는 03:00(내일)
  const early = mergePopup("3시 택배", w("3시 택배"), ai("택배", "03:00"), NOW);
  assert.deepEqual([early.date, early.time], ["2026-11-10", "03:00"]);

  // 쓴 날짜·쓴 오후는 AI가 달리 말해도 정규식대로
  const fixed = mergePopup("다음주 화요일 오후 2시 면담", w("다음주 화요일 오후 2시 면담"), ai("면담", "02:00"), NOW);
  assert.deepEqual([fixed.date, fixed.time], ["2026-11-17", "14:00"]);

  // AI가 '?'로 둔 칸은 규칙으로 채우고, 규칙도 모르면 '?'
  const q = mergePopup("내일 3시 301동 스터디", w("내일 3시 301동 스터디"), ai("?", "?"), NOW);
  assert.deepEqual([q.title, q.place, q.time, q.end_time], ["스터디", "301동", "15:00", "?"]);

  // 시각 없는 날짜 메모는 AI가 일정이라 하면 시각 '?'로 팝업
  const exam = mergePopup("12월 3일 기말 발표", w("12월 3일 기말 발표"), ai("기말 발표", "?"), NOW);
  assert.deepEqual([exam.date, exam.time, exam.title], ["2026-12-03", "?", "기말 발표"]);

  // 11-15: '9-11 합주'는 규칙이 오전으로 짐작해도 AI가 저녁이라 하면 끝까지 같이 옮긴다
  const band = mergePopup("토요일 [예시] 합주 9-11", w("토요일 [예시] 합주 9-11"), ai("[예시] 합주", "21:00"), NOW);
  assert.deepEqual([band.time, band.end_time], ["21:00", "23:00"]);
});

// ── AI 부르기 ──

test("지난 일('~었다' · 지난 날짜)·짧은 메모는 AI를 부르지 않는다", async () => {
  let calls = 0;
  const fetch = async () => (calls++, aiReply({ kind: "schedule", title: "회의", time: "15:00", place: "?" }));
  assert.equal(await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "점심 맛있었다", NOW, { fetch }), null);
  assert.equal(await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "ㅋ", NOW, { fetch }), null);
  assert.equal(await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "어제 3시 회의", NOW, { fetch }), null); // 지난 날짜 팝업이 뜨지 않는다(밤 정리가 읽는다)
  assert.equal(calls, 0);
  // 둘째 키만 있어도 AI를 쓴다(llm.js는 두 키 중 있는 것으로 부른다)
  assert.equal((await suggestEvent({ ANTHROPIC_API_KEY_2: "k" }, "내일 3시 회의", NOW, { fetch })).by, "ai");
  assert.equal(calls, 1);
});

test("할 일 메모(11-10 사람 요청): 날짜가 없어도 AI가 할 일이라 하면 '할 일로 넣을까요?', 그냥 메모면 팝업 없음", async () => {
  const ask = (input) => async () => aiReply(input);
  const todo = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "과제 아이디어 정리", NOW, {
    fetch: ask({ kind: "task", title: "과제 아이디어 정리", time: "?", place: "?" }),
  });
  assert.deepEqual(todo, { kind: "task", title: "과제 아이디어 정리", date: "?", time: "?", by: "ai" });
  // 마감 날짜는 정규식(AI에게 묻지 않는다), 이름은 AI
  const due = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "금요일까지 실험 보고서 내기", NOW, {
    fetch: ask({ kind: "task", title: "실험 보고서 내기", time: "?", place: "?" }),
  });
  assert.deepEqual(due, { kind: "task", title: "실험 보고서 내기", date: "2026-11-13", time: "?", by: "ai" });
  const note = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "앱 아이디어 - 위젯", NOW, {
    fetch: ask({ kind: "note", title: "앱 아이디어 - 위젯", time: "?", place: "?" }),
  });
  assert.equal(note, null);
  // 마감 시각의 오전·오후도 일정처럼 AI를 따른다(쓴 날짜가 없으면 그 시각이 다음에 오는 날)
  const night = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "9시까지 퀴즈 풀기", NOW, {
    fetch: ask({ kind: "task", title: "퀴즈 풀기", time: "21:00", place: "?" }),
  });
  assert.deepEqual([night.kind, night.date, night.time], ["task", "2026-11-09", "21:00"]);
  // 예전 답 모양(kind 없이 is_schedule만)도 받는다
  const old = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "내일 3시 스터디", NOW, {
    fetch: ask({ is_schedule: true, title: "스터디", time: "15:00", place: "?" }),
  });
  assert.equal(old.title, "스터디");
});

test("AI 없이 할 일 가리기: '-기'·'할 것'·'해야 함'·끝내는 일 낱말·마감 말", async () => {
  for (const text of ["동아리 회비 걷기 물어보기", "과제 3장까지 풀기", "엄마한테 전화", "토익 신청", "보고서 수정해야 함", "책 반납할 것", "중간고사 복습!"]) {
    assert.equal(looksLikeTodo(text, findWhen(text, NOW)), true, text);
  }
  for (const text of ["앱 아이디어 메모", "오늘 점심 맛있었다", "교수님 연구실 302호", "어제 보고서 제출했음"]) {
    assert.equal(looksLikeTodo(text, findWhen(text, NOW)), false, text);
  }
  // 키가 없으면 규칙으로 할 일 팝업(이름은 쓴 말 그대로)
  assert.deepEqual(await suggestEvent({}, "동아리 회비 걷기 물어보기", NOW), { kind: "task", title: "동아리 회비 걷기 물어보기", date: "?", time: "?", by: "rule" });
  assert.equal(await suggestEvent({}, "앱 아이디어 메모", NOW), null);
});

test("AI에게 지금 시각과 메모를 보내고, 답으로 팝업을 만들고, 사용량을 log에 남긴다", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const ctx = fakeCtx();
  let sent;
  const fetch = async (_u, init) => {
    sent = JSON.parse(init.body);
    return aiReply({ is_schedule: true, title: "스터디", time: "15:00", place: "301동" });
  };
  const p = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, "내일 3시 301동 스터디", NOW, { ctx, userId: user.id, fetch });
  await ctx.settle();

  assert.equal(sent.messages[0].content, "지금: 2026-11-09 (월) 17:00\n메모: 내일 3시 301동 스터디");
  assert.equal(sent.model, "claude-haiku-5-5");
  assert.deepEqual(p, { title: "스터디", date: "2026-11-10", time: "15:00", end_time: "16:00", place: "301동", by: "ai", guessed: ["end_time"] }); // 끝을 안 썼으면 1시간 = 추천(11-13)
  const log = DB.sqlite.prepare("SELECT action, detail FROM log").all();
  assert.equal(log.length, 1);
  assert.equal(log[0].action, "llm");
  assert.equal(JSON.parse(log[0].detail).use, "memo_popup");
  assert.ok(!log[0].detail.includes("스터디"), "메모 글은 log에 안 남긴다");
});

test("AI가 실패하면 규칙만으로 팝업을 만들고 llm_fail을 남긴다", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const ctx = fakeCtx();
  const fetch = async () => new Response("overloaded", { status: 529 });
  const p = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, "내일 3시 301동 스터디", NOW, { ctx, userId: user.id, fetch });
  await ctx.settle();
  assert.deepEqual([p.by, p.title, p.time], ["rule", "스터디", "15:00"]);
  assert.equal(DB.sqlite.prepare("SELECT action FROM log").get().action, "llm_fail");
});

// ── 주소 (/api/memo*) ──

const call = (env, user, method, path, body, ctx = fakeCtx()) =>
  handle(new Request(`https://x.test${path}`, { method, body: body && JSON.stringify(body) }), env, ctx, user).then(async (r) => ({
    status: r.status,
    body: await r.json(),
    ctx,
  }));

test("로그인 안 하면 401", async () => {
  const r = await call({ DB: fakeD1() }, null, "GET", "/api/memo");
  assert.equal(r.status, 401);
});

test("추천 칸(guessed): 쓰지 않았는데 채운 칸만 — 시각만 쓴 날짜, 빈 시간·내 일정에서 가져온 칸, 1시간 끝. 쓴 길이·쓴 끝은 정한 것", async () => {
  const at = new Date("2026-11-11T10:00:00+09:00"); // 예시 시각
  assert.equal((await suggestEvent({}, "내일 3시 스터디 301동에서", at)).guessed?.join(), "end_time");
  assert.equal((await suggestEvent({}, "내일 3시~5시 스터디", at)).guessed, undefined); // 다 썼다
  assert.equal((await suggestEvent({}, "내일 3시 스터디 2시간", at)).guessed, undefined); // 쓴 길이로 낸 끝은 정한 것
  assert.equal((await suggestEvent({}, "3시 스터디", at)).guessed?.join(), "date,end_time"); // 날짜 말이 없어 오늘로 짐작
  assert.equal((await suggestEvent({}, "내일 점심 밥약", at)).guessed?.join(), "time,end_time"); // 빈 시간에 넣어 봄
  assert.equal((await suggestEvent({}, "금요일까지 보고서 내기", at)).guessed, undefined); // 할 일 팝업은 그대로
});

test("시각 없는 일정(11-15 사람 '오전/오후에 할만한 일'): AI가 고른 보통 하는 때(part)의 빈 시간을 추천, 메모의 시간대 말이 먼저", async () => {
  const at = new Date("2026-11-11T10:00:00+09:00"); // 예시 시각
  const ask = (input) => ({ fetch: async () => aiReply(input) });
  const env = { ANTHROPIC_API_KEY: "k" };
  const band = await suggestEvent(env, "토요일 [예시] 합주", at, ask({ kind: "schedule", title: "[예시] 합주", time: "?", place: "?", part: "저녁" }));
  assert.deepEqual([band.date, band.time, band.end_time, band.free, band.usual, band.title, band.guessed?.join()], ["2026-11-14", "18:00", "19:00", "저녁", true, "[예시] 합주", "time,end_time"]);
  // 시간대 말을 썼으면 그 말대로(AI part는 안 봄)
  const lunch = await suggestEvent(env, "토요일 점심 [예시] 합주", at, ask({ kind: "schedule", title: "[예시] 합주", time: "?", place: "?", part: "저녁" }));
  assert.deepEqual([lunch.time, lunch.usual], ["12:00", undefined]);
  // part가 '?'(여행 같은 종일 일)면 시각을 비워 둔다
  const trip = await suggestEvent(env, "토요일 [예시] 여행", at, ask({ kind: "schedule", title: "[예시] 여행", time: "?", place: "?", part: "?" }));
  assert.equal(trip.time, "?");
  // 시 없는 범위 '7-9' + AI가 그 일을 저녁으로 봄 → 19:00~21:00, 쓴 시각이라 추천 칸 아님
  const range = await suggestEvent(env, "토요일 [예시] 합주 7-9", at, ask({ kind: "schedule", title: "[예시] 합주", time: "19:00", place: "?" }));
  assert.deepEqual([range.time, range.end_time, range.guessed], ["19:00", "21:00", undefined]);
});

test("끝을 안 정한 일정은 1시간(11-13 사람 요청): 팝업 끝 칸을 채우고, 끝 없이 저장해도 시작 + 1시간", async () => {
  const p = { title: "[예시] 스터디", date: "2026-11-20", time: "14:00", end_time: "?", place: "?", by: "ai" };
  assert.equal(withHour(p).end_time, "15:00");
  assert.equal(withHour({ ...p, time: "23:30" }).end_time, "23:59"); // 팝업은 날짜 칸이 하나라 자정 앞에서 멈춘다(useLength와 같게)
  assert.equal(withHour({ ...p, end_time: "16:30" }).end_time, "16:30"); // 쓴 끝·쓴 길이·내 일정의 끝이 먼저
  assert.equal(withHour({ ...p, time: "?" }).end_time, "?"); // 시각이 없으면 종일 그대로
  assert.deepEqual(withHour({ kind: "task", title: "[예시] 보고서", date: "2026-11-20", time: "?" }), { kind: "task", title: "[예시] 보고서", date: "2026-11-20", time: "?" });
  assert.equal(withHour(null), null);

  // 저장: 끝을 안 보내거나 시작보다 이른 끝 → 시작 + 1시간, 자정을 넘으면 다음 날
  const DB = fakeD1();
  const user = addUser(DB);
  const env = { DB };
  const save = async (fields) => {
    const { body } = await call(env, user, "POST", "/api/memo", { text: "[예시] 메모" });
    return (await call(env, user, "POST", `/api/memo/${body.memo.id}/save`, { title: "[예시] 일정", date: "2026-11-20", place: "?", ...fields })).body.event;
  };
  assert.equal((await save({ time: "14:00", end_time: "?" })).end, "2026-11-20T15:00:00+09:00");
  assert.equal((await save({ time: "14:00" })).end, "2026-11-20T15:00:00+09:00");
  assert.equal((await save({ time: "14:00", end_time: "13:00" })).end, "2026-11-20T15:00:00+09:00");
  assert.equal((await save({ time: "23:30", end_time: "?" })).end, "2026-11-21T00:30:00+09:00");
  assert.equal((await save({ time: "14:00", end_time: "16:30" })).end, "2026-11-20T16:30:00+09:00");
  assert.deepEqual(Object.values(await save({ time: "?", end_time: "?" })).slice(2, 4), ["2026-11-20", "2026-11-21"]); // 종일은 그대로
  // 끝 날짜(11-15 사람 "시작하고 끝나는 날짜가 다를 수도"): 밤을 넘는 일정 · 여러 날 종일. 시작보다 이른 끝 날짜는 버린다
  assert.equal((await save({ time: "22:00", end_time: "02:30", end_date: "2026-11-21" })).end, "2026-11-21T02:30:00+09:00");
  assert.deepEqual(Object.values(await save({ time: "?", end_time: "?", end_date: "2026-11-22" })).slice(2, 4), ["2026-11-20", "2026-11-23"]);
  assert.equal((await save({ time: "14:00", end_time: "16:00", end_date: "2026-11-19" })).end, "2026-11-20T16:00:00+09:00");
});

test("메모 쓰기 → 목록 → 팝업 저장 → 일정 생김 → 고쳐 저장 → 지우기", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: NOW }); // 지난 날짜 메모는 팝업이 없다 → 지금을 11/9로 둔다
  const DB = fakeD1();
  const env = { DB }; // 키 없음 → 규칙 팝업
  const user = addUser(DB);

  const added = await call(env, user, "POST", "/api/memo", { text: "2026-11-20 14:00 301동 발표 연습" });
  assert.equal(added.status, 200);
  const { memo, popup } = added.body;
  assert.match(memo.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/);
  assert.deepEqual(popup, { title: "발표 연습", date: "2026-11-20", time: "14:00", end_time: "15:00", place: "301동", by: "rule", guessed: ["end_time"] });

  await call(env, user, "POST", "/api/memo", { text: "장보기 목록 정리" });
  const list = await call(env, user, "GET", "/api/memo");
  assert.deepEqual(list.body.memos.map((m) => [m.text, m.event_id, m.task_id]), [["2026-11-20 14:00 301동 발표 연습", null, null], ["장보기 목록 정리", null, null]]);

  // 그대로 저장 → popup_save
  const saved = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...popup, suggested: popup });
  await saved.ctx.settle();
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.event, { id: saved.body.event.id, title: "발표 연습", start: "2026-11-20T14:00:00+09:00", end: "2026-11-20T15:00:00+09:00", place: "301동", source: "memo", important: 0, remind: null, edited: 0 }); // 7_items.js EVENT_COLUMNS와 같은 칸
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(memo.id).handled, 1);
  assert.equal(DB.sqlite.prepare("SELECT ext_id FROM events").get().ext_id, `memo:${memo.id}`);

  // 고쳐서 다시 저장 → 같은 일정이 바뀜(중복 없음), popup_edit
  const edited = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...popup, title: "발표 리허설", end_time: "15:30", suggested: popup });
  await edited.ctx.settle();
  assert.equal(edited.body.event.id, saved.body.event.id);
  assert.equal(edited.body.event.end, "2026-11-20T15:30:00+09:00");
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events").get().n, 1);
  assert.deepEqual(DB.sqlite.prepare("SELECT action FROM log ORDER BY id").all().map((r) => r.action), ["popup_save", "popup_edit"]);

  // 밤 정리가 이 메모로 할 일을 만들었다면 task_id가 붙는다
  const shopping = list.body.memos[1];
  DB.sqlite.prepare("INSERT INTO tasks (user_id, title, source, ext_id) VALUES (?, '장보기 목록 정리', 'memo', ?)").run(user.id, `memo:${shopping.id}`);
  const list2 = await call(env, user, "GET", "/api/memo?limit=1");
  assert.deepEqual(list2.body.memos.map((m) => m.text), ["장보기 목록 정리"]); // 가장 최근 1개
  assert.ok(list2.body.memos[0].task_id);
  const older = await call(env, user, "GET", `/api/memo?before=${list2.body.memos[0].id}`);
  assert.equal(older.body.memos[0].event_id, saved.body.event.id);

  assert.equal((await call(env, user, "DELETE", `/api/memo/${memo.id}`)).status, 200);
  assert.equal((await call(env, user, "DELETE", `/api/memo/${memo.id}`)).status, 404);
});

test("메모 모두 지우기: confirm 없으면 400, 내 메모만 지우고 메모로 만든 일정은 남는다", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB, { email: "a@example.com", googleSub: "a" });
  const other = addUser(DB, { email: "b@example.com", googleSub: "b" });
  for (const text of ["장보기", "생각 하나"]) await call(env, user, "POST", "/api/memo", { text });
  await call(env, other, "POST", "/api/memo", { text: "남의 메모" });
  DB.sqlite.prepare("INSERT INTO events (user_id, title, start, source, ext_id) VALUES (?, '예시 일정', '2026-11-20T10:00:00+09:00', 'memo', 'memo:1')").run(user.id);
  assert.equal((await call(env, user, "DELETE", "/api/memo")).status, 400);
  const r = await call(env, user, "DELETE", "/api/memo", { confirm: true });
  assert.deepEqual(r.body, { ok: true, deleted: 2 });
  assert.equal((await call(env, user, "GET", "/api/memo")).body.memos.length, 0);
  assert.equal((await call(env, other, "GET", "/api/memo")).body.memos.length, 1);
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events").get().n, 1);
  assert.equal(DB.sqlite.prepare("SELECT ext_id FROM events").get().ext_id, null); // 이름표만 뗀다(같은 번호의 새 메모에 붙지 않게)
});

test("메모 파일(11-29): 올리기 · 목록에 붙기 · 본인만 받기 · 바꾸기 · 메모와 함께 지우기", async () => {
  const DB = fakeD1();
  const PHOTOS = fakeR2();
  const env = { DB, PHOTOS };
  const user = addUser(DB, { email: "a@example.com", googleSub: "a" });
  const other = addUser(DB, { email: "b@example.com", googleSub: "b" });
  const upload = (who, id, name, bytes, type = "image/png") =>
    handle(new Request(`https://x.test/api/memo/${id}/file?name=${encodeURIComponent(name)}`, { method: "POST", body: bytes, headers: { "content-type": type } }), env, fakeCtx(), who);
  const download = (who, id) => handle(new Request(`https://x.test/api/memo/${id}/file`), env, fakeCtx(), who);

  const onlyFile = (await call(env, user, "POST", "/api/memo", { text: "📎 칠판.png" })).body.memo;
  const withText = (await call(env, user, "POST", "/api/memo", { text: "예시 수업 자료" })).body.memo;
  const r = await upload(user, onlyFile.id, "칠판.png", new Uint8Array([1, 2, 3]));
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).file, { name: "칠판.png", type: "image/png", size: 3 });
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(onlyFile.id).handled, 1); // 파일만 메모는 밤 정리가 읽지 않는다
  await upload(user, withText.id, "a.pdf", new Uint8Array([9]), "application/pdf");
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(withText.id).handled, 0); // 글이 있으면 밤 정리가 그대로 읽는다

  const list = (await call(env, user, "GET", "/api/memo")).body.memos;
  assert.deepEqual(list.map((m) => m.file?.name ?? null), ["칠판.png", "a.pdf"]);

  const got = await download(user, onlyFile.id);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.match(got.headers.get("content-disposition"), /filename\*=UTF-8''%EC%B9%A0%ED%8C%90\.png/);
  assert.deepEqual([...new Uint8Array(await got.arrayBuffer())], [1, 2, 3]);
  assert.equal((await download(other, onlyFile.id)).status, 404); // 남의 메모 파일은 못 받는다
  assert.equal((await upload(other, onlyFile.id, "x.png", new Uint8Array([1]))).status, 404); // 남의 메모에 못 올린다
  assert.equal((await upload(user, onlyFile.id, "빈.png", new Uint8Array([]))).status, 400);
  assert.equal((await upload(user, 999, "x.png", new Uint8Array([1]))).status, 404);

  // 다시 올리면 바뀐다(메모 하나에 파일 하나), 이름의 / 는 _ 로
  await upload(user, onlyFile.id, "새/칠판.jpg", new Uint8Array([7, 7]), "image/jpeg");
  assert.deepEqual([...PHOTOS.store.keys()].filter((k) => k.startsWith(`memo/${user.id}/${onlyFile.id}/`)), [`memo/${user.id}/${onlyFile.id}/새_칠판.jpg`]);

  // 메모를 지우면 파일도, 모두 지우기도 내 파일만
  await call(env, user, "DELETE", `/api/memo/${onlyFile.id}`);
  assert.equal((await download(user, onlyFile.id)).status, 404);
  const theirs = (await call(env, other, "POST", "/api/memo", { text: "📎 b.png" })).body.memo;
  await upload(other, theirs.id, "b.png", new Uint8Array([5]));
  await call(env, user, "DELETE", "/api/memo", { confirm: true });
  assert.deepEqual([...PHOTOS.store.keys()], [`memo/${other.id}/${theirs.id}/b.png`]);

  // 저장소가 없으면 503(메모 목록은 그대로)
  const noR2 = { DB };
  const m = (await call(noR2, other, "GET", "/api/memo")).body.memos;
  assert.equal(m.length, 1);
  assert.equal((await handle(new Request(`https://x.test/api/memo/${theirs.id}/file?name=a`, { method: "POST", body: new Uint8Array([1]) }), noR2, fakeCtx(), other)).status, 503);
});

test("시각 없이 저장하면 종일 일정(날짜만), 취소는 log만 남기고 메모는 그대로", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const { body } = await call(env, user, "POST", "/api/memo", { text: "12월 3일 기말 발표" });
  assert.equal(body.popup, null); // 키 없음 + 시각 없음 → 팝업 없음 (AI가 있으면 시각 '?' 팝업)

  const saved = await call(env, user, "POST", `/api/memo/${body.memo.id}/save`, { title: "기말 발표", date: "2026-12-03", time: "?", end_time: "?", place: "?" });
  assert.deepEqual([saved.body.event.start, saved.body.event.end, saved.body.event.place], ["2026-12-03", "2026-12-04", null]); // 종일 일정 end = 다음 날(schema.sql)

  const other = await call(env, user, "POST", "/api/memo", { text: "내일 3시 스터디" });
  const cancel = await call(env, user, "POST", `/api/memo/${other.body.memo.id}/cancel`);
  await cancel.ctx.settle();
  assert.equal(cancel.status, 200);
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(other.body.memo.id).handled, 0);
  assert.equal(DB.sqlite.prepare("SELECT action FROM log WHERE action = 'popup_cancel'").all().length, 1);

  // 앱이 쓴 메모의 팝업('이 시간에 넣기' · 모임 잡기, app: true): 메모로만 두고(handled = 1) 팝업 정확도의 취소로 세지 않는다
  const placed = await call(env, user, "POST", "/api/memo", { text: "예시 모임" });
  const appCancel = await call(env, user, "POST", `/api/memo/${placed.body.memo.id}/cancel`, { kind: "task", app: true });
  await appCancel.ctx.settle();
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(placed.body.memo.id).handled, 1);
  assert.equal(DB.sqlite.prepare("SELECT action FROM log WHERE action = 'popup_cancel'").all().length, 1);
});

test("할 일 팝업 저장 → 할 일 생김(밤 정리와 같은 줄), 다시 저장은 같은 줄, 할 일 팝업 취소는 메모로만", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const realNow = Date.now;
  Date.now = () => NOW.getTime(); // 지금 = 11/9 월 17:00(고정 자료) → '다음주 월요일' = 11/16. 진짜 시계면 자정에 한쪽만 한 주 밀린다
  const added = await call(env, user, "POST", "/api/memo", { text: "다음주 월요일까지 유기화학 과제 제출" }).finally(() => (Date.now = realNow));
  const { memo, popup } = added.body;
  assert.equal(popup.kind, "task");

  const saved = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...popup, suggested: popup });
  await saved.ctx.settle();
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.task, { id: saved.body.task.id, title: "유기화학 과제 제출", due: "2026-11-16T23:59:00+09:00", minutes: null, ready: 1, done: 0, source: "memo", remind: null });
  assert.equal(DB.sqlite.prepare("SELECT ext_id FROM tasks").get().ext_id, `memo:${memo.id}`);
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(memo.id).handled, 1);

  const again = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { kind: "task", title: "유기화학 과제", date: "2026-11-16", time: "18:00", suggested: popup });
  await again.ctx.settle();
  assert.equal(again.body.task.id, saved.body.task.id);
  assert.equal(again.body.task.due, "2026-11-16T18:00:00+09:00");
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM tasks").get().n, 1);
  assert.deepEqual(DB.sqlite.prepare("SELECT action FROM log ORDER BY id").all().map((r) => r.action), ["popup_save", "popup_edit"]);
  assert.ok((await call(env, user, "GET", "/api/memo")).body.memos[0].task_id);

  // 마감 없이도 저장된다, 이름은 있어야 한다
  const plain = await call(env, user, "POST", "/api/memo", { text: "토익 신청" });
  const noDue = await call(env, user, "POST", `/api/memo/${plain.body.memo.id}/save`, { kind: "task", title: "토익 신청", date: "?", time: "?" });
  assert.equal(noDue.body.task.due, null);
  assert.equal((await call(env, user, "POST", `/api/memo/${plain.body.memo.id}/save`, { kind: "task", title: "?" })).status, 400);

  const skip = await call(env, user, "POST", "/api/memo", { text: "엄마한테 전화" });
  const cancel = await call(env, user, "POST", `/api/memo/${skip.body.memo.id}/cancel`, { kind: "task" });
  await cancel.ctx.settle();
  assert.equal(DB.sqlite.prepare("SELECT handled FROM memos WHERE id = ?").get(skip.body.memo.id).handled, 1, "밤 정리가 할 일로 다시 만들지 않게");
});

test("한 메모에 할 일 여럿(11-12 사람 요청): AI가 고친 이름 · 나머지(also) · 어림한 분 → 저장하면 할 일이 따로따로", async () => {
  const fetch = async () => aiReply({ kind: "task", title: "도서관 책 반납", time: "?", place: "?", minutes: 22, also: [{ title: "장학금 서류 제출", minutes: 30 }, { title: " ", minutes: 5 }] });
  const popup = await suggestEvent({ ANTHROPIC_API_KEY: "k" }, "도서관 책 반납, 장학금 서류 재출", NOW, { fetch });
  assert.deepEqual(popup, { kind: "task", title: "도서관 책 반납", date: "?", time: "?", minutes: 20, also: [{ title: "장학금 서류 제출", minutes: 30 }], by: "ai" });
  // AI가 없으면 쉼표로만 나눈다(오타는 그대로)
  const rule = await suggestEvent({}, "금요일까지 책 반납, 서류 재출", NOW);
  assert.deepEqual([rule.title, rule.also, rule.date], ["책 반납", [{ title: "서류 재출", minutes: null }], "2026-11-13"]);

  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const { memo } = (await call(env, user, "POST", "/api/memo", { text: "도서관 책 반납, 장학금 서류 재출" })).body;
  const saved = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...popup, date: "2026-11-13", suggested: popup });
  await saved.ctx.settle();
  assert.deepEqual(saved.body.tasks.map((t) => [t.title, t.minutes, t.due]), [
    ["도서관 책 반납", 20, "2026-11-13T23:59:00+09:00"],
    ["장학금 서류 제출", 30, "2026-11-13T23:59:00+09:00"],
  ]);
  assert.equal(saved.body.task.id, saved.body.tasks[0].id);
  assert.deepEqual(DB.sqlite.prepare("SELECT ext_id FROM tasks ORDER BY id").all().map((r) => r.ext_id), [`memo:${memo.id}`, `memo:${memo.id}:2`]);
});

test("잘못된 요청과 남의 메모", async () => {
  const DB = fakeD1();
  const env = { DB };
  const me = addUser(DB);
  const other = addUser(DB, { email: "other@example.com", googleSub: "sub-other" });
  assert.equal((await call(env, me, "POST", "/api/memo", { text: "   " })).status, 400);
  assert.equal((await call(env, me, "POST", "/api/memo", { text: "가".repeat(1001) })).status, 400);

  const { body } = await call(env, me, "POST", "/api/memo", { text: "내일 3시 스터디" });
  assert.equal((await call(env, me, "POST", `/api/memo/${body.memo.id}/save`, { title: "스터디", date: "?" })).status, 400);
  assert.equal((await call(env, other, "POST", `/api/memo/${body.memo.id}/save`, { title: "x", date: "2026-11-10" })).status, 404);
  assert.equal((await call(env, other, "POST", `/api/memo/${body.memo.id}/cancel`)).status, 404);
  assert.equal((await call(env, other, "DELETE", `/api/memo/${body.memo.id}`)).status, 404);
  // 글 고치기(11-28): 남의 메모 404 · 빈 글 400 · 고치면 목록에도
  assert.equal((await call(env, other, "PATCH", `/api/memo/${body.memo.id}`, { text: "x" })).status, 404);
  assert.equal((await call(env, me, "PATCH", `/api/memo/${body.memo.id}`, { text: "  " })).status, 400);
  const fixed = await call(env, me, "PATCH", `/api/memo/${body.memo.id}`, { text: "내일 4시 스터디" });
  assert.equal(fixed.body.memo.text, "내일 4시 스터디");
  assert.equal((await call(env, me, "GET", "/api/memo")).body.memos.at(-1).text, "내일 4시 스터디");
  assert.equal((await call(env, me, "GET", "/api/memo/abc")).status, 404);
  assert.equal((await call(env, other, "GET", "/api/memo")).body.memos.length, 0);
});

test("주소 · 본문 · 칸 지키기: /api/memo/0 · 뒤에 더 붙은 주소는 404, 본문 null · 없는 날은 400, 소수 limit, 긴 이름은 200자", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const { memo } = (await call(env, user, "POST", "/api/memo", { text: "[예시] 메모" })).body;
  const del0 = await call(env, user, "DELETE", "/api/memo/0", { confirm: true });
  assert.deepEqual([del0.status, del0.body.ok], [404, false]); // 모두 지우기로 가지 않는다
  assert.equal((await call(env, user, "POST", `/api/memo/${memo.id}/save/x`, { title: "x", date: "2026-11-20" })).status, 404);
  assert.equal((await call(env, user, "GET", "/api/memo?limit=2.5")).body.memos.length, 1);
  const raw = (path) => handle(new Request(`https://x.test${path}`, { method: "POST", body: "null" }), env, fakeCtx(), user);
  assert.equal((await raw("/api/memo")).status, 400);
  assert.equal((await raw(`/api/memo/${memo.id}/save`)).status, 400);
  // 없는 날(2월 30일 · 13월)은 버린다: 일정은 400(500 아님), 할 일은 마감 없이
  for (const date of ["2026-02-30", "2026-13-01"]) {
    assert.equal((await call(env, user, "POST", `/api/memo/${memo.id}/save`, { title: "[예시] 일정", date, time: "14:00" })).status, 400);
  }
  assert.equal((await call(env, user, "POST", `/api/memo/${memo.id}/save`, { kind: "task", title: "[예시] 할 일", date: "2026-02-30" })).body.task.due, null);
  // 이름 · 장소는 줄바꿈 · 겹친 빈칸을 한 칸으로, 200자까지(7_items.js와 같게). 측정 기록의 by는 ai · rule만
  const saved = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { title: "가".repeat(300), date: "2026-11-20", time: "14:00", place: "301동\n\n  2층", suggested: { by: "x".repeat(50) } });
  await saved.ctx.settle();
  assert.deepEqual([saved.body.event.title.length, saved.body.event.place], [200, "301동 2층"]);
  assert.equal(JSON.parse(DB.sqlite.prepare("SELECT detail FROM log WHERE action = 'popup_edit'").get().detail).by, null);
});

test("메모를 지우면 그 메모로 만든 일정 · 할 일은 남기고 이름표만 뗀다: 같은 번호를 다시 받은 새 메모가 옛 일정에 붙거나 덮어쓰지 않는다", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const first = (await call(env, user, "POST", "/api/memo", { text: "[예시] 첫 메모" })).body.memo;
  await call(env, user, "POST", `/api/memo/${first.id}/save`, { title: "[예시] 발표", date: "2026-11-20", time: "14:00", place: "?", prep: [{ title: "[예시] 자료 만들기" }] });
  assert.equal((await call(env, user, "DELETE", `/api/memo/${first.id}`)).status, 200);
  const next = (await call(env, user, "POST", "/api/memo", { text: "[예시] 새 메모" })).body.memo;
  assert.equal(next.id, first.id); // memos.id는 AUTOINCREMENT가 아니라 같은 번호를 다시 받는다
  assert.deepEqual((await call(env, user, "GET", "/api/memo")).body.memos.map((m) => [m.event_id, m.task_id]), [[null, null]]);
  await call(env, user, "POST", `/api/memo/${next.id}/save`, { title: "[예시] 스터디", date: "2026-11-21", time: "10:00", place: "?" });
  const rows = (table) => DB.sqlite.prepare(`SELECT title, ext_id FROM ${table} ORDER BY id`).all().map((r) => [r.title, r.ext_id]);
  assert.deepEqual(rows("events"), [["[예시] 발표", null], ["[예시] 스터디", `memo:${next.id}`]]);
  assert.deepEqual(rows("tasks"), [["[예시] 자료 만들기", null]]);
});

test("같은 메모를 다시 저장하면 이번에 뺀 매주 줄 · 일정 전 할 일 · 나머지 할 일은 지운다", async () => {
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const count = (table) => DB.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const memo = (await call(env, user, "POST", "/api/memo", { text: "[예시] 일정 메모" })).body.memo;
  const ev = { title: "[예시] 스터디", date: "2026-11-12", time: "19:00", place: "?" };
  await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...ev, repeat: true, prep: [{ title: "[예시] 읽기" }, { title: "[예시] 문제 풀기" }] });
  assert.deepEqual([count("events"), count("tasks")], [5, 2]); // 학기 끝(12-14)까지 매주 + 일정 전 할 일 둘
  await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...ev, prep: [{ title: "[예시] 읽기" }] }); // 매주를 끄고 할 일 하나를 뺌
  assert.deepEqual([count("events"), count("tasks")], [1, 1]);

  const todo = (await call(env, user, "POST", "/api/memo", { text: "[예시] 할 일 메모" })).body.memo;
  await call(env, user, "POST", `/api/memo/${todo.id}/save`, { kind: "task", title: "[예시] 반납", also: [{ title: "[예시] 서류" }, { title: "[예시] 신청" }] });
  assert.equal(count("tasks"), 4);
  await call(env, user, "POST", `/api/memo/${todo.id}/save`, { kind: "task", title: "[예시] 반납" });
  assert.deepEqual(DB.sqlite.prepare("SELECT ext_id FROM tasks ORDER BY id").all().map((r) => r.ext_id), [`memo:${memo.id}:p1`, `memo:${todo.id}`]);
});

test("시각 글자 모양", () => {
  assert.equal(isoKst(new Date("2026-11-09T08:02:03Z")), "2026-11-09T17:02:03+09:00");
  assert.equal(nowLabel(new Date("2026-11-09T15:30:00Z")), "2026-11-10 (화) 00:30");
});

// ── 아는 일정으로 채우기 (lib/known.js): AI에게는 일정을 안 보낸다 ──

import { abbreviates, likeness, useKnown, suggestFree, lengthOf, useLength, partWindow } from "../lib/known.js";

// 지어낸 일정: 월·수 09:30 수업, 수요일 시험, 금요일 기말
const weekly = (title, firstDate, n, time, end, place = null) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.parse(`${firstDate}T00:00:00Z`) + i * 7 * 86400000).toISOString().slice(0, 10);
    return { title, start: `${d}T${time}:00+09:00`, end: `${d}T${end}:00+09:00`, place };
  });
const KNOWN = [
  ...weekly("공학수학 2", "2026-11-02", 6, "09:30", "10:45", "43-1동 201호"), // 월
  ...weekly("공학수학 2", "2026-11-04", 6, "09:30", "10:45", "43-1동 201호"), // 수
  { title: "공학수학 2 중간 2", start: "2026-11-11T09:30:00+09:00", end: "2026-11-11T10:45:00+09:00", place: null },
  { title: "공학수학 2 기말", start: "2026-12-18T18:00:00+09:00", end: null, place: null },
  { title: "공부방 · 공학수학 중간2 · 모의시험", start: "2026-11-10T20:30:00+09:00", end: null, place: null },
].map((e, i) => ({ id: i + 1, ...e }));
const base = (o) => ({ title: "?", date: "2026-11-16", time: "?", end_time: "?", place: "?", by: "ai", ...o });

test("줄임말: 글자를 순서대로 고른 말, 첫 글자는 같아야 한다", () => {
  assert.ok(abbreviates("공수2", "공학수학2"));
  assert.ok(abbreviates("공수", "공학수학2"));
  assert.ok(!abbreviates("수학", "공학수학2")); // 첫 글자가 다름
  assert.ok(!abbreviates("공", "공학수학2")); // 한 글자는 안 봄
  assert.ok(!abbreviates("데이터", "데이트"));
  assert.equal(likeness(["과제"], "공학수학 2"), null);
});

test("시각을 모르면 내 수업의 그 요일 시각·장소로 채운다 (줄임말도)", () => {
  for (const title of ["공학수학 2 휴강", "공수2 휴강", "공수 휴강"]) {
    const p = useKnown(base({ title }), `${title} 16일`, KNOWN, "2026-11-10");
    assert.deepEqual([p.title, p.time, p.end_time, p.place, p.from], [title, "09:30", "10:45", "43-1동 201호", "공학수학 2"], title);
    assert.equal(p.change, undefined);
  }
  // 수업이 없는 요일(화)이면 그대로 '?'
  assert.equal(useKnown(base({ title: "공수 보강", date: "2026-11-17" }), "공수 보강 17일", KNOWN, "2026-11-10").time, "?");
  // 메모에 시각이 있으면 건드리지 않는다
  const own = useKnown(base({ title: "공수 스터디", time: "19:00" }), "16일 7시 공수 스터디", KNOWN, "2026-11-10");
  assert.deepEqual([own.time, own.place, own.from], ["19:00", "?", undefined]);
  // 닮은 이름이 둘이면(1등이 비김) 채우지 않는다
  const two = [...KNOWN, ...weekly("공학수학 1", "2026-11-02", 6, "13:00", "14:15").map((e, i) => ({ id: 100 + i, ...e }))];
  assert.equal(useKnown(base({ title: "공수 휴강" }), "공수 휴강 16일", two, "2026-11-10").time, "?");
  assert.equal(useKnown(base({ title: "공수2 휴강" }), "공수2 휴강 16일", two, "2026-11-10").time, "09:30");
});

test("일정 변경: 옮길 일정을 찾고, 이름에서 '변경' 말을 뺀다", () => {
  const p = useKnown(base({ title: "공학수학 2 중간고사" }), "공학수학 2 중간고사 11월 16일로 변경", KNOWN, "2026-11-10");
  assert.equal(p.change.title, "공학수학 2 중간 2"); // 기말·공부방 일정이 아니라
  assert.deepEqual([p.title, p.time, p.end_time, p.from], ["공학수학 2 중간고사", "09:30", "10:45", "공학수학 2"]);
  // 수업 없는 날로 옮기면 옛 시각 그대로
  const fri = useKnown(base({ title: "공수2 기말 로 변경", date: "2026-12-19" }), "공수2 기말 12월 19일로 변경", KNOWN, "2026-11-10");
  assert.deepEqual([fri.title, fri.change.title, fri.time, fri.end_time], ["공수2 기말", "공학수학 2 기말", "18:00", "?"]);
  // '변경' 말이 없으면 옮기지 않는다 · 지난 일정은 옮길 것이 아니다
  assert.equal(useKnown(base({ title: "공학수학 2 중간고사" }), "공학수학 2 중간고사 11월 16일", KNOWN, "2026-11-10").change, undefined);
  assert.equal(useKnown(base({ title: "공학수학 2 중간고사" }), "공학수학 2 중간고사 16일로 변경", KNOWN, "2026-11-12").change.title, "공학수학 2 기말");
  // 이름이나 다른 뜻으로 쓴 '옮기기'·'변경 사항'은 일정 옮기기가 아니다(이름 그대로). 비슷한 한 번짜리 일정('책상 주문')이 있어도
  const desk = [...KNOWN, { id: 99, title: "책상 주문", start: "2026-11-20T15:00:00+09:00", end: null, place: null }];
  for (const [title, text, events] of [["짐 옮기기", "토요일 2시 짐 옮기기", KNOWN], ["변경 사항 공유 회의", "3시 변경 사항 공유 회의", KNOWN], ["책상 옮기기 도와주기", "토요일 2시 책상 옮기기 도와주기", desk]]) {
    const p = useKnown(base({ title }), text, events, "2026-11-10");
    assert.deepEqual([p.title, p.change], [title, undefined], text);
  }
});

test("메모 → 팝업(내 일정 반영) → 옮겨 저장: 옛 일정은 달력에서 가려지고, 새 일정을 지우면 돌아온다", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const other = addUser(DB, { email: "other@example.com", googleSub: "sub-other" });
  const add = DB.sqlite.prepare(`INSERT INTO events (user_id, title, start, "end", place, source, ext_id) VALUES (?, ?, ?, ?, ?, 'google', ?) RETURNING id`);
  const ids = KNOWN.map((e, i) => add.get(user.id, e.title, e.start, e.end, e.place, `g${i}`).id);
  const oldId = ids[KNOWN.findIndex((e) => e.title === "공학수학 2 중간 2")];
  const theirs = add.get(other.id, "공학수학 2 중간 2", "2026-11-11T09:30:00+09:00", null, null, "x").id;

  let sent;
  const fetch = async (_u, init) => {
    sent = init.body;
    return aiReply({ kind: "schedule", title: "공학수학 2 중간고사", time: "?", place: "?" });
  };
  const text = "공학수학 2 중간고사 11월 16일로 변경";
  const popup = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, text, new Date("2026-11-10T15:42:00+09:00"), { userId: user.id, fetch });
  assert.ok(!sent.includes("43-1동") && !sent.includes("중간 2"), "내 일정은 AI에게 보내지 않는다");
  // change.remind = 옮길 일정의 알림(이 일정은 알림 없음 → null)
  assert.deepEqual(popup, {
    title: "공학수학 2 중간고사", date: "2026-11-16", time: "09:30", end_time: "10:45", place: "43-1동 201호", by: "ai",
    from: "공학수학 2", change: { id: oldId, title: "공학수학 2 중간 2", start: "2026-11-11T09:30:00+09:00", remind: null },
    guessed: ["time", "end_time", "place"], // 메모에 없던 시각·장소를 내 일정에서 가져옴 = 추천
  });
  // 옮길 일정에 알림(30분 전)을 걸어 두었으면 팝업이 그 알림을 이어받는다
  DB.sqlite.prepare("UPDATE events SET remind = 30 WHERE id = ?").run(oldId);
  const reminded = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, text, new Date("2026-11-10T15:42:00+09:00"), { userId: user.id, fetch });
  assert.equal(reminded.change.remind, 30);

  const memo = DB.sqlite.prepare("INSERT INTO memos (user_id, text) VALUES (?, ?) RETURNING id").get(user.id, text);
  const saved = await call({ DB }, user, "POST", `/api/memo/${memo.id}/save`, { ...popup, suggested: popup, change_id: popup.change.id });
  await saved.ctx.settle();
  assert.equal(saved.body.event.start, "2026-11-16T09:30:00+09:00");
  const movedTo = (id) => DB.sqlite.prepare("SELECT moved_to FROM events WHERE id = ?").get(id).moved_to;
  assert.equal(movedTo(oldId), saved.body.event.id);
  assert.deepEqual(JSON.parse(DB.sqlite.prepare("SELECT detail FROM log WHERE action = 'popup_save'").get().detail), { memo_id: memo.id, by: "ai", known: true, moved: true });

  // 남의 일정 id를 줘도 건드리지 않는다
  const memo2 = DB.sqlite.prepare("INSERT INTO memos (user_id, text) VALUES (?, ?) RETURNING id").get(user.id, "x");
  await call({ DB }, user, "POST", `/api/memo/${memo2.id}/save`, { title: "x", date: "2026-11-20", change_id: theirs });
  assert.equal(movedTo(theirs), null);

  // 달력(7_items)에는 옛 일정이 안 보이고, 새 일정을 지우면 다시 보인다
  const items = await import("../7_items.js");
  const week = async () => (await (await items.handle(new Request("https://x.test/api/events?from=2026-11-09&to=2026-11-18"), { DB }, fakeCtx(), user)).json()).events.map((e) => e.title);
  assert.ok(!(await week()).includes("공학수학 2 중간 2") && (await week()).includes("공학수학 2 중간고사"));
  await items.handle(new Request(`https://x.test/api/events/${saved.body.event.id}`, { method: "DELETE" }), { DB }, fakeCtx(), user);
  assert.ok((await week()).includes("공학수학 2 중간 2") && !(await week()).includes("공학수학 2 중간고사"));
});

test("구글 캘린더 연동 중에 구글 일정을 옮기면 사본 없이 그 자리에서 고친다(구글에 PATCH → 설명 · 참석자 · 알림이 남음)", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  DB.sqlite.prepare("INSERT INTO gcal (user_id, refresh, hook) VALUES (?, 'v1.example.sealed', 'https://tachyon.example.invalid')").run(user.id); // 연동 중(지어낸 값)
  const add = DB.sqlite.prepare(`INSERT INTO events (user_id, title, start, "end", place, source, ext_id, gcal_id, remind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
  const g = add.get(user.id, "예시 면담", "2026-11-11T15:00:00+09:00", "2026-11-11T16:00:00+09:00", "301동", "google", "gev1", "gev1", 30).id;
  const tt = add.get(user.id, "예시 수업", "2026-11-12T09:00:00+09:00", null, null, "timetable", "tt1", null, null).id;
  const memo = (text) => DB.sqlite.prepare("INSERT INTO memos (user_id, text) VALUES (?, ?) RETURNING id").get(user.id, text).id;

  const m = memo("예시 면담 13일 4시로 변경");
  const saved = await call({ DB }, user, "POST", `/api/memo/${m}/save`, { title: "예시 면담", date: "2026-11-13", time: "16:00", end_time: "17:00", place: "301동", change_id: g, remind: 30 });
  await saved.ctx.settle();
  assert.deepEqual([saved.body.event.id, saved.body.event.start, saved.body.event.source, saved.body.event.remind], [g, "2026-11-13T16:00:00+09:00", "google", 30]);
  assert.deepEqual({ ...DB.sqlite.prepare(`SELECT start, "end", moved_to, gcal_id FROM events WHERE id = ?`).get(g) }, { start: "2026-11-13T16:00:00+09:00", end: "2026-11-13T17:00:00+09:00", moved_to: null, gcal_id: "gev1" });
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events WHERE source = 'memo'").get().n, 0, "사본을 넣지 않는다");

  // Tachyon이 넣은 일정(시간표 등)은 연동 중에도 전처럼 새 일정 + 옛 일정 가리기
  const m2 = memo("예시 수업 14일로 변경");
  const moved = await call({ DB }, user, "POST", `/api/memo/${m2}/save`, { title: "예시 수업", date: "2026-11-14", time: "09:00", change_id: tt });
  assert.equal(DB.sqlite.prepare("SELECT moved_to FROM events WHERE id = ?").get(tt).moved_to, moved.body.event.id);
});

test("시간대만 쓴 메모: 그 시간대에서 비어 있는 1시간을 고른다 (없으면 종일 그대로)", () => {
  const at = (a, b) => ({ start: `2026-11-12T${a}:00+09:00`, end: b ? `2026-11-12T${b}:00+09:00` : null });
  const p = base({ title: "조 모임", date: "2026-11-12" });
  const NOW = "2026-11-11T09:00:00+09:00";
  const pick = (text, busy = [], now = NOW, popup = p) => {
    const r = suggestFree(popup, text, busy, now);
    return r.free ? `${r.time}~${r.end_time}` : r.time;
  };
  assert.equal(pick("11월 12일 늦은 밤에 조 모임"), "22:00~23:00");
  assert.equal(suggestFree(p, "11월 12일 늦은 밤에 조 모임", [], NOW).free, "늦은 밤");
  assert.equal(pick("11월 12일 늦은 밤에 조 모임", [at("21:00", "22:30")]), "22:30~23:30");
  assert.equal(pick("11월 12일 늦은 밤에 조 모임", [at("22:00", null)]), "23:00~23:59"); // 끝을 모르는 일정은 1시간으로 본다. 자정은 23:59
  assert.equal(pick("11월 12일 늦은 밤에 조 모임", [at("21:00", "23:30")]), "?"); // 빈 1시간이 없으면 종일
  assert.equal(pick("12일 저녁 약속", [{ start: "2026-11-12", end: "2026-11-13" }]), "18:00~19:00"); // 종일 일정은 안 막는다
  assert.equal(pick("12일 저녁 약속", [{ start: "2026-11-11T23:00:00+09:00", end: "2026-11-12T19:00:00+09:00" }]), "19:00~20:00"); // 전날부터 이어진 일정
  assert.equal(pick("12일 오후에 면담", [], "2026-11-12T14:10:00+09:00"), "14:30~15:30"); // 오늘이면 지금 뒤
  assert.equal(pick("12일 조 모임"), "?"); // 시간대 말이 없으면 그대로
  assert.equal(pick("12일 밤샘 과제"), "?"); // 낱말 속 '밤'은 아님
  assert.equal(pick("12일 밤에 회의", [], NOW, { ...p, time: "19:00" }), "19:00"); // 시각이 이미 있으면 안 건드린다
  assert.equal(suggestFree({ ...p, title: "늦은 밤에 조 모임" }, "11월 12일 늦은 밤에 조 모임", [], NOW).title, "조 모임");
  // 뒤에 '엔'·'때'·'부터'·쉼표가 와도, 날짜 말에 붙여 써도 시간대. '저녁밥'·'밤샘'·'군밤'·'저녁까지'(마감)는 아님
  for (const t of ["저녁엔 운동", "점심때 은행", "아침, 약 먹기", "오늘밤에 빨래", "토요일오후에 장보기"]) assert.ok(partWindow(t), t);
  for (const t of ["저녁밥", "밤샘", "군밤", "저녁까지 과제"]) assert.equal(partWindow(t), null, t);
  assert.equal(suggestFree({ ...p, title: "저녁엔 운동" }, "12일 저녁엔 운동", [], NOW).title, "운동");
});

test("메모 → 팝업: 시간대만 쓰면 DB의 그날 내 일정을 피해 고른다 (남의 일정·가려진 일정은 안 본다)", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  const other = addUser(DB, { email: "other@example.com", googleSub: "sub-other" });
  const add = DB.sqlite.prepare(`INSERT INTO events (user_id, title, start, "end", source, ext_id, moved_to) VALUES (?, '동아리', ?, ?, 'google', ?, ?)`);
  add.run(user.id, "2026-11-12T22:00:00+09:00", "2026-11-12T22:30:00+09:00", "a", null);
  add.run(user.id, "2026-11-12T22:30:00+09:00", "2026-11-12T23:30:00+09:00", "b", 1); // 가려진 일정
  add.run(other.id, "2026-11-12T22:30:00+09:00", "2026-11-12T23:30:00+09:00", "c", null);
  const fetch = async () => aiReply({ kind: "schedule", title: "조 모임", time: "?", place: "?" });
  const popup = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, "11월 12일 늦은 밤에 조 모임", new Date("2026-11-11T09:17:00+09:00"), { userId: user.id, fetch });
  assert.deepEqual(popup, { title: "조 모임", date: "2026-11-12", time: "22:30", end_time: "23:30", place: "?", by: "ai", free: "늦은 밤", guessed: ["time", "end_time"] });
});

test("길이를 쓴 메모: '2시간'을 읽어 빈 시간도 그 길이로 고르고, 시작만 알면 끝을 채운다", () => {
  const minutes = (text) => lengthOf(text)?.minutes ?? null;
  assert.equal(minutes("산책 2시간"), 120);
  assert.equal(minutes("산책 1시간 반"), 90);
  assert.equal(minutes("산책 1.5시간"), 90);
  assert.equal(minutes("산책 1시간 30분"), 90);
  assert.equal(minutes("40분 산책"), 40);
  assert.equal(minutes("2시간 뒤 회의"), null); // 지금부터 2시간 뒤 = 길이가 아님
  for (const t of ["1시간 30분 뒤에 회의", "1시간 반 뒤 회의", "2시간 정도 뒤에 회의", "2시간 반 후 출발"]) assert.equal(minutes(t), null, t); // '반'·'30분'·'정도' 뒤의 '뒤·후'도
  assert.equal(minutes("1시간 반 동안 공부"), 90);
  assert.equal(minutes("2시간 공부"), 120);
  assert.equal(minutes("10분 전 도착"), null);
  assert.equal(minutes("3시 30분 회의"), null); // 시각
  assert.equal(minutes("24시간 카페"), null);
  assert.equal(minutes("조 모임"), null);

  const at = (a, b) => ({ start: `2026-11-12T${a}:00+09:00`, end: `2026-11-12T${b}:00+09:00` });
  const p = base({ title: "산책 2시간", date: "2026-11-12" });
  const NOW = "2026-11-11T09:00:00+09:00";
  const pick = (text, busy, m) => {
    const r = suggestFree(p, text, busy, NOW, m);
    return r.free ? `${r.time}~${r.end_time}` : r.time;
  };
  assert.equal(pick("12일 아침에 산책 2시간", [at("08:00", "08:30")], 120), "08:30~10:30"); // 시작 뒤 1시간만 시간대(8~10시) 안이면 된다
  assert.equal(pick("12일 아침에 산책 2시간", [at("08:00", "08:30"), at("10:00", "11:00")], 120), "?"); // 2시간이 통째로 비어야 한다
  assert.equal(pick("12일 아침에 산책", [at("08:00", "08:30")]), "08:30~09:30"); // 길이를 안 쓰면 1시간
  assert.equal(pick("12일 늦은 밤에 산책 2시간", [], 120), "22:00~23:59");
  assert.equal(pick("12일 늦은 밤에 산책 2시간", [at("22:00", "22:30")], 120), "?"); // 자정은 넘지 않는다
  assert.equal(pick("12일 점심에 산책 40분", [at("12:00", "12:30")], 40), "12:30~13:10");

  const len = lengthOf("12일 7시 산책 2시간");
  assert.deepEqual(useLength({ ...p, time: "19:00" }, len), { ...p, title: "산책", time: "19:00", end_time: "21:00" });
  assert.equal(useLength({ ...p, time: "19:00", end_time: "20:00" }, len).end_time, "20:00"); // 끝을 썼으면 그대로
  assert.equal(useLength({ ...p, time: "23:00" }, len).end_time, "23:59");
  assert.equal(useLength(p, len).end_time, "?"); // 시작을 모르면 종일 그대로
  assert.equal(useLength(p, null), p);
});

test("매주 메모 → 팝업에 repeat, 저장하면 학기 끝까지 주마다 한 줄 (끄고 저장하면 하루만)", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  DB.sqlite
    .prepare(`INSERT INTO events (user_id, title, start, "end", source, ext_id) VALUES (?, '동아리', '2026-11-12T08:00:00+09:00', '2026-11-12T08:30:00+09:00', 'google', 'a')`)
    .run(user.id);
  const fetch = async () => aiReply({ kind: "schedule", title: "산책 2시간", time: "?", place: "?" });
  const now = new Date("2026-11-11T09:27:00+09:00"); // 수요일
  const popup = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, "매주 목요일마다 아침에 산책 2시간", now, { userId: user.id, fetch });
  assert.deepEqual(popup, { title: "산책", date: "2026-11-12", time: "08:30", end_time: "10:30", place: "?", by: "ai", free: "아침", guessed: ["time", "end_time"], repeat: { until: "2026-12-14" } });

  // AI 없이(규칙): 이름에서 '매주'·'마다'·'2시간'이 빠지고 끝 = 시작 + 2시간
  const rule = await suggestEvent({}, "매주 목요일마다 저녁 7시 산책 2시간", now);
  assert.deepEqual(rule, { title: "산책", date: "2026-11-12", time: "19:00", end_time: "21:00", place: "?", by: "rule", repeat: { until: "2026-12-14" } });
  assert.equal((await suggestEvent({}, "격주 목요일마다 저녁 7시 산책", now)).repeat, undefined);
  assert.equal((await suggestEvent({}, "목요일 저녁 7시 산책", now)).repeat, undefined);
  assert.deepEqual((await suggestEvent({}, "매주 화요일 18:00 주간 회의", now)).repeat, { until: "2026-12-14" }); // '00 주간'은 '2주마다'가 아니다
  // 종강 뒤(12/15~)에 쓴 매주 메모는 학기 끝이 지났으니 6주 뒤까지(term: false = 화면이 '(학기 끝)'을 안 붙임)
  assert.deepEqual((await suggestEvent({}, "매주 화요일마다 7시 운동", new Date("2026-12-20T10:00:00+09:00"))).repeat, { until: "2027-02-02", term: false });
  // 종강 날(12/14 월) 일정은 넣을 다음 주가 없어 되풀이를 묻지 않는다
  const last = await suggestEvent({}, "매주 월요일 7시 운동", new Date("2026-12-10T10:00:00+09:00"));
  assert.deepEqual([last.title, last.date, last.repeat], ["운동", "2026-12-14", undefined]);

  const env = { DB };
  const memo = (await call(env, user, "POST", "/api/memo", { text: "매주 목요일마다 저녁 7시 산책 2시간" })).body.memo;
  const saved = await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...rule, suggested: rule, repeat: true });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.repeat, 5);
  assert.equal(saved.body.ids.length, 5); // 되돌리기가 다섯 줄을 다 지울 수 있게
  assert.equal(saved.body.event.start, "2026-11-12T19:00:00+09:00");
  const rows = DB.sqlite.prepare(`SELECT start, "end", ext_id FROM events WHERE source = 'memo' ORDER BY start`).all();
  assert.deepEqual(rows.map((r) => r.start.slice(0, 16)), ["2026-11-12T19:00", "2026-11-19T19:00", "2026-11-26T19:00", "2026-12-03T19:00", "2026-12-10T19:00"]);
  assert.ok(rows.every((r) => r.end.slice(11, 16) === "21:00"));
  assert.deepEqual(rows.map((r) => r.ext_id), [`memo:${memo.id}`, ...[1, 2, 3, 4].map((n) => `memo:${memo.id}:w${n}`)]);
  // 메모 목록에는 한 줄, 첫 주 일정에 이어진다. 같은 저장을 다시 보내도 줄이 늘지 않는다
  const list = await call(env, user, "GET", "/api/memo");
  assert.deepEqual(list.body.memos.map((m) => m.event_id), [saved.body.event.id]);
  await call(env, user, "POST", `/api/memo/${memo.id}/save`, { ...rule, suggested: rule, repeat: true });
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events WHERE source = 'memo'").get().n, 5);
  // 종강 뒤 첫 날(12/22)의 매주 저장 = 첫 주 + 6주(전엔 학기 끝이 첫 날보다 앞이라 한 번만)
  const late = (await call(env, user, "POST", "/api/memo", { text: "[예시] 겨울 운동" })).body.memo;
  assert.equal((await call(env, user, "POST", `/api/memo/${late.id}/save`, { title: "운동", date: "2026-12-22", time: "19:00", end_time: "20:00", place: "?", repeat: true })).body.repeat, 7);

  // 체크를 끄고 저장(repeat 없음) → 하루만. popup을 그대로 펼쳐 보내도(repeat가 객체) 매주로 넣지 않는다
  const once = (await call(env, user, "POST", "/api/memo", { text: "매주 금요일마다 저녁 7시 독서" })).body;
  const one = await call(env, user, "POST", `/api/memo/${once.memo.id}/save`, { ...once.popup, suggested: once.popup });
  assert.equal(one.body.repeat, undefined);
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM events WHERE title = '독서'").get().n, 1);
});

test("일정 전에 끝낼 할 일(prep, 11-14 '여행 전 항공권·숙박은 여행까지 할 일'): 팝업에 실리고, 저장하면 마감 = 일정 시작(종일이면 전날 밤)", async () => {
  const w = (t) => findWhen(t, NOW);
  const text = "11월 20일 제주 여행, 그 전에 항공권이랑 숙소 예매";
  const ai = { kind: "schedule", title: "제주 여행", time: "?", place: "?", prep: [{ title: "항공권 예매", minutes: 30 }, { title: " ", minutes: 5 }, { title: "숙소 예매", minutes: 30 }] };
  const popup = mergePopup(text, w(text), ai, NOW);
  assert.deepEqual(popup.prep, [{ title: "항공권 예매", minutes: 30 }, { title: "숙소 예매", minutes: 30 }]); // 빈 이름은 버림
  assert.equal(mergePopup("내일 3시 스터디", w("내일 3시 스터디"), { kind: "schedule", title: "스터디", time: "15:00", place: "?" }, NOW).prep, undefined);

  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const { body } = await call(env, user, "POST", "/api/memo", { text });
  const allDay = await call(env, user, "POST", `/api/memo/${body.memo.id}/save`, { title: "제주 여행", date: "2026-11-20", time: "?", end_time: "?", place: "?", prep: popup.prep });
  assert.deepEqual(allDay.body.tasks.map((t) => [t.title, t.due, t.source]), [
    ["항공권 예매", "2026-11-19T23:59:00+09:00", "memo"],
    ["숙소 예매", "2026-11-19T23:59:00+09:00", "memo"],
  ]);
  // 시각 있는 일정(합주)은 시작 시각이 마감, 다시 저장해도 같은 줄
  const band = await call(env, user, "POST", "/api/memo", { text: "토요일 2시 합주 전에 2악장 연습" });
  const save = () => call(env, user, "POST", `/api/memo/${band.body.memo.id}/save`, { title: "합주", date: "2026-11-14", time: "14:00", place: "?", prep: [{ title: "2악장 연습", minutes: 60 }] });
  assert.deepEqual((await save()).body.tasks.map((t) => t.due), ["2026-11-14T14:00:00+09:00"]);
  await save();
  assert.equal(DB.sqlite.prepare("SELECT count(*) AS n FROM tasks WHERE title = '2악장 연습'").get().n, 1);
});

test("메모 길이로 모델 고르기(11-14): 짧은 메모는 빠른 모델, 120자 이상이거나 세 줄 이상인 메모는 똑똑한 모델", async () => {
  const models = [];
  const fetch = async (_u, init) => {
    const b = JSON.parse(init.body);
    models.push([b.model, b.max_tokens]);
    return aiReply({ kind: "note", title: "?", time: "?", place: "?" });
  };
  const env = { ANTHROPIC_API_KEY: "k", DB: fakeD1() };
  await suggestEvent(env, "내일 3시 스터디", NOW, { ctx: fakeCtx(), fetch });
  await suggestEvent(env, `다음주 할 것 정리: ${"과제 하나씩 끝내기 ".repeat(12)}`, NOW, { ctx: fakeCtx(), fetch });
  await suggestEvent(env, "장보기\n빨래\n방 청소", NOW, { ctx: fakeCtx(), fetch });
  assert.deepEqual(models, [
    ["claude-haiku-5-5", 320],
    ["claude-sonnet-5-5", 640],
    ["claude-sonnet-5-5", 640],
  ]);
  assert.equal(isLongMemo("짧은 메모"), false);
});

// 사람 11-15 16:49 "추천 시간대가 오전이 아닌 것 같은데"('월요일 오전에 국축연 전화해보기' → 추천이 오늘 16:50이었다)
test("할 일을 하기로 한 날·때(plan): 날짜·시간대·시각을 쓴 할 일은 그때, 마감 말이면 없음", () => {
  const now = new Date("2026-11-15T07:49:00Z"); // 일요일 16:49
  const plan = (t) => taskPlan(t, findWhen(t, now), now);
  assert.deepEqual(plan("월요일 오전에 국축연 전화해보기"), { date: "2026-11-16", from: 540, to: 720, said: "오전" });
  assert.deepEqual(plan("월요일에 국축연 전화하기"), { date: "2026-11-16" }); // 날짜만 = 그날 아무 때
  assert.deepEqual(plan("오전에 메일 보내기"), { date: "2026-11-16", from: 540, to: 720, said: "오전" }); // 오늘 오전은 지남 → 내일, '보내기'는 마감 말 아님
  assert.deepEqual(plan("저녁에 장보기"), { date: "2026-11-15", from: 1080, to: 1260, said: "저녁" });
  assert.equal(plan("월요일까지 보고서 제출"), null);
  assert.equal(plan("수업 전에 과제 출력"), null);
  assert.equal(plan("과제 내기"), null);
  assert.equal(plan("오늘 과제 하기"), null); // 오늘이고 때가 없으면 오늘 추천 그대로
  const text = "월요일 오전에 국축연 전화해보기";
  const popup = mergePopup(text, findWhen(text, now), null, now); // AI 없이 규칙만
  assert.equal(popup.kind, "task");
  assert.equal(popup.title, "국축연 전화해보기");
  assert.equal(popup.date, "2026-11-16");
  assert.deepEqual(popup.plan, { date: "2026-11-16", from: 540, to: 720, said: "오전" });
});

// 11-16 사람 "11시 빨래라고 하면 일정이 되고, 11시까지 빨래라고 하면 할 일이 돼. 모호함을 없애줘"
test("시각을 쓴 메모: 마감 말(까지·전에…)이 있으면 할 일, 없으면 일정 — AI가 반대로 답해도", () => {
  const now = new Date("2026-11-15T23:58:00Z"); // 월요일 08:58
  const pop = (t, kind) => mergePopup(t, findWhen(t, now), kind ? { kind, title: "?", time: "?", place: "?" } : null, now);
  const only = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
  const kindOf = (t, ai) => { const p = pop(t, ai); return p ? p.kind ?? "schedule" : null; };
  for (const ai of [null, "task", "schedule"]) {
    assert.equal(kindOf("11시 빨래", ai), "schedule", `11시 빨래 / AI ${ai}`);
    assert.equal(kindOf("11시까지 빨래", ai), "task", `11시까지 빨래 / AI ${ai}`);
    assert.equal(kindOf("11시 전에 빨래", ai), "task");
    assert.equal(kindOf("2시부터 4시까지 빨래", ai), "schedule"); // 범위의 까지는 시각 말
    assert.equal(kindOf("3~5시까지 실험", ai), "schedule"); // 시를 한 번만 쓴 범위도
    assert.equal(kindOf("내일 10시에 교수님께 전화", ai), "schedule");
    assert.equal(kindOf("금요일 23:59 마감 과제 제출", ai), "task");
  }
  assert.deepEqual(only(pop("11시 빨래"), ["date", "time", "end_time"]), { date: "2026-11-16", time: "11:00", end_time: "?" });
  assert.deepEqual(only(pop("11시까지 빨래"), ["kind", "title", "date", "time"]), { kind: "task", title: "빨래", date: "2026-11-16", time: "11:00" });
  assert.equal(kindOf("어제 11시에 빨래했다", "note"), null); // 그냥 메모는 그대로
});

test("종류 없는 AI 답은 규칙으로, AI가 나눈 일정 + 그 전에 할 일(prep)은 일정, 마감 말 · 줄임꼴 지난 일 · 숫자 속 쉼표, 밤을 넘는 끝", async () => {
  const pop = (t, ai = null) => mergePopup(t, findWhen(t, NOW), ai, NOW);
  assert.deepEqual(pick(pop("내일 3시 스터디", { title: "스터디", time: "15:00", place: "?" })), ["2026-11-10", "15:00"]); // kind · is_schedule 없음
  const band = pop("토요일 2시 합주 전에 2악장 연습", { kind: "schedule", title: "합주", time: "14:00", place: "?", prep: [{ title: "2악장 연습", minutes: 60 }] });
  assert.deepEqual([band.kind, band.title, band.prep.map((p) => p.title)], [undefined, "합주", ["2악장 연습"]]);
  assert.equal(pop("금요일 기한 보고서").kind, "task"); // AI 없이: '기한'·'전에'도 마감 말
  assert.equal(pop("내일 수업 전에 교수님께 메일").kind, "task");
  for (const t of ["5시에 친구 만났다", "3시에 영화 봤음"]) assert.equal(pop(t), null, t);
  assert.ok(pop("내일 3시 은행 갔다 오기")); // '갔다 오기'는 지난 일이 아니다
  const fee = await suggestEvent({}, "동아리 회비 10,000원 내기, 책 반납", NOW);
  assert.deepEqual([fee.title, fee.also.map((a) => a.title)], ["동아리 회비 10,000원 내기", ["책 반납"]]);
  const night = pop("토요일 밤 11시~1시 술자리");
  assert.deepEqual([night.date, night.time, night.end_time, night.end_date], ["2026-11-14", "23:00", "01:00", "2026-11-15"]);
});

test("24시는 그날 밤 12시(다음 날 0시), 이번 주의 지난 요일은 past, 전화번호는 장소가 아님", () => {
  const pop = (t, now = NOW) => mergePopup(t, findWhen(t, now), null, now);
  const due = pop("금요일 24시까지 보고서 제출");
  assert.deepEqual([due.kind, due.title, due.date, due.time], ["task", "보고서 제출", "2026-11-14", "00:00"]); // 목요일 밤이 아니다
  assert.deepEqual(pick(findWhen("수요일 24:00 마감 과제", NOW)), ["2026-11-12", "00:00"]);
  const wed = new Date("2026-11-11T10:00:00+09:00");
  assert.equal(findWhen("이번주 월요일 회의록 정리", wed).past, true); // 지난 날짜 팝업이 뜨지 않는다(밤 정리가 읽는다)
  assert.equal(findWhen("이번 주 금요일 회의", wed).past, false);
  assert.equal(findWhen("11/5 못 간 스터디 11/12로", wed).date, "2026-11-12");
  const phone = pop("내일 3시 집주인 010-1234-5678 전화");
  assert.deepEqual([phone.title, phone.place], ["집주인 010-1234-5678 전화", "?"]);
  assert.equal(pop("내일 3시 301-118 회의").place, "301-118");
});

// 11-16 사람 "리마인드는 하고 싶은 일정에만 … 팝업에서 바로 리마인드 할지 말지"
test("팝업 저장의 remind: 일정은 매주 줄까지, 할 일은 마감이 있을 때만, 틀린 값은 안 함", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: NOW }); // 예시 날짜(11/20)가 지난 날이 되지 않게
  const DB = fakeD1();
  const env = { DB };
  const user = addUser(DB);
  const memo = async (text) => (await call(env, user, "POST", "/api/memo", { text })).body;
  const ev = await memo("2026-11-20 14:00 301동 [예시] 발표 연습");
  const saved = await call(env, user, "POST", `/api/memo/${ev.memo.id}/save`, { ...ev.popup, remind: 30, repeat: true });
  assert.equal(saved.body.event.remind, 30);
  assert.deepEqual([...new Set(DB.sqlite.prepare("SELECT remind FROM events").all().map((r) => r.remind))], [30]); // 매주 줄도 같이
  const t = await memo("2026-11-20까지 [예시] 보고서 내기");
  assert.equal((await call(env, user, "POST", `/api/memo/${t.memo.id}/save`, { ...t.popup, remind: 60 })).body.task.remind, 60);
  const noDue = await memo("[예시] 책 반납하기");
  assert.equal((await call(env, user, "POST", `/api/memo/${noDue.memo.id}/save`, { kind: "task", title: "[예시] 책 반납하기", date: "?", time: "?", remind: 60 })).body.task.remind, null);
  const bad = await memo("2026-11-21 10:00 [예시] 면담");
  assert.equal((await call(env, user, "POST", `/api/memo/${bad.memo.id}/save`, { ...bad.popup, remind: 5000 })).body.event.remind, null);
});

// ── 번호 붙는 것(11-19 사람 "퀴즈가 지금까지 2개가 있었는데, 새로 추가하면 퀴즈 3이라고") ──

test("번호 없이 쓴 퀴즈·과제는 내 것 중 가장 큰 번호 + 1, 과목 낱말이 겹치면 그것만 센다", () => {
  const mine = ["퀴즈 1", "퀴즈2", "공수2 과제#1", "과제#2", "예시 실습 보고서"];
  assert.equal(numberTitle("예시과목 퀴즈", mine), "예시과목 퀴즈 3");
  assert.equal(numberTitle("Quiz", ["quiz 4", "퀴즈 1"]), "Quiz 5"); // 퀴즈 = quiz
  assert.equal(numberTitle("공수2 과제", mine), "공수2 과제 2"); // '공수2'가 든 과제만
  assert.equal(numberTitle("과제 제출", mine), "과제 3 제출");
  assert.equal(numberTitle("퀴즈 3 공부", mine), "퀴즈 3 공부"); // 번호를 썼으면 그대로
  assert.equal(numberTitle("실습", mine), "실습"); // 번호 붙은 실습이 없으면 그대로
  assert.equal(numberTitle("동아리 모임", mine), "동아리 모임");
  for (const t of ["실습실 청소", "과제를 제출", "과제하기"]) assert.equal(numberTitle(t, [...mine, "실습 2"]), t, t); // 낱말 속에 번호를 끼우지 않는다
  assert.equal(numberTitle("퀴즈", ["퀴즈 11월 공지", "퀴즈 1", "과제 11/20 마감"]), "퀴즈 2"); // 날짜 숫자는 번호가 아니다
});

test("메모 팝업: '25일 예시과목 퀴즈' → 내 할 일의 퀴즈 1·2를 보고 '퀴즈 3'", async () => {
  const DB = fakeD1();
  const user = addUser(DB);
  for (const t of ["퀴즈 1", "퀴즈2"]) DB.sqlite.prepare("INSERT INTO tasks (user_id, title, done, source) VALUES (?, ?, 1, 'etl')").run(user.id, t);
  DB.sqlite.prepare("INSERT INTO tasks (user_id, title, done, source, due) VALUES (?, '예시과목 퀴즈 7', 1, 'etl', '2026-04-20')").run(user.id); // 지난 학기 것은 세지 않는다
  const fetch = async () => aiReply({ kind: "task", title: "예시과목 퀴즈", date: "2026-11-25", time: "?", place: "?" });
  const p = await suggestEvent({ ANTHROPIC_API_KEY: "k", DB }, "25일 예시과목 퀴즈", NOW, { ctx: fakeCtx(), userId: user.id, fetch });
  assert.equal(p.title, "예시과목 퀴즈 3");
});
