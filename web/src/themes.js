// 테마 = 색·모서리·글꼴 값 묶음. 화면 구조는 건드리지 않는다.
// 들어 있는 테마의 값은 styles.css(기본) · themes.css(입자는 nine.css가 덮음)에, 첫 칠 바탕은 index.html, 달력 일정 색은 calendar1120.css에 있고,
// 여기서는 고르기 · 기억하기 · 가져오기만 한다(새 테마를 넣는 차례는 docs/tachyon/디자인/테마_만드는_법.md 2절).
// 고른 테마와 가져온 테마는 이 기기(localStorage)에만 둔다. 서버에는 아무것도 안 보낸다.

export const DEFAULT = '바우하우스'; // 11-11 22:42 사람이 ③을 기본으로
// 사람 11-13 01:15 "친구꺼랑 내꺼 디자인 말고는 일단 다 없애주고, 내 시안의 라이트/다크 전환하는건 남겨줘"
// → 테마는 둘: 바우하우스(친구) · 입자(dhsrua555 시연 9판). 입자는 밤 · 낮을 해·달 단추로 바꾼다.
// 사람 11-13 02:47 "일단 이것들 실제 앱 테마에 넣어줘" → 그림 테마(시안 web/design). 하루 고리 · 바탕 그림은 components/art, 모양은 looks/<테마>.css.
// 사람 11-19 01:08 "원자모형 테마는 없애줘" → 셋.
export const ART_THEMES = ['태양계', '오선지', '뉴모피즘'];
export const BUILT_IN = [DEFAULT, '입자 밤', '입자 낮', ...ART_THEMES];
export const PARTICLE = { night: '입자 밤', day: '입자 낮' };
// 예전 이름을 골라 둔 기기: '화면까지 바뀌던 테마'는 같은 색으로, 뺀 테마는 기본으로
const RENAMED = { 입자: '입자 밤', 종이: '입자 낮', '차분한 종이': DEFAULT, '벤토 위젯': DEFAULT, '조용한 갤러리': DEFAULT, '호박색 터미널': DEFAULT, '원자 모형': DEFAULT };

// 테마가 바꿀 수 있는 값의 이름. 가져온 테마에서 이 밖의 이름은 버린다.
export const KEYS = `--bg --card --inset --raised --heading --text --text2 --text3 --line --grid --line-strong --fill --bubble
  --accent --accent-press --accent-text --on-accent --focus --warn --warn-bg --danger
  --stamp --highlight --postit --postit-text2 --postit-unknown --now --dot-off --today-wash
  --ev-class --ev-ics --ev-memo --ev-deadline --ev-text --ev-important --mark-class --mark-task --ev-mine-line --together --together-bg
  --snack-bg --snack-text --snack-action --scrim --shadow
  --r-chip --r-postit --r-card --r-btn --r-bubble --r-sheet --font --font-head
  --map-bg --map-dot --map-halo --map-route --map-pin --map-pin-text --map-label
  --tint-0 --tint-1 --tint-2 --tint-3 --tint-4 --tint-5 --tint-6 --tint-7 --cal-sat --cal-sun --ev-fill`.split(/\s+/); // 끝줄 = 주간 달력 일정 색 · 토 · 일 색 · 면 진하기(calendar1120.css)

const PICK = 'tachyon_theme'; // 고른 테마 이름(테마 창에서 고를 때만 적는다)
const MINE = 'tachyon_themes'; // 가져온 테마 목록
export const MAX_MINE = 20;

// 값에 쓸 수 있는 글자만 받는다. 바깥 주소를 부르는 값(url 등)은 안 받는다.
const SAFE = /^[#\w\s.,%()'"/*+-]+$/; // * · +는 calc 값(입자 테마 --bg의 calc(0 * 100%))
const UNSAFE = /url|image|expression|@|\\/i;

// 붙여 넣은 글 → { name, dark, vars, dropped(버린 값 수) }. 잘못된 글이면 까닭을 적은 Error를 던진다.
export function parseTheme(text) {
  if (String(text).length > 20000) throw new Error('글이 너무 길어요. 2만 자 안으로 줄여 주세요');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('글을 읽지 못했어요. { 로 시작해서 } 로 끝나는지 봐 주세요');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('테마 글이 아니에요. ‘지금 값 채우기’로 본을 받아 고쳐 주세요');
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > 20) throw new Error('이름(name)을 1~20자로 적어 주세요');
  // 예전 테마 이름(RENAMED)도 막는다 — 다시 열 때 currentTheme이 들어 있는 테마로 바꿔 읽는다
  if (BUILT_IN.includes(name) || Object.hasOwn(RENAMED, name)) throw new Error(`'${name}' 이름은 이미 쓰고 있어요. 다른 이름을 적어 주세요`); // 받침 없는 이름에 '은'이 붙지 않게
  if (!raw.vars || typeof raw.vars !== 'object' || Array.isArray(raw.vars)) throw new Error('값 목록(vars)이 없어요. 바꿀 값을 "vars": { … } 안에 적어 주세요');
  const vars = {};
  let dropped = 0;
  for (const [key, value] of Object.entries(raw.vars)) {
    if (!KEYS.includes(key)) dropped += 1;
    else if (typeof value !== 'string' || !value.trim() || value.length > 300 || !SAFE.test(value) || UNSAFE.test(value)) throw new Error(`${key} 값을 쓸 수 없어요. 색, 길이, 글꼴 이름 같은 값만 넣어 주세요`);
    else vars[key] = value.trim();
  }
  if (!Object.keys(vars).length) throw new Error('쓸 수 있는 값이 하나도 없어요. ‘지금 값 채우기’로 본을 받아 고쳐 주세요');
  // 바탕(--bg)이 #rgb · #rrggbb면 밝기로 밤 · 낮을 정한다 — 밝은 본(dark: false)의 색만 어둡게 고쳐도 날짜 칸 · 스크롤 막대가 어두운 모양으로
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(vars['--bg'] ?? '')?.[1].replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3');
  const dark = hex ? parseInt(hex.slice(0, 2), 16) * 0.299 + parseInt(hex.slice(2, 4), 16) * 0.587 + parseInt(hex.slice(4), 16) * 0.114 < 128 : raw.dark === true;
  return { name, dark, vars, dropped };
}

export function loadThemes() {
  try {
    const list = JSON.parse(localStorage.getItem(MINE) || '[]');
    return Array.isArray(list) ? list.filter((t) => t && typeof t.name === 'string' && t.vars && typeof t.vars === 'object') : [];
  } catch {
    return [];
  }
}

export function saveThemes(list) {
  try {
    localStorage.setItem(MINE, JSON.stringify(list));
  } catch {
    // 저장이 막힌 브라우저에서는 이번에 열어 둔 동안만 쓴다
  }
}

export function currentTheme() {
  try {
    const name = localStorage.getItem(PICK) || DEFAULT;
    if (loadThemes().some((t) => t.name === name)) return name; // 예전 이름으로 전에 가져온 테마는 그대로
    const now = RENAMED[name] ?? name;
    return BUILT_IN.includes(now) ? now : DEFAULT; // 목록에 없는 이름(다른 탭에서 지운 가져온 테마 등)은 applyTheme처럼 기본으로
  } catch {
    return DEFAULT;
  }
}

// 테마를 화면에 입히고, 고른 것이면(save) 기억한다. 없는 이름이면 기본 테마로. 돌려주는 값 = 실제로 입힌 이름.
// 앱을 열 때 입히는 것은 기억하지 않는다 — 기본 이름을 적어 두면 다음에 기본이 바뀌어도 옛 옷으로 남는다.
export function applyTheme(name, mine = loadThemes(), { save = true } = {}) {
  const root = document.documentElement;
  const own = mine.find((t) => t.name === name);
  if (!own && Object.hasOwn(RENAMED, name)) name = RENAMED[name];
  if (!own && !BUILT_IN.includes(name)) name = DEFAULT;
  loadFonts(name, own);
  // 고를 때만 색이 천천히 넘어간다(9판의 밤 ↔ 낮 전환). 앱을 열 때는 바로.
  // 11-19 사람 "모션이 전체적으로 너무 렉": 예전엔 모든 요소의 색 · 그림자에 전환을 걸어 0.6~0.9초 동안 매 장면 화면 전체 스타일을 다시 셌다.
  // 이제는 바뀌기 전 화면 사진을 새 화면 위에서 걷어 내는 한 번의 겹침(View Transitions, 합성기에서만 움직임). 못 쓰는 브라우저는 바로 바뀐다
  const fade = save && document.startViewTransition && !document.querySelector('.theme-loader') && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const dress = () => paintTheme(root, name, own);
  if (fade) document.startViewTransition(dress);
  else dress();
  if (save) {
    try {
      localStorage.setItem(PICK, name);
    } catch {
      // 못 적어도 이번 화면에는 입혀졌다
    }
  }
  return name;
}

// 그 테마의 글꼴을 받기 시작한다(입힐 때. 테마를 바꿀 때는 switchTheme이 덮개를 띄우면서 먼저).
// 가져온 테마(own)는 적힌 글꼴 이름으로 고른다 — 그림 · 입자 테마 본으로 만든 테마도 앱을 다시 열 때 같은 글꼴로
function loadFonts(name, own) {
  const font = own ? `${own.vars['--font'] ?? ''} ${own.vars['--font-head'] ?? ''}` : '';
  if (ART_THEMES.includes(name) || /Hahmlet|Noto Serif KR|Cinzel|DM Serif|Nunito|Noto Music/.test(font)) import('./components/art/fonts.js').catch(() => null); // 그림 테마 글꼴은 고를 때만
  // 입자 테마는 9판 글꼴(Inter · Noto Sans KR, 9판과 같은 곳에서)을 처음 고를 때 한 번 받는다. 받는 동안은 비슷한 Pretendard로 보인다
  // (가져온 테마는 Inter가 적혔을 때만 — 바우하우스 본의 --font에도 뒷순위로 'Noto Sans KR'이 있다)
  if ((name.startsWith('입자') || /\bInter\b/.test(font)) && !document.getElementById('nine-font')) {
    const link = Object.assign(document.createElement('link'), { id: 'nine-font', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Noto+Sans+KR:wght@300;400;500&display=swap' });
    link.onerror = () => link.remove(); // 끊긴 채 받다 실패하면 지워 둔다 — 남아 있으면 다시 연결된 뒤 골라도 안 받는다
    document.head.append(link);
  }
}

function paintTheme(root, name, own) {
  for (const key of KEYS) root.style.removeProperty(key);
  root.style.colorScheme = '';
  if (own) {
    // 가져온 테마: 기본 테마 위에 적힌 값만 덮는다
    delete root.dataset.theme;
    for (const key of KEYS) if (typeof own.vars[key] === 'string') root.style.setProperty(key, own.vars[key]);
    root.style.colorScheme = own.dark ? 'dark' : 'light';
  } else if (name === DEFAULT) delete root.dataset.theme;
  else root.dataset.theme = name;
  // 폰 주소창 색도 바탕색에 맞춘다(기본 테마는 index.html에 적힌 값 그대로).
  // 풀린 색(rgb)으로 — --bg 글은 입자에서 color-mix(…)라 못 읽는 브라우저가 있다. body는 늘 var(--bg)(html은 그림 테마가 그라데이션으로 덮어 색이 투명일 수 있음)
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.dataset.base ??= meta.content;
    meta.content = name === DEFAULT ? meta.dataset.base : getComputedStyle(document.body).backgroundColor;
  }
}

// 지금 화면에 입혀진 값을 테마 글로. 새 테마를 만들 때 본으로 쓴다.
// 이름은 가져온 테마와 겹치지 않게('내 테마', '내 테마 2' …) — 늘 '내 테마'면 둘째로 만든 테마가 첫 테마를 덮는다
export function themeText(mine = loadThemes()) {
  const cs = getComputedStyle(document.documentElement);
  const vars = {};
  for (const key of KEYS) {
    const value = cs.getPropertyValue(key).trim();
    if (value) vars[key] = value;
  }
  let name = '내 테마';
  for (let n = 2; mine.some((t) => t.name === name); n += 1) name = `내 테마 ${n}`;
  return JSON.stringify({ name, dark: cs.colorScheme === 'dark', vars }, null, 1);
}

// 테마 무리(바우하우스 · 입자 · 그림 테마 하나하나)를 오갈 때(사람 11-13 01:48 "로딩 시간이 생길 수 있으니까 각 테마별 로딩 화면을 만들고 바뀌게 해줘"):
// 넘어갈 테마의 로딩 화면(loader.css)을 먼저 덮고(그 테마 글꼴도 이때 받기 시작), 그 뒤에서 테마를 바꾸고, 글꼴까지 준비되면 걷는다. 밤 ↔ 낮은 9판처럼 바로 이어서 바뀐다.
const family = (name) => (String(name || '').startsWith('입자') ? '입자' : ART_THEMES.includes(name) ? name : '바우하우스');
const DOTS = Array.from({ length: 56 }, (_, i) => {
  const a = (i / 56) * 2 * Math.PI - Math.PI / 2;
  const r = 40 + (i % 3) * 6; // 세 겹
  const x = 50 + r * Math.cos(a);
  const y = 50 + r * Math.sin(a);
  const k = ((i * 37) % 56) / 56; // 흩어진 자리 · 모이는 차례(고정된 섞기)
  const fx = Math.round(Math.cos(i * 2.39996) * 160);
  const fy = Math.round(Math.sin(i * 2.39996) * 160);
  return `<i style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--fx:${fx}px;--fy:${fy}px;--d:${Math.round(k * 420)}ms;--c:${['#8f7bff', '#35e0c0', '#ff6fb5', '#5aa2ff', '#ffa04a', '#fff', '#fff', '#fff'][i % 8]}"></i>`;
}).join('');
const LOADER = {
  입자: `<div class="ld-ring">${DOTS}<b class="ld-ty"></b><span class="ld-name">Tachyon</span></div><p>입자로 넘어가는 중</p>`,
  바우하우스: '<div class="ld-shapes"><i class="c"></i><i class="s"></i><i class="t"></i></div><span class="ld-word">Tachyon</span><span class="ld-bar"></span><p>바우하우스로 넘어가는 중</p>',
  // 그림 테마: 고리의 얼굴을 작게(해와 궤도 · 오선 위 음표 · 볼록한 구슬) + 그 테마 글꼴의 이름
  태양계: '<div class="ld-art"><b></b><i></i><i></i></div><span class="ld-word">Tachyon</span><p>태양계로 넘어가는 중</p>',
  오선지: '<div class="ld-art"><b></b><i>♩</i><i>♫</i><i>♩</i></div><span class="ld-word">Tachyon</span><p>오선지로 넘어가는 중</p>',
  뉴모피즘: '<div class="ld-art"><b></b><i></i></div><span class="ld-word">Tachyon</span><p>뉴모피즘으로 넘어가는 중</p>',
};
const LOADER_CLASS = { 입자: 'nine', 바우하우스: 'bauhaus', 태양계: 'art solar', 오선지: 'art staff', 뉴모피즘: 'art soft' };
let pending = null; // 덮개 뒤에서 기다리는 테마 바꾸기(380ms)
export function switchTheme(name, mine = loadThemes()) {
  const root = document.documentElement;
  if (pending) {
    // 아직 안 입힌 앞 고름(덮는 380ms 안에 또 고름 — 키보드 · popover 없는 웹뷰)은 버린다. 안 그러면 늦게 입혀져 저장된다
    clearTimeout(pending);
    pending = null;
    document.querySelector('.theme-loader')?.remove();
  }
  const own = mine.find((t) => t.name === name);
  const to = own ? '바우하우스' : family(name);
  if (to === family(root.dataset.theme) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return applyTheme(name, mine);
  document.querySelector('.theme-loader')?.remove();
  const cover = document.createElement('div');
  cover.className = `theme-loader ${LOADER_CLASS[to]}${name === PARTICLE.day ? ' day' : ''}`;
  cover.setAttribute('aria-hidden', 'true'); // 꾸밈 덮개 — 글째 새로 붙인 role=status는 화면 낭독기가 못 읽을 때가 많다
  cover.innerHTML = LOADER[to];
  if (own) {
    // 가져온 테마는 바우하우스 위에 입혀 덮개 모양은 바우하우스, 글은 고른 이름, 색은 그 테마의 바탕 · 글자색(어두운 테마로 갈 때 흰 덮개가 번쩍이지 않게)
    const p = cover.querySelector('p');
    p.textContent = `'${name}' 테마로 넘어가는 중`;
    Object.assign(cover.style, { background: own.vars['--bg'] ?? '', color: own.vars['--text'] ?? '' });
    p.style.color = own.vars['--text2'] ?? '';
  }
  document.body.append(cover);
  // 열린 시트(모달)보다 위에 오게 맨 위 층(popover)에 올린다. 못 쓰는 웹뷰는 z-index로만 덮는다
  if (cover.showPopover) {
    cover.popover = 'manual';
    cover.showPopover();
  }
  loadFonts(name, own); // 덮는 동안 새 테마 글꼴을 먼저 받기 시작한다
  const shown = new Promise((r) => setTimeout(r, 700)); // 11-21: 1.5초 → 0.7초(기다림 줄이기)
  pending = setTimeout(() => {
    pending = null;
    applyTheme(name, mine);
    // 새 테마로 한 번 배치해 쓸 글꼴을 부른 뒤에 ready를 읽는다(바꾸기 전에 읽으면 이미 끝난 약속). 글꼴이 늦어도 1초까지만
    void root.offsetWidth;
    const fonts = Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1000))]);
    Promise.all([shown, fonts]).then(() => {
      cover.classList.add('out');
      setTimeout(() => cover.remove(), 500);
    });
  }, 380); // 덮개가 다 덮은 뒤
  return name; // 테마 창이 고른 이름(들어 있는 것 · 가져온 것)만 넘긴다
}
