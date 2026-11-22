import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookmarklet, catchHashGift, giftFrom, grab, maskToken, nativeScript, takeHashGift, tokenFrom } from './etlToken.js';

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

  it('PC 북마크: Tachyon이 연 창이면 그 Tachyon에 보내고 받았다는 답이 오면 닫는다, 답이 없거나 다른 창이면 #etl=로 옮긴다, eTL 밖 · 로그인 전 · 받은 게 없으면 알리기만', async () => {
    const url = bookmarklet('https://tachyon.example.invalid');
    expect(url.startsWith('javascript:')).toBe(true);
    const code = decodeURIComponent(url.slice('javascript:'.length));
    const run = (env, opts) => {
      const etl = fakeEtl(opts);
      const said = [];
      new Function('location', 'window', 'alert', 'fetch', 'document', code)(env.location, env.window, (t) => said.push(t), etl.fetch, etl.document);
      return new Promise((r) => setTimeout(() => r({ said, posts: etl.posts }), 20));
    };
    const sent = [];
    // Tachyon이 연 창: 받은 Tachyon(EtlSheet.jsx)이 { tachyonEtlAck: 1 }로 답하면 닫는다
    const heard = [];
    const answer = (m, to) => {
      sent.push([m, to]);
      for (const f of heard) f({ origin: 'https://tachyon.example.invalid', data: { tachyonEtlAck: 1 } });
    };
    const popup = { location: { origin: 'https://myetl.snu.ac.kr' }, window: { name: 'tachyon-etl', opener: { postMessage: answer }, addEventListener: (_t, f) => heard.push(f), close: () => sent.push('closed') } };
    await run(popup);
    expect(sent).toEqual([[{ tachyonEtl: 1, token: FAKE, ics: ICS }, 'https://tachyon.example.invalid'], 'closed']);
    expect(giftFrom(sent[0][0])).toEqual({ token: FAKE, ics: ICS });
    expect(popup.location.href).toBeUndefined();

    // 답이 없으면(eTL 시트를 닫음 · Tachyon을 새로 고침) 1.5초 뒤 닫지 않고 #etl=로 — 토큰을 잃지 않게
    const silent = { location: { origin: 'https://myetl.snu.ac.kr' }, window: { name: 'tachyon-etl', opener: { postMessage: (m) => sent.push(['quiet', m]) }, addEventListener: () => {}, close: () => sent.push('closed') } };
    sent.length = 0;
    await run(silent);
    expect(silent.location.href).toBeUndefined();
    await new Promise((r) => setTimeout(r, 1600));
    expect(sent).toEqual([['quiet', { tachyonEtl: 1, token: FAKE, ics: ICS }]]);
    expect(silent.location.href.startsWith('https://tachyon.example.invalid/#etl=')).toBe(true);

    const tab = { location: { origin: 'https://myetl.snu.ac.kr' }, window: { opener: null } };
    await run(tab);
    expect(tab.location.href.startsWith('https://tachyon.example.invalid/#etl=')).toBe(true);
    expect(giftFrom(JSON.parse(decodeURIComponent(tab.location.href.split('#etl=')[1])))).toEqual({ token: FAKE, ics: ICS });

    // 포털 등 다른 사이트가 연 eTL 창: 그쪽에 보내면 버려지니 닫지 않고 #etl=로
    const other = { location: { origin: 'https://myetl.snu.ac.kr' }, window: { name: '', opener: { postMessage: () => sent.push('lost') }, close: () => sent.push('closed') } };
    sent.length = 0;
    await run(other);
    expect(sent).toEqual([]);
    expect(other.location.href.startsWith('https://tachyon.example.invalid/#etl=')).toBe(true);

    const none = { location: { origin: 'https://myetl.snu.ac.kr' }, window: { opener: null } };
    const empty = await run(none, { empty: true });
    expect(empty.said[0]).toMatch(/받은 게 없어요/);
    expect(none.location.href).toBeUndefined();

    const elsewhere = await run({ location: { origin: 'https://example.invalid' }, window: {} });
    expect(elsewhere.said[0]).toMatch(/창에서 눌러/);
    expect(elsewhere.posts).toEqual([]);

    const out = await run({ location: { origin: 'https://myetl.snu.ac.kr' }, window: { opener: null } }, { loggedIn: false });
    expect(out.said[0]).toMatch(/먼저 로그인/);
    expect(out.posts).toEqual([]);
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
