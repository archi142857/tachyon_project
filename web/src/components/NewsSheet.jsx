// 최근 eTL 소식 창(11-27, news.js): 서버가 eTL을 받을 때 적은 소식(최근 60개)을 새 것부터. 열면 모두 본 것으로 적는다.
// 열리는 곳: 대시보드 알림 줄 'eTL 새 소식 N개 · 보기', 내 설정 '최근 eTL 소식 보기'. eTL 화면 주소가 있으면 'eTL에서 보기 ↗'(로그인해야 열림).
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { openOutside } from '../native.js';
import { markSeen, newsText, seenNews, whenText } from '../news.js';
import Sheet from './Sheet.jsx';

export default function NewsSheet({ onClose }) {
  const [r, setR] = useState(undefined); // undefined = 받는 중, null = 못 받음
  const [seen] = useState(seenNews);

  useEffect(() => {
    let live = true;
    api.getNews(0).then(
      (got) => {
        if (!live) return;
        setR(got);
        markSeen(got.last);
      },
      () => live && setR(null),
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <Sheet title="최근 eTL 소식" onClose={onClose} front>
      {r === undefined && <p className="hint">불러오는 중…</p>}
      {r === null && <p className="hint">소식을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
      {r && !r.etl && <p className="hint">eTL을 연결하면 새 과제 · 마감 바뀜 · 제출 확인 · 성적 · 공지 · 강의자료 소식이 여기에 모여요.</p>}
      {r && r.etl && !r.news.length && <p className="hint">아직 새 소식이 없어요. eTL을 한 시간쯤마다 확인해요.</p>}
      {r && r.news.length > 0 && (
        <ul className="news-list">
          {[...r.news].reverse().map((n) => {
            const { title, body } = newsText(n);
            return (
              <li key={n.id} className={seen !== null && n.id > seen ? 'news-item new' : 'news-item'}>
                <p className="news-head">{title}</p>
                <p className="news-body">{body}</p>
                <p className="news-meta num">
                  {whenText(n.at)}에 찾음
                  {n.url && (
                    <>
                      {' · '}
                      <button type="button" className="btn-text" onClick={() => openOutside(n.url)}>
                        eTL에서 보기 ↗
                      </button>
                    </>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <p className="hint">알림으로 받을 것은 ☰ 메뉴 → 알림 → ‘eTL 새 소식 알림’에서 골라요.</p>
    </Sheet>
  );
}
