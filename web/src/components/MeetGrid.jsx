// 모임 시간표(when2meet 모양, 서버 10_together.js): 날짜 열 × 시간 줄. 칸 진하기 = 되는 사람 / 아는 사람.
// 내가 되는 칸은 칸 오른쪽 점(.mg-cell.mine::after). '칠하기'에서는 누르거나 끌어서 내 칸을 바꾼다(첫 칸이 되는 칸이면 '안 됨'으로, 아니면 '됨'으로).
// 남의 칸에는 빈/바쁨 수만 있다 — 일정 이름은 서버도 안 주고 화면도 짐작하지 않는다.
import { useMemo, useRef, useState } from 'react';
import { shortDate } from '../time.js';

export default function MeetGrid({ slots, known, paint, picked, now = new Date(), onPaint, onPick }) {
  const dates = useMemo(() => [...new Set(slots.map((s) => s.start.slice(0, 10)))], [slots]);
  const times = useMemo(() => [...new Set(slots.map((s) => s.start.slice(11, 16)))].sort(), [slots]);
  const byStart = useMemo(() => new Map(slots.map((s) => [s.start, s])), [slots]);
  const [pending, setPending] = useState(null); // 칠했지만 아직 응답(새 표)이 안 온 칸: Map(start → 'free' | 'busy')
  const drag = useRef(null);
  const sending = useRef(0); // 보내고 응답을 기다리는 칠하기 수

  const cellAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('[data-start]')?.dataset.start;

  const nowMs = new Date(now).getTime();
  const isPast = (s) => Date.parse(s.start) < nowMs; // 지난 칸은 옅게, 칠하지 않는다
  const meOf = (s) => (pending?.has(s.start) ? pending.get(s.start) : s.me); // 화면에 보이는 내 상태(응답 전이면 칠한 것)
  const add = (start, mode) => setPending((p) => new Map(p).set(start, mode));

  function down(e, s) {
    if (!paint || isPast(s) || e.button !== 0) return; // 오른쪽 · 가운데 단추는 칠하지 않는다
    e.preventDefault();
    const mode = meOf(s) === 'free' ? 'busy' : 'free';
    const box = e.currentTarget.closest('.meet-scroll');
    // 옆으로 넘길 날이 있으면(14일 · 좁은 화면) 첫 칸에서 옆으로 민 것은 칠하기가 아니라 넘기기(11-28 첫사용자 시험 2: 밀다가 칠해졌다)
    const pan = box && box.scrollWidth > box.clientWidth + 1 ? { box, x: e.clientX, y: e.clientY, left: box.scrollLeft, had: pending?.has(s.start), was: pending?.get(s.start) } : null;
    drag.current = { mode, map: new Map([[s.start, mode]]), first: s.start, pan };
    add(s.start, mode);
  }
  function move(e) {
    if (!drag.current) return;
    const d = drag.current;
    if (d.pan?.on) return void (d.pan.box.scrollLeft = d.pan.left - (e.clientX - d.pan.x));
    if (d.pan && d.map.size === 1) {
      const dx = e.clientX - d.pan.x;
      if (Math.abs(dx) > 12 && Math.abs(dx) > 2 * Math.abs(e.clientY - d.pan.y)) {
        d.pan.on = true; // 첫 칸에 칠한 것은 되돌린다
        setPending((p) => {
          const n = new Map(p);
          if (d.pan.had) n.set(d.first, d.pan.was);
          else n.delete(d.first);
          return n.size ? n : null;
        });
        return;
      }
    }
    const start = cellAt(e.clientX, e.clientY);
    if (start && !drag.current.map.has(start) && Date.parse(start) >= nowMs) {
      drag.current.map.set(start, drag.current.mode);
      add(start, drag.current.mode);
    }
  }
  function up() {
    if (!drag.current) return;
    const panned = drag.current.pan?.on;
    const marks = [...drag.current.map].map(([start, state]) => ({ start, state }));
    drag.current = null;
    if (!panned) send(marks);
  }
  // 응답(새 표)이 올 때까지 칠한 모양을 둔다(옛 모양으로 깜빡이지 않게). 보낸 것이 다 오고 칠하는 중이 아닐 때 지운다
  function send(marks) {
    sending.current += 1;
    Promise.resolve(onPaint(marks)).finally(() => {
      sending.current -= 1;
      if (!sending.current && !drag.current) setPending(null);
    });
  }
  // 칠하기에서 마우스·손가락은 누르기·끌기(down/up)가 이미 칠했다. 키보드(Enter·Space, detail 0)만 여기서 바꾼다
  function click(e, s) {
    if (!paint) onPick(s.start);
    else if (e.detail === 0 && !isPast(s)) {
      const state = meOf(s) === 'free' ? 'busy' : 'free';
      add(s.start, state);
      send([{ start: s.start, state }]);
    }
  }

  return (
    <div
      className={`meet-grid${paint ? ' painting' : ''}`}
      style={{ gridTemplateColumns: `var(--mg-time, 44px) repeat(${dates.length}, minmax(var(--mg-col, 44px), 1fr))`, '--rows': times.length }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      role="group"
      aria-label="모임 시간표"
    >
      <span className="mg-corner" aria-hidden="true" />
      {dates.map((d) => (
        <span key={d} className="mg-date num" aria-hidden="true">
          {/* 요일은 따로(좁은 화면은 아랫줄로 — 7일이 한 화면에 들어가게, shell.css .mg-wd) */}
          {shortDate(`${d}T00:00:00+09:00`).replace(/\(.\)$/, '')}
          <span className="mg-wd">{shortDate(`${d}T00:00:00+09:00`).match(/\(.\)$/)?.[0]}</span>
        </span>
      ))}
      {times.map((t) => (
        <div key={t} className="mg-row">
          <span className="mg-time num" aria-hidden="true">
            {t.endsWith(':00') && (
              <>
                {t.slice(0, 2).replace(/^0/, '')}
                <span className="mg-min">:00</span>{/* 폰은 30 px 열이라 '10:00'이 두 줄로 쪼개져 시만(11-28 재확인) */}
              </>
            )}
          </span>
          {dates.map((d) => {
            const s = byStart.get(`${d}T${t}:00+09:00`);
            if (!s) return <span key={d} className="mg-cell off" aria-hidden="true" />;
            const mine = meOf(s) === 'free';
            const share = known ? s.free / known : 0;
            return (
              <button
                key={d}
                type="button"
                data-start={s.start}
                className={`mg-cell${mine ? ' mine' : ''}${s.mark ? ' marked' : ''}${picked === s.start ? ' picked' : ''}${isPast(s) ? ' past' : ''}`}
                style={{ '--a': share.toFixed(2) }}
                aria-pressed={paint && !isPast(s) ? mine : undefined}
                aria-disabled={paint && isPast(s) ? 'true' : undefined}
                onPointerDown={(e) => down(e, s)}
                onClick={(e) => click(e, s)}
              >
                <span className="mg-fill" aria-hidden="true" />
                <span className="sr-only">
                  {shortDate(s.start)} {t.replace(/^0/, '')}, {s.free}/{known}명 됨, 나 {mine ? '됨' : '안 됨'}
                  {paint ? (isPast(s) ? ' , 지난 칸' : ' , 누르면 바꿈') : ''}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
