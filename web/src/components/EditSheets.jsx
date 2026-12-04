// 눌러서 고치기: 일정(이름·시간·장소·중요)과 할 일(이름·마감·걸리는 시간), 그리고 지우기.
// eTL·구글·애플·폰 캘린더에서 온 일정도 여기서 고친다: Tachyon 안에서만 바뀌고(서버가 고친 사본을 넣고 원본을 가린다, 7_items.js)
// 그 캘린더는 그대로다. 고친 것을 지우면 원래 일정이 다시 보인다. 캘린더에서 온 일정을 지우면 Tachyon에서만 가린다(12-04, 되돌리기가 있다).
// 반복 일정(같은 이름 · 같은 반복 묶음이 둘 이상, 서버 worker/lib/series.js)을 지우면 '이 일정만 · 이 일정부터 · 모두'를 묻는다(12-04 사람: "전체/일부").
// 다만 구글 캘린더를 연결했으면(12_gcal.js, api.js gcalOn) 구글 일정은 직접 넣은 것처럼 여기서 고치고 지운다 — 구글에도 간다(창에 그렇게 알린다).
// 캘린더에서 온 할 일(eTL 과제)은 이름·마감을 바꿀 수 없다(서버도 막는다). 여기서 바꿀 수 있는 것: 걸리는 시간·'수업·자료 뒤'.
// 지우기는 한 번 더 눌러야 지운다. 리마인드(11-16)는 일정·할 일 모두 — 캘린더에서 온 것도 사본 없이 켠다(서버 7_items.js remind).
import { useEffect, useRef, useState } from 'react';
import { FEED_NAME, eventSeries, fromFeed, gcalKnown } from '../api.js';
import { isAllDay } from '../layout.js';
import { WEEKDAYS, addDays, dateInput, dayStartKst, endOrHour, hhmm, isDateOnly, isoFromInputs, kst, popupTime, repeatEnd, timeInput } from '../time.js';
const addDaysIso = (date, n) => dateInput(addDays(dayStartKst(date), n)); // 'YYYY-MM-DD' + n일
import EventForm, { eventToForm, formToEvent } from './EventForm.jsx';
import RemindRow from './RemindRow.jsx';
import RouteInfo, { PlaceMap } from './RouteInfo.jsx';
import Sheet from './Sheet.jsx';

// 체크 줄(중요 · 수업·자료 뒤). 누를 곳 높이 44px(알림 줄과 같게)
const CHECK_ROW = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 };
const CHECK_BOX = { width: 20, height: 20, margin: 0, accentColor: 'var(--accent)' };

function ImportantToggle({ value, onChange }) {
  return (
    <label className="field" style={CHECK_ROW}>
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked ? 1 : 0)} style={CHECK_BOX} />
      <span>중요한 일정으로 표시</span>
    </label>
  );
}

// 저장 · 지우기 실행. busy = 'save' | 'delete'(그동안 단추 글이 '저장하는 중…' · '지우는 중…'), 안 되면 error
function useRun() {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  async function run(kind, job) {
    setBusy(kind);
    setError(null);
    try {
      await job();
    } catch (err) {
      // 끊김 · 503(한도 · 붐빔) · 4xx는 그 안내 글, 나머지 5xx · 코드 오류는 무엇이 안 됐는지를 말한다(Dashboard why와 같게)
      const text = `${kind === 'delete' ? '삭제하지' : '저장하지'} 못했어요. 잠시 후 다시 시도해 주세요`;
      setError(err?.offline || err?.status === 503 || err?.status < 500 ? err.message : text);
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, setError, run };
}

// 처음 누르면 '한 번 더 누르면 지워요'(confirm)로 바뀌고, 두 번째에 지운다. once = 지운 뒤 [되돌리기]가 있는 것(직접 넣은 것)은 한 번에(11-21)
// series = 반복 묶음 크기를 묻는 함수(일정만, 창을 열 때 미리 묻는다). 둘 이상이면 누를 때 범위를 고르게 한다 — 고르는 것이 확인이라 두 번 누르지 않는다.
// onDelete(scope): 'one' · 'after' · 'all'
function DeleteButton({ busy, onDelete, once = false, confirm = '한 번 더 누르면 삭제해요', series }) {
  const [sure, setSure] = useState(once);
  const [choose, setChoose] = useState(null);
  const asked = useRef(null);
  useEffect(() => {
    if (series) asked.current = series().catch(() => null); // 못 물으면 지금처럼 이 일정만
  }, []);
  async function press() {
    const s = await asked.current;
    if (s?.count > 1) return setChoose(s);
    if (sure) onDelete('one');
    else setSure(true);
  }
  if (choose)
    return (
      <div className="scope-choice" role="group" aria-label="반복 일정 삭제">
        <p className="hint">반복 일정이에요. 어디까지 삭제할까요?</p>
        <button type="button" className="btn-text danger" disabled={!!busy} onClick={() => onDelete('one')}>
          이 일정만
        </button>
        {choose.after > 1 && choose.after < choose.count && (
          <button type="button" className="btn-text danger num" disabled={!!busy} onClick={() => onDelete('after')}>
            이 일정부터 · {choose.after}개
          </button>
        )}
        <button type="button" className="btn-text danger num" disabled={!!busy} onClick={() => onDelete('all')}>
          모두 · {choose.count}개
        </button>
        <button type="button" className="btn-text quiet" disabled={!!busy} onClick={() => setChoose(null)}>
          {busy === 'delete' ? '삭제하는 중' : '취소'}
        </button>
      </div>
    );
  return (
    <button type="button" className="btn-text danger" disabled={!!busy} onClick={press}>
      {busy === 'delete' ? '삭제하는 중' : sure && !once ? confirm : '삭제'}
    </button>
  );
}
// 일정 지우기 단추: 직접 넣은 것 · 가리기만 하는 것(캘린더에서 온 것)은 되돌리기가 있어 한 번에. 구글은 연동 상태를 알기 전엔 숨긴다(지우면 구글에서도 지워지는지 몰라서)
function EventDeleteButton({ event, busy, run, onDelete, confirm }) {
  if (!onDelete || !event.id || (event.source === 'google' && !gcalKnown())) return null;
  const once = (event.source === 'memo' && !event.edited) || fromFeed(event);
  return <DeleteButton busy={busy} once={once} confirm={confirm} series={() => eventSeries(event.id)} onDelete={(scope) => run('delete', () => onDelete(scope))} />;
}

// leg·campus·events: 수업 사이 동선(campus.js dayLegs), 캠퍼스 표, 그 주 일정(하루 동선 지도). 없으면 장소 '지도' 단추만
export function EventEditSheet({ event, leg, campus, events, onSave, onDelete, onClose }) {
  const feed = fromFeed(event);
  const linked = event.source === 'google' && !feed; // 구글 캘린더를 연결했으면 여기서 고치고 지운 것이 구글에도 간다
  const [form, setForm] = useState(() => eventToForm(event));
  // 캘린더에서 온 일정은 칸을 실제로 바꿨을 때만 이름·시간·장소를 보낸다('중요'만 누르면 사본을 만들지 않게)
  const dirty = JSON.stringify(form) !== JSON.stringify(eventToForm(event));
  const [important, setImportant] = useState(event.important ? 1 : 0);
  const [remind, setRemind] = useState(event.remind ?? null);
  const { busy, error, run } = useRun();
  const ready = form.title.trim() && form.date;

  const [weekly, setWeekly] = useState(false); // 새 일정만: 학기 끝까지 매주(11-28 달력 비교 11)
  const until = form.date ? repeatEnd(form.date) : null;
  const save = () => !busy && ready && run('save', () => onSave(feed && !dirty ? { important, remind } : { ...formToEvent(form), important, remind, ...(weekly && !event.id ? { repeat: true } : {}) }));

  return (
    <Sheet title={event.id ? '일정 고치기' : '일정 넣기'} onClose={onClose} onEnter={save} front>{/* id 없음 = 달력 빈 칸에서 새로(11-14) */}
      <EventForm form={form} onChange={setForm} idPrefix="edit-event" autoFocus={!event.id} />
      {feed && (event.source !== 'google' || gcalKnown()) && (/* 구글 연동 상태를 아직 모르면 안내를 빼고 지우기만 숨긴다 */
        <p className="hint">
          {FEED_NAME[event.source]}에서 온 일정이에요. 여기서 고치거나 삭제하면 Tachyon에서만 바뀌고, {FEED_NAME[event.source]}에는 그대로 남아요.
          {/* 11-28 달력 비교 12: 주소로 붙인 구글은 고친 것이 구글에 안 간다 — 가게 하는 길을 같이 */}
          {event.source === 'google' && ' 구글 계정을 연결하면(☰ 메뉴 → 연결 → 구글 캘린더) 여기서 고치고 지운 것이 구글에도 가요.'}
        </p>
      )}
      {linked && <p className="hint">구글 캘린더에서 온 일정이에요. 여기서 고치거나 삭제하면 구글 캘린더에서도 바뀌어요.</p>}
      {!!event.edited && <p className="hint">캘린더에서 온 일정을 여기서 고친 거예요. 삭제하면 원래 일정이 다시 보여요.</p>}
      {event.id && <RouteInfo event={event} leg={leg} campus={campus} events={events} placeShown />}
      {event.id && <ImportantToggle value={important} onChange={setImportant} />}
      {!event.id && (
        <label className="field" style={CHECK_ROW}>
          <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} style={CHECK_BOX} />
          <span>
            매주 반복
            {/* 학기 마지막 주면 한 번만 들어간다는 것을 미리 말한다(11-29 점검: 켜도 한 번만 넣고 아무 말이 없었다) */}
            {weekly && until && (until < addDaysIso(form.date, 7) ? <small className="check-sub"> · 이번 주가 학기 마지막 주라 한 번만 들어가요</small> : <small className="check-sub num"> · {Number(until.slice(5, 7))}월 {Number(until.slice(8))}일까지 같은 요일 · 시각으로</small>)}
          </span>
        </label>
      )}
      <RemindRow value={remind} onChange={setRemind} allDay={!form.start} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!ready && (event.id || form.title.trim()) && <p className="hint">{form.title.trim() ? '시작 날짜를 골라 주세요' : '이름을 적어 주세요'}</p>}{/* 새 일정은 처음부터 꾸짖지 않는다 — 저장 단추가 꺼져 있다 */}
      <div className="sheet-actions">
        <EventDeleteButton event={event} busy={busy} run={run} onDelete={onDelete} confirm={linked ? '한 번 더 누르면 구글 캘린더에서도 삭제해요' : undefined} />
        <button type="button" className="btn" disabled={!!busy || !ready} onClick={save}>
          {busy === 'save' ? '저장하는 중' : '저장'}
        </button>
      </div>
    </Sheet>
  );
}

// 일정을 누르면 먼저 보는 창: 언제 · 어디 · 어디서 왔나 · 동선. '고치기'를 누르면 고치는 창으로(11-13 사람 "달력에서 일정을 클릭하면 정보가 나오도록")
// 온 곳: 메모로 넣은 것 · 달력 빈 칸에서 넣은 것은 모두 source memo라 '직접 넣음'(캘린더 일정을 고친 사본은 edited로 따로)
const SOURCE_NAME = { ...FEED_NAME, timetable: '시간표', notice: 'eTL 공지', kakao: '카톡', memo: '직접 넣음' };
// 언제: '11월 22일 (일) 15:00 ~ 17:00'. 끝이 다른 날이면 끝 날짜도(밤을 넘기는 일정 · 여러 날 일정), 0시에 끝나면 그 전날까지
const dayText = (d) => {
  const p = kst(d);
  return `${p.m}월 ${p.d}일 (${WEEKDAYS[p.wd]})`;
};
function whenText(event) {
  const end = endOrHour(event.start, event.end);
  const last = Math.max(Date.parse(end) - 1, Date.parse(event.start));
  const oneDay = dateInput(last) === dateInput(event.start);
  if (isAllDay(event)) return `${dayText(event.start)}${oneDay ? '' : ` ~ ${dayText(last)}`} · 하루 종일`;
  return oneDay ? popupTime(event.start, event.end) : `${dayText(event.start)} ${hhmm(event.start)} ~ ${dayText(end)} ${hhmm(end)}`;
}
// 정보 창에서도 바로 지운다(11-28 재확인: 내 일정 하나 지우는 데 세 번 눌렀다). 12-04부터 캘린더에서 온 일정 · 반복 일정도(EventDeleteButton)
export function EventInfoSheet({ event, leg, campus, events, onEdit, onDelete, onClose }) {
  const when = whenText(event);
  const { busy, error, run } = useRun();
  return (
    <Sheet title="일정 정보" onClose={onClose} front>
      <p className="info-title">{event.title}</p>
      <dl className="info-list">
        <dt>언제</dt>
        <dd className="num">{when}</dd>
        <dt>어디</dt>
        <dd>
          {event.place || '장소 없음'} <PlaceMap event={event} campus={campus} />
        </dd>
        <dt>온 곳</dt>
        <dd>
          {event.edited ? '캘린더 일정(여기서 고침)' : SOURCE_NAME[event.source] ?? '직접 넣음'}
          {event.important ? ' · 중요' : ''}
        </dd>
      </dl>
      <RouteInfo event={event} leg={leg} campus={campus} events={events} placeShown />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="sheet-actions">
        <EventDeleteButton event={event} busy={busy} run={run} onDelete={onDelete} />
        <button type="button" className="btn" data-autofocus onClick={onEdit}>
          고치기
        </button>
      </div>
    </Sheet>
  );
}

export function TaskEditSheet({ task, onSave, onDelete, onClose }) {
  const locked = fromFeed(task);
  const [title, setTitle] = useState(task.title);
  // 처음 마감 칸 값. 날짜만 마감('2026-11-30')은 그날 23:59로 보인다(timeInput으로 읽으면 9:00이 된다)
  const first = { date: task.due ? dateInput(task.due) : '', time: task.due && !isDateOnly(task.due) ? timeInput(task.due) : '23:59' };
  const [date, setDate] = useState(first.date);
  const [time, setTime] = useState(first.time);
  const [minutes, setMinutes] = useState(task.minutes ?? '');
  const [ready, setReady] = useState(task.ready === 0 ? 0 : 1); // 0 = 수업·자료 뒤에 할 수 있음
  const [remind, setRemind] = useState(task.remind ?? null);
  const { busy, error, setError, run } = useRun();
  const mins = minutes === '' ? null : Number(minutes);

  function fields() {
    const out = { minutes: mins, ready, remind: date ? remind : null };
    // 마감 칸을 그대로 두면 처음 마감 그대로, 시각만 비우면 그날 23:59(시각이 비어 마감이 지워지지 않게).
    // 날짜만 마감은 시각 칸을 안 건드렸으면 날짜만 바꾼다(23:59 시각 마감이 되지 않게 — Dashboard laterTask와 같게)
    const sameTime = time === first.time;
    const due = date === first.date && sameTime ? task.due ?? null : sameTime && isDateOnly(task.due) ? date || null : isoFromInputs(date, time || '23:59');
    if (!locked) Object.assign(out, { title: title.trim(), due });
    return out;
  }

  const save = () => {
    if (busy || !(locked || title.trim())) return;
    // 걸리는 시간은 서버처럼 1~1440 정수만(칸의 min · max는 폼 제출이 아니라 막지 않고, 서버 글에는 영어 칸 이름이 섞인다)
    if (mins !== null && !(Number.isInteger(mins) && mins >= 1 && mins <= 1440)) return setError('걸리는 시간은 1분에서 24시간(1440분) 사이로 적어 주세요');
    run('save', () => onSave(fields()));
  };

  return (
    // id가 없으면 새 할 일 넣기(11-28 달력 비교 10: [+ 할 일]이 메모 칸에 커서만 줘 아무 일도 안 일어난 것 같았다 — [+ 일정]과 같게 창으로)
    <Sheet title={task.id == null ? '할 일 넣기' : '할 일 고치기'} onClose={onClose} onEnter={save} front>
      <div className="form-grid">
        <label className="field">
          <span>이름</span>
          <input className="input" value={title} disabled={locked} onChange={(e) => setTitle(e.target.value)} autoComplete="off" data-autofocus={task.id == null || undefined} placeholder={task.id == null ? '예: 확률론 과제 3장' : undefined} />
        </label>
        <div className="form-row two">
          <label className="field">
            <span>마감 날짜</span>
            <input type="date" className="input" value={date} disabled={locked} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>마감 시각</span>
            <input type="time" className="input" value={time} disabled={locked} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        {locked && <p className="hint">{FEED_NAME[task.source]}에서 온 할 일이라 이름과 마감은 바꿀 수 없어요. 끝냈으면 할 일 목록에서 체크해 주세요.</p>}
        <label className="field">
          <span>걸리는 시간(분)</span>
          <input type="number" inputMode="numeric" min="1" max="1440" className="input" value={minutes} placeholder="예: 90" onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label className="field" style={CHECK_ROW}>
          <input type="checkbox" checked={ready === 0} onChange={(e) => setReady(e.target.checked ? 0 : 1)} style={CHECK_BOX} />
          <span>수업을 듣거나 자료가 나와야 시작할 수 있어요</span>
        </label>
        <RemindRow value={remind} onChange={setRemind} task noDue={!date} allDay={isDateOnly(task.due) && time === first.time} />{/* 날짜만 마감은 서버가 그날 9시 기준으로 울린다(7_items.js reminderOf) */}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!locked && !title.trim() && task.id != null && <p className="hint">이름을 적어 주세요</p>}{/* 새로 넣을 때는 처음부터 꾸짖지 않는다 — 넣기 단추가 꺼져 있다 */}
      <div className="sheet-actions">
        {!locked && onDelete && <DeleteButton busy={busy} once={task.source === 'memo'} onDelete={() => run('delete', onDelete)} />}
        <button type="button" className="btn" disabled={!!busy || (!locked && !title.trim())} onClick={save}>
          {busy === 'save' ? '저장하는 중' : task.id == null ? '넣기' : '저장'}
        </button>
      </div>
    </Sheet>
  );
}
