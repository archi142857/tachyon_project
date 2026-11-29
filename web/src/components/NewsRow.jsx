// 내 설정의 'eTL 새 소식 알림'(11-27, news.js · 서버 worker/17_news.js). 로그인한 모든 곳(앱 · 브라우저)에서 보인다.
//
// eTL이 연결돼 있지 않으면 한 줄 안내만. 켬 → 받을 종류(기본: 새 과제 · 마감 바뀜 · 제출 확인 · 안 낸 과제 · 성적)를 서버에 적고 이 기기에서 받을 길을 연다:
//   안드로이드 앱 = 폰 알림(30분쯤마다 확인) · 브라우저 = 웹 푸시(서버 준비 뒤 · 아이폰은 홈 화면 앱만) · 그 밖 = Tachyon을 열 때 'eTL 새 소식 N개'.
// '최근 소식 보기' = 소식 창(NewsSheet). 끔 → 종류를 비우고 이 기기의 받을 길을 닫는다.
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { DEFAULT_KINDS, KIND_CHIP, canNativeNews, iosNeedsHome, pushOnHere, pushSupported, turnNewsOff, turnNewsOn } from '../news.js';

const NO_PERM = '알림 권한이 꺼져 있어요. 폰이나 브라우저 설정 → 알림에서 Tachyon을 허용해 주세요';

// onEtl = eTL 연결 창 열기(연결 안 됐을 때 그 자리에서 바로, 11-29 50명 점검)
export default function NewsRow({ onNews, onEtl }) {
  const [st, setSt] = useState(null); // { kinds, etl, via, ready }, false = 못 받음
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    // here = 이 기기가 지금 받나(앱: 폰 알림 일이 켜짐 · 브라우저: 웹 푸시 받기가 있음) — 로그아웃했다 다시 들어오면 계정은 켬인데 이 기기는 꺼져 있다
    const native = canNativeNews() ? window.Capacitor.Plugins.TachyonNews.status().catch(() => null) : null;
    Promise.all([api.getNews(1e12), canNativeNews() || !pushSupported() ? null : api.getPushKey().catch(() => null), native ?? pushOnHere().catch(() => false)]).then(
      ([r, push, here]) => live && setSt({ kinds: r.kinds, etl: r.etl, ready: Boolean(push?.ready), here: native ? Boolean(here?.on) : here }),
      () => live && setSt(false),
    );
    return () => {
      live = false;
    };
  }, []);

  const apply = async (kinds) => {
    setBusy(true);
    setNote('');
    try {
      if (!kinds.length) {
        await turnNewsOff();
        setSt((s) => ({ ...s, kinds: [], here: false }));
        return;
      }
      const r = await turnNewsOn(kinds);
      setSt((s) => ({ ...s, kinds: r.kinds, here: r.via === 'app' || (r.via === 'push' && Boolean(r.perm)) }));
      if (r.perm === false) setNote(NO_PERM);
    } catch (e) {
      setNote(e?.message || '바꾸지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
    }
  };

  // 받는 중 · 못 받음도 한 줄(11-29 50명 점검: 서랍을 열면 아무것도 없었다)
  if (!st) return <p className="hint">{st === false ? 'eTL 새 소식 알림 설정을 불러오지 못했어요. 메뉴를 닫았다 다시 열어 주세요' : 'eTL 새 소식 알림 설정을 불러오는 중'}</p>;
  const on = st.kinds.length > 0;
  // 이 기기가 받을 수 있는데 지금 안 받는 때(다른 기기에서 켬 · 로그아웃했다 들어옴) → '이 기기에서도 받기'
  const canHere = canNativeNews() || (st.ready && !iosNeedsHome());
  const where = canNativeNews()
    ? st.here
      ? '이 폰으로 알려요. eTL은 한 시간쯤마다 확인해서, 새 소식은 늦으면 1시간 반쯤 뒤에 와요.'
      : '이 폰에서는 아직 알림을 받지 않아요.'
    : iosNeedsHome()
      ? '아이폰은 사파리 공유 → ‘홈 화면에 추가’로 연 Tachyon에서 알림을 받을 수 있어요. 지금은 Tachyon을 열 때 보여요.'
      : st.ready
        ? st.here
          ? '이 브라우저로 알려요'
          : '이 브라우저에서는 아직 알림을 받지 않아요.'
        : '브라우저 알림은 준비 중이에요. 지금은 Tachyon을 열 때 보여요. 안드로이드 앱에서는 폰 알림으로 받아요.';

  return (
    <div className="news-row">
      {!st.etl ? (
        <p className="hint">
          eTL 새 소식 알림(새 과제, 마감 바뀜, 제출 확인, 성적)은 eTL을 연결하면 켤 수 있어요
          {onEtl && (
            <button type="button" className="btn-line" onClick={onEtl}>
              eTL 연결
            </button>
          )}
        </p>
      ) : (
        <>
          <div className="field">
            <span>eTL 새 소식 알림</span>
            <span className="seg" role="group" aria-label="eTL 새 소식 알림">
              {[
                [false, '끔'],
                [true, '켬'],
              ].map(([k, text]) => (
                <button key={String(k)} type="button" aria-pressed={on === k} disabled={busy} onClick={() => k !== on && apply(k ? DEFAULT_KINDS : [])}>
                  {text}
                </button>
              ))}
            </span>
          </div>
          {!on && <p className="hint">켜면 새 과제, 마감이 바뀐 과제, 제출이 확인된 과제, 안 낸 과제, 나온 성적을 알려요. 점수는 알림에 보이지 않아요.</p>}
          {on && (
            <>
              <div className="field">
                <span>받을 것</span>
                <span className="chat-apps" role="group" aria-label="받을 것">
                  {Object.entries(KIND_CHIP).map(([k, name]) => (
                    <button
                      key={k}
                      type="button"
                      className="chip-btn"
                      aria-pressed={st.kinds.includes(k)}
                      disabled={busy}
                      onClick={() => apply(st.kinds.includes(k) ? st.kinds.filter((x) => x !== k) : [...st.kinds, k])}
                    >
                      {name}
                    </button>
                  ))}
                </span>
              </div>
              <p className="hint">{where}</p>
              {canHere && !st.here && (
                <div className="news-acts">
                  <button type="button" className="btn" disabled={busy} onClick={() => apply(st.kinds)}>
                    {canNativeNews() ? '이 폰에서도 받기' : '이 브라우저에서도 받기'}
                  </button>
                </div>
              )}
            </>
          )}
          {onNews && (
            <div className="news-acts">
              <button type="button" className="btn-line" onClick={onNews}>
                최근 eTL 소식 보기
              </button>
            </div>
          )}
        </>
      )}
      {note && (
        <p className="hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
