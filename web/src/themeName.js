// 지금 화면에 입힌 테마 이름(기본이면 DEFAULT). 테마 창이 html의 data-theme을 바꾸면 다시 그린다.
// 입자 테마('입자 밤'·'입자 낮')에서만 하루 고리를 팀원 시연 9판의 입자 모양으로 그린다
// (사람 11-12 07:11 "입자 테마에서 디자인을 바꾸란 거였음. 나머지는 원래대로").
import { useSyncExternalStore } from 'react';
import { DEFAULT } from './themes.js';

export const PARTICLE_THEMES = new Set(['입자 밤', '입자 낮']);
const read = () => (typeof document === 'undefined' ? DEFAULT : document.documentElement.dataset.theme || DEFAULT);

// data-theme을 지켜보는 관찰자는 하나만 두고 나눠 쓴다(부르는 곳마다 만들면 주간 달력 날짜 고리마다 하나씩 수십 개)
const subs = new Set();
let watcher = null;
function subscribe(fn) {
  subs.add(fn);
  if (!watcher) {
    watcher = new MutationObserver(() => subs.forEach((f) => f()));
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  return () => {
    subs.delete(fn);
    if (!subs.size) {
      watcher.disconnect();
      watcher = null;
    }
  };
}

export const useThemeName = () => useSyncExternalStore(subscribe, read, () => DEFAULT);

export const useParticles = () => PARTICLE_THEMES.has(useThemeName());

// 입자 테마(9판)의 색: 첫 낱말(보통 과목 이름)이 같으면 같은 색 — '일반화학 퀴즈'와 '일반화학 퀴즈 준비'가 한 색(9판 과목 색)
const PAL = ['#8f7bff', '#35e0c0', '#ff6fb5', '#5aa2ff', '#ffa04a'];
// 11-20: 테마마다 제 색 다섯을 둔다(calendar1120.css --tint-0~4). 없는 곳(예: 그림 svg 밖)은 9판 색으로
const firstWord = (title) => String(title).trim().split(/\s+/)[0];
// 11-28 달력 개편: 과목마다 다른 색(에브리타임처럼). 수업 이름(첫 낱말)을 가나다순으로 다섯 색에 차례로 나눈다 — 해시만 쓰면 다른 두 과목이 한 색일 수 있었다.
// 한 번 정한 색은 이 화면에서 그대로(과목이 새로 생겨도 앞 과목 색은 안 바뀐다). 다섯 과목 넘으면 여섯째부터 처음 색을 다시 쓴다
const courseIdx = new Map();
export function setCourses(titles) {
  for (const k of [...new Set(titles.map(firstWord))].sort()) if (!courseIdx.has(k)) courseIdx.set(k, courseIdx.size % PAL.length);
}
export const tint = (title = '') => {
  const k = firstWord(title);
  const i = courseIdx.get(k) ?? [...k].reduce((sum, ch) => (sum * 31 + ch.codePointAt(0)) % 997, 7) % PAL.length;
  return `var(--tint-${i}, ${PAL[i]})`;
};
