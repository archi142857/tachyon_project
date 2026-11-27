// native.js: 순수 함수(planPush · morningList)와, 가짜 플러그인 · 가짜 api.js로 본 폰 캘린더 켜기 · 맞추기 · 끄기 · 폰 → 서버 올리기,
// 알림 다시 잡기, 앱 로그인 돌아오기, 로그아웃 알림 지우기. 일정 · 할 일은 지어낸 예시다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { morningList, planPush, pushKey } from './native.js';

const H = 60 * 60 * 1000;
const item = (key, o = {}) => ({ key, title: `예시 ${key}`, start: Date.parse('2026-11-13T15:00:00+09:00'), end: Date.parse('2026-11-13T16:00:00+09:00'), allDay: false, place: null, ...o });
const note = (key) => `Tachyon에서 넣은 일정이에요. 고치거나 삭제하려면 Tachyon에서 해 주세요.\ntachyon:${key}`;
const phone = (id, it, o = {}) => ({ id, title: it.title, startDate: it.start, endDate: it.end, isAllDay: it.allDay, location: it.place ?? undefined, notes: note(it.key), calendarName: 'Tachyon', ...o });

describe('폰 Tachyon 캘린더 맞추기', () => {
  it('메모 칸 끝 줄에서 짝 열쇠를 읽는다', () => {
    expect(pushKey(note('event-12'))).toBe('event-12');
    expect(pushKey('tachyon:task-5')).toBe('task-5');
    expect(pushKey('그냥 메모')).toBe(null);
    expect(pushKey(undefined)).toBe(null);
  });

  it('처음: 다 넣는다 · 같으면 그대로 · 없어진 것은 지운다', () => {
    const a = item('event-1');
    const b = item('event-2', { place: '예시 301동' });
    expect(planPush([], [a, b])).toEqual({ add: [a, b], remove: [] });
    expect(planPush([phone('p1', a), phone('p2', b)], [a, b])).toEqual({ add: [], remove: [] });
    expect(planPush([phone('p1', a), phone('p2', b)], [a])).toEqual({ add: [], remove: ['p2'] });
  });

  it('제목·시각·장소가 바뀌면 지우고 다시 넣는다', () => {
    const a = item('event-1');
    const moved = { ...a, start: a.start + H, end: a.end + H };
    expect(planPush([phone('p1', a)], [moved])).toEqual({ add: [moved], remove: ['p1'] });
    const renamed = { ...a, title: '예시 바뀐 이름' };
    expect(planPush([phone('p1', a)], [renamed])).toEqual({ add: [renamed], remove: ['p1'] });
  });

  it('종일 일정: 폰이 그 지역 자정으로 돌려줘도(한국 -9시간) 같은 날이면 그대로', () => {
    const day = item('task-5', { title: '마감 23:59 · 예시 보고서', start: Date.parse('2026-11-13T00:00:00Z'), end: Date.parse('2026-11-14T00:00:00Z'), allDay: true });
    const local = phone('p9', day, { startDate: day.start - 9 * H, endDate: day.end - 9 * H });
    expect(planPush([local], [day])).toEqual({ add: [], remove: [] });
    const nextDay = { ...day, start: day.start + 24 * H, end: day.end + 24 * H };
    expect(planPush([local], [nextDay])).toEqual({ add: [nextDay], remove: ['p9'] });
  });

  it('열쇠가 없거나 겹친 폰 일정은 지운다(사람이 Tachyon 캘린더에 직접 넣은 것 포함)', () => {
    const a = item('event-1');
    const stray = { ...phone('p5', a), notes: '사람이 직접 넣음' };
    expect(planPush([phone('p1', a), phone('p2', a), stray], [a])).toEqual({ add: [], remove: ['p2', 'p5'] });
  });
});

// ── 켜기·맞추기·끄기 흐름: 가짜 폰 캘린더(플러그인)와 가짜 서버 목록으로 ──

vi.mock('./api.js', () => ({
  getCalendarItems: vi.fn(),
  getReminders: vi.fn(),
  isExample: () => false,
  sendDeviceEvents: vi.fn(async (events) => ({ count: events.length, same: 0 })),
}));

const api = await import('./api.js');
const native = await import('./native.js');
// 시험마다 빈 localStorage를 새로 주고, 끝나면 window · localStorage를 되돌린다(앞 시험 것을 물려받지 않게)
beforeEach(() => {
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

/** 안드로이드 캘린더를 흉내: 캘린더·일정 표. 플러그인(@capacitor/calendar 1.0.1)처럼 이름으로 찾기 · 지우기는 표시 이름(displayName)의 첫 것, findEvents는 그 이름이 없으면 오류 */
function fakeCalendarPlugin({ read = 'granted', write = 'granted' } = {}) {
  let nextId = 100;
  const calendars = [{ id: '1', name: '내 캘린더', displayName: '내 캘린더' }];
  const events = [{ id: 'g1', title: '예시 폰 일정', startDate: 1, endDate: 2, isAllDay: false, calendarId: '1', calendarName: '내 캘린더' }];
  const calls = [];
  return {
    calls,
    events,
    calendars,
    checkPermissions: async () => ({ readCalendar: read, writeCalendar: write }),
    requestPermissions: async () => ({ readCalendar: read, writeCalendar: write }),
    listCalendars: async () => ({ calendars: calendars.map((c) => ({ ...c })) }),
    createCalendar: async ({ name }) => {
      calls.push(['createCalendar', name]);
      const id = String(nextId++);
      calendars.push({ id, name, displayName: name });
      return { id };
    },
    deleteCalendar: async ({ name }) => {
      calls.push(['deleteCalendar', name]);
      const c = calendars.find((x) => x.displayName === name);
      calendars.splice(calendars.indexOf(c), 1);
      for (let i = events.length - 1; i >= 0; i--) if (events[i].calendarId === c.id) events.splice(i, 1);
    },
    findEvents: async ({ calendarName }) => {
      if (calendarName && !calendars.some((c) => c.displayName === calendarName)) throw new Error('OS-PLUG-CLDR-0001');
      return { events: events.filter((e) => !calendarName || e.calendarName === calendarName).map((e) => ({ ...e })) };
    },
    createEvent: async (o) => {
      calls.push(['createEvent', o.title]);
      const c = calendars.find((x) => x.id === o.calendarId);
      const id = String(nextId++);
      events.push({ id, title: o.title, startDate: o.startDate, endDate: o.endDate, isAllDay: o.isAllDay, location: o.location, notes: o.notes, calendarId: c.id, calendarName: c.displayName });
      return { id };
    },
    deleteEvent: async ({ id }) => {
      calls.push(['deleteEvent', id]);
      events.splice(events.findIndex((e) => e.id === id), 1);
    },
  };
}

describe('폰 캘린더에 쓰기 흐름(가짜 플러그인)', () => {
  it('켜면 Tachyon 캘린더를 만들고 넣고, 다시 맞추면 바뀐 것만, 끄면 그 캘린더만 지운다', async () => {
    const cal = fakeCalendarPlugin();
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    const a = item('event-1', { place: '예시 301동' });
    const b = item('task-2', { title: '마감 23:59 · 예시 보고서', start: Date.parse('2026-11-13T00:00:00Z'), end: Date.parse('2026-11-14T00:00:00Z'), allDay: true });
    api.getCalendarItems.mockResolvedValue({ items: [a, b] });

    expect(native.pushOn()).toBe(false);
    expect(await native.pushToDevice()).toBe(null); // 끈 상태면 아무것도 안 한다
    expect(await native.turnPushOn()).toEqual({ added: 2, removed: 0, total: 2 });
    expect(native.pushOn()).toBe(true);
    expect(cal.calls.filter(([f]) => f === 'createCalendar')).toEqual([['createCalendar', 'Tachyon']]);
    expect(cal.events.filter((e) => e.calendarName === 'Tachyon').map((e) => e.title)).toEqual([a.title, b.title]);

    // 그대로면 아무것도 안 바꾼다
    cal.calls.length = 0;
    expect(await native.pushToDevice()).toEqual({ added: 0, removed: 0, total: 2 });
    expect(cal.calls).toEqual([]);

    // 하나가 옮겨지고 하나가 없어지면: 지우고 다시 넣기
    const moved = { ...a, start: a.start + 3600000, end: a.end + 3600000 };
    api.getCalendarItems.mockResolvedValue({ items: [moved] });
    expect(await native.pushToDevice()).toEqual({ added: 1, removed: 2, total: 1 });

    // 끄면 Tachyon 캘린더만 지운다
    await native.turnPushOff();
    expect(native.pushOn()).toBe(false);
    expect(cal.calendars.map((c) => c.name)).toEqual(['내 캘린더']);
    expect(cal.events.map((e) => e.id)).toEqual(['g1']);
  });

  it('폰 → 서버: Tachyon 캘린더는 빼고, 앱으로 돌아올 땐 바뀐 때만 · 너무 많아 거절된(413) 목록은 바뀔 때까지 다시 안 보낸다', async () => {
    const cal = fakeCalendarPlugin();
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    api.getCalendarItems.mockResolvedValue({ items: [item('event-1')] });
    await native.turnPushOn(); // 폰에 'Tachyon' 캘린더와 그 일정이 생긴다
    native.setDeviceUser(1);
    try {
      await native.syncDevice(true); // 첫 설정의 '폰 캘린더 연결'
      expect(api.sendDeviceEvents).toHaveBeenLastCalledWith([{ id: 'g1', title: '예시 폰 일정', start: 1, end: 2, allDay: false, place: undefined, cal: '1' }]);
      // 앱으로 돌아올 때(ifChanged): 그대로면 안 올리고, 폰 캘린더가 바뀌면 올린다(11-21)
      let sends = api.sendDeviceEvents.mock.calls.length;
      expect(await native.syncDevice(false, true)).toBe(null);
      expect(api.sendDeviceEvents.mock.calls.length).toBe(sends);
      const g1 = cal.events.find((e) => e.id === 'g1');
      g1.title = '예시 폰 일정 옮김';
      expect(await native.syncDevice(false, true)).toEqual({ count: 1, same: 0 });
      // 서버가 너무 많다고 거절하면(413) 같은 목록은 돌아올 때 다시 보내지 않고, 폰 캘린더가 바뀌면 다시 보낸다
      g1.title = '예시 폰 일정 또 옮김';
      api.sendDeviceEvents.mockRejectedValueOnce(Object.assign(new Error('예시: 일정이 너무 많아요'), { status: 413 }));
      await expect(native.syncDevice(false, true)).rejects.toThrow('너무 많아요');
      sends = api.sendDeviceEvents.mock.calls.length;
      expect(await native.syncDevice(false, true)).toBe(null);
      expect(api.sendDeviceEvents.mock.calls.length).toBe(sends);
      g1.title = '예시 폰 일정 다시 옮김';
      expect(await native.syncDevice(false, true)).toEqual({ count: 1, same: 0 });
    } finally {
      native.setDeviceUser('');
    }
  });

  it('쓰기 권한을 안 주면 켜지지 않는다', async () => {
    const cal = fakeCalendarPlugin({ write: 'denied' });
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    expect(await native.turnPushOn()).toBe(null);
    expect(native.pushOn()).toBe(false);
    expect(cal.calls).toEqual([]);
  });

  it('구독한 같은 이름의 캘린더(구글 캘린더의 Tachyon)에는 쓰지도 지우지도 않는다', async () => {
    const cal = fakeCalendarPlugin();
    cal.calendars.unshift({ id: '9', name: '예시 구독 주소', displayName: 'Tachyon' }); // 구글 계정 캘린더: name 칸은 구글이 붙인 값
    cal.events.push({ id: 's1', title: '예시 구독 일정', startDate: 1, endDate: 2, isAllDay: false, calendarId: '9', calendarName: 'Tachyon' });
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    api.getCalendarItems.mockResolvedValue({ items: [item('event-1')] });

    expect(await native.turnPushOn()).toEqual({ added: 1, removed: 0, total: 1 });
    expect(cal.calls.filter(([f]) => f === 'createCalendar')).toEqual([['createCalendar', 'Tachyon']]);
    expect(await native.pushToDevice()).toEqual({ added: 0, removed: 0, total: 1 }); // 구독 일정은 지울 것으로 보지 않는다
    await native.turnPushOff();
    expect(cal.calendars.map((c) => c.id)).toEqual(['9', '1', '100']); // 표시 이름으로는 구독 쪽이 먼저라 캘린더 대신 우리 일정만 지운다
    expect(cal.events.map((e) => e.id)).toEqual(['g1', 's1']);
  });

  it('올리기로 고른 계정만 올린다: 쓰기만 켜 권한이 생긴 폰 · 다른 계정이 이은 폰은 그 계정이 직접 이을 때까지 안 올린다', async () => {
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: fakeCalendarPlugin() } } }); // 읽기 권한은 이미 있다('이 폰 캘린더에 바로 넣기'를 켤 때 받음)
    native.setDeviceUser(1);
    try {
      expect(await native.syncDevice('once')).toBe(null); // 묻지 않고 이미 있던 권한은 올리기로 고른 것이 아니다
      expect(await native.syncDevice(false, true)).toBe(null);
      expect(await native.syncDevice(true)).toEqual({ count: 1, same: 0 }); // 첫 설정의 '폰 캘린더 연결'
      expect(await native.syncDevice('once')).toEqual({ count: 1, same: 0 });
      native.setDeviceUser(2); // 로그아웃 뒤 이 폰에서 다른 계정
      expect(await native.syncDevice('once')).toBe(null);
      expect(await native.syncDevice(true)).toEqual({ count: 1, same: 0 });
      expect(await native.syncDevice()).toEqual({ count: 1, same: 0 });
    } finally {
      native.setDeviceUser('');
    }
  });

  it('폰 캘린더 끊기: 빈 목록으로 서버에서 빼고, 손으로 다시 이을 때까지 안 올린다 · 못 보냈으면 이어진 그대로', async () => {
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: fakeCalendarPlugin() } } });
    native.setDeviceUser(1);
    try {
      expect(await native.syncDevice(true)).toEqual({ count: 1, same: 0 });
      expect(native.deviceLinked()).toBe(true);
      api.sendDeviceEvents.mockRejectedValueOnce(new Error('예시: 끊김'));
      await expect(native.stopDevice()).rejects.toThrow('끊김');
      expect(native.deviceLinked()).toBe(true); // 다시 끊을 수 있게
      expect(await native.stopDevice()).toEqual({ count: 0, same: 0 });
      expect(api.sendDeviceEvents).toHaveBeenLastCalledWith([]);
      expect(native.deviceOff()).toBe(true);
      expect(native.deviceLinked()).toBe(false);
      const sends = api.sendDeviceEvents.mock.calls.length;
      expect(await native.syncDevice('once')).toBe(null);
      expect(await native.syncDevice(false, true)).toBe(null);
      expect(api.sendDeviceEvents.mock.calls.length).toBe(sends);
      expect(await native.syncDevice(true)).toEqual({ count: 1, same: 0 }); // 첫 설정의 '폰 캘린더 연결'로 다시 이음
      expect(native.deviceOff()).toBe(false);
    } finally {
      native.setDeviceUser('');
    }
  });

  it('켜 둔 바로 넣기가 폰 설정에서 권한이 꺼져 쉬는 중인지 알려 준다', async () => {
    let write = 'granted';
    const cal = { ...fakeCalendarPlugin(), checkPermissions: async () => ({ readCalendar: 'granted', writeCalendar: write }) };
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    api.getCalendarItems.mockResolvedValue({ items: [] });
    expect(await native.pushBlocked()).toBe(false); // 꺼 두었으면 쉬는 게 아니다
    await native.turnPushOn();
    expect(await native.pushBlocked()).toBe(false);
    write = 'denied';
    expect(await native.pushBlocked()).toBe(true);
  });

  it('앱을 처음 열 때 물어 허락받으면 올리고, 그 뒤로는 묻지 않고 올린다', async () => {
    let read = 'prompt';
    const cal = { ...fakeCalendarPlugin(), checkPermissions: async () => ({ readCalendar: read }), requestPermissions: async () => ({ readCalendar: (read = 'granted') }) };
    vi.stubGlobal('window', { Capacitor: { Plugins: { Calendar: cal } } });
    native.setDeviceUser(1);
    try {
      expect(await native.syncDevice('once')).toEqual({ count: 1, same: 0 });
      expect(await native.syncDevice()).toEqual({ count: 1, same: 0 });
    } finally {
      native.setDeviceUser('');
    }
  });
});

describe('알림 다시 잡기(planReminders)', () => {
  const task = (id, ref, o = {}) => ({ id, title: `예시 할 일 ${ref}`, body: '', at: '2026-11-23T09:00:00+09:00', kind: 'task', ref, ...o });
  // 가짜 알림 플러그인: 잡은 번호만 적는다. 채널 · 단추 등록은 없다(옛 플러그인처럼 채널 없이 넣는다)
  function fakeNotify(display = 'granted') {
    const scheduled = [];
    return {
      scheduled,
      checkPermissions: async () => ({ display }),
      requestPermissions: vi.fn(async () => ({ display: (display = 'granted') })),
      getPending: async () => ({ notifications: [] }),
      cancel: async () => {},
      schedule: async ({ notifications }) => void scheduled.push(...notifications.map((n) => n.id)),
    };
  }

  it('기다리는 사이 로그아웃하면 안 넣고, 같은 목록이면 다시 안 넣는다', async () => {
    const ln = fakeNotify();
    vi.stubGlobal('window', { Capacitor: { Plugins: { LocalNotifications: ln } } });
    const list = { reminders: [task(10003, 1)], mornings: [] };
    api.getReminders.mockImplementationOnce(async () => {
      await native.clearNotify(); // 서버를 기다리는 사이 로그아웃
      return list;
    });
    await native.planReminders();
    expect(api.getReminders).toHaveBeenLastCalledWith(expect.objectContaining({ auto: true })); // 이미 허락한 폰이라 마감 임박도 받는다
    expect(ln.scheduled).toEqual([]);
    api.getReminders.mockResolvedValue(list);
    await native.planReminders();
    await native.planReminders();
    expect(ln.scheduled).toEqual([10003]);
    expect(ln.requestPermissions).not.toHaveBeenCalled(); // 이미 허락한 폰에는 묻지 않는다
  });

  it('처음 리마인드를 켜며 알림을 허락하면 마감 임박(자동)을 넣어 한 번 더 받는다', async () => {
    const ln = fakeNotify('prompt');
    vi.stubGlobal('window', { Capacitor: { Plugins: { LocalNotifications: ln } } });
    api.getReminders.mockClear().mockImplementation(async ({ auto }) => ({ reminders: auto ? [task(10007, 3), task(10009, 4, { auto: true })] : [task(10007, 3)], mornings: [] }));
    await native.planReminders();
    await vi.waitFor(() => expect(ln.scheduled).toEqual([10007, 10007, 10009]));
    expect(api.getReminders.mock.calls.map(([o]) => o.auto)).toEqual([false, true]); // 아직 안 물은 폰 → 허락받은 뒤 마감 임박까지
  });
});

describe('앱 로그인 돌아오기(listenAppLogin)', () => {
  it('login만 받고, 표 · error는 인코딩해 붙이고, v는 한 번만 쓴다', () => {
    let opened;
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: { addListener: (_name, fn) => (opened = fn) } } }, location: {} });
    localStorage.setItem('tachyon_app_v', 'v1');
    native.listenAppLogin();
    opened({ url: 'tachyon://evil?ticket=x' }); // 다른 쪽이 연 tachyon://… 는 하던 로그인을 깨지 않는다
    expect(window.location.href).toBeUndefined();
    opened({ url: 'tachyon://login?ticket=a%26b' });
    expect(window.location.href).toBe('/api/login/ticket?t=a%26b&v=v1');
    opened({ url: 'tachyon://login?ticket=a&error=x%26join%3D1' });
    expect(window.location.href).toBe('/?login_error=x%26join%3D1'); // v는 이미 썼다 · error는 인코딩('&join=' 끼워 넣기 막기)
  });
});

describe('초대 앱 링크(11-28, https://…/j/<코드>)', () => {
  it('켜져 있으면 받기 화면으로, 꺼져 있다 켜졌으면 한 번만, 다른 https 주소는 무시', async () => {
    expect(native.appPathOf('https://tachyon.tachyon-project.workers.dev/j/abcd_12')).toBe('/?join=abcd_12');
    expect(native.appPathOf('https://x.dev/j/ab')).toBeNull(); // 너무 짧음
    expect(native.appPathOf('tachyon://login?ticket=1')).toBeNull();
    expect(native.appPathOf('tachyon://open?s=etl')).toBe('/?open=etl');
    expect(native.appPathOf('tachyon://open?s=admin')).toBeNull(); // 정한 창만
    let opened;
    const replace = vi.fn();
    const launch = { url: 'https://tachyon.tachyon-project.workers.dev/j/abcd1234' };
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: { addListener: (_n, fn) => (opened = fn), getLaunchUrl: async () => launch } } }, location: { replace } });
    // Node 22(CI)에는 sessionStorage가 없다(로컬 Node 25+에만 있어 로컬에서만 통과했다) — 시험이 직접 둔다
    const kept = new Map();
    vi.stubGlobal('sessionStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) });
    native.listenAppLogin();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/?join=abcd1234'));
    native.listenAppLogin(); // 주소를 바꿔 다시 읽힌 화면: 같은 처음 주소로 또 가지 않는다
    await Promise.resolve();
    expect(replace).toHaveBeenCalledOnce();
    opened({ url: 'https://tachyon.tachyon-project.workers.dev/j/zzzz9999' });
    expect(window.location.href).toBe('/?join=zzzz9999');
    window.location.href = undefined;
    opened({ url: 'https://tachyon.tachyon-project.workers.dev/somewhere' });
    expect(window.location.href).toBeUndefined();
  });
});

describe('eTL 링크는 앱 안 eTL 창으로(openEtlLinksInApp)', () => {
  it('myetl 링크만 가로채 eTL 창에 주소만 넘기고, 다른 링크 · 원터치 없는 앱은 그대로', () => {
    const open = vi.fn(async () => ({}));
    let onClick;
    vi.stubGlobal('document', { addEventListener: (_n, fn) => (onClick = fn) });
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonEtl: { open } } } });
    native.openEtlLinksInApp();
    const click = (href) => {
      const e = { target: { closest: () => ({ href }) }, defaultPrevented: false, preventDefault: vi.fn() };
      onClick(e);
      return e;
    };
    expect(click('https://myetl.snu.ac.kr/courses/1/announcements/2').preventDefault).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith({ url: 'https://myetl.snu.ac.kr/courses/1/announcements/2', script: '' });
    expect(click('https://www.snu.ac.kr/x').preventDefault).not.toHaveBeenCalled();
    onClick = undefined;
    vi.stubGlobal('window', {});
    native.openEtlLinksInApp();
    expect(onClick).toBeUndefined();
  });
});

describe('로그아웃 알림 지우기(clearNotify)', () => {
  it('잡아 둔 알림과 알림 창에 이미 뜬 알림을 모두 지운다', async () => {
    const calls = [];
    const LocalNotifications = {
      getPending: async () => ({ notifications: [{ id: 7001 }, { id: -10005 }] }),
      cancel: async ({ notifications }) => void calls.push(['cancel', notifications.map((n) => n.id)]),
      removeAllDeliveredNotifications: async () => void calls.push(['delivered']),
    };
    vi.stubGlobal('window', { Capacitor: { Plugins: { LocalNotifications } } });
    await native.clearNotify();
    expect(calls).toEqual([['cancel', [7001, -10005]], ['delivered']]);
  });
});

describe('로그아웃 eTL 로그인 지우기(clearEtlLogin)', () => {
  it('새 APK면 앱 쿠키를 지우고, 옛 APK(clear 없음) · 실패 · 앱 밖은 조용히 넘어간다', async () => {
    const clear = vi.fn(async () => {});
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonEtl: { clear } } } });
    await native.clearEtlLogin();
    expect(clear).toHaveBeenCalledOnce();
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonEtl: { open() {} } } } });
    expect(native.clearEtlLogin()).toBeUndefined(); // ?.가 .catch까지 건너뛴다
    vi.stubGlobal('window', { Capacitor: { Plugins: { TachyonEtl: { clear: async () => Promise.reject(new Error('예시 실패')) } } } });
    await expect(native.clearEtlLogin()).resolves.toBeNull();
    vi.stubGlobal('window', {});
    expect(native.clearEtlLogin()).toBeUndefined();
  });
});

// 아침 브리핑(morningList): 서버가 준 날마다의 글을 일어나는 시각(한국 시각) 정각에. 지난 아침은 빼고, 빈 날은 서버가 안 준다. 일정 이름은 지어낸 예시다.
describe('morningList', () => {
  const days = ['14', '15', '17'].map((d) => ({ date: `2026-11-${d}`, title: `오늘 · 일정 ${d}`, body: `09:30 예시 수업 ${d}`, large: '09:30 예시 수업' }));
  it('일어나는 시각이 지난 아침은 빼고, 서버 글을 그대로 넣는다', () => {
    const list = morningList(days, 7, new Date('2026-11-14T09:30:00+09:00'));
    expect(list.map((n) => [n.id, n.title, +n.schedule.at])).toEqual([
      [7001, '오늘 · 일정 15', +new Date('2026-11-15T07:00:00+09:00')],
      [7002, '오늘 · 일정 17', +new Date('2026-11-17T07:00:00+09:00')],
    ]);
    expect(list[0]).toMatchObject({ body: '09:30 예시 수업 15', largeBody: '09:30 예시 수업', extra: { kind: 'morning' } });
  });

  it('아직 안 지났으면 오늘부터', () => {
    const list = morningList(days, 8, new Date('2026-11-14T02:30:00+09:00'));
    expect(+list[0].schedule.at).toBe(+new Date('2026-11-14T08:00:00+09:00'));
    expect(list).toHaveLength(3);
  });
});
