// 찾기(11-28 달력 비교 시험 2: 사흘 전 메모 '회비', 달력의 '치과'를 찾을 길이 없었다 — 구글 캘린더 · 삼성 노트 · 카톡은 다 찾기가 된다).
// 이미 받아 둔 일정(이름 · 장소) · 할 일 · 메모 글에서 찾고, 끝낸 할 일 · eTL 공지 · 강의자료는 처음 찾을 때 한 번 받는다(서버에 묻지 않는다 — 받은 기간 밖의 일정은 안 나온다고 아래에 적는다).
// 누르면 일정 → 일정 정보 창, 할 일 → 할 일 창, 메모 → 메모 쪽. 머리 줄 돋보기 · 컴은 '/' 키
import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../api.js';
import { isAllDay } from '../layout.js';
import { shortDate, hhmm } from '../time.js';
import Sheet from './Sheet.jsx';

const norm = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, '');
const LIMIT = 30;

export function findAll(q, { events = [], tasks = [], memos = [], etl = [], now = new Date() }) {
  const t0 = new Date(now).getTime();
  const k = norm(q);
  if (!k) return { events: [], tasks: [], memos: [], etl: [] };
  const hit = (...xs) => xs.some((x) => norm(x).includes(k));
  const seen = new Set();
  return {
    // 같은 일정이 두 목록(오늘 · 달력)에 있어도 한 번만. 다가오는 것을 가까운 차례로, 그 뒤에 지난 것을 최근 차례로
    events: events
      .filter((e) => hit(e.title, e.place) && !seen.has(e.id) && seen.add(e.id))
      .map((e) => ({ e, s: Date.parse(e.start) }))
      .sort((a, b) => (a.s >= t0) !== (b.s >= t0) ? (a.s >= t0 ? -1 : 1) : a.s >= t0 ? a.s - b.s : b.s - a.s)
      .map((x) => x.e)
      .slice(0, LIMIT),
    // 끝낸 할 일은 남은 할 일 뒤에(같은 id는 한 번만)
    tasks: [...tasks.filter((t) => !t.done), ...tasks.filter((t) => t.done)].filter((t) => hit(t.title) && !seen.has(`t${t.id}`) && seen.add(`t${t.id}`)).slice(0, LIMIT),
    memos: memos.filter((m) => typeof m.id === 'number' && hit(m.text)).reverse().slice(0, LIMIT),
    etl: etl.filter((x) => hit(x.title, x.course)).slice(0, LIMIT),
  };
}

// q · setQ = 찾을 말(Dashboard가 들고 있어 찾은 것을 열고 돌아와도 남는다)
export default function SearchSheet({ events, tasks, memos, now, q: q0, setQ: setQ0, onEvent, onTask, onMemo, onClose }) {
  const [own, setOwn] = useState('');
  const [q, setQ] = setQ0 ? [q0, setQ0] : [own, setOwn];
  // 끝낸 할 일 · eTL 공지 · 강의자료는 처음 찾을 때 한 번 받는다(11-29 점검: 찾기에 안 나왔다). 못 받으면 있는 것에서만
  const [more, setMore] = useState({ done: [], etl: [] });
  const asked = useRef(false);
  const typed = q.trim() !== '';
  useEffect(() => {
    if (!typed || asked.current) return;
    asked.current = true;
    api.getDoneTasks().then((r) => setMore((m) => ({ ...m, done: (r.tasks ?? []).map((t) => ({ ...t, done: true })) })), () => {});
    api.getEtlItems().then((r) => setMore((m) => ({ ...m, etl: [...(r.notices ?? []).map((x) => ({ ...x, kind: '공지' })), ...(r.files ?? []).map((x) => ({ ...x, kind: '자료' }))] })), () => {});
  }, [typed]);
  const allTasks = useMemo(() => [...tasks, ...more.done], [tasks, more.done]);
  const found = useMemo(() => findAll(q, { events, tasks: allTasks, memos, etl: more.etl, now }), [q, events, allTasks, memos, more.etl, now]);
  const total = found.events.length + found.tasks.length + found.memos.length + found.etl.length;
  return (
    <Sheet title="찾기" onClose={onClose} front className="search-sheet">
      <input
        className="input search-input"
        type="search"
        value={q}
        placeholder="일정 · 할 일 · 메모 · eTL에서 찾기"
        aria-label="찾을 말"
        enterKeyHint="search"
        autoComplete="off"
        onChange={(e) => setQ(e.target.value)}
        data-autofocus
      />
      {q.trim() && (
        <p className="hint" role="status">
          {total ? `${total}개 찾았어요` : '찾지 못했어요 · 일정은 받아 둔 기간(앞뒤 몇 주)에서만 찾아요'}{/* 단서는 못 찾았을 때만(11-28 친절 점검 14) */}
        </p>
      )}
      {found.events.length > 0 && (
        <section className="search-group" aria-label="일정">
          <h3 className="group-title">일정</h3>
          {found.events.map((e) => (
            <button key={`e${e.id}`} type="button" className="search-row" onClick={() => onEvent(e)}>
              <span className="search-when num">
                {/* 하루 종일이 '0:00'으로 나왔다(11-29 50명 점검) */}
                {shortDate(e.start)} {isAllDay(e) ? '하루 종일' : hhmm(e.start)}
              </span>
              <span className="search-text">
                {e.title}
                {e.place ? <small> · {e.place}</small> : null}
              </span>
            </button>
          ))}
        </section>
      )}
      {found.tasks.length > 0 && (
        <section className="search-group" aria-label="할 일">
          <h3 className="group-title">할 일</h3>
          {found.tasks.map((t) => (
            <button key={`t${t.id}`} type="button" className="search-row" onClick={() => onTask(t)}>
              <span className="search-when num">{t.done ? '끝냄' : t.due ? `마감 ${shortDate(t.due)}` : '마감 없음'}</span>
              <span className="search-text">{t.title}</span>
            </button>
          ))}
        </section>
      )}
      {found.memos.length > 0 && (
        <section className="search-group" aria-label="메모">
          <h3 className="group-title">메모</h3>
          {found.memos.map((m) => (
            <button key={`m${m.id}`} type="button" className="search-row" onClick={() => onMemo(m)}>
              <span className="search-when num">{shortDate(m.created_at)}</span>
              <span className="search-text">{m.text}</span>
            </button>
          ))}
        </section>
      )}
      {found.etl.length > 0 && (
        <section className="search-group" aria-label="eTL">
          <h3 className="group-title">eTL 공지 · 강의자료</h3>
          {found.etl.map((x) => (
            <a key={`l${x.kind}${x.id}`} className="search-row" href={x.url} target="_blank" rel="noreferrer">
              <span className="search-when num">
                {x.kind} {x.posted_at ? shortDate(x.posted_at) : ''}
              </span>
              <span className="search-text">
                {x.title}
                {x.course ? <small> · {x.course}</small> : null}
              </span>
            </a>
          ))}
        </section>
      )}
    </Sheet>
  );
}
