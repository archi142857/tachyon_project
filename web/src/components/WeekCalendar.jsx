// 주간 달력. 첫 칸은 start(처음엔 오늘), n = 한 화면에 보이는 날 수: 하루 · 3일 · 주(11-14 피드백, 폰은 처음 3일).
// 좌우는 굴리기(11-15 사람 "노션 캘린더처럼 스와이프하면서 부드럽게, 좌우 스크롤"): 앞뒤로 pad(n)일씩 더 그려 두고 손·트랙패드로 굴린다.
//   멈추면(날 칸 경계에 붙음) 맨 왼쪽 날로 onMove(며칠) → 부모가 start를 옮긴다. 그려 둔 칸은 그대로 두고, 가장자리 가까이 가면 그때만 start를 가운데로 다시 그린다(화면은 그대로). 앞뒤 제한 없음.
// 위아래: 0~24시 전체(11-20 사람 "달력 가독성이 너무 안좋아 … 대폭"): 한 시간 높이는 CSS --cal-hour-base(폰 52 · 넓은 화면 58px),
//   두 손가락(트랙패드는 ctrl+휠)으로 확대·축소(이 기기에 기억). 처음엔 지금 시각(밤이면 그 주 첫 일정) 조금 위로 굴려 둔다.
//   짧은 일정은 22px까지 키워 '08:00 제목' 한 줄로(겹침 계산도 그 높이로), 길면 제목 + 시각 · 장소.
// 빈 칸을 누르면 그 30분 자리로 onAdd(날, 분) — 일정 넣기 창(11-14). 일정을 누르면 바로 자세히(onEvent, 11-21 원터치).
//   옮기기: 마우스는 누른 채 끌고, 손가락은 0.35초 꾹 눌러 잡은 뒤 끈다(11-15 사람 "달력 넘기는데 클릭돼서 불평" → 손가락은 그냥 눌러서는 끌리지 않음).
//   아래 끝 손잡이로 길이(마우스는 늘, 손가락은 잡은 일정만). 밤을 넘는 일정은 걸친 날마다 그날 몫만 그리고, 앞날에서 이어지는 조각은 누르면 열기만.
// 지금 선은 오늘이 보이면 늘 보인다(축이 0~24시라 밤에도 — 11-14 '실시간 선이 안 뜸').
// 날짜 숫자를 그날 밀도 고리(DensityRing)가 감싸고(11-13 사람 '바쁨도 밀도 고리가 날짜 숫자를 감싸도록'), 밑에 쓰는 시간. 날짜를 누르면 그날로 메모 칸을 연다(onDay). ('고르게' 막대 줄과 설명은 11-12 사람 "없어도 될 듯"으로 뺐다 — 고르게 나눈 것은 고리와 할 일 쪽 '나눠 둔 몫'에 보인다.)
// 맨 위 줄은 하루 종일 일정, 아래는 시간 칸. 중요한 일정은 굵은 테두리.
// 마감은 맨 위에 띄우지 않고 시간 칸 안 그 시각에 빛나는 줄(11-29 사람 "마감인 것들 상단에 띄우기보다 빛나는 줄로 달력 타임라인에 표시").
//   이름표는 줄 바로 위에 붙고, 줄이 화면 아래 밖이면 화면 아래 끝에 붙어 따라온다(sticky) — 23:59 마감도 굴리지 않고 보인다.
// 모든 테마가 같은 달력(사람 11-15 16:52, 기본 테마 기준): 1시간 눈금 · 오늘 칸의 지금 선 + 칸을 가로지르는 옅은 점선과 시각(예전 입자 9판 .nl) ·
// 일정 칸에 시각과 장소 · 지난 일정은 옅게 · 이번 주가 오늘부터면 제목 옆 '오늘부터'. 모양(색 · 글꼴 · 날짜 고리 그림)만 테마 몫.
// 앞 수업에서 걸어오는 시간이 쉬는 시간보다 길면 칸 안에 빨간 'N분 지각'(TT Wizard 말투, legs = campus.js dayLegs).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { arriveText, lateOf } from '../campus.js';
import { hm } from '../slots.js';
import { hoursText } from '../density.js';
import { categoryOf, dDay, endOf, hourRange, isAllDay, isLong, kindOf, layoutDay, packLanes } from '../layout.js';
import { holidayOf } from '../holidays.js';
import { addDays, dateInput, dayIndex, dayStartKst, deadlineLabel, dueAt, endOrHour, hhmm, kst, minuteOfDay, toKstIso, WEEKDAYS, weekTitle } from '../time.js';
import DensityRing from './DensityRing.jsx';
import Icon from './Icon.jsx';
import { tint } from '../themeName.js';
import useEventDrag from './useEventDrag.js';
import useSwipe from './useSwipe.js';

// 마우스 · 트랙패드가 있는 기기: 고르지 않아도 길이 손잡이가 일정 아래 끝에 있다
const FINE = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// 끝 시각 글자: 다음 날 0시에 끝나면 24:00(hhmm은 자정을 '0:00'으로 쓴다)
const endText = (start, end) => (minuteOfDay(end) === 0 && dateInput(end) !== dateInput(start) ? '24:00' : hhmm(end));
const timeText = (ev) => `${hhmm(ev.start)}–${endText(ev.start, endOrHour(ev.start, ev.end))}`; // 끝이 없으면 1시간(11-13)

// 마우스를 올리면 보이는 한 줄(title)
function eventLabel(ev, leg) {
  const late = lateOf(leg && leg.arrive);
  const walk = leg && leg.arrive ? `${arriveText(leg.arrive)}${late ? ` , ${late}분 지각` : ''}` : null;
  return [ev.title, timeText(ev), ev.place, ev.important ? '중요' : null, walk].filter(Boolean).join(', ');
}

const used = (d) => (d ? d.eventMin + d.taskMin + d.over : 0);
const weekend = (day) => (holidayOf(dateInput(day)) ? ' sun hol' : ['', '', '', '', '', ' sat', ' sun'][kst(day).wd]); // 토 파랑 · 일 · 공휴일 빨강(우리 달력 버릇)

// 화면 읽기용 날 이름: '11월 22일 일요일'(날짜 단추 · 맨 위 줄과 시간 칸의 묶음 이름 — 일정 단추만 들어도 무슨 날인지)
function dayName(day) {
  const p = kst(day);
  return `${p.m}월 ${p.d}일 ${WEEKDAYS[p.wd]}요일`;
}

// 다 같이 빈 시간 띠(11-13, 디자인 넷째 묶음 ①)의 끝 글자: 자정이면 24:00
const spanEnd = (sp) => endText(sp.start, sp.end);

/** 보이는 날 앞뒤로 더 그려 둘 날 수(굴릴 몫). 부모도 이만큼 넓게 일정을 불러온다 */
export const calPad = (n) => Math.max(7, 2 * n);

const ZOOM_KEY = 'tachyon_cal_zoom2'; // 11-20 한 시간 기준이 바뀌어 예전 배율(…_zoom)은 버린다
const MIN_PX = 22; // 짧은 일정도 한 줄은 읽히게
// 다 같이 빈 시간에서 지난 시각은 뺀다(30분 단위로 올림). 11-29 50명 점검: 09:13에 09:00부터 그려지고, 누르면 지난 09:00을 제안했다
const cutPast = (sp, now) => {
  const at = Math.ceil(new Date(now).getTime() / 1800000) * 1800000;
  if (Date.parse(sp.end) <= at) return null;
  return Date.parse(sp.start) >= at ? sp : { ...sp, start: toKstIso(new Date(at)) };
};
const MAX_HOUR = 160;
function readZoom() {
  try {
    const z = Number(localStorage.getItem(ZOOM_KEY));
    return z > 0 && z < 20 ? z : 1;
  } catch {
    return 1;
  }
}
function saveZoom(z) {
  try {
    localStorage.setItem(ZOOM_KEY, String(Math.round(z * 1000) / 1000));
  } catch {
    /* 이번에만 */
  }
}

/**
 * 한 시간 높이(px). auto = 읽기 좋은 기본(base, CSS --cal-hour-base)과 '하루가 한 화면'(fit) 중 큰 것.
 * (예전엔 맨 짧은 일정에 맞춰 120px까지 늘려 하루가 텅 빈 칸으로 보였다 — 11-20)
 * zoom = 두 손가락으로 바꾼 배율(1 = 기본). 하루가 한 화면보다 작게는, 160px보다 크게는 안 된다.
 */
export const autoHour = ({ fit, base }) => Math.max(fit, base);
/** 배율을 되는 범위로: 하루가 한 화면(fit)보다 작게, 160px보다 크게는 안 된다 */
export const clampZoom = (zoom, auto, fit) => Math.min(MAX_HOUR / auto, Math.max(Math.min(fit, auto) / auto, zoom));

// density(date) → 그날 밀도(density.js) 또는 null
// together = { name, spans: [{ start, end }] } 고른 그룹의 다 같이 빈 시간(없으면 null) → 칸마다 일정 뒤에 띠.
// 띠를 누르면 onTogether({ start, end }) — 누른 30분부터 1시간(띠 끝까지), 키보드로는 띠 처음부터
// tools = 머리 끝에 붙일 것(폰의 '보기 고르기' 단추, Dashboard)
export default function WeekCalendar({ start, n = 7, events, tasks, now, density, isCurrent, onMove, onToday, onJump, onEvent, onTask, onDay, onAdd, onDrop, legs, together, onTogether, tools }) {
  const pad = calPad(n);
  const total = n + 2 * pad; // 그려 두는 날 수
  // 그려 둔 날들은 anchor를 가운데로 둔다. 굴려 멈출 때마다 start만 바뀌고 칸은 그대로 — 가장자리 가까이 가야 다시 그린다(11-16 사람 "칸 멈추는게 너무 끊기고 불편해")
  const [anchor, setAnchor] = useState(start);
  const from0 = addDays(anchor, -pad); // 그려 둔 첫 날(화면 밖 왼쪽)
  const at = dayIndex(from0, start, total); // start가 그려 둔 날의 몇째 칸인지(-1 = 밖)
  const atRef = useRef(at);
  atRef.current = at;
  // 그려 둔 날과 날마다 그릴 것(밀도 · 맨 위 줄 · 시간 일정 자리)은 재료가 바뀔 때만 다시 센다 — 끄는 동안 15분 눈금마다 다시 그려도 수십 날 × 모든 일정을 다시 거르지 않게
  const days = useMemo(() => Array.from({ length: total }, (_, i) => addDays(anchor, i - pad)), [anchor, pad, total]);
  // 화면 밖에 그려 둔 날(굴릴 몫)은 inert — Tab · 화면 읽기에서 빼고, 초점이 가 달력이 저절로 넘어가지 않게(굴려 멈추면 start가 바뀌어 풀린다)
  const off = (i) => i < at || i >= at + n;
  const todayIdx = dayIndex(from0, now, total);
  const showNow = todayIdx >= 0 && todayIdx < total;
  const nowHour = minuteOfDay(now) / 60;
  // 24시간 넘는 시각 일정(1박 2일 MT)은 맨 위 막대로(11-29 점검: 하루 전체를 덮는 판이 됐다 — 월 보기 · 구글 캘린더와 같게)
  const timed = useMemo(() => events.filter((e) => !isAllDay(e) && !isLong(e)), [events]);
  const allDay = useMemo(() => events.filter((e) => isAllDay(e) || isLong(e)), [events]);
  // 축은 늘 0~24시, 눈금은 모든 테마가 1시간마다(사람 11-15 16:52 "테마가 달라도 위치·레이아웃·기능은 같게")
  const first = 0;
  const last = 24;
  const hourAt = (date) => minuteOfDay(date) / 60 - first;
  const nowTop = hourAt(now);

  const dens = useMemo(() => days.map((d) => density(d)), [days, density]);

  // ── 굴리는 칸(좌우 · 위아래) ──
  const scRef = useRef(null);
  const stickRef = useRef(null);
  const [view, setView] = useState({ h: 0, stick: 0, base: 52 }); // 굴리는 칸 높이 · 위 머리 높이 · 기본 한 시간 높이(--cal-hour-base)
  const [zoom, setZoom] = useState(readZoom);
  const fitHour = view.h ? (view.h - view.stick) / (last - first) : 0;
  const auto = view.h ? autoHour({ fit: fitHour, base: view.base }) : 0;
  const hour = auto ? auto * clampZoom(zoom, auto, fitHour) : null;
  // 칸 너비는 scrollLeft와 같은 단위로: 글자 '크게'(html zoom)에서 getBoundingClientRect는 확대된 값이라 넘기기가 칸을 벗어났다(11-29 50명 점검 E18)
  const colW = () => {
    const c = scRef.current?.querySelector('.cal-grid > .col');
    return c ? c.getBoundingClientRect().width / (c.currentCSSZoom || 1) : 0;
  };
  // start 칸을 맨 왼쪽에. 이미 거기면(굴려 멈춘 자리를 알린 뒤) 건드리지 않는다 — 손이 만든 움직임을 끊지 않게
  const center = () => {
    const sc = scRef.current;
    const w = colW();
    if (sc && w && atRef.current >= 0 && Math.abs(sc.scrollLeft - atRef.current * w) > w / 2) sc.scrollLeft = atRef.current * w;
  };
  useLayoutEffect(() => {
    const sc = scRef.current;
    if (!sc || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      setView({ h: sc.clientHeight, stick: stickRef.current?.offsetHeight || 0, base: parseFloat(getComputedStyle(sc).getPropertyValue('--cal-hour-base')) || 52 });
      center();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(sc);
    if (stickRef.current) ro.observe(stickRef.current); // 위 머리(마감 · 종일 줄)가 생기거나 높아져도 다시 잰다 — '하루 한 화면'이 그 높이를 뺀다
    measure();
    return () => ro.disconnect();
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // 앞뒤로 한 화면(n일) 넘게 남지 않으면(또는 '오늘'처럼 밖으로 뛰면) start를 가운데로 다시 그린다
  useLayoutEffect(() => {
    if (at < n || at > total - 2 * n) setAnchor(start);
    else center();
  }, [at, n]); // eslint-disable-line react-hooks/exhaustive-deps

  // 처음 한 번: 오늘이 보이고 지금이 그 주 일정 시간대 안이면 지금 시각 조금 위로, 아니면(밤 · 다른 주) 그 주 첫 일정 조금 위로.
  // 일정을 받기 전에 굴렸으면(달력 화면에서 새로고침) 일정이 온 뒤 한 번 더 — 그 사이 사람이 손 · 휠을 대지 않았을 때만(굴리는 칸의 onPointerDown · onWheel)
  const scrolledY = useRef(0); // 0 = 아직, 1 = 일정 없이 굴려 둠, 2 = 끝
  const hasTimed = timed.length > 0;
  useLayoutEffect(() => {
    const sc = scRef.current;
    if (!hour || !sc || scrolledY.current === 2 || (scrolledY.current === 1 && !hasTimed)) return;
    scrolledY.current = hasTimed ? 2 : 1;
    const range = hourRange(start, timed); // hourRange가 start부터 한 주만 본다
    const at = isCurrent && nowHour >= range.first - 1 && nowHour < range.last ? nowHour - 1.5 : range.first - 0.5;
    sc.scrollTop = Math.max(0, at * hour);
  }, [hour, hasTimed]); // eslint-disable-line react-hooks/exhaustive-deps

  // 좌우로 굴리다 멈추면 맨 왼쪽 날로 start를 옮긴다(칸은 그대로라 화면이 움직이지 않는다). 손가락이 닿아 있는 동안은 기다린다.
  // 손을 뗀 뒤 미끄러지는 동안에도 scroll이 계속 오니, 마지막 scroll에서 160ms 뒤(scrollend가 오면 그때) 멈춘 것으로 본다.
  // (예전엔 손을 뗀 160ms 뒤에 바로 옮겨서 미끄러지던 화면이 중간에 끊겼다 — 11-16)
  // 폰 손가락 좌우 넘기기는 useSwipe(방향 잠금 + 하루씩 용수철, 11-19). 넘기는 동안은 멈춘 것으로 보지 않는다
  const swiping = useSwipe(scRef, colW);
  const goal = useRef(null); // 앞 · 다음 단추가 가려는 칸 — 미끄러지는 중에 또 누르면 거기서 이어 간다(11-29 50명 점검 E25: 빨리 두 번 누르면 한 번만 넘어갔다)
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  useEffect(() => {
    const sc = scRef.current;
    if (!sc) return undefined;
    let timer = null;
    let touching = false;
    const settle = () => {
      clearTimeout(timer);
      const w = colW();
      if (!w || touching || swiping.current) return;
      goal.current = null;
      const k = Math.round(sc.scrollLeft / w);
      if (k === atRef.current) return;
      const by = k - atRef.current;
      atRef.current = k; // 부모가 다시 그리기 전에 또 멈춤이 와도 두 번 옮기지 않게
      moveRef.current?.(by);
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, 160);
    };
    const onTouch = (e) => {
      touching = e.touches.length > 0;
      if (!touching) later();
    };
    sc.addEventListener('scroll', later, { passive: true });
    sc.addEventListener('scrollend', settle, { passive: true });
    sc.addEventListener('touchstart', onTouch, { passive: true });
    sc.addEventListener('touchend', onTouch, { passive: true });
    sc.addEventListener('touchcancel', onTouch, { passive: true });
    return () => {
      clearTimeout(timer);
      sc.removeEventListener('scroll', later);
      sc.removeEventListener('scrollend', settle);
      sc.removeEventListener('touchstart', onTouch);
      sc.removeEventListener('touchend', onTouch);
      sc.removeEventListener('touchcancel', onTouch);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 앞 · 다음 단추. 기기가 '동작 줄이기'면 미끄러지지 않고 바로(손 넘기기 useSwipe와 같게 — JS의 'smooth'는 CSS scroll-behavior로 끌 수 없다)
  const slide = (dir) => {
    const sc = scRef.current;
    const w = colW();
    if (!sc || !w) return;
    goal.current = (goal.current ?? Math.round(sc.scrollLeft / w)) + dir * n;
    sc.scrollTo({ left: goal.current * w, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  // 두 손가락 벌리기·오므리기(트랙패드는 ctrl+휠) = 한 시간 높이 확대·축소. 손가락 가운데 시각이 제자리에 있게 위아래도 맞춘다
  const zoomRef = useRef({ zoom, hour, auto, fitHour });
  zoomRef.current = { zoom, hour, auto, fitHour };
  useEffect(() => {
    const sc = scRef.current;
    if (!sc) return undefined;
    let pinch = null;
    const span = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    // z = 바랄 배율, midY = 손가락 가운데(화면 y). → 실제 배율. pinch.h = 바로 앞 한 시간 높이
    const apply = (z, midY) => {
      const { auto, fitHour: fit } = zoomRef.current;
      if (!auto) return z;
      const zc = clampZoom(z, auto, fit);
      const h = auto * zc;
      const grid = sc.querySelector('.cal-grid');
      const y = midY - sc.getBoundingClientRect().top;
      const at = (sc.scrollTop + y - grid.offsetTop) / pinch.h; // 손가락 가운데의 시각(맨 위부터 몇 시간)
      sc.style.setProperty('--hour', `${h}px`);
      sc.scrollTop = grid.offsetTop + at * h - y;
      pinch.h = h;
      return zc;
    };
    const down = (e) => {
      if (e.touches.length === 2 && zoomRef.current.hour) pinch = { d: span(e.touches), z: zoomRef.current.zoom, h: zoomRef.current.hour, last: zoomRef.current.zoom };
    };
    const move = (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      pinch.last = apply(pinch.z * (span(e.touches) / pinch.d), (e.touches[0].clientY + e.touches[1].clientY) / 2);
    };
    const up = (e) => {
      if (!pinch || e.touches.length >= 2) return;
      const z = pinch.last;
      pinch = null;
      setZoom(z);
      saveZoom(z);
    };
    // 트랙패드 핀치는 휠이 초에 수십 번 온다: 그동안은 손가락 확대처럼 --hour만 바꾸고, 150ms 멈추면 한 번 다시 그리고 기억한다
    let wheelZ = null; // 휠로 바꾸는 중인 { zoom, hour }
    let wheelT = null;
    const wheel = (e) => {
      if (!e.ctrlKey || !zoomRef.current.hour) return;
      e.preventDefault();
      const cur = wheelZ || zoomRef.current; // 다시 그리기 전에 잇따라 오는 휠도 이어서
      pinch = { h: cur.hour };
      const z = apply(cur.zoom * Math.exp(-e.deltaY / 200), e.clientY);
      wheelZ = { zoom: z, hour: pinch.h };
      pinch = null;
      clearTimeout(wheelT);
      wheelT = setTimeout(() => {
        zoomRef.current = { ...zoomRef.current, ...wheelZ }; // 다시 그리기 전에 또 오는 휠도 이 배율에서
        setZoom(wheelZ.zoom);
        saveZoom(wheelZ.zoom);
        wheelZ = null;
      }, 150);
    };
    sc.addEventListener('touchstart', down, { passive: true });
    sc.addEventListener('touchmove', move, { passive: false });
    sc.addEventListener('touchend', up, { passive: true });
    sc.addEventListener('touchcancel', up, { passive: true });
    sc.addEventListener('wheel', wheel, { passive: false });
    return () => {
      clearTimeout(wheelT);
      if (wheelZ) saveZoom(wheelZ.zoom); // 멈추기 전에 화면을 떠나도 배율은 기억
      sc.removeEventListener('touchstart', down);
      sc.removeEventListener('touchmove', move);
      sc.removeEventListener('touchend', up);
      sc.removeEventListener('touchcancel', up);
      sc.removeEventListener('wheel', wheel);
    };
  }, []);

  // 고른 일정(이것만 끌린다). 빈 칸을 누르거나 Esc면 놓는다
  const [sel, setSel] = useState(null);
  // 고른 일정이 목록에서 없어지면(캘린더 일정을 옮겨 새 사본이 됨 · 지움) 고름도 놓는다 — 안내가 남고 다음 빈 칸 누르기가 먹히지 않게
  useEffect(() => {
    if (sel && !events.some((e) => e.id === sel)) setSel(null);
  }, [events, sel]);

  // 일정 글자 줄 높이(--ev-lh, 넓은 화면에서 바뀜): 칸에 들어가는 줄 수를 세려고 잰다. 같은 값이면 다시 그리지 않는다(확대 중엔 칸 높이가 매 프레임 바뀐다)
  const gridRef = useRef(null);
  const [lh, setLh] = useState(15);
  useLayoutEffect(() => {
    const g = gridRef.current;
    if (!g || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setLh(parseFloat(getComputedStyle(g).getPropertyValue('--ev-lh')) || 15);
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    measure();
    return () => ro.disconnect();
  }, []);

  // 마감 줄이 보이는 칸 아래에 있으면(이름표가 아래 끝에 붙음) .dl에 stuck → 이름표를 작은 '▾ D-1'로(fix1129.css)
  // (11-29 3차 점검 셋: 아래 끝에 붙은 이름표가 그 시각 일정 제목을 덮었다). 굴릴 때마다 다시 그리지 않게 클래스만 바꾼다
  useEffect(() => {
    const sc = scRef.current;
    const g = gridRef.current;
    if (!sc || !g) return undefined;
    let raf = 0;
    const update = () => {
      raf = 0;
      const vis = sc.getBoundingClientRect().bottom - g.getBoundingClientRect().top;
      for (const d of g.querySelectorAll(':scope > .col > .dl')) d.classList.toggle('stuck', d.offsetHeight > vis + 1);
    };
    const later = () => raf || (raf = requestAnimationFrame(update));
    update();
    sc.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      sc.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
      cancelAnimationFrame(raf);
    };
  });

  const hPx = hour || 40; // 지금 한 시간 높이(px). 재기 전 첫 그림에만 어림 40
  // 날마다 그날에 걸친 시간 일정과 겹침 자리(밤을 넘거나 여러 날 걸친 일정은 걸친 날마다 — 그날 몫은 그릴 때 자른다)
  const laid = useMemo(() => {
    const span = timed.map((e) => ({ e, s: Date.parse(e.start), end: endOf(e) }));
    return days.map((day) => {
      const d0 = day.getTime();
      const d1 = addDays(day, 1).getTime();
      return layoutDay(span.filter(({ s, end }) => s < d1 && end > d0).map(({ e }) => e), (MIN_PX / hPx) * 3600000);
    });
  }, [days, timed, hPx]);
  const cols = () => (gridRef.current ? [...gridRef.current.querySelectorAll(':scope > .col')] : []);
  // 일정 잡기(11-21): 마우스는 누른 채 끌면 옮겨지고 그냥 누르면 열린다. 손가락은 누르면 열리고, 0.35초 꾹 누르면 잡혀(진동) 그대로 끌어 옮긴다
  const hold = useRef(null);
  const clearHold = () => {
    clearTimeout(hold.current?.t);
    hold.current = null;
  };
  useEffect(() => clearHold, []);
  function press(e, item) {
    if (!onDrop) return;
    if (e.pointerType === 'mouse' || sel === item.ev.id) return drag.start(e, item, 'move');
    clearHold();
    hold.current = {
      x: e.clientX,
      y: e.clientY,
      t: setTimeout(() => {
        hold.current = null;
        setSel(item.ev.id);
        drag.start(e, item, 'move', true);
      }, 350),
    };
  }
  const drag = useEventDrag({
    cols,
    n: total,
    first,
    last,
    onDrop: onDrop && ((ev, to) => onDrop(ev, { start: toKstIso(new Date(days[to.day].getTime() + to.from * 60000)), end: toKstIso(new Date(days[to.day].getTime() + to.to * 60000)) })),
  });
  const ghostOf = (i) => drag.ghost && drag.ghost.day === i && drag.ghost;

  // 맨 위: 종일 막대(여러 날은 이어진 막대 하나, 11-28 달력 개편). 마감은 시간 칸 안의 빛나는 줄(그날 칸마다, 시각 순)
  const lanes = useMemo(() => packLanes(allDay, days), [allDay, days]);
  const dues = useMemo(
    () => days.map((_, i) => tasks.filter((t) => t.due && dayIndex(days[0], t.due, total) === i).sort((a, b) => dueAt(a.due) - dueAt(b.due))),
    [days, tasks, total],
  );
  const laneRows = lanes.reduce((m, x) => Math.max(m, x.lane + 1), 0);
  const hasTop = laneRows > 0;
  // 줄 이름은 보이는 칸에 있는 것으로(화면 밖 날은 보지 않는다)
  const seen = (col, span = 1) => col < Math.max(0, at) + n && col + span > Math.max(0, at);
  const seeAll = lanes.some((x) => seen(x.col, x.span));

  return (
    <section
      className="card cal wk"
      aria-label={n === 7 ? '주간 달력' : n === 1 ? '하루 달력' : `${n}일 달력`}
      style={{ '--n': n, '--total': total }}
      onKeyDown={(e) => e.key === 'Escape' && sel && (e.stopPropagation(), setSel(null))}
    >
      <div className="cal-head">
        <h2 className="card-title num">
          {/* 제목을 누르면 날짜를 골라 그 주로 바로(11-21). 고르기 창은 보는 첫 날에서 열고(value), 굴려 다른 주로 간 뒤 같은 날을 다시 골라도 간다. showPicker가 없는 브라우저는 focus · click */}
          {onJump ? (
            <>
              <button
                type="button"
                className="cal-jump"
                title="날짜로 가기"
                onClick={(e) => {
                  const el = e.currentTarget.nextSibling;
                  try {
                    el.showPicker();
                  } catch {
                    el.focus();
                    el.click();
                  }
                }}
              >
                {weekTitle(start, n)}
              </button>
              <input type="date" className="sr-only" tabIndex={-1} aria-label="날짜로 가기" value={dateInput(start)} onChange={(e) => e.target.value && onJump(dayStartKst(e.target.value))} />
            </>
          ) : (
            weekTitle(start, n)
          )}
          {isCurrent && <em>{n === 1 ? '오늘' : '오늘부터'}</em>}
        </h2>
        {!isCurrent && (
          <button type="button" className="btn-text" onClick={onToday}>
            오늘
          </button>
        )}
        <button type="button" className="icon-btn" aria-label={n === 1 ? '전날' : `앞 ${n}일`} onClick={() => slide(-1)}>
          <Icon name="left" />
        </button>
        <button type="button" className="icon-btn" aria-label={n === 1 ? '다음 날' : `다음 ${n}일`} onClick={() => slide(1)}>
          <Icon name="right" />
        </button>
        {tools}
      </div>
      {sel && <p className="cal-sel-hint">끌어서 옮기고, 아래 끝을 끌면 길이를 바꿔요. 다 됐으면 빈 곳을 눌러요.</p>}

      <div
        className="cal-scroll x"
        ref={scRef}
        style={{ '--hours': last - first, ...(hour ? { '--hour': `${hour}px` } : {}) }}
        onPointerDown={() => (scrolledY.current = 2)}
        onWheel={() => (scrolledY.current = 2)}
      >
      <div className="cal-stick" ref={stickRef}>
      <div className="cal-days">
        <span className="axis-label" aria-hidden="true" />
        {days.map((day, i) => {
          const d = dens[i];
          const p = kst(day);
          const hol = holidayOf(dateInput(day));
          return (
            <button
              key={day.toISOString()}
              type="button"
              inert={off(i)}
              className={`cal-day${i === todayIdx ? ' today' : ''}${weekend(day)}`}
              aria-label={`${i === todayIdx ? '오늘, ' : ''}${dayName(day)}${hol ? `, ${hol}` : ''}${used(d) ? `, ${hoursText(used(d))}(일정 ${hoursText(d.eventMin)}, 할 일 ${hoursText(d.taskMin + d.over)})` : ''}. 이 날 하루 보기`}
              title={used(d) ? `이 날 찬 시간 ${hoursText(used(d))} — 일정 ${hoursText(d.eventMin)} · 할 일 ${hoursText(d.taskMin + d.over)}` : undefined}
              onClick={() => onDay?.(day)}
            >
              <span className="wd" title={hol}>{WEEKDAYS[p.wd]}</span>
              <span className="dn-ring">
                <DensityRing day={d} size={36} />
                <span className="dn num">{p.d}</span>
              </span>
              {/* 11-28 친절 점검 18: 빨간 날의 이름도 머리에(전엔 화면 읽기 · 마우스 올림에만). 좁으면 말줄임 */}
              <span className={`dh num${hol ? ' has-hol' : ''}`}>
                {hol && <span className="dh-hol">{hol}</span>}
                {hol && used(d) ? ' · ' : ''}
                {used(d) ? hoursText(used(d)) : ''}
              </span>{/* 앱의 다른 곳과 같은 '40분' · '1.5시간'(이름에도 같은 글자) */}
            </button>
          );
        })}
      </div>

      {hasTop && (
        <div className="cal-top">
          {laneRows > 0 && (
            <span className="axis-label" style={{ gridRow: `1 / span ${laneRows}` }}>
              {seeAll ? '종일' : ''}
            </span>
          )}
          {lanes.map(({ ev, col, span, lane }) => (
            // 여러 날 막대: 보이는 칸이 하나도 없을 때만 inert. 글은 굴려도 왼쪽 축 바로 옆에 붙어 있다(.lane-t sticky)
            <button
              key={`e${ev.id}`}
              type="button"
              inert={!seen(col, span)}
              className={`chip allday cat-${categoryOf(ev)}${span > 1 ? ' span' : ''}${endOf(ev) < new Date(now).getTime() ? ' past' : ''}`}
              style={{ gridColumn: `${col + 2} / span ${span}`, gridRow: lane + 1, '--c': tint(ev.title) }}
              title={isAllDay(ev) ? ev.title : `${ev.title} ${kst(ev.start).m}/${kst(ev.start).d} ${hhmm(ev.start)}~${kst(endOf(ev)).m}/${kst(endOf(ev)).d} ${hhmm(endOf(ev))}`}
              onClick={() => onEvent(ev)}
            >
              {isAllDay(ev) && <span className="sr-only">종일 </span>}
              <span className="lane-t">
                {!isAllDay(ev) && <span className="num">{hhmm(ev.start)} </span>}
                {ev.title}
              </span>
            </button>
          ))}
        </div>
      )}
      </div>

        <div className="cal-grid" ref={gridRef} style={{ height: `calc(var(--hour) * ${last - first})` }}>
          {Array.from({ length: (last - first) * 2 - 1 }, (_, i) => (
            <div key={i} className={i % 2 ? 'hline' : 'hline half'} style={{ top: `calc(var(--hour) * ${(i + 1) / 2})` }} aria-hidden="true" />
          ))}
          <div className="hours" aria-hidden="true">
            {Array.from({ length: last - first - 1 }, (_, i) => (
              // 지금 시각 글자와 20분 안이면 그 시 글자는 숨긴다(11-29 점검: '10:07'이 '10시'를 덮었다)
              <span key={i} className={`num${showNow && Math.abs(first + i + 1 - nowHour) < 0.34 ? ' near-now' : ''}`} style={{ top: `calc(var(--hour) * ${i + 1})` }}>
                {first + i + 1}시
              </span>
            ))}
          </div>
          {showNow && nowTop >= 0 && nowTop <= last - first && (
            <div className="nl" style={{ top: `calc(var(--hour) * ${nowTop})` }} aria-hidden="true">
              <span className="num">{hhmm(now).padStart(5, '0')}</span>
            </div>
          )}
          {days.map((day, i) => (
            <div
              className={`col${i === todayIdx ? ' today' : ''}${weekend(day)}`}
              key={day.toISOString()}
              inert={off(i)}
              role="group"
              aria-label={dayName(day)}
              onClick={(e) => {
                // 빈 칸 누르기 → 그 30분 자리에 일정 넣기(일정 · 띠를 누른 것은 그쪽이 받는다)
                if (e.target !== e.currentTarget) return;
                // 끌어 옮긴 뒤 따라오는 click(마우스로 같은 날 빈 곳에 놓으면 칸이 받는다)과 두 번째 누름(월 달력 칸을 두 번 눌러 이 화면이 막 열림)은 넣기가 아니다
                if (drag.takeClick() || e.detail > 1) return;
                if (sel) return setSel(null); // 고른 일정이 있으면 먼저 놓기만
                if (!onAdd) return;
                const box = e.currentTarget.getBoundingClientRect();
                const min = first * 60 + Math.floor((((e.clientY - box.top) / box.height) * (last - first) * 60) / 30) * 30;
                onAdd(day, Math.min(min, last * 60 - 30));
              }}
            >
              {together?.spans
                .map((sp) => cutPast(sp, now))
                .filter((sp) => sp && dayIndex(from0, sp.start, total) === i)
                .map((sp) => {
                  const s0 = hourAt(sp.start);
                  const top = Math.max(s0, 0);
                  const bottom = Math.min(s0 + (Date.parse(sp.end) - Date.parse(sp.start)) / 3600000, last - first);
                  if (bottom <= top) return null;
                  const style = { top: `calc(var(--hour) * ${top})`, height: `calc(var(--hour) * ${bottom - top})` };
                  const label = `다 같이 빈 시간 ${hhmm(sp.start)}~${spanEnd(sp)}`;
                  if (!onTogether) return <i key={sp.start} className="together-band" style={style} aria-hidden="true" />;
                  return (
                    <button
                      key={sp.start}
                      type="button"
                      className="together-band"
                      style={style}
                      aria-label={`${label}, 모임 잡기`}
                      title={`${label} · ${together.name}, 누르면 이 시간으로 모임 잡기`}
                      onClick={(e) => {
                        const box = e.currentTarget.getBoundingClientRect();
                        const at = e.detail && box.height ? (e.clientY - box.top) / box.height : 0; // 키보드(detail 0)는 처음부터
                        const startMs = Date.parse(sp.start);
                        const endMs = Date.parse(sp.end);
                        const pickedMin = (top - s0) * 60 + at * (bottom - top) * 60;
                        const from = Math.min(startMs + Math.floor(pickedMin / 30) * 30 * 60000, endMs - 30 * 60000);
                        onTogether({ start: toKstIso(new Date(from)), end: toKstIso(new Date(Math.min(from + 60 * 60000, endMs))) });
                      }}
                    />
                  );
                })}
              {/* 그날에 걸친 시간 일정. 밤을 넘거나 여러 날 걸친 일정은 걸친 날마다 그날 몫만 — 앞날에서 이어지는 조각(head)은 0시부터, 끌지 않고 누르면 열기만 */}
              {laid[i].map(({ ev, col, cols }) => {
                const head = Date.parse(ev.start) < day.getTime();
                const s = head ? 0 : hourAt(ev.start);
                const len = (Math.min(endOf(ev), addDays(day, 1).getTime()) - Math.max(Date.parse(ev.start), day.getTime())) / 3600000;
                // 칸 높이(px)로 글 모양: 40px 아래는 '08:00 제목' 한 줄, 그 위는 제목(들어가는 만큼, 넘치면 …) + 시각 · 장소 한 줄(11-14 반쯤 잘린 글자 없게)
                const px = Math.max(len * hPx, MIN_PX);
                const one = px < 40;
                const lines = Math.max(1, Math.floor((px - 8) / lh) - 1);
                const leg = legs && legs.get(ev.id);
                const late = lateOf(leg && leg.arrive);
                const from = minuteOfDay(ev.start);
                const item = { ev, day: i, from, to: from + Math.round((endOf(ev) - Date.parse(ev.start)) / 60000) };
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className={`ev ${kindOf(ev)} cat-${categoryOf(ev)}${one ? ' one' : ''}${ev.important ? ' important' : ''}${late > 0 ? ' late-ev' : ''}${endOf(ev) < new Date(now).getTime() ? ' past' : ''}${drag.ghost?.id === ev.id ? ' lifting' : ''}${sel === ev.id ? ' selected' : ''}${cols > 1 ? (col < cols - 1 ? ' stack front' : ' stack') : ''}${cols > 2 ? (col > 1 ? ' many over' : col === 1 ? ' many more' : ' many') : ''}`}
                    style={{
                      top: `calc(var(--hour) * ${s} + 1px)`,
                      height: `max(calc(var(--hour) * ${len} - 2px), ${MIN_PX}px)`,
                      // 겹치면 계단식(구글 캘린더처럼): 나중 줄이 오른쪽 위에 얹히고, 앞 줄은 1.7배 넓어 제목이 덜 잘린다.
                      // 좁은 칸(폰 7일)은 --ovw = 1로 나란히 — 1.7배면 앞 줄 글자가 뒷 줄에 덮였다(fix1129.css, 11-29)
                      left: `calc(${(col / cols) * 100}% + 2px)`,
                      width: `calc(min(${100 - (col / cols) * 100}%, ${100 / cols}% * var(--ovw, ${cols > 1 ? 1.7 : 1})) - 4px)`,
                      ...(cols > 1 && { '--z': Math.min(col, 2) }),
                      ...(cols > 2 && { '--c2': Math.min(col, 1) }), // 좁은 칸은 셋째 줄부터 숨기고 둘로 나눈다(fix1129.css)
                      '--c': tint(ev.title),
                    }}
                    title={eventLabel(ev, leg)}
                    onPointerDown={(e) => !head && press(e, item)}
                    onPointerMove={(e) => hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10 && clearHold()}
                    onPointerUp={clearHold}
                    onPointerCancel={clearHold}
                    onContextMenu={(e) => (sel === ev.id || hold.current) && e.preventDefault()}
                    onClick={() => !drag.takeClick() && onEvent(ev)} // 누르면 바로 열린다(11-21 원터치)
                  >
                    {/* 이름은 보이는 글자 그대로 + 화면 읽기용 시각·중요(보이는 글자가 이름 안에 있어야 한다) */}
                    {one && <span className="sr-only">{timeText(ev)}, </span>}{/* 보이는 줄이 시작 시각뿐인 짧은 칸만(긴 칸은 보이는 줄에 시각이 있다) */}
                    <span className="ev-t" style={{ '--lines': one ? 1 : lines }}>
                      {ev.title}
                    </span>
                    <span className="ev-m num">
                      {one ? (
                        head ? `~${hhmm(endOf(ev))}` : hhmm(ev.start)
                      ) : (
                        // 시각 · 장소. 폰의 수업 칸은 장소만(시각은 칸 자리로 보인다 — calendar1128.css)
                        <>
                          <span className="tm">{timeText(ev)}</span>
                          {ev.place && <span className="pl">{ev.place}</span>}
                        </>
                      )}
                    </span>
                    {ev.important ? <span className="sr-only">, 중요</span> : null}
                    {sel === ev.id && <span className="sr-only">, 골라 둠</span>}{/* 누르면 창이 열리는 단추라 토글(aria-pressed)로 읽히지 않게, 꾹 눌러 고른 것만 이름에 */}
                    {late > 0 && <span className="late-pill">{late}분 지각</span>}
                    {onDrop && !head && (sel === ev.id || FINE) && <span className="ev-grip" aria-hidden="true" onPointerDown={(e) => (e.stopPropagation(), drag.start(e, item, 'resize'))} />}
                  </button>
                );
              })}
              {ghostOf(i) && (
                <div className="ev-ghost" style={{ top: `calc(var(--hour) * ${ghostOf(i).from / 60 - first})`, height: `calc(var(--hour) * ${(Math.min(ghostOf(i).to, last * 60) - ghostOf(i).from) / 60})` }} aria-hidden="true">
                  <span className="when num">
                    {hm(ghostOf(i).from)}–{hm(ghostOf(i).to % 1440 || 1440)}{/* 자정을 넘으면 다음 날 시각(24:00은 그대로) */}
                  </span>
                  <span className="ghost-t">{ghostOf(i).title}</span>{/* 무엇을 끄는지(3차 점검 T29: 그림자에 제목이 없었다) */}
                </div>
              )}
              {dues[i].map((item, k) => {
                const dueMs = dueAt(item.due).getTime();
                const dd = dDay(dueMs, now);
                const tm = hhmm(dueMs);
                const y = Math.min(Math.max(hourAt(new Date(dueMs)), 0), last - first);
                // 칸(.dl)은 그날 0시 → 마감 시각. 아래 끝이 빛나는 줄, 그 위에 이름표(sticky). 같은 날 마감이 여럿이면 이름표를 위로 한 칸씩(--k)
                return (
                  <div key={`d${item.id}`} className={`dl ${dd ? dd.level : 'over'}`} style={{ height: `calc(var(--hour) * ${y})`, '--k': k }}>
                    <button type="button" className="dl-tag" title={`${item.title} — ${deadlineLabel(item.due, now)}`} onClick={() => onTask(item)}>
                      <span className="sr-only">마감 </span>
                      <span className="dl-t">{item.title}</span>
                      {/* 여유 있는 마감(calm)의 D-n은 줄이 아래 끝에 붙었을 때만(.stuck) 보인다 */}
                      {dd && <span className={`dd num${dd.level === 'calm' ? ' calm' : ''}`}>{dd.text}</span>}
                      {/* 23:59는 정보가 아니라 시각을 쓰지 않는다(eTL 과제는 거의 다 23:59) — 줄 자리가 시각이다 */}
                      {tm !== '23:59' && <b className="num">{tm}</b>}
                    </button>
                  </div>
                );
              })}
              {i === todayIdx && nowTop >= 0 && nowTop <= last - first && (
                <div className="now-line" role="img" style={{ top: `calc(var(--hour) * ${nowTop})` }} aria-label={`지금 ${hhmm(now)}`} />
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
