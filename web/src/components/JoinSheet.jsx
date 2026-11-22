// 초대 링크(…/?join=<code>)를 열고 로그인하면 뜨는 창: 미리 보기 → '받기'(서버 10_together.js).
// 404(없는 링크) · 410(기한 지남)은 화면 글, 그 밖은 서버 문장. 내가 만든 링크는 미리 보기의 mine으로 '받기'를 막는다.
// 인터넷 · 서버 탓으로 미리 보기를 못 열면 '다시 시도'(창을 닫으면 링크를 다시 열어야 한다).
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import Sheet from './Sheet.jsx';

// 미리 보기 · 받기가 같은 말로: 404 · 410은 화면 글, 그 밖은 서버 문장
const whyNot = (err, fallback) => (err.status === 410 ? '기한이 지난 초대 링크예요. 새 링크를 받아 주세요' : err.status === 404 ? '초대 링크를 찾을 수 없어요. 보낸 사람에게 새 링크를 받아 주세요' : err.message || fallback);

export default function JoinSheet({ code, onClose, onJoined }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false); // 미리 보기를 인터넷 · 서버 탓으로 못 열었다(없는 · 지난 · 예시 링크는 다시 해도 같다)
  const [tries, setTries] = useState(0); // '다시 시도'마다 하나씩 — 미리 보기를 다시 받는다
  const [dead, setDead] = useState(false); // 받기가 다시 해도 같은 까닭으로 안 됨(없어진 · 지난 링크, 인원 · 그룹 수 한도)
  useEffect(() => {
    api.previewJoin(code).then(setInfo, (err) => {
      setError(whyNot(err, '초대 링크를 열지 못했어요. 잠시 후 다시 시도해 주세요'));
      setRetry(![400, 404, 410].includes(err.status));
    });
  }, [code, tries]);

  async function accept() {
    setBusy(true);
    try {
      const res = await api.acceptJoin(code);
      const text = res.kind === 'group' ? (res.already ? `이미 그룹 ‘${res.group.name}’에 들어가 있어요` : `그룹 ‘${res.group.name}’에 들어왔어요`) : res.already ? `이미 ${res.friend.name}님과 친구예요` : `${res.friend.name}님과 친구가 됐어요`;
      onJoined(text, res.kind === 'group' ? res.group.id : null); // 그룹이면 '같이' 쪽이 그 그룹을 바로 연다
    } catch (err) {
      setError(whyNot(err, '받지 못했어요. 잠시 후 다시 시도해 주세요'));
      setDead([400, 404, 409, 410].includes(err.status));
      setBusy(false);
    }
  }

  const what = info && (info.kind === 'group' ? `그룹 ‘${info.group?.name}’(${info.group?.members}명)에 초대했어요` : '친구 초대를 보냈어요');
  const from = info?.from?.name && info.from.name !== '이름 없음' ? `${info.from.name}님이` : '누군가'; // 서버는 이름이 비면 '이름 없음'을 준다
  return (
    <Sheet title="초대 받기" onClose={onClose} front>
      <div className="form-grid">
        {!info && !error && <p className="hint">초대 링크를 살펴보는 중…</p>}
        {info && (
          <p style={{ fontSize: 16, lineHeight: '24px' }}>
            {from} {what}
          </p>
        )}
        {info?.mine && <p className="hint">내가 만든 링크예요. 다른 사람에게 보내 주세요.</p>}
        {info && !info.mine && <p className="hint">받으면 서로 '같이' 쪽에서 보이고, 모임 시간표에는 내 일정이 이름 없이 '바쁨'으로만 보여요.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-text quiet" onClick={onClose}>
          닫기
        </button>
        {retry ? (
          <button type="button" className="btn" onClick={() => (setError(null), setRetry(false), setTries((n) => n + 1))}>
            다시 시도
          </button>
        ) : (
          <button type="button" className="btn" disabled={!info || info.mine || busy || dead} onClick={accept}>
            {busy ? '받는 중…' : '받기'}
          </button>
        )}
      </div>
    </Sheet>
  );
}
