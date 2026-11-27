// eTL 새 소식 · 제출 확인(11-27 사람 B-27 "알림 · 제출 확인"). 서버(worker/17_news.js)가 eTL을 받을 때 적은 소식을
//   안드로이드 앱 → 폰 알림(TachyonNews, app/android-native/.../news/, 30분쯤마다 확인)
//   브라우저(PC · 안드로이드 크롬 · 아이폰 홈 화면 앱) → 웹 푸시(서비스 워커 web/public/sw.js — 서버에 VAPID 비밀값이 있을 때만)
//   앱 · 사이트를 열 때 → 대시보드 'eTL 새 소식 N개'(Dashboard.jsx) · 소식 창(NewsSheet.jsx)
// 알림으로 받을 종류는 서버에(내 설정 NewsRow.jsx가 고름, 기본 없음 — 알림은 사람이 켠 것만, 11-16).
// 글은 안드로이드 NewsCheck.kt textOf · sw.js newsText와 같은 말로 맞춘다.
import * as api from './api.js';
import { kst, WEEKDAYS } from './time.js';

export const KIND_HEAD = {
  assignment: '새 과제',
  due: '마감이 바뀌었어요',
  submitted: '제출 확인 ✓',
  missing: '제출 기록이 없어요',
  graded: '성적이 나왔어요',
  notice: '새 공지',
  file: '새 강의자료',
};
/** 내 설정에서 고르는 이름(순서 = 서버 KINDS) */
export const KIND_CHIP = { assignment: '새 과제', due: '마감 바뀜', submitted: '제출 확인', missing: '안 낸 과제', graded: '성적', notice: '새 공지', file: '새 강의자료' };
export const DEFAULT_KINDS = ['assignment', 'due', 'submitted', 'missing', 'graded']; // 공지 · 자료는 많아서 처음엔 끔
export const SEEN_KEY = 'tachyon_news_seen';

const plugins = () => (typeof window === 'undefined' ? null : window.Capacitor?.Plugins ?? null);
export const canNativeNews = () => Boolean(plugins()?.TachyonNews);

/** '2026-12-02T23:59:00+09:00' · '2026-11-27T14:03'(한국 시각) → '12/2(수) 23:59', 날짜만이면 '12/2(수)' */
export function whenText(iso) {
  if (!iso || iso.length < 10) return iso || '';
  const dateOnly = iso.length < 16;
  const t = Date.parse(dateOnly ? `${iso.slice(0, 10)}T00:00:00+09:00` : /[+-]\d\d:\d\d$|Z$/.test(iso) ? iso : `${iso.slice(0, 16)}:00+09:00`);
  if (!Number.isFinite(t)) return iso;
  const p = kst(t);
  const two = (n) => String(n).padStart(2, '0');
  const day = `${p.m}/${p.d}(${WEEKDAYS[p.wd]})`;
  return dateOnly ? day : `${day} ${two(p.h)}:${two(p.min)}`;
}

/** 소식 하나 → { title, body }(폰 알림 · 소식 창이 같이 쓴다) */
export function newsText(n) {
  const head = KIND_HEAD[n.kind] ?? 'eTL 새 소식';
  const name = n.title || '?';
  switch (n.kind) {
    case 'assignment':
      return { title: head, body: n.due ? `${name} · 마감 ${whenText(n.due)}` : name };
    case 'due':
      return { title: head, body: `${name} · ${n.prev_due ? whenText(n.prev_due) : '마감 없음'} → ${n.due ? whenText(n.due) : '마감 없음'}` };
    case 'submitted':
      return { title: head, body: n.submitted_at ? `${name} · ${whenText(n.submitted_at)} 제출` : name };
    case 'missing':
      return { title: `마감이 지났는데 ${head}`, body: name };
    case 'notice':
    case 'file':
      return { title: n.course ? `${head} · ${n.course}` : head, body: name };
    default:
      return { title: head, body: name };
  }
}

// ── 본 소식(이 기기) ──

export function seenNews() {
  try {
    const v = localStorage.getItem(SEEN_KEY);
    return v === null ? null : Number(v) || 0;
  } catch {
    return null;
  }
}

export function markSeen(id) {
  try {
    if (id > (seenNews() ?? -1)) localStorage.setItem(SEEN_KEY, String(id));
  } catch {
    // 저장이 막힌 브라우저 — 다음에 또 보일 뿐
  }
}

export function forgetSeen() {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // 위와 같음
  }
}

/**
 * 화면을 열 때: 켠 종류의 안 본 소식 → { fresh: [...], last, kinds }. 이 기기에서 처음이면(본 번호 없음) 지금까지는 본 것으로 적고 빈 목록
 * — 처음 열자마자 지난 소식이 몰려 뜨지 않게
 */
export async function freshNews() {
  const seen = seenNews();
  const r = await api.getNews(seen ?? 0);
  if (seen === null) {
    markSeen(r.last);
    return { fresh: [], last: r.last, kinds: r.kinds, etl: r.etl };
  }
  const kinds = new Set(r.kinds);
  return { fresh: r.news.filter((n) => kinds.has(n.kind)), last: r.last, kinds: r.kinds, etl: r.etl };
}

// ── 브라우저 알림(웹 푸시) ──

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** 아이폰 · 아이패드는 사파리 '홈 화면에 추가'로 연 Tachyon만 웹 푸시를 받는다 */
export const iosNeedsHome = () =>
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);

const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscribeHere(key) {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await api.savePush(sub.toJSON());
}

async function unsubscribeHere() {
  const reg = await navigator.serviceWorker?.getRegistration?.();
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  await api.dropPush(sub.endpoint).catch(() => null);
  await sub.unsubscribe().catch(() => null);
}

/** 이 브라우저가 지금 웹 푸시를 받나 */
export async function pushOnHere() {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return Boolean(await reg?.pushManager?.getSubscription());
}

// ── 켜기 · 끄기 ──

/**
 * 켜기(종류 바꾸기도): 종류를 서버에 적고, 이 기기에서 받을 길을 연다 → { kinds, via: 'app' | 'push' | 'open', perm? }
 * via 'open' = 알림 길이 없음(웹 푸시 준비 전 · 지원 안 함) → 앱 · 사이트를 열 때만 보여 준다. perm false = 알림 권한을 안 줌
 */
export async function turnNewsOn(kinds) {
  const { kinds: saved } = await api.saveNewsKinds(kinds);
  const { last } = await api.getNews(1e12); // 마지막 번호만(지금까지 소식은 알리지 않게)
  markSeen(last);
  if (canNativeNews()) {
    const ln = plugins()?.LocalNotifications;
    const perm = ln ? (await ln.requestPermissions().catch(() => null))?.display : 'granted';
    await plugins().TachyonNews.start({ after: last });
    return { kinds: saved, via: 'app', perm: perm === 'granted' };
  }
  const push = pushSupported() && !iosNeedsHome() ? await api.getPushKey().catch(() => null) : null;
  if (!push?.ready) return { kinds: saved, via: 'open' };
  const perm = await Notification.requestPermission().catch(() => 'denied');
  if (perm !== 'granted') return { kinds: saved, via: 'push', perm: false };
  await subscribeHere(push.key);
  return { kinds: saved, via: 'push', perm: true };
}

/** 끄기: 종류를 비우고 이 기기의 받을 길을 닫는다(다른 기기의 웹 푸시는 서버가 종류를 보고 보내지 않는다) */
export async function turnNewsOff() {
  await api.saveNewsKinds([]);
  if (canNativeNews()) await plugins().TachyonNews.stop().catch(() => null);
  else await unsubscribeHere().catch(() => null);
}

/** 로그아웃 · 계정 지우기: 이 기기의 받을 길만 닫는다(서버 설정은 그 계정 것이라 그대로 · 계정 지우기는 서버가 지움) */
export async function forgetNewsHere() {
  forgetSeen();
  if (canNativeNews()) await plugins().TachyonNews.stop().catch(() => null);
  else await unsubscribeHere().catch(() => null);
}
