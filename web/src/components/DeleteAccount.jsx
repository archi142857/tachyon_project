// 계정 지우기: 메뉴의 '계정 지우기' 창과 설정 화면 맨 아래에 같은 것이 들어간다.
// 되돌릴 수 없으니 두 번 눌러야 지운다. 지운 뒤에는 로그인 화면으로(onDeleted).
import { useEffect, useRef, useState } from 'react';
import { deleteAccount } from '../api.js';

export default function DeleteAccount({ example, heading = false, onDeleted }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const sureAt = useRef(0);

  // 한 번 누른 상태는 8초 뒤 풀린다(오래 떠 있는 설정 화면에서 나중에 한 번만 눌러 지우지 않게)
  useEffect(() => {
    if (!sure) return undefined;
    const t = setTimeout(() => setSure(false), 8000);
    return () => clearTimeout(t);
  }, [sure]);

  async function run() {
    if (!sure) {
      sureAt.current = Date.now();
      setSure(true);
      return;
    }
    if (Date.now() - sureAt.current < 700) return; // 더블클릭 · 두 번 톡은 한 번으로 친다(바뀐 글을 읽기 전에 지우지 않게)
    setBusy(true);
    setError(null);
    try {
      const res = await deleteAccount();
      onDeleted(res?.example, res?.gcalLeft); // gcalLeft = 구글에 Tachyon 일정이 남았을 수 있음 → 로그인 화면이 직접 지우라고 알린다
    } catch (err) {
      setError(err.message || '계정을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요');
      setBusy(false);
    }
  }

  return (
    <div className="form-grid">
      {heading && <h2 id="delete-account">계정 삭제</h2>}
      <p className="hint">Tachyon에 있는 일정, 할 일, 메모, 브리핑, 기록, 공부방, 시간표 사진, 내 캘린더 주소와 eTL, 구글 캘린더, AI 앱 연결을 바로 모두 삭제하고 로그아웃해요. 친구를 모두 끊고 그룹에서도 나가요. 내가 방장인 그룹은 다른 멤버가 방장을 맡아요. 되돌릴 수 없어요.</p>
      {example && <p className="hint">예시에서는 아무것도 삭제하지 않고 예시만 끝나요</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {/* Enter를 누르고 있어 되풀이되는 입력은 막는다(누르고 있기 한 번에 지우지 않게) */}
      <button type="button" className="btn-text danger" style={{ justifySelf: 'start' }} disabled={busy} onClick={run} onKeyDown={(e) => e.repeat && e.preventDefault()}>
        {busy ? '삭제하는 중' : sure ? '한 번 더 누르면 모두 삭제해요' : '계정 삭제'}
      </button>
      <p className="sr-only" role="status">
        {sure && !busy ? '한 번 더 누르면 모두 삭제해요' : ''}
      </p>
    </div>
  );
}
