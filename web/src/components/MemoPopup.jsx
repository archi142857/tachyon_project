// 메모 즉시 팝업: '이대로 저장할까요?' → 저장 / 고치기 / 취소.
// 할 일 메모(popup.kind = 'task', 11-10 사람 "할 일만 딱 적으면 메모가 안 생김")는 '할 일로 넣을까요?' — 이름·마감만(TaskPopup).
//   11-12 사람: 한 메모의 여러 할 일(popup.also)은 줄마다 따로 넣고, 할 일마다 예상 시간(popup.minutes)과 오늘 추천 시간을 보인다.
//   추천 시간 = 오늘 할 일 목록 뒤에 이어서 빈 시간에 넣어 본 자리(slots.js, 오늘 화면과 같은 계산). plan이 없으면 안 보인다.
//   popup.plan = 메모에 쓴 하기로 한 날·때({ date, from?, to?, said? }, 서버 taskPlan, 11-15) → 그날 그때의 빈 시간으로 추천. 저장하면 이 기기에 적어 둔다(taskLocal planTask).
// 서버가 준 popup { title, date, time, end_time, place }의 모르는 칸('?')은 그대로 '?'로 보인다(앱 프롬프트 규칙).
// 이름이나 날짜를 모르면 '저장' 대신 고치기 칸부터 연다(서버는 이름·날짜가 없으면 받지 않는다).
// popup.from = 시각·장소를 가져온 내 일정 이름(알려 준다), popup.free = 빈 시간을 고른 시간대 말(알려 준다, popup.usual이면 메모가 아니라 AI가 고른 '보통 하는 때' — 11-15), popup.change = 옮길 일정(저장하면 그 일정은 달력에서 빠진다. 끌 수 있다).
// popup.repeat = 매주 되풀이 메모({ until: 학기 끝, term: false면 학기 끝이 아니라 6주 뒤 }). 켜 둔 채 저장하면 그날까지 주마다 넣는다. 끌 수 있다.
// popup.prep = 일정 전에 끝낼 할 일([{ title, minutes }], 11-14 '여행 전 항공권·숙박은 여행까지 할 일'). 켜 둔 채 저장하면 마감 = 일정 시작인 할 일로. 끌 수 있다.
// popup.together = 주 달력의 다 같이 빈 시간 띠에서 잡은 모임이면 그 그룹 이름(11-13). 내 달력에만 넣는다고 알려 준다.
// 리마인드(11-16 사람 "팝업에서 바로 리마인드 할지 말지"): 일정·할 일 모두 맨 아래 '리마인드' — 기본 꺼짐(옮길 일정에 걸어 둔 알림은 그 값), 켜면 저장 때 remind(몇 분 전)를 같이 보낸다(RemindRow).
// source = 메신저에서 찾은 후보(11-26, chatFind.js)면 { line: 출처 줄, text: 메시지 글 } — 제목 아래에 보이고, '취소' · '메모로만' 대신 '버리기'(메모가 아직 없어서).
// popup.kind = 'delete'(12-04 사람: "이렇게 넣으면 일정 사라지게", 메모 '…일정에서 지우기')는 '이 일정을 지울까요?' — 찾은 일정을 묶음마다 한 줄(DeletePopup).
// popup.guessed = 사람이 안 썼는데 서버가 채운 칸 이름(AI b5fe7db: date · time · end_time · place) → 그 칸만 추천처럼 점선(사람 피드백 5, 모양은 디자인이 정하면 맞춘다).
import { useEffect, useRef, useState } from 'react';
import { FEED_NAME } from '../api.js';
import { useLift } from '../lift.js';
import { endOf, isAllDay } from '../layout.js';
import { dayEvents, daySlots, hm } from '../slots.js';
import { minutesLabel, planLabel } from '../tasks.js';
import { WEEKDAYS, dayStartKst, daysUntil, hhmm, isDateOnly, kst, minuteOfDay, plusHourText, timeInput, toKstIso } from '../time.js';
import EventForm, { formToPopup, popupToForm } from './EventForm.jsx';
import RemindRow from './RemindRow.jsx';

// '2026-11-11' → '11월 11일 (수)'
function dayText(ymd) {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}월 ${d}일 (${WEEKDAYS[kst(dayStartKst(ymd)).wd]})`;
}

// 모르는 날짜 · 시각의 '?'는 이름 · 장소처럼 흐리게(show)
// endGuess = 끝 시각만 채워 본 값이면 그 부분에만 점선(11-28 첫사용자 2: 내가 적은 날짜 · 시각까지 '추천'이 붙어 앱이 바꾼 줄 알았다)
function timeText(p, endGuess = false) {
  if (p.date === '?' || !p.date) return show('?');
  if (p.time === '?' || !p.time) return <>{dayText(p.date)} {show('?')}</>;
  // 끝을 모르면 1시간(11-13, 저장할 때도 서버가 +1시간). 끝 날짜가 다르면 그 날짜도(11-15 밤을 넘는 일정)
  const end0 = p.end_time === '?' || !p.end_time ? plusHourText(p.time, true) || '?' : p.end_time;
  const end = endGuess ? <span className="guess-end">{end0}</span> : end0;
  if (!p.end_date || p.end_date <= p.date) return <>{dayText(p.date)} {p.time} ~ {end}</>;
  return <>{dayText(p.date)} {p.time} ~ {dayText(p.end_date)} {end}</>;
}

// 옮길 일정의 옛 날짜: "11월 11일 (수) 09:30"
function whenText(start) {
  return `${dayText(start.slice(0, 10))}${isDateOnly(start) ? '' : ` ${timeInput(start)}`}`;
}

const show = (v) => (v && v !== '?' ? v : <span className="unknown">?</span>);

// 메신저에서 찾은 후보의 출처: '카카오톡 · 팀플방 · 11/26(목) 19:40에 받음' + 메시지 글(길면 세 줄까지, 눌러서 펼침은 없음 — 다 보려면 메신저에서)
function Source({ source }) {
  if (!source) return null;
  return (
    <div className="popup-source">
      <p className="popup-source-line">{source.line}</p>
      <blockquote className="popup-source-text">{source.text}</blockquote>
    </div>
  );
}

// 고치기 칸이 열리면(처음부터 · '고치기'를 눌러) 첫 칸에 초점 — 누른 '고치기'가 사라져 초점이 body로 떨어지거나,
// 막힌 '넣기' · '저장'의 autoFocus가 안 먹어 초점이 뒤에 남지 않게. ref라 작은 창 · 가운데 창 팝업도 그 창의 칸으로 간다
function useEditFocus(editing, onEditing) {
  const box = useRef(null);
  useEffect(() => {
    if (editing) box.current?.querySelector('input')?.focus();
    onEditing?.(editing); // 처음 값도 알린다(MemoPopup onEditing)
  }, [editing]);
  return box;
}

// 할 일 마감 글: '11월 13일 (금) 23:59까지' · 시각을 모르면 '11월 13일 (금)까지' · 없으면 '없음'
function dueText(p) {
  if (!p.date || p.date === '?') return '없음';
  return `${dayText(p.date)}${p.time && p.time !== '?' ? ` ${p.time}` : ''}까지`;
}

// 할 일마다 '예상 1시간 · 추천 14:00–15:00'. 오늘 화면에 보이는 할 일(plan.tasks, 6개까지) 뒤에 이어서 넣어 본다 — 오늘 화면(TodayView)과 같은 셈:
// 오늘 정한 자리(plan.fixed, '이 시간에 넣기')는 비키고, 정한 것 · 다른 날 하기로 한 것(plan.plans)은 자리를 잡지 않는다.
// 메모에 하기로 한 날·때를 썼으면(popup.plan = when, 11-15 사람 "월요일 오전에 … 추천 시간대가 오전이 아닌 것 같은데")
// 그날의 일정을 비켜 그때(when.from~to)에서 먼저: '추천 내일 9:00–9:15'. 그날이 오늘이 아니면 열린 할 일은 앞에 두지 않는다
export function planText(items, plan, when) {
  const { slots, today, name } = planSlots(items, plan, when);
  return items.map((t, i) => {
    const time = t.minutes ? `예상 ${minutesLabel(t.minutes).replace('약 ', '')}` : '걸리는 시간은 아직 몰라요';
    if (!plan || !t.minutes) return when ? `${time} · ${planLabel(when, plan?.now)}에` : time;
    return `${time} · ${slots[i] ? `추천 ${name}${hm(slots[i][0])}~${hm(slots[i][1])}` : when ? `${planLabel(when, plan.now)}엔 빈 시간이 없어요` : today ? '오늘은 빈 시간이 없어요' : ''}`;
  });
}
// 할 일마다 넣어 본 자리 [from, to](분) · 오늘인지 · 앞말('오늘 ' · '월요일 ')
export function planSlots(items, plan, when) {
  const day = when ? dayStartKst(when.date) : plan?.today;
  const today = !when || (plan && daysUntil(day, plan.now) === 0);
  const { fixed = {}, plans = {} } = plan ?? {};
  const todayKey = plan ? toKstIso(plan.now).slice(0, 10) : '';
  const later = (t) => plans[t.id]?.date > todayKey; // 다른 날 하기로 한 것
  const windowOf = (t) => (plans[t.id]?.date === todayKey && plans[t.id].from != null ? [plans[t.id].from, plans[t.id].to] : undefined);
  const shown = plan && today ? plan.tasks.slice(0, 6).map((t) => (fixed[t.id] || later(t) ? { ...t, minutes: 0 } : { ...t, window: windowOf(t) })) : [];
  const busy = plan ? [...dayEvents(plan.events, day), ...(today ? Object.values(fixed) : [])] : [];
  const span = when && when.from != null ? [when.from, when.to] : undefined;
  const slots = plan ? daySlots([...shown, ...items.map((t) => ({ minutes: t.minutes, ready: 1, window: span }))], busy, today ? minuteOfDay(plan.now) : 0).slice(shown.length) : [];
  const name = today ? '오늘 ' : `${planLabel({ date: when.date }, plan?.now)} `; // 11-28 첫사용자: '추천 9:50~10:20'이 오늘인지 마감날인지 몰랐다
  return { slots, today, name };
}

function TaskPopup({ popup, plan, busy, error, onSave, onCancel, onEditing, source }) {
  const [editing, setEditing] = useState(popup.title === '?');
  const box = useEditFocus(editing, onEditing);
  const [lifted, onFocus] = useLift(); // 폰: 글자판 뜨는 칸에 초점이 가면 위로(날짜 · 시각 칸은 그대로, lift.js)
  const [form, setForm] = useState(() => ({
    titles: [popup.title === '?' ? '' : popup.title, ...(popup.also ?? []).map((t) => t.title)],
    date: popup.date === '?' ? '' : popup.date,
    time: popup.time === '?' ? '' : popup.time,
  }));
  const [remind, setRemind] = useState(null);
  const items = [{ title: popup.title, minutes: popup.minutes ?? null }, ...(popup.also ?? [])];
  const notes = planText(items, plan, popup.plan);
  // 11-28 첫사용자 시험 2: '추천 오늘 9:10~9:40'을 보고 넣었는데 그 시간이 어디에도 없었다 → 하나짜리 할 일이고 오늘 빈 자리가 있으면 '이 시간에 하기'를 고르게
  const first = items.length === 1 && !popup.plan && popup.minutes ? planSlots(items, plan, null) : null;
  const at = first?.today ? first.slots[0] : null;
  const [doAt, setDoAt] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setTitle = (i) => (e) => setForm((f) => ({ ...f, titles: f.titles.map((t, j) => (j === i ? e.target.value : t)) }));
  // 고친 이름은 같은 자리의 예상 시간을 그대로 쓴다. 비운 줄은 넣지 않는다
  const toFields = (f) => {
    const [first, ...also] = f.titles.map((title, i) => ({ title: title.trim(), minutes: items[i]?.minutes ?? null })).filter((t) => t.title);
    return { kind: 'task', title: first?.title || '?', minutes: first?.minutes ?? null, also, date: f.date || '?', time: f.date && f.time ? f.time : '?', remind };
  };
  return (
    <div ref={box} className={lifted ? 'popup front lifted' : 'popup front'} onFocus={onFocus} role="dialog" aria-modal="true" aria-labelledby="memo-popup-title">
      <p className="popup-title" id="memo-popup-title">{editing ? '고쳐서 할 일로' : items.length > 1 ? `할 일 ${items.length}개로 넣을까요?` : '할 일로 넣을까요?'}</p>
      <Source source={source} />
      {editing ? (
        <div className="form-grid">
          {form.titles.map((title, i) => (
            <label key={i} className="field">
              <span>{form.titles.length > 1 ? `이름 ${i + 1}` : '이름'}</span>
              <input className="input" value={title} onChange={setTitle(i)} autoComplete="off" />
            </label>
          ))}
          <label className="field">
            <span>마감 날짜(없으면 비워 두기)</span>
            <input className="input" type="date" value={form.date} onChange={set('date')} />
          </label>
          {form.date && (
            <label className="field">
              <span>마감 시각(없으면 그날 23:59)</span>
              <input className="input" type="time" value={form.time} onChange={set('time')} />
            </label>
          )}
        </div>
      ) : (
        <dl className="popup-rows">
          {items.map((t, i) => (
            <div key={i} className="popup-task">
              <dt>{items.length > 1 ? `할 일 ${i + 1}` : '이름'}</dt>
              <dd>
                {show(t.title)}
                <small className="popup-plan num">{at && i === 0 ? notes[0].split(' · ')[0] : notes[i]}</small>{/* 추천 시각은 아래 '…에 하기' 줄이 말한다(11-28 친절 점검 13: 같은 시각이 두 번) */}
              </dd>
            </div>
          ))}
          <div className="popup-task">
            <dt>마감</dt>
            <dd className="num">{dueText(popup)}</dd>
          </div>
        </dl>
      )}
      {at && !editing && (
        <label className="hint popup-move">
          <input type="checkbox" checked={doAt} onChange={(e) => setDoAt(e.target.checked)} />
          <span className="num">
            추천: 오늘 {hm(at[0])}~{hm(at[1])}에 하기 · 켜면 오늘 화면 맨 앞에 넣어요
          </span>
        </label>
      )}
      <RemindRow value={remind} onChange={setRemind} task noDue={editing ? !form.date : !popup.date || popup.date === '?'} />
      {error && (
        <p className="error" role="alert" style={{ marginTop: 6 }}>
          {error}
        </p>
      )}
      <div className="popup-actions">
        <button
          type="button"
          className="btn"
          autoFocus
          disabled={busy || (editing && !form.titles.some((t) => t.trim()))}
          onClick={() => onSave(editing ? toFields(form) : { kind: 'task', title: popup.title, date: popup.date, time: popup.time, minutes: popup.minutes ?? null, also: popup.also ?? [], remind }, undefined, undefined, doAt && !editing ? at : null)}
        >
          넣기
        </button>
        {!editing && (
          <button type="button" className="btn-text" disabled={busy} onClick={() => setEditing(true)}>
            고치기
          </button>
        )}
        <button type="button" className="btn-text quiet" disabled={busy} onClick={onCancel}>
          {source ? '버리기' : '메모로만'}
        </button>
      </div>
    </div>
  );
}

// error = 이 메모의 저장 실패 글(Dashboard, 없으면 null) — 작은 창 · 가운데 창엔 스낵바가 없어 팝업 안에 보인다
// onEditing(on) = 고치기 칸이 열렸는지(Dashboard: 그동안은 막을 눌러도 닫지 않는다 — 고친 값을 잃지 않게)
// 지우기 팝업: popup { items: [{ id, title, start, source, count: 이것부터 앞으로 몇 번, days: 요일(0 = 일), hide: 가리기만 }], date: 메모에 쓴 날, missing: 못 찾은 낱말 }.
// 반복 일정은 '앞으로 모두'(날을 안 썼으면 켜 둠 — 지난 것은 남는다, 날을 썼으면 그날 하나만). 다른 캘린더에서 온 것은 Tachyon에서만 지운다고 알린다
function DeletePopup({ popup, busy, error, onSave, onCancel }) {
  // from = '오늘부로 종료'처럼 그날부터 끝난다는 메모(12-07) → 앞으로 모두가 기본. none = 이름은 있는데 지울 것이 남지 않은 일정
  const { items, date, from = false, missing = [], none = [] } = popup;
  const [ahead, setAhead] = useState(!date || from);
  const repeats = items.some((it) => it.count > 1);
  const feeds = [...new Set(items.filter((it) => it.hide).map((it) => FEED_NAME[it.source]))].join(' · ');
  const weekly = (days) => days.map((d) => (d + 6) % 7).sort().map((i) => WEEKDAYS[i]).join('·');
  return (
    <div className="popup front" role="dialog" aria-modal="true" aria-labelledby="memo-popup-title">
      <p className="popup-title" id="memo-popup-title">{!items.length ? (none.length ? '지울 일정이 남아 있지 않아요' : '지울 일정을 찾지 못했어요') : items.length > 1 ? `일정 ${items.length}개를 지울까요?` : '이 일정을 지울까요?'}</p>
      {items.length > 0 && (
        <dl className="popup-rows">
          {items.map((it, i) => (
            <div key={it.id} className="popup-task">
              <dt>{items.length > 1 ? `일정 ${i + 1}` : '일정'}</dt>
              <dd>
                {it.title}
                <small className="popup-plan num">{ahead && it.count > 1 ? `${whenText(it.start)}부터 ${it.count}번 · 매주 ${weekly(it.days)}` : whenText(it.start)}</small>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {repeats && (
        <label className="hint popup-move">
          <input type="checkbox" checked={ahead} onChange={(e) => setAhead(e.target.checked)} />
          <span>{date ? '그날부터 앞으로 모두 지우기' : '반복 일정은 앞으로 모두 지우기 · 끄면 다음 하나만'}</span>
        </label>
      )}
      {feeds && <p className="hint">{feeds}에서 온 일정은 Tachyon 달력에서만 지워요. {feeds}에는 그대로 남아요.</p>}
      {none.length > 0 && <p className="hint">지울 것이 남지 않은 일정: {none.join(', ')}. 이미 지웠거나 그 뒤로 없어요.</p>}
      {missing.length > 0 && <p className="hint">달력에서 못 찾은 말: {missing.join(', ')}. 달력에 보이는 이름대로 써 주세요.</p>}
      {error && (
        <p className="error" role="alert" style={{ marginTop: 6 }}>
          {error}
        </p>
      )}
      <div className="popup-actions">
        {items.length > 0 && (
          <button type="button" className="btn" autoFocus disabled={busy} onClick={() => onSave({ kind: 'delete', items: items.map((it) => ({ id: it.id, scope: ahead && it.count > 1 ? 'after' : 'one' })) })}>
            지우기
          </button>
        )}
        <button type="button" className="btn-text quiet" autoFocus={!items.length} disabled={busy} onClick={onCancel}>
          메모로만
        </button>
      </div>
    </div>
  );
}

export default function MemoPopup({ popup, plan, busy, error = null, onSave, onCancel, onEditing, source = null }) {
  if (popup.kind === 'delete') return <DeletePopup popup={popup} busy={busy} error={error} onSave={onSave} onCancel={onCancel} />;
  if (popup.kind === 'task') return <TaskPopup popup={popup} plan={plan} busy={busy} error={error} onSave={onSave} onCancel={onCancel} onEditing={onEditing} source={source} />;
  return <EventPopup popup={popup} events={plan?.events} busy={busy} error={error} onSave={onSave} onCancel={onCancel} onEditing={onEditing} source={source} />;
}

// 그 시간에 이미 있는 시각 일정(11-29 50명 점검 E55: 겹쳐도 말이 없었다). 받아 둔 일정에서만 찾고, 옮길 일정 자신은 뺀다
const ymd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const hmOk = (v) => /^\d{1,2}:\d{2}$/.test(v || '');
export function clashOf(popup, events = []) {
  if (!ymd(popup.date) || !hmOk(popup.time)) return [];
  const at = (d, t) => Date.parse(`${d}T${t.padStart(5, '0')}:00+09:00`);
  const s = at(popup.date, popup.time);
  const e = hmOk(popup.end_time) ? at(ymd(popup.end_date) ? popup.end_date : popup.date, popup.end_time) : s + 3600000;
  return events.filter((x) => x.id !== popup.change?.id && !isAllDay(x) && Date.parse(x.start) < e && endOf(x) > s).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

function EventPopup({ popup, events, busy, error, onSave, onCancel, onEditing, source }) {
  const clash = clashOf(popup, events);
  const canSaveAsIs = popup.title !== '?' && popup.date !== '?';
  const [editing, setEditing] = useState(!canSaveAsIs); // 이름이나 날짜를 모르면 고치기 칸부터(머리 주석 · TaskPopup과 같게)
  const box = useEditFocus(editing, onEditing);
  const [lifted, onFocus] = useLift(); // 폰: 글자판 뜨는 칸에 초점이 가면 위로(날짜 · 시각 칸은 그대로, lift.js)
  const [form, setForm] = useState(() => popupToForm(popup));
  const [move, setMove] = useState(Boolean(popup.change));
  const changeId = move ? popup.change.id : undefined;
  const [weekly, setWeekly] = useState(Boolean(popup.repeat));
  const prep = Array.isArray(popup.prep) ? popup.prep : [];
  const [withPrep, setWithPrep] = useState(prep.length > 0);
  const [remind, setRemind] = useState(popup.change?.remind ?? null); // 옮길 일정에 걸어 둔 알림은 따라온다(서버가 change.remind를 주면)
  const plus = (f) => ({ ...(withPrep ? { ...f, prep } : f), remind });
  const formReady = form.title.trim() && form.date;
  const guess = new Set(Array.isArray(popup.guessed) ? popup.guessed : []);
  const whenGuess = guess.has('date') || guess.has('time');
  const endOnly = !whenGuess && guess.has('end_time');
  const fields = ({ title, date, time, end_time, end_date, place }) => ({ title, date, time, end_time, end_date, place });

  return (
    <div ref={box} className={lifted ? 'popup front lifted' : 'popup front'} onFocus={onFocus} role="dialog" aria-modal="true" aria-labelledby="memo-popup-title">
      <p className="popup-title" id="memo-popup-title">{editing ? '고쳐서 일정으로' : '일정으로 넣을까요?'}</p>
      <Source source={source} />
      {editing ? (
        <EventForm form={form} onChange={setForm} idPrefix="popup" />
      ) : (
        <>
          <dl className="popup-rows">
            <dt>이름</dt>
            <dd>{show(popup.title)}</dd>
            <dt>시간</dt>
            <dd className={whenGuess ? 'num guess' : 'num'}>{timeText(popup, endOnly)}</dd>
            {/* 모르는 장소는 줄째 뺀다(11-28 첫사용자 2: 맨 '?'가 오류처럼 보였다). 넣고 싶으면 '고치기' */}
            {popup.place && popup.place !== '?' && (
              <>
                <dt>장소</dt>
                <dd className={guess.has('place') ? 'guess' : undefined}>{popup.place}</dd>
              </>
            )}
          </dl>
          {guess.size > 0 && !popup.free && !popup.from && <p className="hint" style={{ marginTop: 6 }}>{endOnly && guess.size === 1 ? '점선은 메모에 없어서 채워 본 끝 시각이에요.' : '점선 칸은 메모에 없어서 채워 본 값이에요.'} 다르면 ‘고치기’를 눌러 주세요.</p>}
          {popup.time === '?' && popup.date !== '?' && <p className="hint" style={{ marginTop: 6 }}>시각을 모르면 하루 종일 일정으로 넣어요.</p>}
          {popup.free && <p className="hint" style={{ marginTop: 6 }}>{popup.usual ? `보통 ${popup.free}에 하는 일이라 ${popup.free}의` : `‘${popup.free}’에서`} 빈 시간으로 골랐어요. 바꾸려면 ‘고치기’를 눌러 주세요.</p>}
          {popup.together && <p className="hint" style={{ marginTop: 6 }}>‘{popup.together}’ 다 같이 빈 시간이에요. 내 달력에만 넣으니 멤버에게는 따로 알려 주세요.</p>}
          {popup.from && <p className="hint" style={{ marginTop: 6 }}>시간은 내 일정 ‘{popup.from}’에서 가져왔어요.</p>}
          {clash.length > 0 && (
            <p className="hint popup-clash num" style={{ marginTop: 6 }}>
              {hhmm(clash[0].start)} ‘{clash[0].title}’ 일정과 겹쳐요{clash.length > 1 ? ` (그 밖에 ${clash.length - 1}개)` : ''}
            </p>
          )}
        </>
      )}
      {popup.change && (
        <label className="hint popup-move">
          <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
          <span>
            ‘{popup.change.title}’({whenText(popup.change.start)}) 일정을 이 날짜로 옮겨요. 끄면 새 일정으로 넣어요.
          </span>
        </label>
      )}
      {popup.repeat && (
        <label className="hint popup-move">
          <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} />
          <span>
            매주 같은 요일과 시간으로 {Number(popup.repeat.until.slice(5, 7))}월 {Number(popup.repeat.until.slice(8))}일{popup.repeat.term === false ? '' : '(학기 끝)'}까지 넣어요. 끄면 이날 하루만 넣어요.
          </span>
        </label>
      )}
      {prep.length > 0 && (
        <label className="hint popup-move">
          <input type="checkbox" checked={withPrep} onChange={(e) => setWithPrep(e.target.checked)} />
          <span>
            일정 전에 할 일도 넣어요: {prep.map((t) => `‘${t.title}’`).join(', ')}. 일정이 시작할 때까지 할 일 목록에 있어요.
          </span>
        </label>
      )}
      <RemindRow value={remind} onChange={setRemind} allDay={editing ? !form.start : !popup.time || popup.time === '?'} />
      {error && (
        <p className="error" role="alert" style={{ marginTop: 6 }}>
          {error}
        </p>
      )}
      <div className="popup-actions">
        <button
          type="button"
          className="btn"
          autoFocus
          disabled={busy || (editing && !formReady)}
          onClick={() => onSave(plus(editing ? formToPopup(form) : fields(popup)), changeId, weekly)}
        >
          넣기
        </button>
        {!editing && (
          <button type="button" className="btn-text" disabled={busy} onClick={() => setEditing(true)}>
            고치기
          </button>
        )}
        <button type="button" className="btn-text quiet" disabled={busy} onClick={onCancel}>
          {source ? '버리기' : '메모로만'}
        </button>
      </div>
    </div>
  );
}
