import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN, DEFAULT, KEYS, PARTICLE, currentTheme, loadThemes, parseTheme, themeText } from './themes.js';

// 블록 글 → { '--이름': '값' }
const decls = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const paper = decls(read('./styles.css').split(`[data-theme='${DEFAULT}'] {`)[1].split('\n}')[0]);
// 다른 테마는 기본 테마 위에 덮인다
const themes = { [DEFAULT]: paper };
for (const m of read('./themes.css').matchAll(/, \[data-theme='([^']+)'\] \{([^}]*)\}/g)) themes[m[1]] = { ...paper, ...decls(m[2]) };
// 입자 두 테마의 실제 화면 값: nine.css가 같은 이름을 --t(밤 0 · 낮 1)에서 color-mix로 다시 정한다(themes.css 입자 값은 고르기 창 견본에만 보인다)
const nine = decls(read('./nine.css').split("html[data-theme^='입자'] {")[1].split('\n}')[0].replace(/\/\*[\s\S]*?\*\//g, ''));
// 주간 달력의 일정 색 · 토 · 일 색 · 면 진하기(바우하우스 값 = calendar1120.css :root, 다른 테마는 그 파일에 한 줄씩)
const cal = decls(read('./calendar1120.css').split(':root {')[1].split('}')[0]);

// 색 → [r, g, b, a](0~1). #rgb · #rrggbb · var(--x) · transparent · color-mix(in srgb, …)(nine.css에 쓰인 꼴)만 셈하고,
// 빠진 값 · 모르는 꼴은 멈춘다 — 잴 수 없는 짝이 말없이 통과로 세이지 않게. v = '--이름' 또는 색 글
// 'calc(66% + 12% * var(--t))' · 'clamp(0%, …, 100%)' · '7%' → 0~1
const percent = (expr, t) => Function('clamp', `return ${expr.replace(/var\(--t\)/g, t).replace(/calc\(/g, '(').replace(/([\d.]+)%/g, '($1 / 100)')}`)((lo, x, hi) => Math.min(Math.max(lo, x), hi));
function rgba(vars, v, t) {
  const s = v.startsWith('--') ? vars[v] : v;
  if (s === undefined) throw new Error(`${v} 값이 없어요`);
  const ref = /^var\((--[\w-]+)\)$/.exec(s);
  if (ref) return rgba(vars, ref[1], t);
  if (s === 'transparent') return [0, 0, 0, 0];
  if (/^#[0-9a-f]{3}$/i.test(s)) return rgba(vars, s.replace(/\w/g, (c) => c + c), t);
  if (/^#[0-9a-f]{6}$/i.test(s)) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255).concat(1);
  const body = /^color-mix\(in srgb, (.+)\)$/.exec(s)?.[1];
  if (!body) throw new Error(`잴 수 없는 색 '${s}'`);
  let cut = 0; // 두 색을 가르는 맨 바깥 쉼표
  for (let depth = 0; cut < body.length && !(body[cut] === ',' && !depth); cut += 1) depth += body[cut] === '(' ? 1 : body[cut] === ')' ? -1 : 0;
  const [[a, pa], [b, pb]] = [body.slice(0, cut), body.slice(cut + 1)].map((part) => {
    const m = /^\s*(.+?)(?:\s+((?:calc|clamp)\(.*\)|[\d.]+%))?\s*$/.exec(part);
    return [rgba(vars, m[1], t), m[2] ? percent(m[2], t) : null];
  });
  const p = pa ?? 1 - (pb ?? 0.5);
  const q = pb ?? 1 - p;
  const alpha = (a[3] * p + b[3] * q) / (p + q); // CSS color-mix: 투명도를 곱한 채로 섞고, 몫의 합이 100% 아래면 그만큼 옅게
  return [0, 1, 2].map((i) => (alpha ? (a[i] * a[3] * p + b[i] * b[3] * q) / (p + q) / alpha : 0)).concat(alpha * Math.min(1, p + q));
}
const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])); // 반투명 글자는 바탕 위에 섞인 색으로 잰다

// WCAG 대비(1~21)
function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [글자, 바탕, 최소 대비]. 글자는 4.5, 선·표시는 3. 지금(--now)은 시각 글자에도 쓰여 4.5(디자인 11-11 23:25).
const PAIRS = [
  ['--text', '--bg', 4.5], ['--text', '--card', 4.5], ['--heading', '--card', 4.5], ['--text', '--fill', 4.5],
  ['--text2', '--bg', 4.5], ['--text2', '--card', 4.5], ['--text2', '--fill', 4.5], ['--text2', '--inset', 4.5], ['--text3', '--card', 4.5],
  ['--accent-text', '--bg', 4.5], ['--accent-text', '--card', 4.5], ['--on-accent', '--accent', 4.5],
  ['--danger', '--card', 4.5], ['--warn', '--warn-bg', 4.5],
  ['--ev-text', '--ev-class', 4.5], ['--ev-text', '--ev-ics', 4.5], ['--ev-text', '--ev-memo', 4.5], ['--ev-text', '--ev-deadline', 4.5],
  ['--snack-text', '--snack-bg', 4.5], ['--snack-action', '--snack-bg', 4.5],
  ['--map-pin-text', '--map-pin', 4.5], ['--map-label', '--map-bg', 4.5],
  ['--line-strong', '--card', 3], ['--focus', '--card', 3], ['--now', '--card', 4.5], ['--mark-class', '--card', 3],
  ['--together', '--card', 3], ['--together', '--together-bg', 4.5], // 다 같이 빈 시간(11-13 디자인 D): 칩 글자·띠 점선
  ['--mark-task', '--card', 3], // 주 달력 마감 칩의 막대(calendar1120.css) — 바우하우스는 아래 예외
];

describe('테마 값', () => {
  it('themes.css의 블록과 BUILT_IN의 이름이 같다', () => {
    expect(Object.keys(themes)).toEqual(BUILT_IN);
  });

  it('KEYS의 이름은 기본 테마에 있다(지도 색은 테마에만, 주간 달력 색은 calendar1120.css에 있어도 된다)', () => {
    expect(KEYS.filter((k) => !k.startsWith('--map-') && !(k in paper) && !(k in cal))).toEqual([]);
    expect(Object.keys(cal).filter((k) => !KEYS.includes(k))).toEqual([]); // 주간 달력 색도 가져온 테마가 바꿀 수 있다
  });

  for (const [name, vars] of Object.entries(themes)) {
    it(`${name}: 기본 테마의 색을 빠짐없이 정하고, 모르는 이름이 없다`, () => {
      const own = name === DEFAULT ? paper : decls(read('./themes.css').split(`, [data-theme='${name}'] {`)[1].split('}')[0]);
      const colors = Object.keys(paper).filter((k) => paper[k].startsWith('#'));
      expect(colors.filter((k) => !(k in own))).toEqual([]);
      if (name !== DEFAULT) expect(Object.keys(own).filter((k) => !KEYS.includes(k))).toEqual([]);
      if (name === DEFAULT) expect(colors.filter((k) => !KEYS.includes(k))).toEqual([]); // 기본 테마의 색은 모두 가져온 테마가 바꿀 수 있는 이름
    });

    // 입자는 고르기 창 견본(themes.css)과 실제 화면(nine.css, 밤 --t 0 · 낮 1)을 둘 다 잰다
    const screens = name.startsWith('입자') ? [[vars, 0], [{ ...vars, ...nine }, name === PARTICLE.day ? 1 : 0]] : [[vars, 0]];
    it(`${name}: 글자가 바탕 위에서 읽힌다`, () => {
      for (const [v, t] of screens) {
        // 바우하우스 --mark-task #edb200은 흰 바탕에서 옅어 늘 --accent-text 테와 같이 쓴다(styles.css 주석) — 모양은 바꾸지 않는다
        const low = PAIRS.filter(([fg]) => !(name === DEFAULT && fg === '--mark-task'))
          .map(([fg, bg, min]) => {
            const back = rgba(v, bg, t);
            return [fg, bg, min, contrast(over(rgba(v, fg, t), back), back)];
          })
          .filter(([, , min, c]) => !(c >= min))
          .map(([fg, bg, min, c]) => `${fg} / ${bg} = ${c.toFixed(2)} (최소 ${min}, --t ${t})`);
        expect(low).toEqual([]);
      }
    });
  }
});

describe('가져온 테마 글', () => {
  const text = (theme) => JSON.stringify(theme);

  it('맞는 글은 받고, 모르는 이름은 버리고 센다', () => {
    const got = parseTheme(text({ name: ' 내 테마 ', dark: true, vars: { '--bg': '#000000', '--font': "'D2Coding', monospace", '--nope': '#fff' } }));
    expect(got).toEqual({ name: '내 테마', dark: true, vars: { '--bg': '#000000', '--font': "'D2Coding', monospace" }, dropped: 1 });
  });

  it('바탕이 #색이면 dark는 그 밝기로 정한다(밝은 본의 색만 어둡게 고친 글), 아니면 적힌 대로', () => {
    expect(parseTheme(text({ name: '가', dark: false, vars: { '--bg': '#1a1a1a' } })).dark).toBe(true);
    expect(parseTheme(text({ name: '가', dark: true, vars: { '--bg': '#fff' } })).dark).toBe(false);
    expect(parseTheme(text({ name: '가', dark: true, vars: { '--accent': '#0b57d0' } })).dark).toBe(true);
    expect(parseTheme(text({ name: '가', vars: { '--bg': 'color-mix(in srgb, #040406, #f3efe6 calc(0 * 100%))' } })).dark).toBe(false);
  });

  it('들어 있는 테마의 값을 그대로 적은 글은 받는다(지금 값 채우기 → 가져오기)', () => {
    for (const vars of Object.values(themes)) {
      const own = Object.fromEntries(KEYS.filter((k) => vars[k]).map((k) => [k, vars[k]]));
      expect(parseTheme(text({ name: '본', vars: own })).vars).toEqual(own);
    }
    expect(parseTheme(text({ name: '본', vars: cal })).vars).toEqual(cal); // 주간 달력 색 · '15%' 꼴 면 진하기
    // 입자 테마에서 '지금 값 채우기'로 받은 --bg(nine.css의 calc를 푼 값)
    const bg = 'color-mix(in srgb, #040406, #f3efe6 calc(0 * 100%))';
    expect(parseTheme(text({ name: '본', vars: { '--bg': bg } })).vars).toEqual({ '--bg': bg });
  });

  it('잘못된 글은 받지 않는다', () => {
    const bad = [
      '{ 깨진 글',
      text([]),
      text({ vars: { '--bg': '#000' } }), // 이름 없음
      text({ name: DEFAULT, vars: { '--bg': '#000' } }), // 들어 있는 테마 이름
      text({ name: '종이', vars: { '--bg': '#000' } }), // 예전 테마 이름(다시 열면 입자 낮으로 읽힌다)
      text({ name: '가', vars: {} }),
      text({ name: '가', vars: { '--nope': '#000' } }), // 쓸 값이 없음
      text({ name: '가', vars: { '--bg': 'url(https://example.com/a.png)' } }), // 바깥 주소
      text({ name: '가', vars: { '--bg': 'url(//example.com/a.png)' } }), // ':' 없는 바깥 주소 — 쓸 수 있는 글자만이라 UNSAFE가 막는다
      text({ name: '가', vars: { '--bg': 'image-set(a.png 1x)' } }),
      text({ name: '가', vars: { '--bg': 'red; } body { display: none' } }),
      text({ name: '가', vars: { '--bg': 7 } }),
      text({ name: '가', vars: { '--bg': '#'.padEnd(400, '0') } }),
    ];
    for (const b of bad) expect(() => parseTheme(b), b).toThrow();
  });

  it("'지금 값 채우기' 본의 이름은 가져온 테마와 겹치지 않는다(같은 이름이면 앞 테마를 덮는다)", () => {
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ colorScheme: 'dark', getPropertyValue: (k) => (k === '--bg' ? ' #000000 ' : '') }));
    try {
      expect(JSON.parse(themeText([]))).toEqual({ name: '내 테마', dark: true, vars: { '--bg': '#000000' } });
      expect(JSON.parse(themeText([{ name: '내 테마' }, { name: '내 테마 2' }])).name).toBe('내 테마 3');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('고른 테마 · 가져온 테마 목록(이 기기)', () => {
  it('예전 이름은 새 이름으로, 같은 이름으로 가져온 테마는 그대로, 망가진 항목은 거른다', () => {
    const store = new Map([['tachyon_theme', '종이']]);
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
    try {
      expect(currentTheme()).toBe('입자 낮');
      store.set('tachyon_themes', JSON.stringify([{ name: '종이', vars: { '--bg': '#000000' } }, null, { name: 3 }]));
      expect(loadThemes()).toHaveLength(1);
      expect(currentTheme()).toBe('종이');
      store.set('tachyon_themes', '{ 깨진 글');
      expect(loadThemes()).toEqual([]);
      store.set('tachyon_theme', '지운 테마'); // 다른 탭에서 지운 가져온 테마 — 테마 창 단추 하나는 눌려 있게 기본으로
      expect(currentTheme()).toBe(DEFAULT);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
