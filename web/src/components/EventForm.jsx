// 일정 고치기 칸: 이름 · [하루 종일] · 시작(날짜·시각) · 끝(날짜·시각) · 장소. 팝업의 '고치기'와 달력 칸 누르기에서 같이 쓴다.
// 시작 시각을 비우면(= 하루 종일) 종일 일정, 끝 시각을 비우면 1시간(11-13 사람, 서버 규칙과 같다). 시작을 고르면 빈 끝 칸에 +1시간을 미리 채운다.
// 끝 날짜는 따로 있다(사람 11-15 16:55 "일정이 시작하고 끝나는 시간의 날짜가 다를 수도 있음"): 밤을 넘는 일정·여러 날 종일 일정.
// 시작 날짜를 옮기면 끝 날짜도 같은 날 수만큼 따라가고, 같은 날인데 끝 시각이 시작보다 이르면 끝 날짜를 다음 날로 넘긴다
// (저절로 넘긴 것은 끝이 다시 시작보다 늦어지면 되돌린다).
import { useRef } from 'react';
import { addDays, dateInput, dayStartKst, endOrHour, isoFromInputs, plusHourText, timeInput } from '../time.js';

const known = (v) => (v == null || v === '?' ? '' : v);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
// 'YYYY-MM-DD' + n일, 두 날 사이 날 수(한국 날짜 그대로)
const ymdPlus = (ymd, n) => dateInput(addDays(dayStartKst(ymd), n));
const dayGap = (a, b) => Math.round((dayStartKst(b) - dayStartKst(a)) / 86400000);

// 서버의 팝업 { title, date, time, end_time, end_date?, place }('?' = 모름) → 입력칸 값
export function popupToForm(p) {
  const date = known(p.date);
  const endDate = YMD.test(known(p.end_date)) ? p.end_date : date;
  return { title: known(p.title), date, start: known(p.time), endDate, end: known(p.end_time), place: known(p.place) };
}

// 입력칸 값 → 팝업 저장 모양. 빈칸은 다시 '?'. 시작이 있고 끝이 비면 +1시간(자정을 넘으면 '?' — 서버가 +1시간으로 넣는다).
// 끝 날짜가 시작 날짜와 다를 때만 end_date를 보낸다(서버 3_memo_popup.js toStartEnd)
export function formToPopup(form) {
  const or = (v) => (v && v.trim() ? v.trim() : '?');
  const end = or(form.end) === '?' && form.start ? plusHourText(form.start.trim()) || '?' : or(form.end);
  const other = form.endDate && form.date && form.endDate > form.date ? { end_date: form.endDate } : {};
  return { title: or(form.title), date: or(form.date), time: or(form.start), end_time: end, ...other, place: or(form.place) };
}

// 달력의 일정 → 입력칸 값. 종일 일정은 시각 칸이 비고, 끝 날짜는 마지막 날(ICS 끝 = 다음 날 0시에서 하루 뺌)
export function eventToForm(ev) {
  const date = dateInput(ev.start);
  if (ev.all_day) {
    const last = ev.end && Date.parse(ev.end) > Date.parse(ev.start) ? dateInput(new Date(Date.parse(ev.end) - 1)) : date;
    return { title: ev.title || '', date, start: '', endDate: last, end: '', place: ev.place || '' };
  }
  return {
    title: ev.title || '',
    date,
    start: timeInput(ev.start),
    endDate: ev.end ? dateInput(ev.end) : date,
    end: ev.end ? timeInput(ev.end) : '',
    place: ev.place || '',
  };
}

// 입력칸 값 → 일정 고치기 모양. 시작 시각이 비면 날짜만(종일, 끝 날짜가 뒤면 그날까지 = 다음 날 0시).
// 끝이 비었거나 시작보다 이르면 시작 + 1시간(자정을 넘어도 된다).
export function formToEvent(form) {
  const endDay = form.endDate && form.endDate >= form.date ? form.endDate : form.date;
  if (!form.start) return { title: form.title.trim(), start: form.date, end: endDay > form.date ? ymdPlus(endDay, 1) : null, place: form.place.trim() || null };
  const start = isoFromInputs(form.date, form.start);
  const asked = form.end ? isoFromInputs(endDay, form.end) : null;
  const end = asked && asked > start ? asked : endOrHour(start, null);
  return { title: form.title.trim(), start, end, place: form.place.trim() || null };
}

export default function EventForm({ form, onChange, idPrefix, autoFocus = false }) {
  const set = (key) => (e) => onChange({ ...form, [key]: e.target.value });
  const endDate = form.endDate || form.date;
  const sameDay = !form.date || endDate === form.date;
  // 끝 날짜를 저절로 다음 날로 넘겼는지. 시각 칸은 고치는 도중의 값도 보내서(PC 크롬은 오후에 시 칸 '1'을 치면 먼저 13:00) 잠깐 넘겼다가도
  // 넘길 까닭이 없어지면 같은 날로 되돌린다. 사람이 끝 날짜를 고르면 그대로 둔다
  const autoNext = useRef(false);
  const pickEndDate = (next) => {
    const auto = autoNext.current;
    autoNext.current = next;
    return next ? ymdPlus(form.date, 1) : auto ? form.date : endDate;
  };
  // 시작 날짜를 옮기면 끝 날짜도 같은 날 수만큼(밤을 넘는 일정이 그대로 밤을 넘게)
  const setDate = (e) => {
    const date = e.target.value;
    const gap = form.date && endDate && YMD.test(form.date) && YMD.test(endDate) ? Math.max(0, dayGap(form.date, endDate)) : 0;
    onChange({ ...form, date, endDate: YMD.test(date) ? ymdPlus(date, gap) : endDate });
  };
  // 시작을 고르면 끝이 비었거나(같은 날) 시작보다 이를 때 +1시간을 미리 채운다. 자정을 넘으면 끝 날짜를 다음 날로
  const setStart = (e) => {
    const start = e.target.value;
    if (!start || (form.end && !((sameDay || autoNext.current) && form.end <= start))) return onChange({ ...form, start, endDate: pickEndDate(false) });
    const end = plusHourText(start, true) || '';
    onChange({ ...form, start, end, endDate: pickEndDate(!!(end && end < start && YMD.test(form.date))) });
  };
  // 같은 날인데 끝 시각이 시작보다 이르면 밤을 넘는 일정으로 본다 → 끝 날짜를 다음 날로(같으면 넘기지 않는다 — 저장할 때 1시간)
  const setEnd = (e) => {
    const end = e.target.value;
    onChange({ ...form, end, endDate: pickEndDate(!!(end && form.start && (sameDay || autoNext.current) && end < form.start && YMD.test(form.date))) });
  };
  const setEndDate = (e) => {
    autoNext.current = false;
    onChange({ ...form, endDate: e.target.value });
  };
  // [하루 종일](11-28 달력 비교 11: 구글 캘린더 창에는 종일 스위치가 있는데 여기는 '시작 시각을 비우면 종일' 안내뿐이었고, 폰 시각 고르개에서 비우는 법을 찾기 어려웠다).
  // 켜면 시각 칸을 숨기고(값은 기억), 끄면 기억한 시각(없으면 9–10시)으로 돌린다
  const allDay = !form.start;
  const kept = useRef(null);
  const setAllDay = (on) => {
    if (on) {
      kept.current = { start: form.start, end: form.end };
      autoNext.current = false;
      return onChange({ ...form, start: '', end: '', endDate: endDate < form.date ? form.date : endDate });
    }
    const k = kept.current?.start ? kept.current : { start: '09:00', end: '10:00' };
    onChange({ ...form, ...k });
  };
  return (
    <div className="form-grid">
      <label className="field" htmlFor={`${idPrefix}-title`}>
        <span>이름</span>
        <input id={`${idPrefix}-title`} className="input" value={form.title} onChange={set('title')} autoComplete="off" data-autofocus={autoFocus || undefined} />
      </label>
      <label className="field check-row">
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        <span>하루 종일</span>
      </label>
      <div className={`form-row two${allDay ? ' dates' : ''}`}>
        <label className="field">
          <span>시작 날짜</span>
          <input type="date" className="input" value={form.date} onChange={setDate} />
        </label>
        {allDay ? (
          <label className="field">
            <span>끝 날짜</span>
            <input type="date" className="input" value={endDate} min={form.date || undefined} onChange={setEndDate} />
          </label>
        ) : (
          <label className="field">
            <span>시작 시각</span>
            <input type="time" className="input" value={form.start} onChange={setStart} />
          </label>
        )}
      </div>
      {!allDay && (
        <div className="form-row two">
          <label className="field">
            <span>끝 날짜</span>
            <input type="date" className="input" value={endDate} min={form.date || undefined} onChange={setEndDate} />
          </label>
          <label className="field">
            <span>끝 시각</span>
            <input type="time" className="input" value={form.end} onChange={setEnd} aria-describedby={`${idPrefix}-hint`} />
          </label>
        </div>
      )}
      <label className="field">
        <span>장소</span>
        <input className="input" value={form.place} onChange={set('place')} autoComplete="off" />
      </label>
      {/* 안내는 그럴 때만(늘 보이던 세 문장 안내를 뺐다 — 11-28 '친절하되 거슬리지 않게') */}
      {!allDay && !sameDay && autoNext.current && (
        <p className="hint" id={`${idPrefix}-hint`}>
          끝 시각이 시작보다 일러서 끝 날짜를 다음 날로 넘겼어요.
        </p>
      )}
    </div>
  );
}
