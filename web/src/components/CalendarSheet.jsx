// 폰 달력에서 보기: Tachyon에 넣은 일정·마감을 폰 달력에서 보게 한다.
// - 안드로이드 앱: 폰 안 'Tachyon' 캘린더에 직접 쓴다(켜기·끄기, native.js — 11-10 컨셉, 사람 요청 "달력도 자동으로 동기화").
// - 그 밖(아이폰·PC·브라우저): 사람마다 다른 구독 주소(8_calendar_feed.js). 아이폰은 '폰 캘린더에 추가', 구글 캘린더는 '구글 캘린더에 추가'(컴퓨터 웹에서 한 번 누르기).
// - 구글 캘린더 실시간 연동(11-18 사람 "구글/노션 캘린더랑 연동되어서 실시간으로 둘 다 반영"): 맨 위 GoogleSync. 연동하면 일정은 구글로 바로 가고
//   구독 주소·폰 'Tachyon' 캘린더에는 할 일 마감만 남는다(겹치지 않게, 12_gcal.js).
// 주소는 사람마다 다른 비밀이라 화면에만 보이고, 오류 보고·로그 어디에도 남기지 않는다.
import { useEffect, useRef, useState } from 'react';
import { disconnectGcal, gcalConnectUrl, getCalendarFeed, getGcal, googleSubscribeLink, isExample, saveFeeds, syncGcal } from '../api.js';
import { CAL_NAME, gcalInApp, inApp, pushBlocked, pushOn, pushToDevice, turnPushOff, turnPushOn } from '../native.js';
import { hhmm, shortDate } from '../time.js';
import Drawer from './Drawer.jsx';
import Sheet from './Sheet.jsx';

export default function CalendarSheet({ gFeed, onClose }) {
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null); // 복사 결과(창이 맨 위라 스낵바 대신 창 안에 보인다)
  const input = useRef(null);
  const app = inApp();
  const pc = window.matchMedia?.('(pointer: fine)')?.matches; // 마우스로 쓰는 컴퓨터(길게 누르기가 없다)
  const webcal = !app && !/Android/i.test(navigator.userAgent); // webcal을 여는 곳(아이폰 · 맥 · 아웃룩)이 안드로이드에는 없다
  const addLabel = pc ? '캘린더 앱에 추가' : '폰 캘린더에 추가'; // 컴퓨터에서 webcal은 맥 캘린더 · 아웃룩을 연다(폰이 아니라)

  const load = () =>
    getCalendarFeed()
      .then((f) => {
        setFeed(f);
        setError(null);
      })
      .catch((err) => setError(err.message || '구독 주소를 불러오지 못했어요. 잠시 후 다시 시도해 주세요'));
  useEffect(() => {
    load();
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(feed.url);
      setNote('주소를 복사했어요');
    } catch {
      // 복사를 막는 브라우저: 글자를 골라 두고 직접 복사하게 한다
      input.current?.select();
      setNote(`주소를 골라 두었어요. ${pc ? 'Ctrl+C(맥은 ⌘+C)로' : '길게 눌러'} 복사해 주세요`);
    }
  }

  return (
    <Sheet title="구글 캘린더와 폰 캘린더" onClose={onClose}>
      <div className="form-grid">
        <GoogleSync app={app} feed={gFeed} />
        <p className="hint" style={{ fontSize: 15, lineHeight: '22px', color: 'var(--text)' }}>
          메모, 시간표, eTL에서 온 일정과 할 일 마감을 폰 캘린더에서 볼 수 있어요. 구글 캘린더를 연결했으면 할 일 마감만 들어가요. 구글, 애플, 네이버, 폰 캘린더에서 온 일정은 이미 그 캘린더에 있어서 넣지 않아요.
        </p>
        {/* 폰 캘린더에 바로 넣기는 구독 주소를 쓰지 않아서 주소를 못 받아도 보인다 */}
        {app && !isExample() && <PhonePush />}
        {error && (
          <>
            <p className="error" role="alert">{error}</p>
            <button type="button" className="btn-text" style={{ justifySelf: 'start' }} onClick={load}>
              다시 불러오기
            </button>
          </>
        )}
        {/* 11-27 간소화(사람 "서랍장처럼"): 구독 주소는 한 서랍에. 앱은 위 '이 폰 캘린더에 바로 넣기'가 먼저라 접어 두고, 브라우저는 열어 둔다 */}
        <div className="drawers sheet-drawers">
          <Drawer title="구독 주소로 다른 캘린더 앱에서 보기" open={!app}>
            {feed && (
              <>
                <label className="field">
                  <span>내 구독 주소{feed.example ? ' (예시)' : ''}</span>
                  <input ref={input} className="input" readOnly value={feed.url} onFocus={(e) => e.target.select()} />
                </label>
                {note && (
                  <p className="hint" role="status" style={{ color: 'var(--accent-text)' }}>
                    {note}
                  </p>
                )}
                <p className="hint">이 주소를 아는 사람은 누구나 내 일정을 볼 수 있어요. 다른 사람에게 보여 주지 마세요.</p>
                <ul className="hint" style={{ paddingLeft: 18, display: 'grid', gap: 4 }}>
                  {webcal && <li>{pc ? '맥 캘린더, 아웃룩' : '아이폰'}: ‘{addLabel}’를 누르면 구독 창이 떠요.</li>}
                  {!app && !webcal && <li>안드로이드: Tachyon 앱에서 ‘이 폰 캘린더에 바로 넣기’를 켜 주세요.</li>}
                  <li>구글 캘린더: 맨 위 ‘구글 캘린더 연결’을 쓰면 바로 반영돼요. 연결하지 않으려면 컴퓨터에서 ‘구글 캘린더에 추가’로 구독해도 되는데, 바뀐 일정이 12시간까지 늦게 보여요.</li>
                </ul>
              </>
            )}
            <div className="sheet-actions">
              <button type="button" className="btn-text" disabled={!feed} onClick={copy}>
                주소 복사
              </button>
              {feed && !feed.example ? (
                <>
                  {/* 구글 캘린더는 주소로 추가하는 것을 컴퓨터에서만 받는다(폰 · 앱에는 위 안내 글만) */}
                  {!app && pc && (
                    <a className="btn-text" href={googleSubscribeLink(feed.webcal)} target="_blank" rel="noopener noreferrer">
                      구글 캘린더에 추가
                    </a>
                  )}
                  {/* 안드로이드(앱 · 브라우저)에는 webcal을 여는 곳이 없어서 앱은 위의 '이 폰 캘린더에 바로 넣기'를 쓴다 */}
                  {webcal && (
                    <a className="btn" href={feed.webcal}>
                      {addLabel}
                    </a>
                  )}
                </>
              ) : (
                webcal && (
                  <button type="button" className="btn" disabled>
                    {feed?.example ? `${addLabel}(예시라 안 됨)` : addLabel}
                  </button>
                )
              )}
            </div>
          </Drawer>
        </div>
      </div>
    </Sheet>
  );
}

// 구글 캘린더 연동: 연결 → 구글 동의 화면 → /?gcal=ok 로 돌아옴. 첫 설정(Setup.jsx)에도 같은 칸.
// 앱 안 화면은 구글이 동의 창을 막아서(11-20 사람 "안 된다고만 하지 말고") 폰 브라우저로 열고 tachyon://gcal로 돌아온다(native.js gcalInApp)
export function GoogleSync({ app, feed }) {
  const [st, setSt] = useState(null);
  const [byUrl, setByUrl] = useState(!!feed); // 구글 캘린더 주소(iCal)로 받는 중(메뉴 줄의 '주소로 연결됨')
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState(null);
  const [error, setError] = useState(null); // 실패 글(빨간 '!' · 바로 읽어 줌)
  const load = () => {
    setError(null);
    getGcal().then(setSt, (err) => setError(err.message || '연결 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요'));
  };
  useEffect(() => {
    load();
  }, []);

  // done: 끝난 글, 또는 일의 결과를 받아 글을 만드는 함수
  async function run(job, done) {
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const r = await job();
      setNote(typeof done === 'function' ? done(r) : done);
      if (r && 'linked' in r) setSt(r); // 지금 동기화는 맞춘 뒤의 상태를 돌려준다(12_gcal.js) → 그대로
      else getGcal().then(setSt, () => {}); // 상태 다시 읽기가 안 돼도 위 결과를 덮지 않는다
    } catch (err) {
      setError(err.message || '구글 캘린더에 연결하지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
      setSure(false);
    }
  }

  const broken = st?.error === 'reconnect';
  const failing = st?.linked && st.error && !broken; // 그 밖의 까닭으로 맞추기가 멈춤(서버 오류 글은 보이지 않는다)
  // 끊은 결과: 구글 쪽 정리는 토큰이 살아 있어야 된다(안 되면 서버가 cleaned: false)
  const unlinked = (r) =>
    broken || r?.cleaned === false
      ? '연결을 끊었어요. 구글에서 온 일정은 달력에서 뺐어요. Tachyon이 구글 캘린더에 넣은 일정은 남아 있으니 구글 캘린더에서 직접 삭제해 주세요'
      : '연결을 끊었어요. Tachyon이 구글 캘린더에 넣은 일정은 구글 캘린더에서 삭제하고, 구글에서 온 일정은 달력에서 뺐어요';
  const connect = app && st?.ready && !st.example ? (
    <button type="button" className="btn" disabled={busy} style={{ justifySelf: 'start' }} onClick={() => run(gcalInApp, null)}>
      {broken ? '다시 연결' : '구글 캘린더 연결'}
    </button>
  ) : st?.ready && !st.example ? (
    <a className="btn" href={gcalConnectUrl()} style={{ justifySelf: 'start' }}>
      {broken ? '다시 연결' : '구글 캘린더 연결'}
    </a>
  ) : (
    <button type="button" className="btn" disabled style={{ justifySelf: 'start' }}>
      {st?.example ? '구글 캘린더 연결(예시라 안 됨)' : '구글 캘린더 연결(준비 중)'}
    </button>
  );

  return (
    <div style={{ display: 'grid', gap: 6, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8 }}>
      <p role="heading" aria-level={3} style={{ margin: 0, fontWeight: 700 }}>구글 캘린더 동기화 {st?.linked && !broken ? '· 켜짐' : ''}</p>
      {(st || !error) && (
        <p className="hint" style={{ margin: 0 }}>
          {!st
            ? '연결 상태를 불러오는 중'
            : broken
              ? '다시 연결하기 전까지는 구글 캘린더와 동기화하지 않아요. 연결을 끊으면 구독 주소와 폰 캘린더에 일정이 다시 들어가요.'
              : st.linked
                ? '구글 기본 캘린더(내 이름)와 Tachyon 일정이 양쪽에서 바로 바뀌어요. 노션 캘린더에도 함께 보여요. 다른 구글 캘린더(공유 · 학교 캘린더)는 주고받지 않아요. 구독 주소와 폰 캘린더에는 이제 할 일 마감만 들어가요.'
                : '연결하면 구글 기본 캘린더(내 이름)와 Tachyon 일정이 양쪽에서 바로 바뀌어요. 노션 캘린더에도 함께 보여요.'}
        </p>
      )}
      {/* 11-29 50명 점검: 메뉴 줄은 '주소로 연결됨'인데 이 창엔 그 연결이 어디에도 없었다 */}
      {byUrl && !st?.linked && (
        <p className="hint" style={{ margin: 0 }}>
          지금은 구글 캘린더 주소(iCal)로 받기만 하고 있어요{feed?.stopped ? '. 그 주소가 열리지 않아 멈췄어요' : ''}. 주소로 받으면 바뀐 것이 몇 시간 늦게 보여요. 아래에서 연결하면 바로 반영돼요.{' '}
          <button type="button" className="btn-text quiet" disabled={busy} style={{ height: 'auto', padding: 0 }} onClick={() => run(() => saveFeeds({ google: null }).then(() => setByUrl(false)), '구글 캘린더 주소를 뗐어요')}>
            주소 떼기
          </button>
        </p>
      )}
      {broken && <p className="error" style={{ margin: 0 }}>구글 캘린더 연결이 끊겼어요. 다시 연결해 주세요.</p>}
      {failing && <p className="hint" style={{ margin: 0 }}>마지막 동기화가 안 됐어요. ‘지금 동기화’를 눌러 보세요.</p>}
      {error && (
        <p className="error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}
      {note && (
        <p className="hint" role="status" style={{ margin: 0, color: 'var(--accent-text)' }}>
          {note}
        </p>
      )}
      {sure && (
        <p className="hint" role="status" style={{ margin: 0 }}>
          {broken
            ? '끊으면 구글에서 온 일정은 달력에서 빠져요. Tachyon이 구글에 넣은 일정은 연결이 끊겨 있어 구글에 남아요.'
            : '끊으면 Tachyon이 구글 캘린더에 넣은 일정은 구글 캘린더에서 삭제하고, 구글에서 온 일정은 달력에서 빠져요.'}
        </p>
      )}
      {/* 끊긴(broken) 동안에도 '연결 끊기'를 둔다: 연결이 남아 있으면 구독 주소 · 폰 캘린더에 일정이 안 들어간다 */}
      {st?.linked ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {broken ? (
            connect
          ) : (
            <button type="button" className="btn" disabled={busy} onClick={() => run(syncGcal, (r) => (r?.error ? null : '구글 캘린더와 동기화했어요'))}>
              지금 동기화
            </button>
          )}
          <button type="button" className="btn-text danger" disabled={busy} onClick={() => (sure ? run(disconnectGcal, unlinked) : setSure(true))}>
            {sure ? '한 번 더 누르면 끊어요' : '연결 끊기'}
          </button>
          {!broken && st.pulled_at && (
            <span className="hint">
              마지막 동기화 {shortDate(st.pulled_at)} {hhmm(st.pulled_at)}
              {/* live = 구글 알림 채널이 열림(12_gcal status) — 아니면 화면에 돌아올 때 · 30분마다만 맞춘다 */}
              {st.live === true && ' · 실시간'}
              {st.live === false && ' · 돌아올 때 · 30분마다'}
            </span>
          )}
        </div>
      ) : st ? (
        connect
      ) : (
        error && (
          <button type="button" className="btn-text" style={{ justifySelf: 'start' }} onClick={load}>
            다시 불러오기
          </button>
        )
      )}
    </div>
  );
}

// 안드로이드 앱에서만: 폰 안 'Tachyon' 캘린더에 직접 쓰기(앱을 열거나 다시 볼 때마다 맞춤)
function PhonePush() {
  const [on, setOn] = useState(pushOn);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null); // 실패 글(빨간 '!' · 바로 읽어 줌)

  async function run(job, fail = '폰 캘린더에 넣지 못했어요. 잠시 후 다시 시도해 주세요') {
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      await job();
    } catch {
      setError(fail);
    } finally {
      setBusy(false);
      setOn(pushOn()); // 켜기 · 끄기가 중간에 실패해도 화면을 저장된 켜짐과 맞춘다(native.js는 표시를 먼저 바꾼다)
    }
  }

  const NO_PERMISSION = '캘린더 권한이 꺼져 있어서 못 넣었어요. 폰 설정 → 앱 → Tachyon → 권한에서 캘린더를 허용해 주세요'; // 첫 설정(Setup.jsx PhoneCalendar)과 같은 길 · 같은 말
  const done = (r) => (r ? setStatus(`‘${CAL_NAME}’ 캘린더에 일정 ${r.total}개를 넣었어요${r.added || r.removed ? ` (새로 ${r.added}개, 뺀 것 ${r.removed}개)` : ''}`) : setError(NO_PERMISSION));
  // 켜 둔 채 폰 설정에서 권한을 끄면 맞추기가 말없이 쉰다 — 창을 열 때 알린다('· 켜짐'만 보이지 않게)
  useEffect(() => {
    pushBlocked().then((b) => b && setError(NO_PERMISSION), () => {});
  }, []);

  return (
    <div style={{ display: 'grid', gap: 6, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8 }}>
      <p role="heading" aria-level={3} style={{ margin: 0, fontWeight: 700 }}>이 폰 캘린더에 바로 넣기 {on ? '· 켜짐' : ''}</p>
      <p className="hint" style={{ margin: 0 }}>
        폰 안에 ‘{CAL_NAME}’ 캘린더를 만들고, 앱을 열 때마다 동기화해요. 구독 주소처럼 몇 시간씩 늦지 않아요. 이 폰에만 있어서 컴퓨터의 구글 캘린더에는 보이지 않아요. 고치거나 삭제하려면 Tachyon에서 해 주세요.
      </p>
      {error && (
        <p className="error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}
      {status && (
        <p className="hint" role="status" style={{ margin: 0, color: 'var(--accent-text)' }}>
          {status}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {on ? (
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => run(async () => done(await pushToDevice()))}>
              지금 동기화
            </button>
            <button
              type="button"
              className="btn-text"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await turnPushOff();
                  setStatus(`폰의 ‘${CAL_NAME}’ 캘린더를 삭제했어요`);
                }, `폰의 ‘${CAL_NAME}’ 캘린더를 삭제하지 못했어요. 다시 켰다가 꺼 주세요`)
              }
            >
              끄기
            </button>
          </>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={() => run(async () => done(await turnPushOn()))}>
            켜기
          </button>
        )}
      </div>
    </div>
  );
}
