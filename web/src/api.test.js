// api.js: 서버 오류를 화면 글로 바꾸는 곳(11-12 서버 쪽지 1104 — 로그인 오류 db_limit·server, 503 { error, code })
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB_LIMIT_TEXT, OFFLINE_TEXT, SIGNED_OUT, getMe, getTogether, loginErrorText } from './api.js';

const answer = (status, body) => vi.fn(async () => new Response(body === undefined ? 'x' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('로그인 오류 글', () => {
  it('저장소 한도(db_limit)·서버 문제(server)는 알아듣는 글로', () => {
    expect(loginErrorText('db_limit')).toBe('오늘 서버 사용량을 다 썼어요. 09:00부터 다시 이용할 수 있어요');
    expect(loginErrorText('server')).toMatch(/잠시 후/);
    expect(loginErrorText('denied')).toMatch(/취소했어요/);
    expect(loginErrorText('state')).toBe('로그인하지 못했어요. 다시 시도해 주세요');
    expect(loginErrorText('email')).toMatch(/다른 계정으로/); // 같은 계정으로 다시 해도 또 막힌다
    expect(loginErrorText(null)).toBeNull();
  });
});

describe('API 오류 글', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('503 db_limit은 어디서나 같은 글(로그인 화면과 같게), code도 넘긴다', async () => {
    vi.stubGlobal('fetch', answer(503, { error: '오늘 서버가 쓸 수 있는 저장소 읽기 양을 다 썼어요. 한국 시각 오전 9시에 다시 돼요', code: 'db_limit' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 503, code: 'db_limit', message: DB_LIMIT_TEXT });
  });

  it('503 db_busy는 서버 안내 글 그대로', async () => {
    vi.stubGlobal('fetch', answer(503, { error: '서버 저장소가 잠깐 바빠요. 잠시 뒤 다시 해 주세요', code: 'db_busy' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 503, code: 'db_busy', message: '서버 저장소가 잠깐 바빠요. 잠시 뒤 다시 해 주세요' });
  });

  it('503 준비 중(code 없음)도 서버 문장 그대로', async () => {
    vi.stubGlobal('fetch', answer(503, { error: '같이 쓰기를 준비 중이에요' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 503, code: null, message: '같이 쓰기를 준비 중이에요' });
  });

  it('500이나 글이 없는 503은 한 줄 안내만', async () => {
    vi.stubGlobal('fetch', answer(500, { error: '서버에서 오류가 났다' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 500, message: '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요' });
    vi.stubGlobal('fetch', answer(503));
    await expect(getTogether()).rejects.toMatchObject({ status: 503, message: '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요' });
  });

  it('502는 서버가 일부러 보낸 안내 그대로(지금 정리 · eTL), JSON이 아닌 502는 한 줄 안내', async () => {
    vi.stubGlobal('fetch', answer(502, { error: 'eTL에 닿지 못했어요. 잠시 뒤 다시 해 주세요' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 502, message: 'eTL에 닿지 못했어요. 잠시 뒤 다시 해 주세요' });
    vi.stubGlobal('fetch', answer(502));
    await expect(getTogether()).rejects.toMatchObject({ status: 502, message: '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요' });
  });

  it('4xx는 서버 문장 그대로', async () => {
    vi.stubGlobal('fetch', answer(400, { error: '그룹 이름을 적어 주세요' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 400, message: '그룹 이름을 적어 주세요' });
  });

  it('200인데 JSON이 아니면(와이파이 로그인 화면 등) 영어 SyntaxError 대신 한 줄 안내', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>로그인</html>', { status: 200 })));
    await expect(getTogether()).rejects.toThrow('서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요');
  });

  it('쓰는 도중 401이면 화면 전체를 로그인으로(앱 열 때의 getMe만 빼고), 기기가 오프라인이면 인터넷 글', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', answer(401, { error: '로그인이 필요해요' }));
    await expect(getTogether()).rejects.toMatchObject({ status: 401, message: '로그인이 필요해요' });
    expect(dispatchEvent.mock.calls.map(([e]) => e.type)).toEqual([SIGNED_OUT]);
    await expect(getMe()).rejects.toMatchObject({ status: 401 });
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(getTogether()).rejects.toMatchObject({ offline: true, message: OFFLINE_TEXT });
  });
});

describe('앱 위젯 다시 받기(11-15)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('할 일을 바꾸면 잇따라 바꿔도 1.5초 뒤 한 번, 읽기만 하면 안 부른다', async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => {});
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonWidget: { refresh } } } });
    vi.stubGlobal('fetch', answer(200, { task: {}, tasks: [] }));
    const api = await import('./api.js');
    await api.updateTask(1, { done: true });
    await api.updateTask(2, { done: true });
    vi.advanceTimersByTime(1500);
    expect(refresh).toHaveBeenCalledTimes(1);
    // 읽기(GET)는 따로: 1.5초 안에 합쳐지면 잘못 불러도 1번이라 못 잡는다
    await api.getTasks();
    vi.advanceTimersByTime(1500);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('바뀐 게 없는 답(구글 changed 0 · 폰 일정 unchanged · TT Wizard 살펴보기)은 안 부르고, 폰 일정이 바뀌면 부른다', async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => {});
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonWidget: { refresh } } } });
    const api = await import('./api.js');
    vi.stubGlobal('fetch', answer(200, { linked: true, changed: 0 }));
    await api.syncGcal();
    vi.stubGlobal('fetch', answer(200, { ok: true, count: 2, same: 2, unchanged: true }));
    await api.sendDeviceEvents([]);
    vi.stubGlobal('fetch', answer(200, { classes: [] }));
    await api.ttwizardPreview('예시 링크');
    vi.advanceTimersByTime(1500);
    expect(refresh).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', answer(200, { ok: true, count: 2, same: 1 }));
    await api.sendDeviceEvents([]);
    vi.advanceTimersByTime(1500);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('긴 기간 일정은 62일씩 나눠 받는다(11-20 컴퓨터 7일 보기가 비던 것)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('63일 → 두 번, 걸친 일정은 한 번만', async () => {
    const asked = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const q = new URL(url, 'http://x').searchParams;
      asked.push([q.get('from'), q.get('to')]);
      // 서버처럼 기간과 겹치는 것을 준다: 둘째 조각에는 첫 조각에서 시작한 여러 날 일정도 온다
      const all = [
        { id: 1, title: '예시 여행', start: '2026-12-20', end: '2026-12-24' },
        { id: 2, title: '예시 수업', start: '2026-12-22T09:00:00+09:00', end: '2026-12-22T10:00:00+09:00' },
      ];
      const events = all.filter((e) => e.start.slice(0, 10) < q.get('to') && (e.end || e.start).slice(0, 10) >= q.get('from'));
      return new Response(JSON.stringify({ ok: true, events }), { status: 200 });
    }));
    const { getEvents } = await import('./api.js');
    const { events } = await getEvents('2026-10-20T15:00:00.000Z', 63);
    expect(asked).toEqual([['2026-10-21', '2026-12-22'], ['2026-12-22', '2026-12-23']]);
    expect(events.map((e) => e.id).sort()).toEqual([1, 2]);
  });
});

describe('저장이 막힌 브라우저 · 답이 없는 서버(11-22)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('첫 설정 넘기기 · TT Wizard · 초대 주소는 이 창 메모리에 둔다(곧바로 다시 묻는 getMe가 첫 설정을 또 열지 않게)', async () => {
    const no = () => {
      throw new Error('막힘');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
    vi.stubGlobal('sessionStorage', { getItem: no, setItem: no, removeItem: no });
    vi.stubGlobal('window', { history: { replaceState: () => {} } });
    vi.stubGlobal('fetch', answer(200, { user: { id: 7 }, needsSetup: true }));
    const api = await import('./api.js');
    api.markSetupSkipped(7);
    expect((await api.getMe()).setup_done).toBe(true);
    api.catchTtwLink({ hash: '#ttw=zExample1', pathname: '/', search: '' }); // 예시 글
    expect(api.takeTtwLink()).toBe('#ttw=zExample1');
    expect(api.takeTtwLink()).toBeNull(); // 한 번만 꺼낸다
    api.catchJoinLink({ search: '?join=example1', pathname: '/', hash: '' });
    expect(api.takeJoinLink()).toBe('example1');
  });

  it('답이 안 오면 끊고 연결 실패 글로(기본 30초, 서버 AI가 2분까지 도는 지금 정리는 3분)', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    vi.stubGlobal('fetch', vi.fn(async (url, { signal }) => {
      signal?.throwIfAborted(); // signal을 안 넘기면 답이 와서 아래 rejects가 깨진다
      return new Response('{}');
    }));
    const api = await import('./api.js');
    await expect(api.getTogether()).rejects.toMatchObject({ offline: true, message: api.SERVER_DOWN_TEXT });
    await expect(api.tidyNow()).rejects.toMatchObject({ offline: true });
    expect(timeout.mock.calls).toEqual([[30000], [180000]]);
  });
});

describe('예시 모드 고치기도 서버 모양 { task } · { event }(일정 옮기기 되돌리기가 event.id를 쓴다)', () => {
  it('옮긴 일정 · 끝낸 할 일을 그 모양으로 주고, 끝낸 할 일은 끝낸 시각과 함께', async () => {
    const api = await import('./api.js');
    api.startExample();
    try {
      const { event } = await api.createEvent({ title: '예시 일정', start: '2026-11-24T10:00:00+09:00' });
      const moved = await api.updateEvent(event.id, { start: '2026-11-24T11:00:00+09:00' });
      expect(moved.event).toMatchObject({ id: event.id, start: '2026-11-24T11:00:00+09:00' });
      const { task } = await api.createTask({ title: '예시 할 일' });
      const done = await api.setTaskDone(task.id, true);
      expect(done.task).toMatchObject({ id: task.id, done: 1 });
      expect(done.task.done_at).toMatch(/\+09:00$/);
      expect((await api.getDoneTasks()).tasks[0].id).toBe(task.id);
      expect(await api.deleteEvent(event.id)).toMatchObject({ ok: true, ids: [event.id], hidden: [], restored: false }); // 가려 둔 옛 일정이 없으면 되돌리기를 그대로 둔다
    } finally {
      await api.logout(); // 예시를 끝내 다른 시험에 남지 않게
    }
  });
});

describe('예시 모드 반복 일정 지우기 · 메모 "…일정에서 지우기"(12-04)', () => {
  it('묶음 크기 · 이 일정부터 지우기 · 캘린더 일정은 가리기와 다시 보이기 · 지우기 팝업', async () => {
    const api = await import('./api.js');
    vi.useFakeTimers({ toFake: ['Date'] }); // 메모 지우기는 '지금'부터 찾는다 — 날만 고정(예시 응답의 setTimeout은 그대로)
    vi.setSystemTime(new Date('2026-11-23T09:00:00+09:00'));
    api.startExample(); // 월요일 9시: 시간표 '유기화학'은 이번 주 화 · 목, 다음 주 화 · 목
    try {
      const all = async () => (await api.getEvents('2026-11-23T00:00:00+09:00', 14)).events;
      const chem = (await all()).filter((e) => e.title === '유기화학');
      expect(chem).toHaveLength(4);
      expect(await api.eventSeries(chem[1].id)).toEqual({ count: 4, after: 3, hide: false });
      const r = await api.deleteEvent(chem[1].id, 'after');
      expect([r.ids.length, r.deleted, r.hidden]).toEqual([3, 3, []]);
      expect((await all()).filter((e) => e.title === '유기화학')).toHaveLength(1);

      // 구글에서 온 '가족 저녁'(연동 안 함) = 가리기 → 다시 보이기
      const dinner = (await all()).find((e) => e.title === '가족 저녁');
      const hid = await api.deleteEvent(dinner.id);
      expect([hid.hidden, hid.deleted]).toEqual([[dinner.id], 0]);
      expect((await all()).some((e) => e.id === dinner.id)).toBe(false);
      expect((await api.showEvents([dinner.id])).shown).toBe(1);
      expect((await all()).some((e) => e.id === dinner.id)).toBe(true);

      // 메모로 지우기: 이름이 글에 있고 끝말이 '지우기'면 지우기 팝업, 저장하면 메모는 처리됨
      const { memo, popup } = await api.sendMemo('가족 저녁, 미적분학 일정에서 지우기');
      expect(popup.kind).toBe('delete');
      expect(popup.items.map((it) => [it.title, it.source, it.hide]).sort()).toEqual([['가족 저녁', 'google', true], ['미적분학', 'timetable', false]]);
      const saved = await api.savePopup(memo.id, { kind: 'delete', items: popup.items.map((it) => ({ id: it.id, scope: 'after' })) });
      expect(saved.hidden).toEqual([dinner.id]);
      expect((await all()).filter((e) => ['가족 저녁', '미적분학'].includes(e.title)).every((e) => e.start < '2026-11-23T09:00')).toBe(true);
      expect((await api.sendMemo('사진 지우기')).popup?.kind).not.toBe('delete'); // 일정 이름이 없으면 여느 메모
      // '…오늘부로 종료'(12-07): 끝남 말도 지우기 팝업, 앞으로 모두가 기본(from)
      const stop = (await api.sendMemo('유기화학 오늘부로 종료')).popup;
      expect([stop.kind, stop.from, stop.items.map((it) => it.title)]).toEqual(['delete', true, ['유기화학']]);
    } finally {
      vi.useRealTimers();
      await api.logout();
    }
  });

  it('캘린더에서 온 일정의 이름 · 시각을 고치면 서버처럼 고친 사본(원본은 가림), 사본을 지우면 원본이 다시', async () => {
    const api = await import('./api.js');
    api.startExample(new Date('2026-11-23T09:00:00+09:00')); // 월요일
    const from = '2026-11-22T15:00:00.000Z'; // 11-23 0시(한국)
    const ids = async () => (await api.getEvents(from, 14)).events.map((e) => e.id);
    try {
      const g = (await api.getEvents(from, 14)).events.find((e) => e.source === 'google');
      const { event: copy } = await api.updateEvent(g.id, { title: '예시 회의(고침)' });
      expect(copy).toMatchObject({ title: '예시 회의(고침)', source: 'memo', edited: 1 });
      expect(copy.id).not.toBe(g.id);
      expect(await ids()).toContain(copy.id);
      expect(await ids()).not.toContain(g.id);
      expect((await api.deleteEvent(copy.id)).restored).toBe(true); // 서버처럼: 원본이 다시 보이니 화면은 되돌리기를 뺀다
      expect(await ids()).toContain(g.id);
      expect((await api.updateEvent(g.id, { important: 1 })).event.id).toBe(g.id); // 중요 표시만은 사본 없이
    } finally {
      await api.logout();
    }
  });
});

describe('이 기기 할 일 기록(taskLocal.js)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('예시에서 누른 것은 메모리에만(실제 기록과 안 섞임), 미룬 것을 맨 앞으로 하면 다시 보이고, 이번 주는 월요일부터', async () => {
    const store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
    const api = await import('./api.js');
    const local = await import('./taskLocal.js');
    local.addFocus(30, '2026-11-24'); // 실제 계정 기록(화요일)
    api.startExample();
    try {
      local.addFocus(50, '2026-11-24');
      local.snoozeTask(1, '2026-11-25');
      expect(local.arrange([{ id: 1 }, { id: 2 }], '2026-11-24').map((t) => t.id)).toEqual([2]);
      local.pinTask(1);
      expect(local.arrange([{ id: 1 }, { id: 2 }], '2026-11-24').map((t) => t.id)).toEqual([1, 2]);
      expect(local.snoozeCount(1)).toBe(1); // 미룬 횟수는 남는다
      expect(local.focusWeek('2026-11-24')).toBe(50);
    } finally {
      await api.logout();
    }
    expect(local.focusWeek('2026-11-24')).toBe(30);
    expect(local.focusWeek('2026-11-30')).toBe(0); // 다음 주 월요일: 지난주 것은 이번 주가 아니다
  });

  it('실제 모드: 로그아웃은 끝났을 때만 지우고(못 닿으면 남김), 계정 지우기는 confirm을 보낸 뒤 지운다', async () => {
    const KEY = 'tachyon_task_local';
    const store = new Map([[KEY, '{}']]);
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
    vi.stubGlobal('window', {});
    const api = await import('./api.js');
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(api.logout()).rejects.toMatchObject({ offline: true });
    expect(store.has(KEY)).toBe(true); // 로그아웃이 안 됐으니 대시보드와 함께 남는다(App.jsx onLogout)
    vi.stubGlobal('fetch', answer(200, { ok: true }));
    await api.logout();
    expect(store.has(KEY)).toBe(false);
    store.set(KEY, '{}');
    const fetch = answer(200, { ok: true });
    vi.stubGlobal('fetch', fetch);
    await api.deleteAccount();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ confirm: true });
    expect(store.has(KEY)).toBe(false);
  });

  it('미루기 되돌리기 · 같은 날 또 미루기 · 맨 앞으로 풀기 · 정함의 일정 id · 지운 할 일은 기록도 지움', async () => {
    const store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', answer(200, { ok: true }));
    const api = await import('./api.js');
    const local = await import('./taskLocal.js');
    const today = '2026-11-24';
    const order = () => local.arrange([{ id: 6 }, { id: 5 }], today).map((t) => t.id);
    expect(local.snoozeTask(5, '2026-11-25')).toBe(1);
    expect(local.snoozeTask(5, '2026-11-25')).toBe(1); // 그날까지 이미 미룸 → 다시 세지 않는다
    local.unsnoozeTask(5);
    expect(order()).toEqual([6, 5]);
    expect(local.snoozeCount(5)).toBe(0);
    local.pinTask(5);
    expect(order()).toEqual([5, 6]);
    local.unpinTask(5);
    expect(order()).toEqual([6, 5]);
    local.fixTask(5, today, 600, 660, 42);
    expect(local.fixedOn(today)[5]).toEqual({ date: today, from: 600, to: 660, eventId: 42 });
    local.pinTask(5);
    await api.deleteTask(5);
    expect(order()).toEqual([6, 5]); // 같은 id를 받은 새 할 일은 맨 앞으로 · 정함을 물려받지 않는다
    expect(local.fixedOn(today)).toEqual({});
  });
});

describe('팝업 취소(POST /api/memo/:id/cancel)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('할 일 팝업은 { kind }, 앱이 쓴 메모의 팝업은 app: true도(팝업 정확도에 안 넣게), 일정 팝업은 몸 없음', async () => {
    const fetch = answer(200, { ok: true });
    vi.stubGlobal('fetch', fetch);
    const api = await import('./api.js');
    await api.cancelPopup(5, 'task', true);
    await api.cancelPopup(5, 'task', false);
    await api.cancelPopup(5);
    expect(fetch.mock.calls.map(([, init]) => init.body && JSON.parse(init.body))).toEqual([{ kind: 'task', app: true }, { kind: 'task' }, undefined]);
  });
});
