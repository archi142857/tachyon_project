// 내 설정의 '메신저에서 일정 찾기'(11-26, chatFind.js · 안드로이드 chat/). 앱에서만 보인다(MeSheet).
//
// 켬 → 아직 폰 '알림 접근'이 꺼져 있으면 두 단추: 알림 접근 허용하러 가기(폰 설정의 Tachyon 칸) · 앱 정보 열기('제한된 설정 허용' 길, 안드로이드 13+ 파일로 깐 앱).
//      폰 설정에서 돌아오면(창이 다시 보이면) 다시 읽어 바로 바뀐다.
// 켜져 있고 허용됨 → 읽을 앱 고르기 · '찾으면 알림'(개수만, 기본 끔 — 알림은 사람이 켠 것만) · 카톡에서 켜 둘 것 · 못 읽는 것.
// 끔 → 폰 안에 담아 둔 메시지도 지운다(안드로이드 ChatStore.set). 폰 설정의 알림 접근까지 끄는 단추도 준다.
import { useCallback, useEffect, useState } from 'react';
import { APP_NAMES, chatStatus, onAppBack, openAccess, openAppInfo, setChat } from '../chatFind.js';

const NO_PERM = '알림 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 알림에서 켜 주세요';

function Seg({ label, value, onChange, busy }) {
  return (
    <div className="field">
      <span>{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {[
          [false, '끔'],
          [true, '켬'],
        ].map(([k, text]) => (
          <button key={String(k)} type="button" aria-pressed={value === k} disabled={busy} onClick={() => onChange(k)}>
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

export default function ChatFindRow() {
  const [st, setSt] = useState(null); // 안드로이드 status: { granted, on, notify, apps, count, sdk }
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const refresh = useCallback(() => chatStatus().then(setSt, () => setSt(null)), []);
  useEffect(() => {
    refresh();
    // 폰 설정(알림 접근 · 앱 정보)에서 돌아오면 다시 읽는다
    const stop = onAppBack(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const change = async (v) => {
    setBusy(true);
    setNote('');
    try {
      setSt(await setChat(v));
    } catch {
      setNote('바꾸지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
    }
  };

  const open = (fn) => fn().catch((e) => setNote(e?.message || '폰 설정을 열지 못했어요'));

  // '찾으면 알림'을 켤 때는 알림 권한부터(안드로이드 13+). 없으면 켜지 않고 까닭을 말한다
  const turnNotify = async (on) => {
    if (on) {
      const ln = window.Capacitor?.Plugins?.LocalNotifications;
      const perm = ln ? await ln.requestPermissions().catch(() => null) : { display: 'granted' };
      if (perm?.display !== 'granted') return setNote(NO_PERM);
    }
    change({ notify: on });
  };

  const toggleApp = (k) => {
    const now = new Set(st.apps);
    if (now.has(k)) now.delete(k);
    else now.add(k);
    if (!now.size) return setNote('앱을 하나 이상 골라 주세요. 다 끄려면 ‘끔’을 눌러 주세요');
    change({ apps: [...now] });
  };

  if (!st) return null;
  return (
    <div className="chat-find">
      <Seg label="메신저에서 일정 찾기(카톡, 문자)" value={st.on} busy={busy} onChange={(on) => on !== st.on && change({ on })} />
      {!st.on && <p className="hint">켜면 카톡이나 문자로 ‘내일 3시 회의’ 같은 말이 왔을 때 모아 두었다가, 일정이나 할 일로 넣을지 물어봐요.</p>}
      {st.on && !st.granted && (
        <div className="chat-steps" role="group" aria-label="알림 접근 허용하기">
          <p className="hint">폰 설정에서 Tachyon의 ‘알림 접근’을 허용해 주세요. 그래야 메신저 알림을 읽을 수 있어요.</p>
          <div className="chat-acts">
            <button type="button" className="btn" onClick={() => open(openAccess)}>
              알림 접근 허용하러 가기 ↗
            </button>
          </div>
          {st.sdk >= 33 && (
            <>
              <p className="hint">
                허용 버튼이 회색이거나 ‘제한된 설정’ 창이 뜨면: 앱 정보 → 오른쪽 위 <b>⋮</b> → ‘제한된 설정 허용’을 누른 뒤 다시 허용해 주세요.
              </p>
              <div className="chat-acts">
                <button type="button" className="btn-line" onClick={() => open(openAppInfo)}>
                  앱 정보 열기 ↗
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {st.on && st.granted && (
        <>
          <p className="hint">켜져 있어요. 고른 앱의 알림 가운데 날짜, 시각, 마감이 들어간 메시지만 이 폰에 잠깐 담았다가, Tachyon을 열면 일정과 할 일 후보로 보여요. 나머지 메시지는 바로 버려요.</p>
          <div className="field">
            <span>읽을 앱</span>
            <span className="chat-apps" role="group" aria-label="읽을 앱">
              {Object.entries(APP_NAMES).map(([k, name]) => (
                <button key={k} type="button" className="chip-btn" aria-pressed={st.apps.includes(k)} disabled={busy} onClick={() => toggleApp(k)}>
                  {name}
                </button>
              ))}
            </span>
          </div>
          <Seg label="찾으면 알림(개수만, 내용은 안 보여요)" value={st.notify} busy={busy} onChange={(on) => on !== st.notify && turnNotify(on)} />
          {st.count > 0 && <p className="hint num">지금 담아 둔 메시지 {st.count}개. Tachyon을 다시 열면 일정 후보로 보여요.</p>}
          <p className="hint">
            카톡 설정 → 알림 → 알림 표시에서 알림 내용이 ‘이름 + 메시지’여야 읽을 수 있어요. 알림을 끈 방, 보고 있던 방, 내가 보낸 메시지는 읽지 못해요.
          </p>
        </>
      )}
      {!st.on && st.granted && (
        <p className="hint">
          폰 설정의 알림 접근도 끄려면{' '}
          <button type="button" className="btn-text" onClick={() => open(openAccess)}>
            알림 접근 설정 ↗
          </button>
        </p>
      )}
      {note && (
        <p className="hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
