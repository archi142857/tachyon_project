// news.js: 알림 글(안드로이드 · 서비스 워커와 같은 말) · 본 번호 · 처음 열 때 · 켜기 · 끄기(가짜 api · 가짜 플러그인). 과제 · 과목은 지어낸 예시다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('./api.js', () => ({ getNews: vi.fn(), saveNewsKinds: vi.fn(async (kinds) => ({ kinds })), getPushKey: vi.fn(), savePush: vi.fn(), dropPush: vi.fn(async () => ({ ok: true })) }));
const api = await import('./api.js');
const news = await import('./news.js');

beforeEach(() => {
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const N = (id, kind, o = {}) => ({ id, kind, title: `예시 과제 ${id}`, at: '2026-11-27T14:30:00+09:00', ...o });

describe('알림 글', () => {
  it('때 글: 날짜 · 시각 · 날짜만 · 한국 시각 글', () => {
    expect(news.whenText('2026-12-02T23:59:00+09:00')).toBe('12/2(수) 23:59');
    expect(news.whenText('2026-11-27T14:03')).toBe('11/27(금) 14:03');
    expect(news.whenText('2026-12-02')).toBe('12/2(수)');
    expect(news.whenText('2026-11-27T05:03:00Z')).toBe('11/27(금) 14:03');
    expect(news.whenText('')).toBe('');
  });

  it('종류마다 제목 · 본문(안드로이드 NewsCheck.textOf와 같게)', () => {
    expect(news.newsText(N(1, 'assignment', { due: '2026-12-04T23:59:00+09:00' }))).toEqual({ title: '새 과제', body: '예시 과제 1 · 마감 12/4(금) 23:59' });
    expect(news.newsText(N(2, 'due', { due: '2026-12-04T23:59:00+09:00', prev_due: '2026-12-02T23:59:00+09:00' }))).toEqual({ title: '마감이 바뀌었어요', body: '예시 과제 2 · 12/2(수) 23:59 → 12/4(금) 23:59' });
    expect(news.newsText(N(3, 'due', { due: '2026-12-10T23:59:00+09:00', prev_due: null })).body).toBe('예시 과제 3 · 마감 없음 → 12/10(목) 23:59');
    expect(news.newsText(N(4, 'submitted', { submitted_at: '2026-11-27T14:03' }))).toEqual({ title: '제출 확인 ✓', body: '예시 과제 4 · 11/27(금) 14:03 제출' });
    expect(news.newsText(N(5, 'missing')).title).toBe('마감이 지났는데 제출 기록이 없어요');
    expect(news.newsText(N(6, 'graded'))).toEqual({ title: '성적이 나왔어요', body: '예시 과제 6' });
    expect(news.newsText(N(7, 'file', { course: '예시 생물', title: '3주차.pdf' }))).toEqual({ title: '새 강의자료 · 예시 생물', body: '3주차.pdf' });
  });

  it('서비스 워커(public/sw.js)도 같은 머리 글을 쓴다', () => {
    const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    for (const [kind, head] of Object.entries(news.KIND_HEAD)) expect(sw).toContain(`${kind}: '${head}'`);
  });
});

describe('처음 열 때 · 본 번호', () => {
  it('이 기기에서 처음이면 지금까지는 본 것으로 · 다음부터 켠 종류의 새 것만', async () => {
    api.getNews.mockResolvedValueOnce({ news: [N(1, 'assignment'), N(2, 'file')], last: 2, kinds: ['assignment'], etl: true });
    expect((await news.freshNews()).fresh).toEqual([]);
    expect(news.seenNews()).toBe(2);
    api.getNews.mockResolvedValueOnce({ news: [N(3, 'file'), N(4, 'assignment')], last: 4, kinds: ['assignment'], etl: true });
    const r = await news.freshNews();
    expect(api.getNews).toHaveBeenLastCalledWith(2);
    expect(r.fresh.map((n) => n.id)).toEqual([4]);
    news.markSeen(1); // 뒤로 가지 않는다
    expect(news.seenNews()).toBe(2);
    news.forgetSeen();
    expect(news.seenNews()).toBe(null);
  });
});

describe('켜기 · 끄기', () => {
  it('앱: 종류를 적고 알림 권한을 묻고 지금까지는 건너뛰고 폰 알림 일을 켠다', async () => {
    const start = vi.fn(async () => ({ on: true }));
    const stop = vi.fn(async () => ({ on: false }));
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonNews: { start, stop }, LocalNotifications: { requestPermissions: async () => ({ display: 'granted' }) } } } });
    api.getNews.mockResolvedValue({ news: [], last: 9, kinds: [], etl: true });
    expect(await news.turnNewsOn(['submitted', 'due'])).toEqual({ kinds: ['submitted', 'due'], via: 'app', perm: true });
    expect(api.saveNewsKinds).toHaveBeenCalledWith(['submitted', 'due']);
    expect(start).toHaveBeenCalledWith({ after: 9 });
    expect(news.seenNews()).toBe(9);
    await news.turnNewsOff();
    expect(api.saveNewsKinds).toHaveBeenLastCalledWith([]);
    expect(stop).toHaveBeenCalled();
  });

  it('브라우저: 웹 푸시가 준비 전이면 열 때만(via open) · 권한을 안 주면 perm false', async () => {
    vi.stubGlobal('window', { PushManager: function () {}, Notification: {}, matchMedia: () => ({ matches: false }), navigator: {} });
    vi.stubGlobal('navigator', { serviceWorker: {}, userAgent: '예시 크롬' });
    vi.stubGlobal('Notification', { requestPermission: async () => 'denied' });
    api.getNews.mockResolvedValue({ news: [], last: 3, kinds: [], etl: true });
    api.getPushKey.mockResolvedValueOnce({ ready: false, key: null });
    expect((await news.turnNewsOn(['assignment'])).via).toBe('open');
    api.getPushKey.mockResolvedValueOnce({ ready: true, key: 'BEXAMPLE' });
    expect(await news.turnNewsOn(['assignment'])).toEqual({ kinds: ['assignment'], via: 'push', perm: false });
    expect(api.savePush).not.toHaveBeenCalled();
  });

  it('브라우저: 허락하면 받기를 만들어 서버에 보낸다', async () => {
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/example', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/example' }) };
    const subscribe = vi.fn(async () => sub);
    vi.stubGlobal('window', { PushManager: function () {}, Notification: {}, matchMedia: () => ({ matches: false }), navigator: {} });
    vi.stubGlobal('navigator', { userAgent: '예시 크롬', serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null, subscribe } }) } });
    vi.stubGlobal('Notification', { requestPermission: async () => 'granted' });
    vi.stubGlobal('atob', (b) => Buffer.from(b, 'base64').toString('binary'));
    api.getNews.mockResolvedValue({ news: [], last: 3, kinds: [], etl: true });
    api.getPushKey.mockResolvedValueOnce({ ready: true, key: 'BEXAMPLE' });
    expect((await news.turnNewsOn(['graded'])).perm).toBe(true);
    expect(subscribe.mock.calls[0][0].userVisibleOnly).toBe(true);
    expect(api.savePush).toHaveBeenCalledWith({ endpoint: 'https://fcm.googleapis.com/fcm/send/example' });
  });

  it('아이폰 사파리(홈 화면 앱 아님)는 웹 푸시를 묻지 않는다', async () => {
    vi.stubGlobal('window', { PushManager: function () {}, Notification: {}, matchMedia: () => ({ matches: false }), navigator: { standalone: false } });
    vi.stubGlobal('navigator', { serviceWorker: {}, userAgent: 'iPhone 예시' });
    api.getNews.mockResolvedValue({ news: [], last: 0, kinds: [], etl: true });
    expect((await news.turnNewsOn(['assignment'])).via).toBe('open');
    expect(api.getPushKey).not.toHaveBeenCalled();
  });
});
