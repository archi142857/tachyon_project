import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceEtlLinked, bookmarklet, catchHashGift, giftFrom, grab, linkText, maskToken, nativeScript, onEtlLinked, takeHashGift, tokenFrom } from './etlToken.js';

// 지어낸 토큰(실제 토큰 아님)
const FAKE = `1234~${'Ab12'.repeat(16)}`;

describe('eTL 토큰 알아보기', () => {
  it('토큰 모양이면 꺼낸다(앞뒤 공백·줄바꿈 무시)', () => {
    expect(tokenFrom(FAKE)).toBe(FAKE);
    expect(tokenFrom(`  ${FAKE}\n`)).toBe(FAKE);
  });

  it('비밀번호·메모·주소는 토큰이 아니다', () => {
    expect(tokenFrom('mypassword123!')).toBeNull();
    expect(tokenFrom('내일 3시 팀플')).toBeNull();
    expect(tokenFrom('https://myetl.snu.ac.kr/feeds/calendars/user_x.ics')).toBeNull();
    expect(tokenFrom('1234~short')).toBeNull();
    expect(tokenFrom('')).toBeNull();
    expect(tokenFrom(null)).toBeNull();
  });

  it('화면에는 끝 4자만', () => {
    expect(maskToken(FAKE)).toBe(`…${FAKE.slice(-4)}`);
    expect(maskToken('')).toBe('');
  });
});

// 가짜 eTL: 로그인했으면 프로필(캘린더 주소), 토큰은 옛 Canvas 경로(/profile/tokens)만 — 11-20 서울대 eTL처럼
const ICS = 'https://myetl.snu.ac.kr/feeds/calendars/user_EXAMPLE.ics';
// empty = 토큰도 캘린더 주소도 안 주는 eTL
function fakeEtl({ loggedIn = true, empty = false } = {}) {
  const posts = [];
  const fetch = async (path, init = {}) => {
    if (path === '/api/v1/users/self/profile') return loggedIn ? new Response(`while(1);${JSON.stringify({ id: 1, calendar: { ics: empty ? null : ICS } })}`) : new Response('{}', { status: 401 });
    if (init.method === 'POST') {
      posts.push({ path, csrf: init.headers['X-CSRF-Token'], body: Object.fromEntries(init.body) });
      if (path === '/profile/tokens' && !empty) return new Response(JSON.stringify({ purpose: 'Tachyon', visible_token: FAKE }));
    }
    return new Response('<html>없는 쪽</html>', { status: 404 });
  };
  return { fetch, posts, document: { cookie: 'a=1; _csrf_token=ab%2Bc%3D%3D; b=2' } };
}

describe('원터치 연결(eTL 화면 안에서 도는 글)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('로그인했으면 토큰을 만들고 캘린더 주소를 읽는다: 새 경로가 없으면 옛 경로로, CSRF는 풀어서', async () => {
    const etl = fakeEtl();
    vi.stubGlobal('fetch', etl.fetch);
    vi.stubGlobal('document', etl.document);
    expect(await grab()).toEqual({ token: FAKE, ics: ICS });
    expect(etl.posts.map((p) => p.path)).toEqual(['/api/v1/users/self/tokens', '/profile/tokens']);
    expect(etl.posts[1]).toMatchObject({ csrf: 'ab+c==', body: { 'access_token[purpose]': 'Tachyon', authenticity_token: 'ab+c==' } });
    const left = Date.parse(etl.posts[0].body['token[expires_at]']) - Date.now(); // 학생 토큰은 만료 120일 안(119일)
    expect(left).toBeGreaterThan(118 * 864e5);
    expect(left).toBeLessThan(120 * 864e5);
    expect(etl.posts[1].body['access_token[expires_at]']).toBe(etl.posts[0].body['token[expires_at]']); // 옛 경로도 같은 만료
  });

  it('로그인 전이면 아무것도 만들지 않는다', async () => {
    const etl = fakeEtl({ loggedIn: false });
    vi.stubGlobal('fetch', etl.fetch);
    vi.stubGlobal('document', etl.document);
    expect(await grab()).toBeNull();
    expect(etl.posts).toEqual([]);
  });

  it('앱 안 창: 로그인 전이면 wait, 끝나면 토큰 · 주소를 TachyonEtl.done으로', async () => {
    for (const loggedIn of [false, true]) {
      const etl = fakeEtl({ loggedIn });
      vi.stubGlobal('fetch', etl.fetch);
      vi.stubGlobal('document', etl.document);
      const got = await new Promise((done) => new Function('TachyonEtl', nativeScript())({ done }));
      expect(JSON.parse(got)).toEqual(loggedIn ? { token: FAKE, ics: ICS } : { wait: true });
    }
  });

  // 11-23 사람 "북마크 누르니까 원래 etl이었던 창이 타키온으로 바뀌는데,, 이거 수정해줘": eTL 탭은 옮기지도 닫지도 않고,
  // 누르는 순간 Tachyon 작은 창(/?etl-link)을 열어 거기로 보낸다 → 결과는 eTL 탭 오른쪽 위 알림 한 줄
  it('PC 북마크: 작은 창을 열고 준비되면 보낸다, eTL 탭은 그대로 · 알림만', async () => {
    const TO = 'https://tachyon.example.invalid';
    const url = bookmarklet(TO);
    expect(url.startsWith('javascript:')).toBe(true);
    const code = decodeURIComponent(url.slice('javascript:'.length));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const run = ({ origin = 'https://myetl.snu.ac.kr', blocked = false, ...opts } = {}) => {
      const etl = fakeEtl(opts);
      const nodes = new Map();
      const document = {
        cookie: etl.document.cookie,
        getElementById: (id) => nodes.get(id) || null,
        createElement: () => ({ style: {}, setAttribute() {}, remove() { nodes.delete(this.id); } }),
        body: { appendChild: (n) => nodes.set(n.id, n) },
      };
      const pop = { sent: [], closed: false, postMessage(m, to) { this.sent.push([m, to]); }, close() { this.closed = true; } };
      const heard = [];
      const opened = [];
      const said = [];
      const location = { origin };
      const window = { open: (...a) => (opened.push(a), blocked ? null : pop), addEventListener: (t, f) => t === 'message' && heard.push(f) };
      new Function('location', 'window', 'alert', 'fetch', 'document', code)(location, window, (t) => said.push(t), etl.fetch, document);
      const tell = (data, from = { origin: TO, source: pop }) => heard.forEach((f) => f({ ...from, data }));
      const toast = () => nodes.get('tachyon-etl-say');
      return { pop, opened, said, posts: etl.posts, location, tell, toast };
    };
    const GIFT = { tachyonEtl: 1, token: FAKE, ics: ICS };

    // 보통: 누르자마자 작은 창 → 토큰을 만든 뒤 창이 '준비됨'이라 하면 보낸다 → 끝났다는 답을 알림으로
    const a = run();
    expect(a.opened).toEqual([[`${TO}/?etl-link`, 'tachyon-etl-link', 'popup,width=440,height=420']]);
    expect(a.toast().textContent).toMatch(/연결하는 중/);
    await wait(20);
    expect(a.pop.sent).toEqual([]); // 창이 준비되기 전에는 보내지 않는다(받을 곳이 없어 잃는다)
    a.tell({ tachyonEtlReady: 1 });
    expect(a.pop.sent).toEqual([[GIFT, TO]]);
    expect(giftFrom(a.pop.sent[0][0])).toEqual({ token: FAKE, ics: ICS });
    a.tell({ tachyonEtlDone: 1, ok: true, text: '✓ Tachyon에 eTL을 연결했어요' });
    expect(a.toast().textContent).toBe('✓ Tachyon에 eTL을 연결했어요');
    expect(a.toast().style.background).toBe('#141414');
    expect(a.location.href).toBeUndefined(); // eTL 탭은 그대로
    expect(a.pop.closed).toBe(false); // 닫는 것은 작은 창이 스스로

    // 창이 먼저 준비돼도 토큰을 만든 뒤 한 번만 보낸다. 다른 곳 · 다른 창이 보낸 것은 듣지 않는다
    const b = run();
    b.tell({ tachyonEtlReady: 1 });
    b.tell({ tachyonEtlDone: 1, ok: true, text: '가짜' }, { origin: 'https://evil.example.invalid', source: b.pop });
    b.tell({ tachyonEtlDone: 1, ok: true, text: '가짜' }, { origin: TO, source: {} });
    expect(b.toast().textContent).toMatch(/연결하는 중/);
    await wait(20);
    b.tell({ tachyonEtlReady: 1 }); // 창을 새로 고쳐 또 준비됐다고 해도 두 번 보내지 않는다
    expect(b.pop.sent).toEqual([[GIFT, TO]]);
    b.tell({ tachyonEtlDone: 1, ok: false, text: 'eTL이 이 토큰을 받지 않아요' });
    expect(b.toast().textContent).toBe('eTL이 이 토큰을 받지 않아요');
    expect(b.toast().style.background).toBe('#b3261e');

    // 작은 창을 연결 전에 닫으면 알린다
    const c = run();
    await wait(20);
    c.pop.closed = true;
    await wait(800);
    expect(c.toast().textContent).toMatch(/작은 창이 닫혔어요/);

    // 팝업이 막히면 eTL에 아무것도 만들지 않고 알리기만
    const d = run({ blocked: true });
    await wait(20);
    expect(d.toast().textContent).toMatch(/팝업을 허용/);
    expect(d.posts).toEqual([]);

    // 로그인 전 · 받은 게 없으면 작은 창을 닫고 알리기만
    const e = run({ loggedIn: false });
    await wait(20);
    expect(e.pop.closed).toBe(true);
    expect(e.toast().textContent).toMatch(/먼저 로그인/);
    expect(e.posts).toEqual([]);
    const f = run({ empty: true });
    await wait(20);
    expect(f.pop.closed).toBe(true);
    expect(f.toast().textContent).toMatch(/받은 게 없어요/);

    // eTL 밖에서 누르면 창도 열지 않는다
    const g = run({ origin: 'https://example.invalid' });
    expect(g.said[0]).toMatch(/창에서 눌러/);
    expect(g.opened).toEqual([]);
    await wait(20);
    expect(g.posts).toEqual([]);
    for (const x of [a, b, c, d, e, f, g]) expect(x.location.href).toBeUndefined();
  });

  it('작은 창 결과 한 줄: 답이 왔으면 연결된 것(목록을 다 못 받아도)', () => {
    const r = { result: { ok: true, courses: 3, tasks: 4, notices: 5, files: 6 }, calendar: { saved: true } };
    expect(linkText(r)).toBe('✓ Tachyon에 eTL을 연결했어요 — 과목 3개 · 과제 4개 · 공지 5개 · 강의자료 6개 · eTL 캘린더도 연결');
    expect(linkText({ result: { ok: false, error: '…' }, calendar: null })).toMatch(/연결했어요\. 목록은 아직/);
    expect(linkText({ result: { ok: true, recent: true } })).toBe('✓ Tachyon에 eTL을 연결했어요');
  });

  it('작은 창이 연결하면 열린 Tachyon 탭들이 듣는다(그만 들으면 안 들림)', async () => {
    const heard = [];
    const stop = onEtlLinked(() => heard.push(1));
    announceEtlLinked();
    await new Promise((r) => setTimeout(r, 30));
    stop();
    announceEtlLinked();
    await new Promise((r) => setTimeout(r, 30));
    expect(heard).toEqual([1]);
  });

  it('받은 것: 토큰 모양 · eTL 주소만', () => {
    expect(giftFrom({ tachyonEtl: 1, token: 'mypassword', ics: 'https://evil.example/x.ics' })).toBeNull();
    expect(giftFrom({ token: FAKE })).toBeNull();
    expect(giftFrom({ tachyonEtl: 1, token: null, ics: ICS })).toEqual({ token: null, ics: ICS });
  });
});

// 북마크가 옮겨 준 탭(/#etl=…): 로그인 화면이어도 주소에서 바로 지우고, 대시보드가 한 번만 꺼낸다
describe('#etl= 받아 두기', () => {
  afterEach(() => vi.unstubAllGlobals());
  const SENT = `#etl=${encodeURIComponent(JSON.stringify({ tachyonEtl: 1, token: FAKE, ics: ICS }))}`;
  function fakePage(blocked = false) {
    const page = { location: { pathname: '/', search: '?page=cal', hash: SENT }, urls: [] };
    page.history = { replaceState: (_s, _t, to) => (page.urls.push(to), (page.location.hash = '')) };
    const store = new Map();
    const no = () => {
      throw new Error('막힌 저장소');
    };
    vi.stubGlobal('window', page);
    vi.stubGlobal('sessionStorage', blocked ? { getItem: no, setItem: no, removeItem: no } : { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
    return page;
  }

  it('저장이 막힌 브라우저도 주소에서는 지우고, 이번 화면에서 한 번만 꺼낸다', () => {
    const page = fakePage(true);
    catchHashGift();
    expect(page.urls).toEqual(['/?page=cal']);
    expect(takeHashGift()).toEqual({ token: FAKE, ics: ICS });
    expect(takeHashGift()).toBeNull();
  });

  it('로그인하러 나갔다 와도(새 화면) 받아 둔 것을 한 번만 꺼낸다', async () => {
    const page = fakePage();
    catchHashGift();
    expect(page.urls).toEqual(['/?page=cal']);
    vi.resetModules();
    const back = await import('./etlToken.js');
    expect(back.takeHashGift()).toEqual({ token: FAKE, ics: ICS });
    expect(back.takeHashGift()).toBeNull();
  });
});
