// 서비스 워커: 화면 파일만 저장해 두고, /api(개인 자료)는 절대 저장하지 않는다.
// - 페이지 열기: 네트워크 먼저, 끊기거나 첫 화면이 2.5초 넘게 걸리거나 서버 오류 쪽(5xx)이면 저장해 둔 index.html
// - /assets/*: 파일 이름에 해시가 붙어 있어 저장본 먼저
// 화면을 크게 바꿔 옛 저장본을 한 번에 지우고 싶으면 CACHE 이름의 숫자를 올린다.
const CACHE = 'ngs-shell-v2'; // v2(11-12): 앱 아이콘을 같은 이름으로 바꿈
// 아이콘 주소의 ?v=2는 브라우저가 따로 쥐고 있는 옛 파비콘·홈 화면 아이콘을 새로 받게 하려고 붙였다(index.html·manifest와 같게). 아이콘을 또 바꾸면 숫자를 같이 올린다.
const SHELL = ['/', '/icons/icon-192.png?v=2', '/icons/icon.svg?v=2'];
// /assets/ 저장본은 판마다 이름(해시)이 바뀌어 쌓이기만 한다 → 넣은 차례로 오래된 것부터 지워 이만큼만 둔다.
// ponytail: 넣은 차례 기준이라 오래전에 받은 글꼴 조각도 빠질 수 있다(다시 쓰면 다시 받음). 판 기준으로 지우려면 빌드 때 CACHE 이름에 판 값을 넣는다
const MAX_ASSETS = 300;

async function trimAssets(cache) {
  const assets = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
  await Promise.all(assets.slice(0, -MAX_ASSETS).map((r) => cache.delete(r)));
}

// 첫 화면 HTML은 그 판의 조각(이 HTML이 부르는 /assets/ JS · CSS)을 다 저장한 뒤에만 바꾼다 — 저장본 HTML과 그 판의 조각을 늘 짝으로
// (망이 느려 옛 저장본으로 연 날 새 HTML만 저장돼, 다음 오프라인 실행이 빈 화면이 되지 않게). 하나라도 못 받으면 옛 저장본 그대로
async function saveShell(cache, res) {
  const parts = [...new Set((await res.clone().text()).match(/\/assets\/[^"'\s>]+/g))];
  await cache.addAll(parts);
  await cache.put('/', res);
  await trimAssets(cache);
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // /api(개인 자료)와 서버가 바로 답하는 주소(AI 앱 연결 — wrangler.toml run_worker_first)는 건드리지 않는다
  if (/^\/(api|oauth|\.well-known)\//.test(url.pathname) || url.pathname === '/mcp') return;

  if (req.mode === 'navigate') {
    let saving = null;
    const net = fetch(req).then((res) => {
      // 첫 화면('/', 쿼리만 다른 것 포함)의 정상 응답만 저장한다 — 동의 화면 · 오류 쪽 · 넘겨주기가 앱 자리를 덮지 않게
      if (url.pathname === '/' && res.ok && res.type === 'basic') {
        const copy = res.clone();
        saving = caches.open(CACHE).then((cache) => saveShell(cache, copy));
      }
      return res;
    });
    event.waitUntil(net.then(() => saving).catch(() => {})); // 화면을 내준 뒤에도 저장이 끝날 때까지 깨어 있게
    // 첫 화면('/')만: 망이 느려 2.5초 안에 못 받으면 저장해 둔 화면부터 연다(11-21). 다른 주소는 늘 네트워크
    const slow = url.pathname === '/' ? new Promise((r) => setTimeout(r, 2500)).then(() => caches.match('/')) : new Promise(() => {});
    // 첫 화면이 서버 오류 쪽(5xx — 502 · 503 · 522 …)으로 빨리 와도 저장본을 연다 — 앱이 뜨면 '다시 시도' 화면 · 30초마다 다시 열기가 된다
    const page = url.pathname === '/' ? net.then((res) => (res.status >= 500 ? caches.match('/').then((hit) => hit || res) : res)) : net;
    event.respondWith(Promise.race([page.catch(() => null), slow]).then((res) => res || page.catch(() => caches.match('/'))));
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy).then(() => trimAssets(cache))));
            }
            return res;
          }),
      ),
    );
  }
});
