// '같이' 쪽(11-11 사람 "친구 추가·그룹 만들기·그룹별 when2meet", 서버 10_together.js).
// 넓은 화면 = 왼쪽 친구·그룹, 오른쪽 고른 그룹이나 모임 시간표. 폰 = 목록 → 그룹 → 모임 차례로(뒤로).
// 친구·그룹은 초대 링크로만 맺는다. 남에게는 빈/바쁨만 보인다. 표가 없으면(503) 서버 문장만 보인다.
import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../api.js';
import { BACK } from '../native.js';
import { addDays, dateInput, dayStart, dayStartKst, hhmm, shortDate } from '../time.js';
import { bestTimes } from '../meet.js';
import MeetGrid from './MeetGrid.jsx';
import { TwoStep } from './TwoStep.jsx';

// 누른 단추가 숨거나 사라져 초점이 빠졌는지(폰 너비에서 목록이 숨을 때 · 패널이 바뀔 때) — 그때만 새 화면으로 초점을 옮긴다
const focusLost = () => {
  const el = document.activeElement;
  return !el || el === document.body || !el.isConnected || el.getClientRects().length === 0;
};

// 모임 시간표 폼의 시각 'HH:MM' ↔ 하루 안 분('09:30' ↔ 570). 빈칸이면 NaN
const minutesOf = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
const timeOf = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// 초대 링크 한 칸: 복사·보내기(폰은 공유 창). 예시 링크는 받을 수 없어 보내지 않는다
function InviteLink({ link, what }) {
  const [note, setNote] = useState(null);
  const phone = window.matchMedia?.('(pointer: coarse)').matches; // PC 공유 창에는 카톡·문자가 없다 · 길게 누르기는 폰만 된다
  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setNote('링크를 복사했어요. 카톡이나 문자에 붙여 넣어 보내 주세요');
    } catch {
      setNote(phone ? '주소를 길게 눌러 복사해 주세요' : '위 주소 칸을 누르고 Ctrl+C(맥은 ⌘+C)로 복사해 주세요');
    }
  }
  async function share() {
    try {
      await navigator.share({ title: 'Tachyon', text: what, url: link.url });
    } catch (err) {
      if (err?.name !== 'AbortError') copy(); // 닫은 것이 아니라 공유 창이 안 열렸으면 복사로
    }
  }
  return (
    <div className="invite">
      <input className="input" readOnly value={link.url} aria-label="초대 링크" onFocus={(e) => e.target.select()} />
      {/* 초대 쉽게(사람 피드백 6): 친구 코드가 오기 전엔 보내기를 크게 — 폰은 공유 창(카톡·문자), 공유 창이 없으면 복사 */}
      <div className="invite-actions">
        {typeof navigator.share === 'function' ? (
          <>
            <button type="button" className="btn invite-main" disabled={link.example} onClick={share}>
              {phone ? '카톡이나 문자로 보내기' : '링크 보내기'}
            </button>
            <button type="button" className="btn-text" disabled={link.example} onClick={copy}>
              복사
            </button>
          </>
        ) : (
          <button type="button" className="btn invite-main" disabled={link.example} onClick={copy}>
            링크 복사
          </button>
        )}
      </div>
      <span className="hint num">
        {link.example ? '예시 링크라 보낼 수 없어요' : `${shortDate(link.expiresAt)}까지 · 여러 사람이 써도 돼요`}
        <span role="status">{note && ` · ${note}`}</span>
      </span>
    </div>
  );
}

// startCreate: 달력의 '같이 보기'로 들어오면 true — 그룹이 없으면 만들기 칸을 바로 연다(한 번 쓰면 onStartUsed)
// openGroup: 초대로 막 든 그룹 id — 그 그룹을 바로 연다(한 번 쓰면 onOpenUsed)
// overlay = 주 달력에 겹쳐 보는 그룹 id(꺼졌으면 null), onOverlay(groupId) = 그 그룹 겹쳐 보기 켜고 끄기(11-13, 디자인 넷째 묶음 ①)
// onPlan(title, span, group) = 모임 시간표의 '이때 어때요' 후보를 눌러 일정으로 넣기(달력 띠를 누를 때와 같은 창, 11-29)
export default function TogetherPage({ example, now, onSnack, startCreate = false, onStartUsed, openGroup = null, onOpenUsed, overlay = null, onOverlay, onPlan }) {
  const [data, setData] = useState(null); // { friends, groups }
  const [error, setError] = useState(null); // { text, wait } — wait = 서버 표가 아직 없음(503 '준비 중')
  const [view, setView] = useState(() => (openGroup ? { kind: 'group', id: openGroup, groupId: openGroup } : { kind: 'home' })); // home | group | meet
  useEffect(() => {
    if (openGroup) onOpenUsed?.();
  }, [openGroup, onOpenUsed]);
  const [friendLink, setFriendLink] = useState(null);
  const [newGroup, setNewGroup] = useState(null); // 만들 그룹 이름(null = 닫힘)
  const [busy, setBusy] = useState(false); // 만들기 · 초대 · 넣기 요청이 가는 중(두 번 눌러 둘 생기지 않게)
  const nameRef = useRef(null);
  const createBtn = useRef(null);
  // 만들기 칸을 열고 이름 칸에 커서(이미 열려 있으면 커서만)
  const openCreate = useCallback(() => {
    setNewGroup((v) => (v === null ? '' : v));
    requestAnimationFrame(() => nameRef.current?.focus());
  }, []);
  // 만들기 칸 닫기(닫기 · Esc): 빠진 초점을 '그룹 만들기' 단추로
  const closeCreate = () => {
    setNewGroup(null);
    requestAnimationFrame(() => createBtn.current?.focus());
  };
  useEffect(() => {
    if (!startCreate || !data) return;
    if (data.groups.length === 0) openCreate();
    onStartUsed?.();
  }, [startCreate, data, onStartUsed, openCreate]);

  const load = useCallback(() => {
    api
      .getTogether()
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => setError({ text: err.message || '같이 쓰기를 불러오지 못했어요. 잠시 후 다시 시도해 주세요', wait: err.status === 503 && !err.code }));
  }, []);
  useEffect(load, [load]);
  // 넓은 화면(목록 옆에 칸이 보일 때)은 첫 그룹을 열어 둔다(11-29 50명 점검: 오른쪽 3분의 2가 빈 칸으로 열렸다)
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !data) return;
    opened.current = true;
    const first = data.groups[0];
    if (first && view.kind === 'home' && !view.groupId && window.matchMedia?.('(min-width: 900px)').matches) setView({ kind: 'group', id: first.id, groupId: first.id });
  }, [data, view]);
  // 목록을 이미 받았으면 다시 불러오기가 실패해도 목록은 두고 스낵바로 알린다
  useEffect(() => {
    if (!error || !data) return;
    onSnack(error.text);
    setError(null);
  }, [error, data, onSnack]);
  // 아래 칸들에 넘기는 '뒤로'는 늘 같은 함수여야 다시 불러오기가 되풀이되지 않는다(목록으로 갈 때 보던 그룹은 남겨 초점을 돌려준다)
  const goHome = useCallback(() => setView((v) => ({ kind: 'home', groupId: v.groupId })), []);
  const backToGroup = useCallback(() => setView((v) => ({ kind: 'group', id: v.groupId, groupId: v.groupId })), []);
  const leftGroup = useCallback(() => setView({ kind: 'home', left: true }), []); // 나간 그룹 줄은 목록을 다시 받으면 빠진다
  // 폰 너비에서 숨었던 목록으로 돌아오면 보던 그룹 줄로 초점(나갔으면 '그룹' 제목으로)
  useEffect(() => {
    if (view.kind === 'home' && (view.groupId || view.left) && focusLost()) document.getElementById(view.left ? 't-groups' : `t-row-${view.groupId}`)?.focus();
  }, [view]);
  // 안드로이드 뒤로 단추: 모임 시간표 → 그룹 → 목록 차례로. 대시보드(첫 쪽으로)보다 먼저 받고(capture), 메모 팝업이 떠 있으면 대시보드가 먼저 닫게 둔다
  useEffect(() => {
    if (view.kind === 'home') return undefined;
    const onBack = (e) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (view.kind === 'meet' && !view.home) backToGroup();
      else goHome();
    };
    window.addEventListener(BACK, onBack, true);
    return () => window.removeEventListener(BACK, onBack, true);
  }, [view.kind, view.home, backToGroup, goHome]);

  const run = async (job, done) => {
    try {
      const res = await job();
      done?.(res);
    } catch (err) {
      onSnack(err.message || '바꾸지 못했어요. 잠시 후 다시 시도해 주세요');
      if (err.status === 404) load(); // 다른 기기에서 이미 끊었거나 없어진 그룹 — 남은 줄을 치운다
    }
  };
  // 끊으면 서버가 내 친구 링크를 모두 거둔다 — 보이던 링크도 치우고, 누른 줄이 사라지니 초점은 '친구' 제목으로
  const unfriend = (id) =>
    run(
      () => api.removeFriend(id),
      () => {
        setFriendLink(null);
        load();
        document.getElementById('t-friends')?.focus();
      },
    );
  // 친구와 둘이 시간 맞추기(11-28 사람 "같이 탭에서 일대일로도 웬투밋 가능하게(카톡처럼)"): 둘만 있는 그룹 '나 · 친구'를 처음 한 번 만들고
  // (서버는 그룹 단위로 모임 시간표를 연다 — 새 표 없이) 바로 모임 시간표를 연다. 11-28 첫사용자 시험 2: 그룹 화면 + 칸 7개 만들기 창을 거치느라
  // '시간 맞추기'가 무엇을 하는지 몰랐다 → 아직 안 끝난 둘의 시간표가 있으면 그것, 없으면 오늘부터 7일 · 9–22시 · 1시간으로 만들어 바로 칠하게
  const [pairing, setPairing] = useState(null); // 시간표를 여는 중인 친구 id — 그 단추에 '여는 중'(11-29 50명 점검 E66: 표시가 없어 여러 번 눌렀다)
  const meetWith = (f) => {
    setPairing(f.id);
    once(async () => {
      const me = await api.getMe().catch(() => null);
      const name = `${me?.name || '나'} · ${f.name}`.slice(0, 40);
      const day = dayStart(now);
      let gid = data.groups.find((g) => g.members === 2 && g.name === name)?.id;
      if (gid) {
        const live = (await api.getGroup(gid)).meets.find((m) => m.to >= dateInput(day)); // 서버는 시작 날 늦은 것부터
        if (live) return { gid, meetId: live.id };
      } else {
        gid = (await api.createGroup(name)).group.id;
        await api.addFriendToGroup(gid, f.id);
      }
      const res = await api.createMeet(gid, { title: `${f.name}님과 약속`, from: dateInput(day), to: dateInput(addDays(day, 6)), dayStart: '09:00', dayEnd: '22:00', slot: 30, length: 60 });
      load();
      return { gid, meetId: res.meet.id };
    }, ({ gid, meetId }) => setView({ kind: 'meet', id: meetId, groupId: gid, home: true })).finally(() => setPairing(null)); // 뒤로 = 친구 목록(둘 그룹 화면은 거치지 않는다)
  };
  // 한 번만 갈 요청(만들기 · 초대 · 넣기 · 이름 바꾸기): 응답 전에 또 누르면 무시. 칠하기는 막지 않게 run 그대로 쓴다
  const once = async (job, done) => {
    if (busy) return;
    setBusy(true);
    try {
      await run(job, done);
    } finally {
      setBusy(false);
    }
  };

  if (error && !data)
    return (
      <div className="together">
        <section className="card together-wait">
          <h2 className="card-title">같이</h2>
          <p className="hint">{error.text}</p>
          {error.wait && <p className="hint">준비가 끝나면 친구 초대 링크, 그룹, 모임 시간표가 여기에 생겨요</p>}
          <button
            type="button"
            className="btn-text"
            onClick={() => {
              setError(null);
              load();
            }}
          >
            다시 시도
          </button>
        </section>
      </div>
    );
  if (!data)
    return (
      <div className="together" aria-busy="true">
        <p className="hint">불러오는 중</p>
      </div>
    );

  const side = (
    <div className="together-side">
      <div className="t-create">
        {newGroup === null ? (
          <button ref={createBtn} type="button" className="make-group t-create-btn" onClick={openCreate}>
            <span aria-hidden="true">+ </span>그룹 만들기
          </button>
        ) : (
          <form
            className="t-form t-create-form"
            onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), closeCreate())}
            onSubmit={(e) => {
              e.preventDefault();
              if (!newGroup.trim()) return;
              once(
                () => api.createGroup(newGroup.trim()),
                (res) => {
                  setNewGroup(null);
                  load();
                  setView({ kind: 'group', id: res.group.id, groupId: res.group.id });
                },
              );
            }}
          >
            <input ref={nameRef} className="input" value={newGroup} maxLength={40} placeholder="예: 화학 스터디" aria-label="그룹 이름" onChange={(e) => setNewGroup(e.target.value)} />
            <button type="submit" className="btn" disabled={busy || !newGroup.trim()}>
              만들기
            </button>
            <button type="button" className="btn-text" onClick={closeCreate}>
              닫기
            </button>
          </form>
        )}
      </div>
      <section className="card t-card" aria-labelledby="t-groups">
        <div className="tasks-head">
          <h2 id="t-groups" tabIndex={-1} className="card-title">
            그룹
          </h2>
          <span className="tag num" title={`그룹 ${data.groups.length}개`}>{data.groups.length}<span className="sr-only">개</span></span>
          <span className="grow" />
        </div>
        {data.groups.length === 0 && <p className="empty">아직 그룹이 없어요. ‘그룹 만들기’로 만들고 초대 링크를 보내면 다 같이 빈 시간을 고를 수 있어요.</p>}
        <div className="t-list">
          {data.groups.map((g) => (
            <div key={g.id} className="t-group">
              <button type="button" id={`t-row-${g.id}`} className={`t-row${view.kind !== 'home' && view.groupId === g.id ? ' on' : ''}`} aria-current={view.kind !== 'home' && view.groupId === g.id ? 'true' : undefined} onClick={() => setView({ kind: 'group', id: g.id, groupId: g.id })}>
                <span className="t-name">{g.name}</span>
                <span className="hint num">
                  {g.members}명{g.owner ? ' · 방장' : ''}
                </span>
              </button>
              {onOverlay && (
                <button type="button" className="together-key" aria-pressed={overlay === g.id} aria-label={`${g.name} 다 같이 빈 시간을 달력에 겹쳐 보기`} onClick={() => onOverlay(g.id)}>
                  {overlay === g.id ? '달력에 겹쳐 보는 중' : '달력에 겹쳐 보기'}{/* 켰는지 글로도(11-29 50명 점검 E35) */}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="card t-card" aria-labelledby="t-friends">
        <div className="tasks-head">
          <h2 id="t-friends" tabIndex={-1} className="card-title">
            친구
          </h2>
          <span className="tag num" title={`친구 ${data.friends.length}명`}>{data.friends.length}<span className="sr-only">명</span></span>
          <span className="grow" />
          {/* 링크는 여러 사람이 쓸 수 있어, 보이는 동안은 새로 만들지 않는다(초대 한도 20개) */}
          {/* 친구가 없으면 초대가 첫 할 일이라 테두리 단추로(11-28 첫사용자 2: 작은 글자라 못 봤다) */}
          <button type="button" className={data.friends.length ? 'btn-text' : 'btn-line t-invite'} disabled={busy || friendLink !== null} onClick={() => once(api.inviteFriend, setFriendLink)}>
            친구 초대
          </button>
        </div>
        {friendLink && <InviteLink link={friendLink} what="링크를 누르면 Tachyon에서 나와 친구가 돼요. 서로 빈 시간을 맞출 수 있어요" />}
        <ul className="t-list">
          {data.friends.map((f) => (
            <li key={f.id}>
              <span className="t-name">{f.name}</span>
              <button type="button" className="btn-line t-pair" disabled={busy} aria-label={`${f.name}님과 둘이 시간 맞추기`} onClick={() => meetWith(f)}>
                {pairing === f.id ? '여는 중' : '시간 맞추기'}
              </button>
              <TwoStep label="끊기" sure="한 번 더 누르면 끊어요" name={f.name} className="btn-text quiet" onGo={() => unfriend(f.id)} />
            </li>
          ))}
        </ul>
        {data.friends.length === 0 && <p className="empty">초대 링크를 보내 받은 사람이 열면 친구가 돼요</p>}
      </section>
    </div>
  );

  return (
    <div className={`together view-${view.kind}`}>
      {side}
      <div className="together-main">
        {view.kind === 'home' && (
          <section className="card t-card together-empty">
            {data.groups.length === 0 ? (
              <>
                <p className="together-lead">친구와 둘이, 또는 그룹으로 여럿이 되는 시간을 골라 보세요</p>
                <p className="hint">친구 옆 ‘시간 맞추기’를 누르면 둘만의 모임 시간표가 바로 열려요. 여럿이면 그룹을 만들고 초대 링크를 보내요. 다른 사람에게는 내 일정이 ‘바쁨’으로만 보여요.</p>
                <button type="button" className="btn-line" onClick={openCreate}>
                  그룹 만들기
                </button>
              </>
            ) : (
              <p className="hint">그룹을 고르면 멤버와 모임 시간표가 여기에 보여요.</p>
            )}
          </section>
        )}
        {view.kind === 'group' && (
          <GroupPanel
            key={view.id}
            id={view.id}
            friends={data.friends}
            now={now}
            run={once}
            busy={busy}
            onBack={goHome}
            onLeft={leftGroup}
            onChanged={load}
            onMeet={(meetId) => setView({ kind: 'meet', id: meetId, groupId: view.id })}
            onSnack={onSnack}
          />
        )}
        {view.kind === 'meet' && <MeetPanel key={view.id} id={view.id} now={now} run={run} home={view.home} onBack={view.home ? goHome : backToGroup} onSnack={onSnack} onPlan={onPlan} />}
      </div>
      {example && <p className="sr-only">예시 자료예요. 실제 친구나 그룹이 아니에요.</p>}
    </div>
  );
}

// run = 한 번만 갈 요청(TogetherPage once), busy = 그 요청이 가는 중, onLeft = 나간 뒤 목록으로
function GroupPanel({ id, friends, now, run: once, busy, onBack, onLeft, onChanged, onMeet, onSnack }) {
  const [g, setG] = useState(null);
  const [failed, setFailed] = useState(null); // 못 불러온 오류
  const [link, setLink] = useState(null);
  const [rename, setRename] = useState(null);
  const [pickFriend, setPickFriend] = useState('');
  // 모임 시간표 만들기 칸(null = 닫힘)
  const meetForm = (title = '모임') => {
    const day = dayStart(now);
    return { title, from: dateInput(day), to: dateInput(addDays(day, 6)), dayStart: '09:00', dayEnd: '22:00', slot: 30, length: 60 };
  };
  const [form, setForm] = useState(null);
  const load = useCallback(() => {
    api.getGroup(id).then(setG, setFailed);
  }, [id]);
  useEffect(load, [load]);
  // 못 불러오면 까닭을 알린다. 처음 불러오기 · 없어진 그룹(404)이면 목록으로, 동작 뒤 다시 불러오기만 못 했으면 이 칸 그대로.
  // 다른 그룹을 열어 이 칸이 내려간 뒤 온 실패는 상태와 함께 버려진다(새로 연 그룹을 닫지 않게)
  useEffect(() => {
    if (!failed) return;
    setFailed(null);
    onSnack(failed.message || '그룹을 불러오지 못했어요. 잠시 후 다시 시도해 주세요');
    if (failed.status === 404) onChanged(); // 목록에서도 빠지게
    if (!g || failed.status === 404) onBack();
  }, [failed, g, onSnack, onChanged, onBack]);
  // 동작이 404(다른 기기에서 그룹 · 멤버 · 친구가 이미 바뀜)면 이 그룹을 다시 받는다 — 그룹이 없어졌으면 위 실패 처리가 목록으로
  const run = (job, done) =>
    once(
      () =>
        job().catch((err) => {
          if (err.status === 404) load();
          throw err;
        }),
      done,
    );
  // 누른 단추가 사라져 초점이 빠졌으면(폰 너비 · 모임 시간표에서 돌아옴) 불러온 뒤 그룹 이름으로
  const title = useRef(null);
  const loaded = g !== null;
  useEffect(() => {
    if (loaded && focusLost()) title.current?.focus();
  }, [loaded]);
  // 이름 바꾸기 · 모임 시간표 만들기 칸을 닫으면(닫기 · Esc · 바꾼 뒤) 빠진 초점을 연 단추로
  const renameBtn = useRef(null);
  const formBtn = useRef(null);
  const membersTitle = useRef(null); // 내보내면 누른 줄이 사라지니 초점을 여기로
  const renaming = rename !== null;
  const forming = form !== null;
  useEffect(() => {
    if (!renaming && focusLost()) renameBtn.current?.focus();
  }, [renaming]);
  useEffect(() => {
    if (!forming && focusLost()) formBtn.current?.focus();
  }, [forming]);
  // 폰 너비에서는 옆 목록이 숨으니 불러오는 동안에도 돌아갈 단추를 둔다(응답이 늦어도 갇히지 않게)
  if (!g)
    return (
      <section className="card t-card" aria-busy="true">
        <div className="tasks-head">
          <button type="button" className="btn-text quiet t-back home" onClick={onBack}>
            ← 목록
          </button>
          <p className="hint">불러오는 중</p>
        </div>
      </section>
    );

  const inGroup = new Set(g.members.map((m) => m.id));
  const addable = friends.filter((f) => !inGroup.has(f.id));
  const today = dayStart(now);
  const openForm = () => setForm(meetForm(g?.name && g.name !== '나 · 친구' ? `${g.name} 모임` : '모임')); // 이름이 다 '모임'이 되지 않게 그룹 이름을 붙인다(11-29 50명 점검 E67, 1:1 '나 · 친구'는 그대로)
  // 서버와 같은 검사(하루 시작 < 끝, 시각 · 길이는 시간 단위, 길이는 하루 범위 안) — 예시 모드는 서버가 없어 여기서만 막는다
  const unit = Number(form?.slot);
  const [startMin, endMin, len] = [minutesOf(form?.dayStart), minutesOf(form?.dayEnd), Number(form?.length)];
  const badForm = !!form && !(startMin < endMin && startMin % unit === 0 && endMin % unit === 0 && len >= unit && len % unit === 0 && len <= endMin - startMin);
  // 혼자 남았으면 나가기 = 그룹 · 모임 시간표 지우기, 방장이 나가면 먼저 들어온 멤버가 방장(서버 leaveStatements와 같은 차례)
  const alone = g.members.length === 1;
  const nextOwner = g.group.owner && g.members.find((x) => !x.me);

  return (
    <section className="card t-card t-panel" aria-label={g.group.name}>
      <div className="tasks-head">
        <button type="button" className="btn-text quiet t-back home" onClick={onBack}>
          ← 목록
        </button>
        {rename === null ? (
          <h2 ref={title} tabIndex={-1} className="card-title">
            {g.group.name}
          </h2>
        ) : (
          <form
            className="t-form grow"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => api.renameGroup(id, rename.trim()),
                () => {
                  setRename(null);
                  load();
                  onChanged();
                },
              );
            }}
          >
            <input className="input" value={rename} maxLength={40} aria-label="그룹 이름" autoFocus onChange={(e) => setRename(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setRename(null))} />
            <button type="submit" className="btn" disabled={busy || !rename.trim()}>
              바꾸기
            </button>
            <button type="button" className="btn-text" onClick={() => setRename(null)}>
              닫기
            </button>
          </form>
        )}
        <span className="grow" />
        {g.group.owner && rename === null && (
          <button type="button" ref={renameBtn} className="btn-text quiet" onClick={() => setRename(g.group.name)}>
            이름 바꾸기
          </button>
        )}
      </div>

      <div className="list-scroll">
        <h3 ref={membersTitle} tabIndex={-1} className="group-title">
          멤버 {g.members.length}
        </h3>
        <ul className="t-list">
          {g.members.map((m) => (
            <li key={m.id}>
              <span className="t-name">
                <span className="t-text">{m.name}</span>
                {m.me && <span className="tag">나</span>}
                {m.owner && <span className="tag">방장</span>}
              </span>
              {g.group.owner && !m.me && (
                <TwoStep
                  label="내보내기"
                  sure="한 번 더 누르면 내보내요"
                  name={m.name}
                  onGo={() =>
                    run(
                      () => api.removeMember(id, m.id),
                      () => {
                        setLink(null); // 서버가 이 그룹 초대 링크를 모두 거둔다(내보낸 사람이 그 링크로 다시 들어오지 않게)
                        load();
                        onChanged(); // 옆 목록의 'N명'도
                        membersTitle.current?.focus();
                      },
                    )
                  }
                />
              )}
            </li>
          ))}
        </ul>
        {/* 혼자뿐인 그룹은 다음 할 일을 알려 준다(11-29 50명 점검 E31: 만든 뒤 무엇을 할지 몰랐다) */}
        {g.members.length === 1 && link === null && <p className="hint">‘멤버 초대’로 링크를 만들어 보내면 받은 사람이 열어 이 그룹에 들어와요</p>}
        <div className="t-actions">
          <button type="button" className="btn-line" disabled={busy || link !== null} onClick={() => run(() => api.inviteToGroup(id), setLink)}>
            멤버 초대
          </button>
          {addable.length > 0 && (
            <span className="t-pick">
              <select className="input" value={pickFriend} aria-label="넣을 친구" onChange={(e) => setPickFriend(e.target.value)}>
                <option value="">넣을 친구 고르기</option>
                {addable.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-text"
                disabled={busy || !pickFriend}
                onClick={() =>
                  run(
                    () => api.addFriendToGroup(id, Number(pickFriend)),
                    () => {
                      setPickFriend('');
                      load();
                      onChanged();
                    },
                  )
                }
              >
                넣기
              </button>
            </span>
          )}
          <TwoStep
            label={alone ? '그룹 삭제' : '나가기'}
            sure={alone ? '한 번 더 누르면 그룹과 모임 시간표를 삭제해요' : nextOwner ? `한 번 더 누르면 나가요. 방장은 ${nextOwner.name}님이 맡아요` : '한 번 더 누르면 나가요'}
            onGo={() =>
              run(
                () => api.leaveGroup(id),
                () => {
                  onChanged();
                  onLeft();
                },
              )
            }
          />
        </div>
        {link && <InviteLink link={link} what={`Tachyon 그룹 ‘${g.group.name}’ 초대예요. 링크를 누르면 들어와 같이 빈 시간을 골라요`} />}

        <h3 className="group-title">모임 시간표 {g.meets.length}</h3>
        <div className="t-list">
          {g.meets.map((m) => (
            <button key={m.id} type="button" className="t-row" onClick={() => onMeet(m.id)}>
              <span className="t-name">{m.title}</span>
              <span className="hint num">
                {shortDate(dayStartKst(m.from))}–{shortDate(dayStartKst(m.to))} · {m.length}분
              </span>
            </button>
          ))}
        </div>
        {form === null ? (
          <button type="button" ref={formBtn} className="btn-line" onClick={openForm}>
            모임 시간표 만들기
          </button>
        ) : (
          <form
            className="t-meet-form"
            onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setForm(null))}
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => api.createMeet(id, { ...form, slot: Number(form.slot), length: Number(form.length) }),
                (res) => {
                  setForm(null);
                  onMeet(res.meet.id);
                },
              );
            }}
          >
            <label className="field">
              <span>이름</span>
              <input className="input" value={form.title} maxLength={60} autoFocus onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </label>
            {/* 서버가 받는 값만 고르게: 날짜는 오늘부터 시작일 포함 14일까지(시작일을 옮기면 종료일도 그 안으로), 시각은 시간 단위로 */}
            <div className="form-row">
              <label className="field">
                <span>시작 날짜</span>
                <input
                  className="input"
                  type="date"
                  required
                  min={dateInput(today)}
                  value={form.from}
                  onChange={(e) => {
                    const from = e.target.value;
                    const last = from && dateInput(addDays(dayStartKst(from), 13));
                    setForm({ ...form, from, to: form.to < from ? from : last && form.to > last ? last : form.to });
                  }}
                />
              </label>
              <label className="field">
                <span>끝 날짜(최대 14일)</span>
                <input className="input" type="date" required min={form.from} max={form.from ? dateInput(addDays(dayStartKst(form.from), 13)) : undefined} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
              </label>
            </div>
            <div className="form-row">
              <label className="field">
                <span>하루 시작</span>
                <input className="input" type="time" required step={Number(form.slot) * 60} value={form.dayStart} onChange={(e) => setForm({ ...form, dayStart: e.target.value })} />
              </label>
              <label className="field">
                <span>하루 끝</span>
                <input className="input" type="time" required step={Number(form.slot) * 60} value={form.dayEnd} onChange={(e) => setForm({ ...form, dayEnd: e.target.value })} />
              </label>
            </div>
            <div className="form-row">
              <label className="field">
                <span>시간 단위</span>
                <select
                  className="input"
                  value={form.slot}
                  onChange={(e) => {
                    // 하루 시작 · 끝 · 길이도 새 단위에 맞춘다(안 맞으면 '만들기'가 막힌다)
                    const slot = Number(e.target.value);
                    const snap = (t) => (t ? timeOf(Math.floor(minutesOf(t) / slot) * slot) : t);
                    setForm({ ...form, slot: e.target.value, dayStart: snap(form.dayStart), dayEnd: snap(form.dayEnd), length: Math.max(slot, Math.round(Number(form.length) / slot) * slot) });
                  }}
                >
                  <option value="15">15분</option>
                  <option value="30">30분</option>
                  <option value="60">60분</option>
                </select>
              </label>
              <label className="field">
                <span>모임 길이(분)</span>
                <input className="input" type="number" required min={form.slot} step={form.slot} value={form.length} onChange={(e) => setForm({ ...form, length: e.target.value })} />
              </label>
            </div>
            {badForm && (
              <p className="error" role="status">
                하루 끝은 시작보다 늦게, 모임 길이는 그 안에서 골라 주세요. 시각과 길이는 {unit}분 단위예요
              </p>
            )}
            <div className="t-actions">
              <button type="button" className="btn-text quiet" onClick={() => setForm(null)}>
                닫기
              </button>
              <button type="submit" className="btn" disabled={busy || !form.title.trim() || badForm}>
                만들기
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

function MeetPanel({ id, now, run, home = false, onBack, onSnack, onPlan }) {
  const [m, setM] = useState(null);
  const [failed, setFailed] = useState(null); // 못 불러온 오류
  const [paint, setPaint] = useState(false);
  const [picked, setPicked] = useState(null);
  // 칠하기 응답은 보낸 차례대로 안 올 수 있다 — 더 뒤에 보낸 요청의 표를 이미 넣었으면 늦게 온 옛 표는 버린다.
  // 서버가 뒤 요청을 먼저 처리했으면 버린 표가 더 새것일 수 있어, 버린 것이 있으면 다 돌아온 뒤 한 번 다시 받는다
  const sent = useRef(0);
  const shown = useRef(0);
  const flying = useRef(0);
  const dropped = useRef(false);
  const mark = (marks) => {
    const n = ++sent.current;
    flying.current += 1;
    return run(() => api.markMeet(id, marks), (res) => {
      if (n < shown.current) dropped.current = true;
      else {
        shown.current = n;
        setM(res);
      }
    }).then(() => {
      flying.current -= 1;
      if (flying.current || !dropped.current) return undefined;
      dropped.current = false;
      const at = sent.current;
      return api.getMeet(id).then((res) => sent.current === at && setM(res), () => {}); // 그사이 또 칠했으면 그 응답이 그린다
    });
  };
  useEffect(() => {
    api.getMeet(id).then(setM, setFailed);
  }, [id]);
  // 못 불러오면 까닭을 알리고 그룹으로(이 칸이 내려간 뒤 온 실패는 버려진다 — 새로 연 화면을 닫지 않게)
  useEffect(() => {
    if (!failed) return;
    setFailed(null);
    onSnack(failed.message || '모임 시간표를 불러오지 못했어요. 잠시 후 다시 시도해 주세요');
    onBack();
  }, [failed, onSnack, onBack]);
  // 누른 모임 시간표 줄이 사라져 초점이 빠졌으면 불러온 뒤 제목으로
  const title = useRef(null);
  const loaded = m !== null;
  useEffect(() => {
    if (loaded && focusLost()) title.current?.focus();
  }, [loaded]);
  if (!m)
    return (
      <section className="card t-card" aria-busy="true">
        <div className="tasks-head">
          <button type="button" className="btn-text quiet t-back" onClick={onBack}>
            {home ? '← 목록' : '← 그룹'}
          </button>
          <p className="hint">불러오는 중</p>
        </div>
      </section>
    );

  const nameOf = new Map(m.members.map((x) => [x.id, x.me ? '나' : x.name]));
  const nowMs = new Date(now).getTime();
  // 서버 후보에 이미 지난 시각이 섞여 있으면 같은 규칙으로 지금부터 다시 고른다
  const best = m.best.every((b) => Date.parse(b.start) >= nowMs) ? m.best : bestTimes(m.slots, m.meet, nowMs);
  const over = m.slots.length > 0 && m.slots.every((s) => Date.parse(s.start) < nowMs); // 다 지난 모임 시간표 — 칠할 칸이 없다
  const painting = paint && !over;
  const pickedSlot = picked && m.slots.find((s) => s.start === picked);
  const myMarks = m.slots.filter((s) => s.mark);

  return (
    <section className="card t-card t-panel meet" aria-labelledby="t-meet-title">
      <div className="tasks-head">
        {/* 11-28 첫사용자 시험 2: '← 그룹 이름'이 잘려 무엇으로 가는지 몰랐다 → 가는 곳을 짧게, 이름은 풍선 글로 */}
        <button type="button" className="btn-text quiet t-back" title={home ? '같이 목록' : m.meet.group} onClick={onBack}>
          {home ? '← 목록' : '← 그룹'}
        </button>
        <h2 id="t-meet-title" ref={title} tabIndex={-1} className="card-title">
          {m.meet.title}
        </h2>
        <span className="grow" />
        {m.meet.canDelete && <TwoStep label="삭제" sure="한 번 더 누르면 삭제해요" onGo={() => run(() => api.deleteMeet(id), onBack)} />}
      </div>
      <div className="meet-best">
        <span className="group-title">이때 어때요</span>
        {best.length ? (
          // 단추처럼 생겼는데 눌리지 않았다(11-29 50명 점검) → 누르면 이 시간으로 일정 넣기
          best.map((b) =>
            onPlan && !over ? (
              <button key={b.start} type="button" className="best num" title="누르면 이 시간으로 일정 넣기" onClick={() => onPlan(m.meet.title, { start: b.start, end: b.end }, m.meet.group)}>
                {shortDate(b.start)} {hhmm(b.start)}–{hhmm(b.end)} · {b.free}/{m.known}명
              </button>
            ) : (
              <span key={b.start} className="best num">
                {shortDate(b.start)} {hhmm(b.start)}–{hhmm(b.end)} · {b.free}/{m.known}명
              </span>
            ),
          )
        ) : (
          <span className="hint">{over ? '지난 모임 시간표예요' : '다 같이 빈 시간이 아직 없어요'}</span>
        )}
        {m.unknown > 0 && !over && <span className="hint">아직 칸을 칠하지 않은 사람 {m.unknown}명</span>}
      </div>
      <div className="meet-tools">
        {!over && (
          <div className="segmented" role="group" aria-label="모임 시간표 보기">
            <button type="button" aria-pressed={!paint} onClick={() => setPaint(false)}>
              보기
            </button>
            <button type="button" aria-pressed={paint} onClick={() => setPaint(true)}>
              내 칸 칠하기
            </button>
          </div>
        )}
        {/* 고른 칸의 되는 · 안 되는 사람은 표 위 이 자리에(11-29 50명 점검: 표 맨 아래 작은 글이라 누른 칸에서 멀었다) */}
        {!painting && pickedSlot ? (
          <span className="hint meet-who num" role="status">
            {shortDate(pickedSlot.start)} {hhmm(pickedSlot.start)} · 되는 사람 {pickedSlot.free}/{m.known}
            {pickedSlot.who.length ? `: ${pickedSlot.who.map((w) => nameOf.get(w) || '?').join(', ')}` : ''}
            {(() => {
              const no = m.members.filter((x) => !pickedSlot.who.includes(x.id)).map((x) => (x.me ? '나' : x.name));
              return no.length ? ` · 안 됨: ${no.join(', ')}` : '';
            })()}
          </span>
        ) : (
          <span className="hint">{painting ? '누르거나 끌어서 되는 칸과 안 되는 칸을 바꿔요' : '칸을 누르면 되는 사람이 보여요'}</span>
        )}
        {/* 자리는 칠하기 동안 늘 잡아 둔다: 첫 칸을 칠하자 단추가 생기며 표가 52 px 밀려 다음 칸을 잘못 칠했다(11-28 첫사용자 시험 2) */}
        {painting && (
          <span className="meet-reset" style={myMarks.length ? undefined : { visibility: 'hidden' }} aria-hidden={myMarks.length ? undefined : true}>
            <TwoStep className="btn-text quiet" label="달력대로 되돌리기" sure={`한 번 더 누르면 칠한 ${myMarks.length}칸을 지워요`} onGo={() => mark(myMarks.map((s) => ({ start: s.start, state: null })))} />
          </span>
        )}
      </div>
      <div className="list-scroll meet-scroll">
        <MeetGrid slots={m.slots} known={m.known} paint={painting} picked={picked} now={now} onPaint={mark} onPick={setPicked} />
      </div>
      <p className="hint meet-key">진할수록 되는 사람이 많아요. 흰 점은 내가 되는 칸이에요. 다른 사람에게는 내 일정이 ‘바쁨’으로만 보여요</p>
    </section>
  );
}
