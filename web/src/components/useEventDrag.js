// 달력 일정 끌기(11-14 피드백 '일정을 손으로 조작해서 위치, 길이 조절', 모양은 request1113.css ③ 그림자 칸).
// 몸통을 끌면 옮기기(길이 그대로, 다른 날 칸으로도), 아래 끝 손잡이를 끌면 길이 바꾸기. 15분 눈금.
// 마우스는 그냥 끌면 되고(4px 넘게 움직이면 끌기, 덜 움직이면 누름 = 열기), 손가락은 꾹 눌러(0.35초) 잡는다(11-21 원터치 — WeekCalendar).
// now = true면 잡자마자 끄는 중(꾹 누른 뒤).
// 놓으면 onDrop(ev, { day, from, to }) — day = 보이는 날 칸 번호, from·to = 그날 0시부터 분(자정을 넘는 일정의 to는 1440 넘게).
import { useEffect, useRef, useState } from 'react';

const SNAP = 15; // 15분 눈금

// 손 위치 → 칸 번호와 분(눈금 맞추기 전). box = 날 칸들 전체의 화면 자리, first·last = 맨 위·맨 아래 시각(시)
export function pointAt(x, y, box, n, first, last) {
  const day = Math.min(n - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * n)));
  const min = first * 60 + ((y - box.top) / box.height) * (last - first) * 60;
  return { day, min };
}

// 손 x를 지금 보이는 날 칸 안으로(3차 점검 T17: 보이는 칸 밖으로 끌면 안 보이는 날로 옮겨졌다). 가로로 굴리는 달력(.cal-scroll)의 보이는 폭 기준
export function clampX(x, list) {
  const view = list[0].closest('.cal-scroll')?.getBoundingClientRect();
  if (!view) return x;
  const seen = list.map((c) => c.getBoundingClientRect()).filter((r) => r.right > view.left + 1 && r.left < view.right - 1);
  if (!seen.length) return x;
  return Math.min(Math.max(x, Math.max(seen[0].left, view.left)), Math.min(seen.at(-1).right, view.right) - 1);
}

// 날 칸들(왼쪽부터) 전체의 지금 화면 자리
function boxOf(list) {
  const a = list[0].getBoundingClientRect();
  const b = list[list.length - 1].getBoundingClientRect();
  return { left: a.left, top: a.top, width: b.right - a.left, height: a.height };
}

// 끄는 중 놓일 자리. grab = 처음 잡은 곳이 일정 시작에서 몇 분 아래였나.
// 이미 자정을 넘는 일정(to > last시)은 끝이 다음 날로 넘어가도 된다 — 조금 끌었다고 그날 안으로 줄여 저장하지 않게.
// 그 일정의 길이 손잡이는 그날 맨 아래에 있으니, 맨 아래에 그대로 두면 원래 끝 그대로.
export function dropTarget(mode, at, item, first, last) {
  const snap = (m) => Math.round(m / SNAP) * SNAP;
  const over = item.to > last * 60;
  if (mode === 'resize') {
    const end = snap(at.min);
    const to = over && end >= last * 60 ? item.to : Math.min(last * 60, Math.max(item.from + SNAP, end));
    return { day: item.day, from: item.from, to };
  }
  const len = item.to - item.from;
  const from = Math.min(over ? last * 60 - SNAP : last * 60 - Math.min(len, (last - first) * 60), Math.max(first * 60, snap(at.min - item.grab)));
  return { day: at.day, from, to: from + len };
}

// cols() = 날 칸 요소 목록(왼쪽부터). → { ghost, start(e, item, mode), takeClick() }
// item = { ev, day, from, to } 지금 자리. ghost = { id, day, from, to } 끄는 동안만
export default function useEventDrag({ cols, n, first, last, onDrop }) {
  const [ghost, setGhost] = useState(null);
  const st = useRef(null);
  const ate = useRef(false); // 끌고 난 뒤 따라오는 click 하나는 먹는다(고치기 창이 뜨지 않게)
  // 놓을 때는 지금 그림의 onDrop으로 — 끄는 중에 굴려 칸을 다시 그려도(WeekCalendar anchor) 칸 번호가 놓은 날을 가리키게
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const stop = () => {
    const s = st.current;
    if (!s) return;
    window.removeEventListener('pointermove', s.move);
    window.removeEventListener('pointerup', s.up);
    window.removeEventListener('pointercancel', s.cancel);
    window.removeEventListener('touchmove', s.block);
    window.removeEventListener('scroll', s.scroll, true);
    st.current = null;
    setGhost(null);
  };
  useEffect(() => stop, []);

  function start(e, item, mode, now = false) {
    if (e.button > 0 || !onDrop) return;
    const list = cols();
    if (!list.length) return;
    stop(); // 끝나지 않은 앞 끌기(놓기를 못 받았거나 다른 손가락)는 먼저 치운다 — 남은 리스너가 옛 일정을 다시 놓지 않게
    const at0 = pointAt(e.clientX, e.clientY, boxOf(list), n, first, last);
    const s = { id: e.pointerId, item: { ...item, grab: at0.min - item.from }, mode, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, last: null };
    const activate = () => {
      s.on = true;
      navigator.vibrate?.(8);
      setGhost({ id: item.ev.id, title: item.ev.title, day: item.day, from: item.from, to: item.to });
    };
    // 놓일 자리 다시 그리기. 칸 자리는 그때마다 잰다(끄는 중에 달력을 굴려도 손 밑 시각 · 날로)
    const place = () => {
      const cur = cols();
      if (!cur.length) return;
      const to = dropTarget(mode, pointAt(clampX(s.x, cur), s.y, boxOf(cur), n, first, last), s.item, first, last);
      if (s.last && to.day === s.last.day && to.from === s.last.from && to.to === s.last.to) return; // 같은 눈금이면 다시 그리지 않는다
      s.last = to;
      setGhost({ id: item.ev.id, title: item.ev.title, ...to });
    };
    s.move = (m) => {
      if (m.pointerId !== s.id) return; // 끄는 손가락만(두 번째 손가락 · 확대 · 축소는 보지 않는다)
      s.x = m.clientX;
      s.y = m.clientY;
      // 처음 4px은 자리를 세지 않는다 — 꾹 눌러 잡은 뒤 손가락이 떨리기만 해도 15분 눈금으로 옮겨 저장하지 않게
      if (!s.last && Math.hypot(s.x - s.x0, s.y - s.y0) < 4) return;
      if (!s.on) activate();
      place();
    };
    s.scroll = () => s.on && place(); // 손은 멈추고 휠로만 굴려도 따라간다
    s.up = (m) => {
      if (m.pointerId !== s.id) return;
      const { on, last: to } = s;
      stop();
      if (!on) return;
      ate.current = true;
      setTimeout(() => (ate.current = false), 50);
      if (to && (to.day !== item.day || to.from !== item.from || to.to !== item.to)) dropRef.current?.(item.ev, to);
    };
    s.cancel = (m) => m.pointerId === s.id && stop();
    s.block = (t) => s.on && t.cancelable && t.preventDefault(); // 끄는 동안 칸이 같이 굴지 않게
    window.addEventListener('pointermove', s.move);
    window.addEventListener('pointerup', s.up);
    window.addEventListener('pointercancel', s.cancel);
    window.addEventListener('touchmove', s.block, { passive: false });
    window.addEventListener('scroll', s.scroll, true); // 굴리는 칸의 scroll은 거품이 없어 잡기(capture)로
    st.current = s;
    if (now) activate();
  }

  return { ghost, start, takeClick: () => ate.current };
}
