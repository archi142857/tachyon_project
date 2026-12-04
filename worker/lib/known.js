// 아는 일정으로 팝업 채우기. AI를 부르지 않고 코드로만 한다(토큰 0). 쓰는 곳: worker/3_memo_popup.js
//
// 흐름: 팝업 이름에서 내 일정 이름을 찾는다(줄임말도: '공수2' = '공학수학 2')
//   1. 시각을 모르면: 그 이름의 되풀이 일정(수업 등)이 그날이나 같은 요일에 있을 때 그 시각·장소로 채운다 → popup.from
//   2. 메모에 '변경·옮김·미룸' 말이 있으면: 앞으로 올 한 번짜리 일정 가운데 옮길 것을 찾는다 → popup.change
//   3. 시각 없이 '늦은 밤'·'저녁' 같은 시간대만 썼으면: 그날 그 시간대에서 비어 있는 시간을 고른다 → popup.free (suggestFree)
//   4. '2시간'처럼 길이를 썼으면: 3에서 그 길이만큼 고르고, 시작만 아는 일정은 끝 = 시작 + 길이 (lengthOf, useLength)
// 1·2는 가장 닮은 것이 하나로 정해질 때만 쓴다(비기면 건드리지 않는다). 사용자는 팝업에서 보고 고칠 수 있다.

// '변경사항'·'짐 옮기기'·'옮기는'처럼 이름이나 다른 뜻으로 쓴 말은 뺀다('옮기기'는 '다음 주로 옮기기'처럼 '로' 뒤에서만)
export const CHANGE = /변경(?!\s*(?:사항|내역)|점)|바뀜|바뀌|바꿔|바꿈|옮김|(?<=로\s*)옮기기|옮기(?!기|러|는|고)|옮겨|미룸|미뤄|미루|연기됨|연기됐|연기되|당김|당겨/;
const CHANGE_WORDS = new RegExp(`\\s*(?:일정\\s*)?(?:(?:으로|로)\\s+)?\\S*(?:${CHANGE.source})\\S*`, "g");
const CHANGE_AT_END = new RegExp(`${CHANGE_WORDS.source}$`); // 이름 끝의 '(으)로 변경' 꼴만
const REGULAR = 3; // 같은 이름이 이만큼 있으면 되풀이 일정(수업·모임)

export const squeeze = (s) => s.replace(/[\s·ㆍ.,()[\]~-]/g, "").toLowerCase();

/** short가 full의 글자를 순서대로 골라 만든 말인가. 첫 글자는 같고 2글자 이상: '공수2' ↔ '공학수학2' */
export function abbreviates(short, full) {
  if (short.length < 2 || short[0] !== full[0]) return false;
  let i = 0;
  for (const ch of full) if (ch === short[i]) i++;
  return i === short.length;
}

const commonPrefix = (a, b) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
};

/**
 * 메모 낱말들이 일정 이름과 얼마나 닮았나 → [이름을 가리키는 글자 수, 나머지 낱말의 앞 글자 겹침, 이름을 덮은 비율].
 * 낱말을 이어 붙인 것이 이름의 줄임말이면 가리키는 것으로 본다. 안 닮았으면 null.
 * ponytail: 첫 글자가 같아야 해서 '수학 시험' → '공학수학 2'는 못 찾는다. 필요해지면 후보 이름을 AI에게 같이 보낸다.
 */
export function likeness(words, title) {
  const full = squeeze(title);
  const parts = title.split(/\s+/);
  const ws = words.map(squeeze);
  let best = null;
  for (let i = 0; i < words.length; i++) {
    if (ws[i] && ws[i][0] !== full[0]) continue; // 첫 글자가 다르면 여기서 시작하는 줄임말은 없다(기호뿐인 낱말은 다음 낱말이 첫 글자)
    // 이름보다 긴 이음은 줄임말이 될 수 없다 → 이름 길이까지만 이어 본다(긴 메모에서 낱말 수의 세제곱으로 늘지 않게)
    let end = i;
    for (let len = 0; end < words.length && len + ws[end].length <= full.length; end++) len += ws[end].length;
    for (let j = end; j > i; j--) {
      const run = ws.slice(i, j).join("");
      if (!abbreviates(run, full)) continue;
      const rest = [...words.slice(0, i), ...words.slice(j)];
      const overlap = Math.max(0, ...rest.flatMap((w) => parts.map((p) => commonPrefix(w, p))));
      const score = [run.length, overlap >= 2 ? overlap : 0, run.length / full.length];
      if (!best || compare(score, best) > 0) best = score;
      break; // 이 자리에서 가장 긴 것
    }
  }
  return best;
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** 가장 닮은 것 하나. 1등이 둘이면 null(헷갈리면 안 쓴다) */
function pickOne(words, items, titleOf) {
  const scored = items.map((it) => [likeness(words, titleOf(it)), it]).filter(([s]) => s);
  scored.sort((a, b) => compare(b[0], a[0]));
  if (!scored.length || (scored[1] && compare(scored[0][0], scored[1][0]) === 0)) return null;
  return scored[0][1];
}

const weekday = (date) => new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay();
const dayGap = (a, b) => Math.abs(Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`));
const clock = (iso) => (iso && iso.length > 10 ? iso.slice(11, 16) : null);

/**
 * @param popup  mergePopup이 만든 팝업 { title, date, time, end_time, place, by }
 * @param text   메모 원문
 * @param events 내 일정 줄들 [{ id, title, start, end, place }] (이미 옮긴 일정은 빼고)
 * @param today  "2026-11-10"
 */
export function useKnown(popup, text, events, today) {
  const moving = CHANGE.test(text);
  const out = { ...popup };
  // 이름 속 '변경' 말은 옮길 일정을 찾았을 때만 다 뺀다(bare). 못 찾으면 끝의 '(으)로 변경' 꼴만 뺀다
  const bare = moving ? popup.title.replace(CHANGE_WORDS, "").trim() || popup.title : popup.title;
  if (moving) out.title = popup.title.replace(CHANGE_AT_END, "").trim() || popup.title;
  const words = bare.split(/\s+/).filter(Boolean);
  if (out.title === "?" || !events.length) return out;

  const byTitle = new Map();
  for (const e of events) byTitle.set(e.title, [...(byTitle.get(e.title) ?? []), e]);
  const regular = [...byTitle.keys()].filter((t) => byTitle.get(t).length >= REGULAR);

  // 1. 되풀이 일정(수업)이 그날, 없으면 같은 요일에 있으면 그 시각·장소
  const name = pickOne(words, regular, (t) => t);
  if (name && out.time === "?") {
    const sameWeekday = byTitle.get(name).filter((e) => clock(e.start) && weekday(e.start) === weekday(out.date));
    const one = sameWeekday.sort((a, b) => dayGap(a.start, out.date) - dayGap(b.start, out.date))[0];
    if (one) {
      out.time = clock(one.start);
      out.end_time = clock(one.end) ?? "?";
      if (out.place === "?" && one.place) out.place = one.place;
      out.from = name;
    }
  }

  // 2. 옮길 일정: 앞으로 올 한 번짜리 일정
  if (moving) {
    const once = events.filter((e) => byTitle.get(e.title).length < REGULAR && e.start >= today);
    const target = pickOne(words, once, (e) => e.title);
    if (target) {
      out.title = bare;
      out.change = { id: target.id, title: target.title, start: target.start, remind: target.remind ?? null }; // remind = 그 일정에 걸어 둔 알림(팝업이 이어받는다)
      if (out.time === "?" && clock(target.start)) {
        out.time = clock(target.start); // 수업 날이 아니면 옛 시각 그대로
        out.end_time = clock(target.end) ?? "?";
      }
      if (out.place === "?" && target.place) out.place = target.place;
    }
  }
  return out;
}

// 시간대 말 → [시작 분, 끝 분]. 앞의 것이 먼저다('늦은 밤'이 '밤'보다 먼저). 낱말로 떨어져 있을 때만('밤샘'·'낮잠'·'군밤'은 아님).
// 뒤에 '엔'·'때'·'부터'·쉼표가 와도('저녁엔'·'점심때'), 날짜 말에 붙여 써도('오늘밤'·'토요일오후') 본다. '저녁까지'는 마감이라 아님
// ponytail: '새벽'은 사람마다 0시도 5시도 되어서 뺐다(종일로 남는다). 길이는 메모에 쓴 만큼(안 썼으면 1시간), 30분 칸.
const word = (w) => new RegExp(`(?:(?<![가-힣])|(?<=오늘|내일|모레|요일))(?:${w})(?=에|엔|쯤|때|부터|[\\s,.!?~)]|$)`);
const PARTS = [
  [word("늦은\\s*밤|밤\\s*늦게|심야|한밤중?"), 22 * 60, 24 * 60],
  [word("아침"), 8 * 60, 10 * 60],
  [word("오전"), 9 * 60, 12 * 60],
  [word("점심"), 12 * 60, 14 * 60],
  [word("낮"), 13 * 60, 17 * 60],
  [word("오후"), 13 * 60, 18 * 60],
  [word("저녁"), 18 * 60, 21 * 60],
  [word("밤"), 20 * 60, 24 * 60],
];
const SLOT = 60;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** 메모에 쓴 시간대 말 → { said, from, to }(분) 또는 null. 할 일을 언제 할지(3_memo_popup.js taskPlan, 11-15)에 쓴다 */
export function partWindow(text) {
  const hit = PARTS.find(([re]) => re.test(text));
  if (!hit) return null;
  const [re, from, to] = hit;
  return { said: re.exec(text)[0].replace(/\s+/g, " "), from, to };
}
const hhmm = (min) => (min >= 1440 ? "23:59" : `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);

/**
 * 시각을 모르는 팝업 + 메모의 시간대 말 → 그 시간대에서 내 일정과 안 겹치는 가장 이른 시간. 없으면 그대로(종일).
 * 1시간보다 길면 시작 뒤 1시간까지만 시간대 안이면 된다(아침 8~10시에 2시간 → 08:30~10:30도 됨). 자정은 넘지 않는다.
 * @param busy   그날 걸친 내 일정 [{ start, end }] (종일 일정은 막지 않는다, 끝을 모르면 1시간으로 본다)
 * @param nowIso "2026-11-10T21:40:00+09:00" — 오늘이면 지금 뒤에서만 고른다
 * @param minutes 길이(분). 메모에 길이를 썼으면 그 값(lengthOf)
 * @param part   메모에 시간대 말이 없을 때 AI가 고른 '그 일을 보통 하는 때'(합주 → 저녁, 11-15 사람 '오전/오후에 할만한 일')
 */
export function suggestFree(popup, text, busy, nowIso, minutes = SLOT, part) {
  if (popup.time !== "?") return popup;
  const written = PARTS.find(([re]) => re.test(text));
  const [re, from, to] = written ?? PARTS.find(([re]) => part && re.test(part)) ?? [];
  if (!re) return popup;
  const [said] = re.exec(written ? text : part);
  const day0 = Date.parse(`${popup.date}T00:00:00+09:00`);
  const spans = busy
    .filter((e) => e.start.length > 10)
    .map((e) => [(Date.parse(e.start) - day0) / 60000, e.end ? (Date.parse(e.end) - day0) / 60000 : (Date.parse(e.start) - day0) / 60000 + SLOT]);
  const nowMin = popup.date === nowIso.slice(0, 10) ? Number(nowIso.slice(11, 13)) * 60 + Number(nowIso.slice(14, 16)) : 0;
  for (let t = Math.max(from, Math.ceil(nowMin / 30) * 30); t + Math.min(minutes, SLOT) <= to && t + minutes <= 1440; t += 30) {
    if (spans.some(([s, e]) => s < t + minutes && e > t)) continue;
    const title = written ? popup.title.replace(new RegExp(`(?<![가-힣])${said}(?:에|엔|쯤에?|때|부터)?,?\\s*`), "").trim() || popup.title : popup.title; // AI 없이 뽑은 이름에 남은 '늦은 밤에'·'저녁엔'('오늘밤'처럼 붙은 것은 두어 '오늘빨래'가 되지 않게)
    return { ...popup, title, time: hhmm(t), end_time: hhmm(t + minutes), free: said, ...(written ? {} : { usual: true }) }; // usual = 메모엔 없고 AI가 '보통 하는 때'로 고름
  }
  return popup;
}

// 메모에 쓴 길이: '2시간' · '1시간 반' · '1.5시간' · '1시간 30분' · '40분'. '2시간 뒤'·'1시간 반 뒤'·'10분 전'·'3시 30분'(시각)은 길이가 아니다
// 끝의 '뒤·후' 보기는 '반'·'30분'·'정도'를 건너뛰고 본다(안 그러면 되돌아가 '1시간 30분 뒤'의 '1시간'만 길이로 읽는다)
const LENGTH =
  /(?<![\d.])(?:(\d{1,2})(\.5)?\s*시간(?:\s*(반|\d{1,2}\s*분))?|(?<!시\s*)(\d{2,3})\s*분)(?:\s*(?:동안|정도|짜리))?(?!\s*(?:(?:반|\d{1,2}\s*분|동안|정도|짜리)\s*)*(?:뒤|후|전|마다|씩|안에|이내|간격))/;

/** 메모에서 길이를 읽는다 → { minutes, said } 또는 null. 10분~12시간만('24시간 카페'는 아님) */
export function lengthOf(text) {
  const m = LENGTH.exec(text);
  if (!m) return null;
  const minutes = m[4] ? Number(m[4]) : Number(m[1]) * 60 + (m[2] ? 30 : 0) + (m[3] === "반" ? 30 : parseInt(m[3] ?? "0"));
  return minutes >= 10 && minutes <= 720 ? { minutes, said: m[0] } : null;
}

/** 길이를 쓴 메모: 이름에서 그 말을 빼고, 시작은 아는데 끝을 모르면 끝 = 시작 + 길이(자정을 넘으면 23:59) */
export function useLength(popup, len) {
  if (!len) return popup;
  const title = popup.title.replace(len.said, "").replace(/\s+/g, " ").trim() || popup.title;
  const end_time = popup.time !== "?" && popup.end_time === "?" ? hhmm(toMin(popup.time) + len.minutes) : popup.end_time;
  return { ...popup, title, end_time };
}
