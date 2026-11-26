// chatFind.js: 묶기(groupItems) · 찾은 목록 · 출처 줄, 그리고 가짜 TachyonChat 플러그인 · 가짜 api.js로 본 takeChats 흐름.
// 메시지 · 방 이름은 모두 지어낸 예시다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api.js', () => ({ findInChats: vi.fn() }));
const api = await import('./api.js');
const chat = await import('./chatFind.js');

const T0 = Date.parse('2026-11-26T19:40:00+09:00');
const MIN = 60 * 1000;
const msg = (id, text, at, o = {}) => ({ id, app: 'kakao', room: '예시 팀플방', group: true, text, at, ...o });
const popup = (date, o = {}) => ({ title: '예시 회의', date, time: '15:00', end_time: '16:00', place: '?', by: 'rule', ...o });

beforeEach(() => {
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** 안드로이드 ChatPlugin 흉내: 담긴 것 · 켜짐 · 지운 id */
function fakePlugin({ on = true, items = [] } = {}) {
  const queue = [...items];
  const calls = [];
  return {
    calls,
    queue,
    status: async () => ({ on, granted: true, notify: false, apps: ['kakao', 'sms'], count: queue.length, sdk: 34 }),
    list: async () => ({ items: queue.map((x) => ({ ...x })) }),
    remove: async ({ ids }) => {
      calls.push(['remove', ids]);
      for (const id of ids) queue.splice(queue.findIndex((x) => x.id === id), 1);
      return { count: queue.length };
    },
    set: async (v) => (calls.push(['set', v]), { on: v.on ?? on }),
  };
}

describe('같은 방에서 잇달아 온 메시지 묶기', () => {
  it('15분 안 · 같은 방이면 줄바꿈으로 잇고 시각은 마지막 메시지', () => {
    const g = chat.groupItems([msg('b', '3시 어때', T0 + 5 * MIN), msg('a', '내일 몇 시에 볼까', T0), msg('c', '좋아 301동', T0 + 30 * MIN)]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ key: 'a', ids: ['a', 'b'], text: '내일 몇 시에 볼까\n3시 어때', at: T0 + 5 * MIN, room: '예시 팀플방', group: true });
    expect(g[1]).toMatchObject({ key: 'c', ids: ['c'], at: T0 + 30 * MIN });
  });

  it('다른 방 · 다른 앱은 따로, 길면 새 묶음', () => {
    const g = chat.groupItems([
      msg('a', '내일 3시', T0),
      msg('b', '내일 4시', T0 + MIN, { room: '예시 동아리방' }),
      msg('c', '내일 5시', T0 + 2 * MIN, { app: 'sms', room: null, group: false }),
      msg('d', '가'.repeat(chat.MAX_TEXT), T0 + 3 * MIN),
    ]);
    expect(g.map((x) => x.ids)).toEqual([['a'], ['b'], ['c'], ['d']]);
    expect(g[3].text.length).toBe(chat.MAX_TEXT);
  });
});

describe('takeChats: 폰 안 → 서버 후보 → 찾은 목록', () => {
  it('꺼져 있거나 플러그인이 없으면 아무것도 안 보낸다', async () => {
    expect(await chat.takeChats(T0)).toBe(0);
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonChat: fakePlugin({ on: false, items: [msg('a', '내일 3시', T0)] }) } } });
    expect(await chat.takeChats(T0)).toBe(0);
    expect(api.findInChats).not.toHaveBeenCalled();
  });

  it('글 · 시각만 보내고(방 이름 없음), 찾은 것은 목록에, 보낸 것은 폰에서 지운다', async () => {
    const p = fakePlugin({ items: [msg('a', '내일 몇 시?', T0), msg('b', '3시 301동', T0 + MIN), msg('c', 'ㅋㅋ 오늘 점심 뭐 먹지', T0 + 2 * MIN, { room: '예시 동기방' })] });
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonChat: p } } });
    api.findInChats.mockResolvedValue({ found: [{ i: 0, popup: popup('2026-11-27') }] });
    expect(await chat.takeChats(T0 + 3 * MIN)).toBe(1);
    const sent = api.findInChats.mock.calls[0][0];
    expect(sent).toEqual([
      { text: '내일 몇 시?\n3시 301동', at: T0 + MIN },
      { text: 'ㅋㅋ 오늘 점심 뭐 먹지', at: T0 + 2 * MIN },
    ]);
    expect(JSON.stringify(sent)).not.toContain('예시 팀플방');
    expect(p.queue).toEqual([]);
    const list = chat.foundList(T0 + 3 * MIN);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ key: 'a', app: 'kakao', room: '예시 팀플방', text: '내일 몇 시?\n3시 301동', popup: { date: '2026-11-27' } });
  });

  it('8개씩 나눠 보내고, 서버가 실패하면 그 묶음부터는 폰에 남긴다', async () => {
    const items = Array.from({ length: 10 }, (_, k) => msg(`m${k}`, `내일 ${k + 1}시`, T0 + k * 20 * MIN));
    const p = fakePlugin({ items });
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonChat: p } } });
    api.findInChats.mockResolvedValueOnce({ found: [] }).mockRejectedValueOnce(Object.assign(new Error('잠시 후 다시'), { status: 429 }));
    await expect(chat.takeChats(T0 + 300 * MIN)).rejects.toThrow('잠시 후 다시');
    expect(api.findInChats.mock.calls[0][0]).toHaveLength(8);
    expect(p.queue.map((x) => x.id)).toEqual(['m8', 'm9']);
  });

  it('동시에 두 번 불러도 한 번만 돈다', async () => {
    const p = fakePlugin({ items: [msg('a', '내일 3시', T0)] });
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonChat: p } } });
    api.findInChats.mockResolvedValue({ found: [{ i: 0, popup: popup('2026-11-27') }] });
    const [x, y] = await Promise.all([chat.takeChats(T0), chat.takeChats(T0)]);
    expect([x, y]).toEqual([1, 1]);
    expect(api.findInChats).toHaveBeenCalledTimes(1);
  });

  it('chatOff: 폰 쪽을 끄고 찾은 목록도 지운다', async () => {
    const p = fakePlugin();
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonChat: p } } });
    chat.addFound([{ key: 'a', ids: ['a'], app: 'kakao', room: null, group: false, text: '내일 3시', at: T0 }], [{ i: 0, popup: popup('2026-11-27') }], T0);
    await chat.chatOff();
    expect(p.calls).toContainEqual(['set', { on: false }]);
    expect(chat.foundList(T0)).toEqual([]);
  });
});

describe('찾은 목록', () => {
  const g = (key, at = T0) => ({ key, ids: [key], app: 'kakao', room: '예시 팀플방', group: true, text: `${key} 내일 3시`, at });

  it('같은 묶음은 한 번만, 날짜가 지났거나 7일 지난 것은 빠진다', () => {
    expect(chat.addFound([g('a'), g('b')], [{ i: 0, popup: popup('2026-11-27') }, { i: 1, popup: null }, { i: 5, popup: popup('2026-11-27') }], T0)).toBe(1);
    expect(chat.addFound([g('a')], [{ i: 0, popup: popup('2026-11-27') }], T0)).toBe(0);
    chat.addFound([g('c')], [{ i: 0, popup: popup('2026-11-26', { kind: 'task' }) }], T0);
    expect(chat.foundList(T0).map((f) => f.key)).toEqual(['a', 'c']);
    // 다음 날: 어제가 마감인 할 일은 빠진다
    expect(chat.foundList(Date.parse('2026-11-27T08:00:00+09:00')).map((f) => f.key)).toEqual(['a']);
    // 8일 뒤: 다 빠진다
    expect(chat.foundList(T0 + 8 * 24 * 60 * MIN)).toEqual([]);
  });

  it('여러 날 일정은 끝 날짜로 보고, 날짜를 모르면 남긴다', () => {
    expect(chat.isPastPopup({ date: '2026-11-25', end_date: '2026-11-27' }, '2026-11-26')).toBe(false);
    expect(chat.isPastPopup({ date: '?' }, '2026-11-26')).toBe(false);
    expect(chat.isPastPopup({ date: '2026-11-25' }, '2026-11-26')).toBe(true);
  });

  it('dropFound는 그 하나만 뺀다', () => {
    chat.addFound([g('a'), g('b')], [{ i: 0, popup: popup('2026-11-27') }, { i: 1, popup: popup('2026-11-28') }], T0);
    chat.dropFound('a');
    expect(chat.foundList(T0).map((f) => f.key)).toEqual(['b']);
  });

  it('메모 글에는 앱 이름과 메시지만(방 이름 없음), 출처 줄에는 방 이름과 받은 때', () => {
    const f = { ...g('a'), text: '내일 3시 301동' };
    expect(chat.memoText(f)).toBe('[카카오톡] 내일 3시 301동');
    expect(chat.memoText({ ...f, app: 'zz' })).toBe('[메신저] 내일 3시 301동');
    expect(chat.sourceLine(f)).toBe('카카오톡 · 예시 팀플방 · 11/26(목) 19:40에 받음');
    expect(chat.sourceLine({ ...f, room: null, app: 'sms' })).toBe('문자 · 11/26(목) 19:40에 받음');
  });
});

describe('onAppBack', () => {
  it('창이 다시 보일 때 · 앱 resume 때 부르고, 그만 들으면 떼어 낸다', async () => {
    const listeners = new Map();
    const removed = [];
    let visible = 'visible';
    vi.stubGlobal('document', {
      get visibilityState() {
        return visible;
      },
      addEventListener: (k, f) => listeners.set(k, f),
      removeEventListener: (k) => listeners.delete(k),
    });
    let resume = null;
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: { addListener: (k, f) => ((resume = f), Promise.resolve({ remove: () => removed.push(k) })) } } } });
    const fn = vi.fn();
    const stop = chat.onAppBack(fn);
    listeners.get('visibilitychange')();
    visible = 'hidden';
    listeners.get('visibilitychange')();
    resume();
    expect(fn).toHaveBeenCalledTimes(2);
    stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(listeners.has('visibilitychange')).toBe(false);
    expect(removed).toEqual(['resume']);
  });
});
