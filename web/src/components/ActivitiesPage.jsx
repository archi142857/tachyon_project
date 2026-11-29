// '활동' 쪽(11-19 사람 "서울대 비교과나 … 활동 / 행사 안내들을 내가 신청할 수 있거나 관심사에 맞춰서 모아볼 수 있는 섹션", 메일은 보류).
// 서버(worker/15_activities.js)가 SNU 캘린더 · 일반공지(공개 페이지)에서 모은 카드를 보여 주고, 이 기기에서 거른다(activities.js):
// 탭 전체 · 신청 가능 · 관심사 · 별표, 종류 칩, '시간 되는 것만'(행사 시각이 내 일정과 안 겹침).
// 카드: 종류 · 마감 · 이름(원문 링크) · 한 줄 · 행사 때 · 대상(+ 안 맞으면 까닭) · 단추(별표 · 신청 마감 할 일로 · 일정에 넣기 · 숨기기).
// 서버가 새 글을 읽는 중이면(refreshing) 10초 뒤 다시 받는다(최대 12번 — 그래도 읽는 중이면 '다시 시도').
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../api.js';
import { applyEnd, collegeOf, deadlineText, eventFor, fitFor, freeAt, loadPrefs, matchesInterest, parseWords, periodText, savePrefs, taskFor, toggle, view, whenText } from '../activities.js';
import { PLAN_DAYS } from '../density.js';
import { addDays, dayStart, dayStartKst, daysUntil, dueAt, hhmm, isDateOnly, kst, shortDate } from '../time.js';

const TABS = [
  ['all', '전체'],
  ['can', '신청 가능'],
  ['mine', '관심사'],
  ['star', '별표'],
];

const updatedText = (iso) => {
  if (!iso) return null;
  const p = kst(iso);
  return `${p.m}/${p.d} ${hhmm(iso)} 기준`;
};

// 누른 단추의 줄(카드 · 숨긴 것 한 줄)이 목록에서 빠질 때 초점이 쪽 처음으로 가지 않게 다음(없으면 앞) 줄의 같은 자리로
function focusNear(button, row, target) {
  const el = button.closest(row);
  (el?.nextElementSibling || el?.previousElementSibling)?.querySelector(target)?.focus();
}

function InterestEditor({ kinds, prefs, onSave, onClose }) {
  const [chosen, setChosen] = useState(() => new Set(prefs.kinds));
  const [words, setWords] = useState(prefs.words.join(', '));
  const done = () => onSave({ kinds: [...chosen], words: parseWords(words) });
  return (
    <section className="card act-interest" aria-label="관심사 고르기">
      <p className="act-interest-title">관심 있는 종류</p>
      <div className="act-chips" role="group" aria-label="관심 종류">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            className="act-chip"
            aria-pressed={chosen.has(k)}
            onClick={() =>
              setChosen((s) => {
                const next = new Set(s);
                if (next.has(k)) next.delete(k);
                else next.add(k);
                return next;
              })
            }
          >
            {k}
          </button>
        ))}
      </div>
      <label className="act-interest-title" htmlFor="act-words">
        관심 키워드 <small>쉼표나 빈칸으로 나눠요. 제목, 태그, 요약에서 찾아요</small>
      </label>
      {/* Enter = 저장(한글을 조합하는 중의 Enter는 뺀다 — Sheet.jsx와 같게) */}
      <input id="act-words" className="input" value={words} maxLength={200} placeholder="예: 바이오, AI, 글쓰기, 해외" onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), done())} />
      <div className="act-interest-actions">
        <button type="button" className="btn" onClick={done}>
          저장
        </button>
        <button type="button" className="btn-text" onClick={onClose}>
          닫기
        </button>
      </div>
    </section>
  );
}

function ActivityCard({ item, me, events, tasks, until, now, starred, onStar, onHide, onTask, onEvent, added }) {
  const fit = fitFor(item, me, now);
  const due = deadlineText(item, now);
  const end = applyEnd(item);
  const passed = !!end && new Date(end) < new Date(now); // 신청 마감 지남 — 위 act-due에 '마감 지남'으로 이미 보인다
  const soon = !!end && !passed && daysUntil(end, now) <= 3;
  const whyWho = fit.ok || passed ? null : fit.why; // 대상 줄에는 대상 까닭만
  const when = whenText(item);
  const { free, clash } = freeAt(item, events, until);
  // 지난 신청 마감 · 이미 끝난 행사는 할 일 · 일정으로 넣지 않는다(종일 일정의 끝은 다음 날 날짜만 — 그날 0시)
  const task = passed ? null : taskFor(item);
  const ev = eventFor(item);
  const evEnd = ev && (isDateOnly(ev.end) ? dayStartKst(ev.end) : new Date(ev.end));
  const event = ev && evEnd > new Date(now) ? ev : null;
  // 넣었는지: 이번에 넣은 것(added) + 이 쪽을 다시 열었을 때 이미 있는 같은 제목의 할 일 · 같은 제목 · 시작의 일정(둘 생기지 않게)
  const taskIn = added.task || (!!task && tasks.some((t) => t.title === task.title));
  const eventIn = added.event || (!!event && events.some((e) => e.title === event.title && e.start === event.start));
  return (
    <article className={`card act-card${fit.ok ? '' : ' act-off'}`}>
      <div className="act-top">
        <span className="tag">{item.kind || item.src}</span>
        {due && <span className={`act-due${soon ? ' soon' : ''}`}>{due}</span>}
        <span className="grow" />
        <button type="button" className="act-star" aria-pressed={starred} aria-label={`별표: ${item.title}`} title={starred ? '별표 빼기' : '별표'} onClick={onStar}>
          {starred ? '★' : '☆'}
        </button>
      </div>
      <h3 className="act-title" id={`act-${item.id}`}>{/* 단추들이 어느 활동 것인지 화면 읽기에 같이 읽힌다(11-29 T45) */}
        <a href={item.url} target="_blank" rel="noopener noreferrer">
          {item.title}
        </a>
      </h3>
      {item.summary && item.summary !== item.title && <p className="act-summary">{item.summary}</p>}
      <dl className="act-rows">
        {when ? (
          <>
            <dt>행사</dt>
            <dd>
              {when}
              {item.place ? ` · ${item.place}` : ''}
              {free === true && <span className="act-free"> · 시간 돼요</span>}
              {free === false && <span className="act-clash"> · ‘{clash}’ 일정과 겹쳐요</span>}
            </dd>
          </>
        ) : (
          periodText(item) && (
            <>
              <dt>기간</dt>
              <dd>
                {periodText(item)}
                {item.place ? ` · ${item.place}` : ''}
              </dd>
            </>
          )
        )}
        {(item.who || whyWho) && (
          <>
            <dt>대상</dt>
            <dd>
              {item.who || '원문 확인'}
              {whyWho && <span className="act-why"> · {whyWho}</span>}
            </dd>
          </>
        )}
      </dl>
      <div className="act-actions">
        {task && (
          <button type="button" className="btn-text" disabled={!!taskIn} onClick={onTask} aria-describedby={`act-${item.id}`}>
            {added.task === 'busy' ? '넣는 중' : taskIn ? '할 일에 넣음' : '마감을 할 일에 넣기'}
          </button>
        )}
        {event && (
          <button type="button" className="btn-text" disabled={!!eventIn} onClick={onEvent} aria-describedby={`act-${item.id}`}>
            {added.event === 'busy' ? '넣는 중' : eventIn ? '일정에 넣음' : '일정에 넣기'}
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn-text quiet" aria-describedby={`act-${item.id}`} onClick={(e) => (focusNear(e.currentTarget, 'article', 'h3 a'), onHide())}>
          숨기기
        </button>
      </div>
      <p className="act-src">
        {item.src} · <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`${item.title} 원문 보기`}>원문 보기</a>
      </p>
    </article>
  );
}

// eventsReady = 내 일정(Dashboard planEvents)을 받았나 — 못 받았으면 '시간 돼요 · 겹쳐요'를 셈하지 않는다. tasks = 내 할 일(이미 넣은 마감을 알아보려고)
export default function ActivitiesPage({ events = [], tasks = [], eventsReady = true, now = new Date(), onSnack, onChanged }) {
  const [data, setData] = useState(null); // { items, kinds, updated_at, refreshing, waiting }
  const [error, setError] = useState(null);
  const [me, setMe] = useState({});
  const [prefs, setPrefs] = useState(loadPrefs);
  const [tab, setTab] = useState('all');
  const [kind, setKind] = useState(null);
  const [free, setFree] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [added, setAdded] = useState({}); // id → { task, event } — 이번에 넣은 것(true = 넣음 · 'busy' = 넣는 중, 둘 다 단추를 막는다)
  const markAdded = (id, what, v) => setAdded((a) => ({ ...a, [id]: { ...a[id], [what]: v } }));
  const interestBtn = useRef(null); // 관심사 칸을 닫으면 초점을 이 단추로

  const load = useCallback(() => api.getActivities().then((d) => (setData(d), setError(null)), (err) => setError(err.message || '활동을 불러오지 못했어요. 잠시 후 다시 시도해 주세요')), []);
  useEffect(() => {
    load();
    // 단과대는 여기서 한 번만 찾는다(fitFor가 활동마다 · 1분마다 학과 목록을 훑지 않게)
    api.getMe().then((u) => setMe({ dept: u?.dept || null, year: Number.isInteger(u?.year) ? u.year : null, college: collegeOf(u?.dept) }), () => {});
  }, [load]);
  // 서버가 새 글을 읽는 중이면 10초 뒤 다시(최대 12번 — 처음 모을 때 2분쯤)
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!data?.refreshing || polls >= 12) return undefined;
    const t = setTimeout(() => {
      setPolls((n) => n + 1);
      load();
    }, 10000);
    return () => clearTimeout(t);
  }, [data, polls, load]);
  const stalled = !!data?.refreshing && polls >= 12; // 2분을 받아도 아직 읽는 중 — 더는 저절로 받지 않으니 '다시 시도'를 보인다
  const reload = () => (setError(null), setPolls(0), load());

  const save = (next) => {
    setPrefs(next);
    savePrefs(next);
  };
  // 스낵바 [되돌리기]는 몇 초 뒤에 눌린다 — 그때의 prefs에서 빼야 그 사이 바꾼 별표 · 숨기기가 남는다
  const unhide = (id) =>
    setPrefs((p) => {
      if (!p.hide.includes(id)) return p; // 그 사이 '숨긴 것'에서 이미 되돌림
      const next = toggle(p, 'hide', id);
      savePrefs(next);
      return next;
    });
  const items = data?.items || [];
  // 내 일정은 오늘부터 PLAN_DAYS일만 받아 둔다(Dashboard planEvents) — 그 뒤 행사 · 아직 못 받았을 때는 셈하지 않는다(1 = 다 모름)
  const until = eventsReady ? addDays(dayStart(now), PLAN_DAYS).getTime() : 1;
  const shown = useMemo(() => view(items, { tab, kind, free }, { prefs, me, events, now, until }), [items, tab, kind, free, prefs, me, events, now, until]);
  const hidden = items.filter((i) => prefs.hide.includes(i.id));
  const counts = useMemo(
    () => ({ can: items.filter((i) => !prefs.hide.includes(i.id) && fitFor(i, me, now).ok).length, mine: items.filter((i) => !prefs.hide.includes(i.id) && matchesInterest(i, prefs)).length, star: items.filter((i) => !prefs.hide.includes(i.id) && prefs.star.includes(i.id)).length }),
    [items, prefs, me, now],
  );

  // 스낵바 [되돌리기](onSnack 둘째): 방금 넣은 것을 지우고 단추를 다시 살린다
  const undoAdd = (id, what, remove) => () =>
    remove().then(
      () => (markAdded(id, what, false), onChanged?.(what === 'task' ? 'tasks' : 'events')),
      (err) => onSnack?.(err.message || '되돌리지 못했어요. 잠시 후 다시 시도해 주세요'),
    );
  // 알림 한 줄에 다 보이게 긴 공고 제목은 줄인다(11-28 친절 점검 16)
  const cut = (t) => (t.length > 20 ? `${t.slice(0, 19)}…` : t);
  // 응답 전에 먼저 막는다(두 번 눌러 할 일 · 일정이 둘 생기지 않게). 못 넣으면 다시 누를 수 있게
  async function addTask(item) {
    markAdded(item.id, 'task', 'busy');
    try {
      const body = taskFor(item);
      const { task } = await api.createTask(body);
      markAdded(item.id, 'task', true);
      onSnack?.(`‘${cut(item.title)}’ 신청을 할 일에 넣었어요 · ${shortDate(dueAt(body.due))} 마감`, undoAdd(item.id, 'task', () => api.deleteTask(task.id)));
      onChanged?.('tasks');
    } catch (err) {
      markAdded(item.id, 'task', false);
      onSnack?.(err.message || '할 일에 넣지 못했어요. 잠시 후 다시 시도해 주세요');
    }
  }
  async function addEvent(item) {
    markAdded(item.id, 'event', 'busy');
    try {
      const { event } = await api.createEvent(eventFor(item));
      markAdded(item.id, 'event', true);
      onSnack?.(`‘${cut(item.title)}’ 행사를 일정에 넣었어요`, undoAdd(item.id, 'event', () => api.deleteEvent(event.id)));
      onChanged?.('events');
    } catch (err) {
      markAdded(item.id, 'event', false);
      onSnack?.(err.message || '일정에 넣지 못했어요. 잠시 후 다시 시도해 주세요');
    }
  }

  // 받아 둔 목록이 있으면 다시 받기가 실패해도 목록은 두고 머리 아래 한 줄로 알린다
  if (error && !data) {
    return (
      <div className="activities">
        <section className="card act-empty">
          <h2 className="card-title">활동</h2>
          <p>{error}</p>
          <button type="button" className="btn-text" onClick={reload}>
            다시 시도
          </button>
        </section>
      </div>
    );
  }

  const kinds = data?.kinds || [];
  return (
    <div className="activities" aria-busy={!data}>
      <header className="act-head">
        <div>
          <h2 className="card-title">활동</h2>
          <p className="act-note">
            SNU 캘린더와 일반공지에서 모아요{data?.updated_at ? ` · ${updatedText(data.updated_at)}` : ''}
            {data?.refreshing && !stalled ? ` · 새 글 읽는 중${data.waiting ? `(${data.waiting}개 남음)` : ''}` : ''}
          </p>
        </div>
        <button ref={interestBtn} type="button" className="btn-text" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          관심사 고르기{prefs.kinds.length + prefs.words.length ? ` ${prefs.kinds.length + prefs.words.length}` : ''}
        </button>
      </header>

      {(error || stalled) && (
        <section className="card act-empty">
          <p role="alert">{error || '새 글을 아직 읽는 중이에요. 잠시 후 다시 시도해 주세요'}</p>
          <button type="button" className="btn-text" onClick={reload}>
            다시 시도
          </button>
        </section>
      )}

      {editing && (
        <InterestEditor
          kinds={kinds}
          prefs={prefs}
          onClose={() => (setEditing(false), interestBtn.current?.focus())}
          onSave={(p) => {
            save({ ...prefs, ...p });
            setEditing(false);
            setTab('mine');
            interestBtn.current?.focus();
          }}
        />
      )}

      <nav className="act-tabs" aria-label="활동 필터">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
            {key !== 'all' && counts[key] > 0 && <span className="count num">{counts[key]}</span>}
          </button>
        ))}
        {/* 기본 체크 상자(13 px)가 손가락보다 작았다(3차 점검 T12) → 같은 줄 알약과 같은 모양의 켜고 끄는 단추 */}
        <button type="button" className="act-chip act-free-toggle" aria-pressed={free} onClick={() => setFree(!free)}>
          시간 되는 것만
        </button>
      </nav>
      <div className="act-chips act-kinds" role="group" aria-label="종류">
        <button type="button" className="act-chip" aria-pressed={!kind} onClick={() => setKind(null)}>
          모든 종류
        </button>
        {kinds.map((k) => (
          <button key={k} type="button" className="act-chip" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>
            {k}
          </button>
        ))}
      </div>

      {!data ? (
        <p className="act-note">불러오는 중</p>
      ) : tab === 'mine' && !prefs.kinds.length && !prefs.words.length ? (
        <section className="card act-empty">
          <p>관심사를 고르면 맞는 활동만 보여요</p>
          <button type="button" className="btn-text" onClick={() => setEditing(true)}>
            관심사 고르기
          </button>
        </section>
      ) : shown.length === 0 ? (
        <section className="card act-empty">
          <p>{items.length ? (tab === 'star' && !counts.star ? '별표한 활동이 없어요. 카드의 ☆을 누르면 여기 모여요.' : `여기에 맞는 활동이 없어요. 켠 필터: ${[TABS.find(([k]) => k === tab)?.[1], kind, free && '시간 되는 것만'].filter(Boolean).join(' · ')}`) : data.refreshing && !stalled ? '서울대 게시판에서 활동을 모으는 중이에요. 잠시 뒤 채워져요.' : '아직 모은 활동이 없어요'}</p>
          {/* 켠 필터를 한 번에 풀기(11-29 50명 점검: 무엇을 켰는지 안 보이고 하나씩 찾아 눌러야 했다) */}
          {items.length > 0 && !(tab === 'star' && !counts.star) && (tab !== 'all' || kind || free) && (
            <button type="button" className="btn-line" onClick={() => (setTab('all'), setKind(null), setFree(false))}>
              필터 모두 풀기
            </button>
          )}
        </section>
      ) : (
        <div className="act-list">
          {shown.map((item) => (
            <ActivityCard
              key={item.id}
              item={item}
              me={me}
              events={events}
              tasks={tasks}
              until={until}
              now={now}
              starred={prefs.star.includes(item.id)}
              added={added[item.id] || {}}
              onStar={() => save(toggle(prefs, 'star', item.id))}
              onHide={() => {
                save(toggle(prefs, 'hide', item.id));
                onSnack?.('숨겼어요. 목록 맨 아래 ‘숨긴 것’에 있어요', () => unhide(item.id)); // 둘째 = [되돌리기]
              }}
              onTask={() => addTask(item)}
              onEvent={() => addEvent(item)}
            />
          ))}
        </div>
      )}

      {hidden.length > 0 && (
        <section className="act-hidden">
          <button type="button" className="btn-text quiet" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
            숨긴 것 {hidden.length}
          </button>
          {showHidden && (
            <ul>
              {hidden.map((i) => (
                <li key={i.id}>
                  <span>{i.title}</span>
                  <button type="button" className="btn-text" onClick={(e) => (focusNear(e.currentTarget, 'li', 'button'), save(toggle(prefs, 'hide', i.id)))}>
                    되돌리기
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="act-foot">
        대상과 마감은 AI가 본문에서 읽은 것이라 틀릴 수 있어요. 신청 전에 원문을 확인해 주세요. SNU비교과(extra.snu.ac.kr) 프로그램은 로그인이 필요해서 여기에 모으지 않아요.
      </p>
    </div>
  );
}
