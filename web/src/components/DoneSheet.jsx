// 끝낸 일: 체크해서 사라진 할 일이 끝낸 날짜와 함께 남는 곳(할 일 페이지 머리 · 내 설정 → 끝낸 일). 체크를 풀면 할 일로 돌아간다.
// eTL에 제출한 과제는 풀어도 다음 eTL 받기에서 다시 끝냄이 된다(worker/9_etl.js — eTL이 원본) — 그렇다고 한 줄 알린다.
import { useCallback, useEffect, useState } from 'react';
import * as api from '../api.js';
import { dayLabel } from '../time.js';
import Sheet from './Sheet.jsx';

// 오프라인 · 서버 한도(503)는 api.js가 만든 어디서나 같은 글 그대로
const said = (err) => (err.offline || err.status === 503 ? err.message : null);

export default function DoneSheet({ now, onClose, onUndone }) {
  const [tasks, setTasks] = useState(null); // null = 불러오는 중
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState([]); // 되돌리는 중인 할 일 id(응답 전에 또 누르면 요청 · 스낵바가 두 번 갔음)

  // 못 받으면 글 아래 [다시 시도](다른 받기 실패와 같게)
  const load = useCallback(() => {
    setError(null);
    api
      .getDoneTasks()
      .then((r) => setTasks(r.tasks))
      .catch((err) => setError(said(err) || '끝낸 일을 불러오지 못했어요. 잠시 후 다시 시도해 주세요'));
  }, []);
  useEffect(load, [load]);

  async function undo(task) {
    if (busy.includes(task.id)) return;
    setBusy((ids) => [...ids, task.id]);
    setError(null);
    try {
      await api.setTaskDone(task.id, false);
      setTasks((list) => list.filter((t) => t.id !== task.id));
      onUndone(task);
    } catch (err) {
      setError(said(err) || '되돌리지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy((ids) => ids.filter((id) => id !== task.id));
    }
  }

  return (
    <Sheet title="끝낸 일" onClose={onClose}>
      <div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {tasks === null && error && (
          <button type="button" className="btn-text" onClick={load}>
            다시 시도
          </button>
        )}
        {tasks === null && !error && <p className="hint">불러오는 중…</p>}
        {tasks?.length === 0 && <p className="hint">아직 끝낸 일이 없어요</p>}
        {tasks?.length > 0 && <p className="hint">체크를 풀면 할 일로 돌아가요</p>}
        {tasks?.some((t) => t.source === 'etl') && <p className="hint">eTL에 제출한 과제는 체크를 풀어도 eTL이 곧 다시 끝냄으로 알려 와요</p>}
        {tasks?.map((task) => (
          <div className="task done" key={task.id}>
            <input type="checkbox" aria-label={`${task.title} 되돌리기`} checked disabled={busy.includes(task.id)} onChange={() => undo(task)} />
            <span className="body">
              <span className="title">{task.title}</span>
              <span className="meta num">{task.done_at ? `${dayLabel(task.done_at, now)} 끝냄` : '끝냄'}</span>
            </span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
