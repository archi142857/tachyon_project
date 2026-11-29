// PC eTL 북마크의 작은 창(/?etl-link, 11-23 사람 "북마크 누르니까 원래 etl이었던 창이 타키온으로 바뀌는데,, 이거 수정해줘").
// eTL 창의 북마크(etlToken.js bookmarklet)가 이 창을 열고, 이 창이 준비됐다고 알리면 토큰 · eTL 캘린더 주소를 보낸다.
// 이 창은 Tachyon 주소라 로그인(쿠키)이 그대로 → 여기서 바로 연결하고(api.connectEtl, EtlSheet와 같은 길) 열린 Tachyon 탭들에
// 알린 뒤(announceEtlLinked) 저절로 닫힌다. eTL 탭은 그대로 있고 결과는 그 탭 오른쪽 위 알림으로도 간다.
// 받는 것: eTL 주소(origin)에서, 이 창을 연 바로 그 창(opener)이 보낸 것만 — 다른 사이트가 이 창을 열어도 아무것도 넣지 못한다.
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { ETL_ORIGIN, announceEtlLinked, giftFrom, linkText } from '../etlToken.js';
import Logo from './Logo.jsx';

const CLOSE_MS = 1600; // 연결됐다는 글을 잠깐 보이고 닫는다(eTL 탭 알림에도 같은 글이 남는다)

// 토큰이면 연결(서버가 eTL 캘린더도 같이), 토큰 없이 캘린더 주소만 오면 캘린더만 — EtlSheet connectGift와 같다
async function connect(g) {
  if (g.token) return linkText(await api.connectEtl(g.token));
  const x = (await api.saveFeeds({ etl: g.ics })).results?.[0]; // 주소가 안 열리면 200에 saved: false
  if (!x?.saved) throw new Error(x?.error || 'eTL 캘린더를 연결하지 못했어요. Tachyon eTL 연결 창의 ‘직접 토큰 넣기’로 해 주세요');
  return '✓ eTL 캘린더를 Tachyon에 연결했어요. 과제, 공지, 강의자료는 eTL 연결 창의 ‘직접 토큰 넣기’로 연결해 주세요';
}

function errorText(err) {
  if (err?.status === 401) return 'Tachyon에 로그인돼 있지 않아요. Tachyon을 열어 로그인한 뒤 eTL 창에서 다시 눌러 주세요';
  return err?.message || 'eTL을 연결하지 못했어요. 잠시 후 다시 눌러 주세요';
}

export default function EtlLink() {
  const [view, setView] = useState({ state: 'wait' }); // wait → busy → ok | error

  useEffect(() => {
    const from = window.opener;
    if (!from) {
      setView({ state: 'error', text: 'eTL 창의 북마크바에서 ‘Tachyon eTL 연결’을 누르면 열리는 창이에요.' });
      return undefined;
    }
    let used = false; // 한 번만(북마크를 두 번 눌러도 토큰 하나로만 연결)
    let closer = 0;
    const tell = (ok, text) => from.postMessage({ tachyonEtlDone: 1, ok, text }, ETL_ORIGIN);
    const got = async (e) => {
      if (used || e.origin !== ETL_ORIGIN || e.source !== from) return;
      const g = giftFrom(e.data);
      if (!g) return;
      used = true;
      setView({ state: 'busy' });
      try {
        const text = await connect(g);
        announceEtlLinked();
        setView({ state: 'ok', text });
        tell(true, text);
        closer = setTimeout(() => window.close(), CLOSE_MS);
      } catch (err) {
        const text = errorText(err);
        setView({ state: 'error', text });
        tell(false, text);
      }
    };
    window.addEventListener('message', got);
    from.postMessage({ tachyonEtlReady: 1 }, ETL_ORIGIN); // 연 창이 eTL이 아니면 닿지 않는다
    return () => {
      window.removeEventListener('message', got);
      clearTimeout(closer);
    };
  }, []);

  return (
    <main className="etl-link">
      <Logo height={28} />
      <h1>eTL 연결</h1>
      {view.state === 'wait' && (
        <p className="hint" role="status">
          eTL에서 불러오는 중
        </p>
      )}
      {view.state === 'busy' && (
        <p className="hint" role="status">
          연결하고 과제, 공지, 강의자료를 불러오는 중이에요. 조금 걸려요
        </p>
      )}
      {view.state === 'ok' && (
        <>
          <p className="etl-link-ok" role="status">
            {view.text}
          </p>
          <p className="hint">이 창은 자동으로 닫혀요. 열어 둔 Tachyon 탭에도 바로 보여요.</p>
        </>
      )}
      {view.state === 'error' && (
        <>
          <p className="error" role="alert">
            {view.text}
          </p>
          <div className="sheet-actions">
            <a className="btn-line" href="/" target="_blank" rel="noopener noreferrer">
              Tachyon 열기
            </a>
            <button type="button" className="btn" onClick={() => window.close()}>
              닫기
            </button>
          </div>
        </>
      )}
    </main>
  );
}
