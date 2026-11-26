// 메신저에서 일정 찾기(11-26 사람 "카톡 같은 거 자동으로 켜놓으면 수집하게 못하나? 설정으로 켜거나 끌 수 있게 하고").
//
// 흐름: 안드로이드 앱(app/android-native/.../chat/)이 폰 알림에서 날짜·시각·마감 말이 있는 메시지만 폰 안에 담는다
//   → 앱을 열거나 돌아올 때(takeChats) 같은 방에서 잇달아 온 것을 묶어(groupItems) 글 · 받은 시각만 서버에 보낸다(POST /api/chat/find, 저장 안 함)
//   → 후보(메모 팝업과 같은 모양)를 이 기기에 적어 두고(찾은 목록, localStorage) 폰 안 것은 지운다
//   → 대시보드 머리 줄 '메신저 N'을 누르면 하나씩 메모 팝업으로 보인다. '저장'을 누를 때 처음으로 메모를 넣고(memoText) 메모 팝업과 같은 길로 저장한다.
// 방 이름 · 보낸 사람 이름은 서버로 보내지 않는다(이 기기 화면의 출처 줄에만, sourceLine). 브라우저 · 아이폰에는 없다(canChat).
import * as api from './api.js';
import { kst, toKstIso, WEEKDAYS } from './time.js';

const plugin = () => (typeof window === 'undefined' ? null : window.Capacitor?.Plugins?.TachyonChat ?? null);
export const canChat = () => Boolean(plugin());

/** 고를 수 있는 앱(순서 = 내 설정 단추 순서). 이름은 안드로이드 ChatStore.APPS와 같아야 한다 */
export const APP_NAMES = {
  kakao: '카카오톡',
  sms: '문자',
  everytime: '에브리타임',
  slack: '슬랙',
  discord: '디스코드',
  teams: '팀즈',
  telegram: '텔레그램',
  line: '라인',
  instagram: '인스타그램',
};
export const FOUND_KEY = 'tachyon_chat_found';
export const GAP_MS = 15 * 60 * 1000; // 같은 방에서 이 안에 잇달아 온 메시지는 하나로 읽는다('몇 시?' → '3시')
export const MAX_TEXT = 600; // 서버 worker/16_chat.js MAX_TEXT와 같게
const BATCH = 8; // 서버 MAX_ITEMS
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FOUND = 30;

/**
 * 앱 · 창으로 돌아올 때(폰 설정에서 돌아옴 · 다른 앱에서 돌아옴) fn. 창이 다시 보임(visibilitychange) + 앱의 'resume'(Capacitor App) 둘 다 듣는다
 * — 웹뷰에 따라 한쪽만 올 수 있어서. 둘 다 오면 두 번 부른다(takeChats는 겹치지 않고, 상태 읽기는 두 번이어도 된다). 그만 들을 때 부를 함수를 돌려준다
 */
export function onAppBack(fn) {
  const seen = () => document.visibilityState === 'visible' && fn();
  document.addEventListener('visibilitychange', seen);
  const app = typeof window === 'undefined' ? null : window.Capacitor?.Plugins?.App;
  const handle = app?.addListener ? Promise.resolve(app.addListener('resume', fn)).catch(() => null) : null;
  return () => {
    document.removeEventListener('visibilitychange', seen);
    handle?.then((h) => h?.remove?.());
  };
}

export const chatStatus = () => plugin().status();
export const setChat = (v) => plugin().set(v);
export const openAccess = () => plugin().openAccess();
export const openAppInfo = () => plugin().openAppInfo();

/** 로그아웃 · 계정 지우기: 끄고(폰 안에 담긴 것도 지워짐) 찾은 목록도 지운다 — 다음 계정에 이어지지 않게 */
export function chatOff() {
  writeFound([]);
  return plugin()?.set({ on: false }).catch(() => null) ?? Promise.resolve(null);
}

/**
 * 폰 안에 담긴 메시지([{ id, app, room, group, text, at }]) → 묶음([{ key, ids, app, room, group, text, at }]).
 * 같은 앱 · 같은 방에서 GAP_MS 안에 잇달아 온 것은 줄바꿈으로 이어 붙인다(MAX_TEXT를 넘으면 새 묶음). at = 묶음의 마지막 메시지 시각.
 */
export function groupItems(items) {
  const out = [];
  const last = new Map(); // 앱 · 방 → 그 방의 마지막 묶음
  for (const it of [...items].filter((x) => x?.text).sort((a, b) => a.at - b.at)) {
    const k = `${it.app}\u0000${it.room ?? ''}`;
    const g = last.get(k);
    if (g && it.at - g.at <= GAP_MS && g.text.length + 1 + it.text.length <= MAX_TEXT) {
      g.text += `\n${it.text}`;
      g.ids.push(it.id);
      g.at = it.at;
      continue;
    }
    const ng = { key: it.id, ids: [it.id], app: it.app, room: it.room ?? null, group: Boolean(it.group), text: it.text.slice(0, MAX_TEXT), at: it.at };
    out.push(ng);
    last.set(k, ng);
  }
  return out;
}

let taking = null;
/**
 * 앱을 열 때 · 돌아올 때: 담긴 것 → 서버 후보 → 찾은 목록. 새로 찾은 수를 돌려준다(꺼져 있거나 없으면 0).
 * 서버에 못 보내면(인터넷 · 10분 한도) 그 묶음부터는 폰 안에 그대로 두고 다음에 다시. 동시에 두 번 돌지 않는다.
 */
export function takeChats(now = Date.now()) {
  if (!plugin()) return Promise.resolve(0);
  taking ??= runTake(now).finally(() => {
    taking = null;
  });
  return taking;
}

async function runTake(now) {
  const p = plugin();
  const st = await p.status();
  if (!st?.on) return 0;
  const { items = [] } = await p.list();
  const groups = groupItems(items);
  let added = 0;
  for (let k = 0; k < groups.length; k += BATCH) {
    const part = groups.slice(k, k + BATCH);
    const { found = [] } = await api.findInChats(part.map((g) => ({ text: g.text, at: g.at })));
    added += addFound(part, found, now);
    await p.remove({ ids: part.flatMap((g) => g.ids) });
  }
  return added;
}

// ── 찾은 목록(이 기기에만) ──

function readFound() {
  try {
    const list = JSON.parse(localStorage.getItem(FOUND_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeFound(list) {
  try {
    if (list.length) localStorage.setItem(FOUND_KEY, JSON.stringify(list));
    else localStorage.removeItem(FOUND_KEY);
  } catch {
    // 저장소가 막힌 브라우저 — 이번만 보이고 잊는다
  }
}

/** 서버 답 found([{ i, popup }], i = part 안 번호) → 찾은 목록에 더한 수. 같은 묶음은 두 번 넣지 않는다 */
export function addFound(part, found, now = Date.now()) {
  const list = foundList(now);
  const have = new Set(list.map((f) => f.key));
  let n = 0;
  for (const { i, popup } of found ?? []) {
    const g = part[i];
    if (!g || !popup || have.has(g.key)) continue;
    have.add(g.key);
    list.push({ key: g.key, app: g.app, room: g.room, group: g.group, text: g.text, at: g.at, popup });
    n++;
  }
  writeFound(list.slice(-MAX_FOUND));
  return n;
}

/** 지난 일정·할 일: 날짜를 아는데 오늘보다 앞(서버 worker/16_chat.js isPast와 같게) */
export function isPastPopup(popup, today) {
  const day = popup?.end_date && popup.end_date !== '?' ? popup.end_date : popup?.date;
  return Boolean(day && day !== '?' && day < today);
}

/** 아직 고르지 않은 후보(오래된 것부터). 7일 지났거나 날짜가 지난 것은 빼고 적어 둔다 */
export function foundList(now = Date.now()) {
  const list = readFound();
  const today = toKstIso(now).slice(0, 10);
  const keep = list.filter((f) => f?.key && f.popup && now - f.at < KEEP_MS && !isPastPopup(f.popup, today));
  if (keep.length !== list.length) writeFound(keep);
  return keep;
}

export function dropFound(key) {
  writeFound(readFound().filter((f) => f.key !== key));
}

/** '저장'을 누를 때 넣는 메모 글: 앱 이름 + 메시지 글(방 · 보낸 사람 이름은 넣지 않는다). 메모는 1000자까지 */
export function memoText(f) {
  return `[${APP_NAMES[f.app] ?? '메신저'}] ${f.text}`.slice(0, 1000);
}

/** 팝업 위 출처 줄: '카카오톡 · 캡스톤 팀플 · 11/26(목) 19:40에 받음'(방 이름은 이 기기 화면에만) */
export function sourceLine(f) {
  const p = kst(f.at);
  const two = (n) => String(n).padStart(2, '0');
  return [APP_NAMES[f.app] ?? '메신저', f.room, `${p.m}/${p.d}(${WEEKDAYS[p.wd]}) ${two(p.h)}:${two(p.min)}에 받음`].filter(Boolean).join(' · ');
}
