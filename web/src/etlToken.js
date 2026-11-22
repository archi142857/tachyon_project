// eTL(Canvas) 액세스 토큰 알아보기 — 컨셉 몫(EtlSheet.jsx와 같이, 11-13 사람 피드백 '클릭만 하면 되도록'·'eTL에서 돌아가기').
// 복사해 둔 글이 토큰 모양일 때만 '연결할까요?'를 띄운다. 다른 글(비밀번호·메모 등)은 화면에만 두고 서버로 보내지 않는다.
// 토큰 모양: '숫자~영문·숫자'(예: 1234~AbCd…, 뒤는 보통 64자). eTL 비밀번호와 섞이지 않게 길이도 본다.

const TOKEN = /^\d{1,8}~[A-Za-z0-9]{20,}$/;

/** 복사한 글에서 토큰을 꺼낸다(앞뒤 공백·줄바꿈 무시). 토큰이 아니면 null */
export function tokenFrom(text) {
  if (typeof text !== 'string') return null;
  const t = text.replace(/\s+/g, '');
  return TOKEN.test(t) ? t : null;
}

/** 화면에 보일 때는 끝 4자만: '…a1B2' */
export function maskToken(token) {
  return token ? `…${token.slice(-4)}` : '';
}

// ── 원터치 연결(11-20 사람 "로그인만 하면 나머진 알아서 · 안 된다고만 하지 말고 우회해서") ──
// 학생이 eTL(서울대 로그인 화면)에 직접 로그인하면, eTL 쪽 화면 안에서 grab()을 돌려 토큰을 만들고 캘린더 주소를 읽는다.
// 비밀번호는 서울대 화면에만 들어가고 Tachyon은 보지 않는다(계획.md '비밀번호는 절대 받지 않음' 그대로).
//   - 안드로이드 앱: 앱 안 창(app/android-native EtlPlugin.kt)이 eTL 쪽이 뜰 때마다 nativeScript()를 돌린다 → 완전 자동
//   - PC 브라우저: 다른 사이트 화면에 글을 넣을 길이 북마크뿐이라 bookmarklet()(처음 한 번 즐겨찾기 줄로 끌어다 놓기 → 로그인 뒤 한 번 누르기)
// 서버는 토큰만 있으면 캘린더 주소도 스스로 찾는다(worker/9_etl.js linkCalendar) — ics는 토큰을 못 만들 때의 대비.
export const ETL_ORIGIN = 'https://myetl.snu.ac.kr';

/**
 * eTL 화면 안에서 도는 함수. 글로 바꿔(Function.toString) 다른 화면에 넣으므로 밖의 이름을 하나도 쓰지 않는다(북마크는 한 줄로 넣으니 // 주석도).
 * → 로그인 전이면 null, 로그인했으면 { token, ics }(못 얻은 것은 null)
 * 토큰 만들기: 2024년 뒤 Canvas는 POST /api/v1/users/self/tokens(token[…], 학생은 만료 120일 안 필수),
 * 그 전 Canvas는 POST /profile/tokens(access_token[…]) — 서울대 eTL은 11-20 기준 앞 경로가 없어 뒤쪽. 응답의 visible_token이 토큰.
 * 옛 경로도 같은 만료(119일)를 준다 — 만료 없는 토큰이 연결할 때마다 eTL에 쌓이지 않게(만료되면 서버가 '다시 연결해 주세요').
 * 세션 요청이라 CSRF 값(_csrf_token 쿠키)을 머리와 본문에 같이 넣고, 세션 JSON 앞에 붙는 while(1);은 떼고 읽는다.
 */
export async function grab() {
  const read = async (r) => JSON.parse((await r.text()).replace(/^while\(1\);/, ''));
  const me = await fetch('/api/v1/users/self/profile', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (!me.ok) return null;
  const ics = ((await read(me)).calendar || {}).ics || null;
  const csrf = decodeURIComponent((document.cookie.match(/(?:^|;\s*)_csrf_token=([^;]*)/) || [])[1] || '');
  const until = new Date(Date.now() + 119 * 864e5).toISOString();
  const tries = [
    ['/api/v1/users/self/tokens', { 'token[purpose]': 'Tachyon', 'token[expires_at]': until }],
    ['/profile/tokens', { 'access_token[purpose]': 'Tachyon', 'access_token[expires_at]': until }],
  ];
  for (const [path, fields] of tries) {
    const r = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-CSRF-Token': csrf },
      body: new URLSearchParams({ ...fields, authenticity_token: csrf }),
    });
    if (!r.ok) continue;
    const token = (await read(r).catch(() => ({}))).visible_token;
    if (token) return { token, ics };
  }
  return { token: null, ics };
}

/** 앱 안 창에 넣는 글: 로그인 전이면 { wait: true }(다음 쪽에서 다시), 끝나면 { token, ics } 또는 { error } */
export function nativeScript() {
  return `(${grab})().then((r) => TachyonEtl.done(JSON.stringify(r || { wait: true })), (e) => TachyonEtl.done(JSON.stringify({ error: String(e) })))`;
}

// PC 북마크의 작은 창 주소(/?etl-link → main.jsx가 앱 화면 대신 EtlLink.jsx만 그린다)
export const LINK_PARAM = 'etl-link';

/**
 * PC 즐겨찾기 줄에 끌어다 놓는 북마크 주소(javascript:). eTL 창에서 누르면 그 자리에서 Tachyon 작은 창(/?etl-link, EtlLink.jsx)을 열고
 * grab()한 것을 그 창에 보낸다 → 작은 창이 연결하고(Tachyon 주소라 로그인 그대로) 열린 Tachyon 탭들에 알린 뒤(onEtlLinked) 저절로 닫힌다.
 * eTL 탭은 옮기지도 닫지도 않고 오른쪽 위에 알림 한 줄만 띄운다(11-23 사람 "북마크 누르니까 원래 etl이었던 창이 타키온으로 바뀌는데,, 이거 수정해줘").
 * 작은 창은 누른 그 순간에 열어야 팝업 차단에 걸리지 않아서 eTL 로그인 확인 전에 연다(로그인 전이면 바로 닫는다).
 * 주고받기: 작은 창 → { tachyonEtlReady: 1 } → 북마크 → { tachyonEtl: 1, token, ics } → 작은 창 → { tachyonEtlDone: 1, ok, text }.
 * 서로 보낸 곳(origin)과 창(source)을 확인하고, 토큰은 주소에 싣지 않는다.
 * 옛 북마크(11-20~23판: eTL 탭을 Tachyon #etl=로 옮김 · Tachyon이 연 창이면 보내고 닫음)가 보낸 것도 그대로 받는다(catchHashGift · EtlSheet OneTouch).
 * 글은 한 줄로 합쳐지니 // 주석을 넣지 않는다.
 */
export function bookmarklet(origin) {
  const to = JSON.stringify(origin);
  const code = `(() => {
    if (location.origin !== ${JSON.stringify(ETL_ORIGIN)}) return alert('eTL(myetl.snu.ac.kr) 창에서 눌러 주세요');
    const say = (text, ok) => {
      let n = document.getElementById('tachyon-etl-say');
      if (!n) {
        n = document.createElement('div');
        n.id = 'tachyon-etl-say';
        n.setAttribute('role', 'status');
        n.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;max-width:360px;padding:12px 16px;border-radius:10px;color:#fff;font:600 14px/1.5 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28)';
        document.body.appendChild(n);
      }
      n.style.background = ok === false ? '#b3261e' : '#141414';
      n.textContent = text;
      clearTimeout(n.tachyonHide);
      if (ok !== undefined) n.tachyonHide = setTimeout(() => n.remove(), ok ? 8000 : 15000);
    };
    const pop = window.open(${to} + '/?${LINK_PARAM}', 'tachyon-etl-link', 'popup,width=440,height=420');
    if (!pop) return say('작은 창이 막혔어요. 주소창 오른쪽의 팝업 차단 표시에서 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요', false);
    say('Tachyon에 연결하는 중…');
    let ready = false;
    let gift = null;
    let over = false;
    let watch = 0;
    const end = (text, ok, close) => {
      over = true;
      clearInterval(watch);
      if (close) pop.close();
      say(text, ok);
    };
    const go = () => {
      if (!ready || !gift) return;
      pop.postMessage(gift, ${to});
      gift = null;
    };
    window.addEventListener('message', (e) => {
      if (over || e.origin !== ${to} || e.source !== pop || !e.data) return;
      if (e.data.tachyonEtlReady === 1) {
        ready = true;
        go();
      }
      if (e.data.tachyonEtlDone === 1) end(String(e.data.text || ''), e.data.ok === true);
    });
    watch = setInterval(() => {
      if (!over && pop.closed) end('연결하기 전에 Tachyon 작은 창이 닫혔어요. 다시 눌러 주세요', false);
    }, 700);
    (${grab})().then((r) => {
      if (!r) return end('eTL에 먼저 로그인한 뒤 다시 눌러 주세요', false, true);
      if (!r.token && !r.ics) return end('eTL에서 받은 게 없어요. Tachyon eTL 연결 창의 ‘직접 토큰 넣기’로 해 주세요', false, true);
      gift = { tachyonEtl: 1, token: r.token, ics: r.ics };
      go();
    }, (err) => {
      console.error(err);
      end('eTL 연결을 만들지 못했어요. eTL 화면을 새로 고친 뒤 다시 눌러 주세요', false, true);
    });
  })();void 0`;
  return `javascript:${encodeURIComponent(code.replace(/\s*\n\s*/g, ' '))}`;
}

/** PUT /api/etl 답(api.connectEtl) → 작은 창 · eTL 알림 한 줄. 답이 왔으면 토큰은 저장된 것(목록 받기가 모자라도) */
export function linkText(r) {
  const x = r?.result;
  const cal = r?.calendar?.saved ? ' · eTL 캘린더도 연결' : '';
  if (x?.ok && !x.recent) return `✓ Tachyon에 eTL을 연결했어요 — 과목 ${x.courses}개 · 과제 ${x.tasks}개 · 공지 ${x.notices}개 · 강의자료 ${x.files}개${cal}`;
  if (x && !x.ok) return `✓ Tachyon에 eTL을 연결했어요. 목록은 아직 다 받지 못해서 Tachyon이 곧 다시 받아요${cal}`;
  return `✓ Tachyon에 eTL을 연결했어요${cal}`;
}

// 작은 창이 연결을 마치면 열린 Tachyon 탭들(EtlSheet · 첫 설정 · 대시보드)이 다시 읽게 알린다 — 같은 Tachyon 주소끼리만 닿는다
const LINKED = 'tachyon-etl-linked';
export function announceEtlLinked() {
  try {
    const c = new BroadcastChannel(LINKED);
    c.postMessage({ linked: 1 });
    c.close();
  } catch {
    /* BroadcastChannel이 없는 옛 브라우저: 그 탭은 창을 다시 열 때 읽는다 */
  }
}

/** 알림이 올 때마다 fn() → 그만 들을 함수 */
export function onEtlLinked(fn) {
  let c;
  try {
    c = new BroadcastChannel(LINKED);
  } catch {
    return () => {};
  }
  c.onmessage = (e) => e.data?.linked === 1 && fn();
  return () => c.close();
}

/** 북마크가 보낸 것인지 보고 { token, ics }로(모양이 틀리면 null). postMessage · #etl= 둘 다 */
export function giftFrom(data) {
  if (!data || data.tachyonEtl !== 1) return null;
  const token = tokenFrom(data.token || '');
  const ics = typeof data.ics === 'string' && data.ics.startsWith(`${ETL_ORIGIN}/`) ? data.ics : null;
  return token || ics ? { token, ics } : null;
}

// #etl=…는 처음 열 때(App.jsx) 받아 두고 주소에서 바로 지운다 — 로그인 화면이어도 주소 · 방문 기록에 남지 않게.
// 구글 로그인으로 나갔다 와도 대시보드가 꺼내 쓰게 sessionStorage에 둔다(TT Wizard 링크와 같은 방식, api.js catchTtwLink)
const GIFT_KEY = 'tachyon_etl_gift';
let held = null; // sessionStorage가 막힌 브라우저면 이번 화면에서만

export function catchHashGift() {
  const h = window.location.hash;
  if (!h.startsWith('#etl=')) return;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  held = h.slice(5);
  try {
    sessionStorage.setItem(GIFT_KEY, held);
  } catch {
    /* 저장이 막힌 브라우저면 이번에만 */
  }
}

/** 받아 둔 #etl=…를 한 번만 꺼낸다 → { token, ics } · 없거나 모양이 틀리면 null */
export function takeHashGift() {
  catchHashGift();
  let raw = held;
  held = null;
  try {
    raw ??= sessionStorage.getItem(GIFT_KEY);
    sessionStorage.removeItem(GIFT_KEY);
  } catch {
    /* 저장이 막힌 브라우저 */
  }
  try {
    return raw ? giftFrom(JSON.parse(decodeURIComponent(raw))) : null;
  } catch {
    return null;
  }
}
