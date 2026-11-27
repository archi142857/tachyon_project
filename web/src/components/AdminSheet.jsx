// 개발자 보기(사람 11-13 01:03 "유저들 활동 기록을 수집해서 개발자들이 볼 수 있는 화면", 쪽지 컨셉 261113-0104 · 서버 0123 · 컨셉 0334).
// GET /api/admin/summary?days=N(서버 worker/11_admin.js) — 사람을 알 수 없는 합계만 온다. 개발자가 아니면 404.
// 열 때와 기간을 바꿀 때, '다시 불러오기'를 누를 때만 받는다(개발자는 한 번에 D1 몇천 줄 — 자동 새로고침 없음).
// 받으면 이 기기에 표시를 남겨 메뉴에 '개발자 보기'가 보인다(api.js adminSeen). 처음은 숨은 주소 /?admin, 예시는 ?example&admin.
// 행동 이름(action)은 서버 log 이름 그대로 둔다 — 개발자가 코드에서 찾는 이름이라서.
import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { Pick } from './MeSheet.jsx';
import Sheet from './Sheet.jsx';

const DAYS = [
  [7, '7일'],
  [14, '14일'],
  [30, '30일'],
];
const n = (x) => (typeof x === 'number' ? x.toLocaleString('ko-KR') : '?');
const md = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
// '11월 15일~28일', 달이 바뀌면 '11월 30일~12월 6일'(time.js weekTitle과 같은 꼴)
const range = (from, to) => (from.slice(5, 7) === to.slice(5, 7) ? `${md(from)}~${Number(to.slice(8, 10))}일` : `${md(from)}~${md(to)}`);
const usd = (x) => (typeof x === 'number' ? `$${x.toFixed(2)}` : '?');

function Bar({ value, max }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return <span className="admin-bar" style={{ width: `${pct}%` }} aria-hidden="true" />;
}

export default function AdminSheet({ onClose }) {
  const [days, setDays] = useState(14);
  const [tick, setTick] = useState(0);
  const [r, setR] = useState(undefined); // undefined = 불러오는 중, null = 못 받음, 'no' = 개발자가 아님

  useEffect(() => {
    let live = true;
    setR(undefined);
    api.getAdminSummary(days).then(
      (got) => live && setR(got),
      (err) => live && setR(err?.status === 404 ? 'no' : null),
    );
    return () => {
      live = false;
    };
  }, [days, tick]);

  return (
    <Sheet title="개발자 보기" onClose={onClose} front>
      <AdminView r={r} days={days} onDays={setDays} onReload={() => setTick((t) => t + 1)} />
    </Sheet>
  );
}

// 받은 합계를 그리는 쪽(시험에서 바로 그린다). r: undefined = 불러오는 중, null = 못 받음, 'no' = 개발자가 아님
export function AdminView({ r, days, onDays, onReload }) {
  const ok = r && r !== 'no';
  const maxUsers = ok ? Math.max(0, ...(r.daily ?? []).map((d) => d.users)) : 0;
  const maxAct = ok ? Math.max(0, ...(r.actions ?? []).map((a) => a.total)) : 0;
  return (
    <div className="admin">
      {r === 'no' && <p className="hint">개발자 계정으로 로그인했을 때만 볼 수 있어요</p>}
      {r !== 'no' && <Pick label="기간" items={DAYS} value={days} onChange={onDays} />}
      {r === undefined && <p className="hint">불러오는 중</p>}
      {r === null && (
        <p className="error" role="alert">
          합계를 불러오지 못했어요. 잠시 후 다시 시도해 주세요
        </p>
      )}
      {ok && (
        <>
          <p className="hint num">
            {r.example ? '예시 합계 · ' : ''}
            {range(r.from, r.to)} · 쓴 사람 {n(r.activeUsers)}명 · 사람을 알 수 없는 합계만
          </p>

          <h3>날마다 쓴 사람</h3>
          <div className="admin-scroll" tabIndex={0} role="region" aria-label="날마다 쓴 사람 표">
            <table className="admin-table num">
              <thead>
                <tr>
                  <th scope="col">날짜</th>
                  <th scope="col">쓴 사람</th>
                  <th scope="col" className="admin-bar-cell">
                    <span className="sr-only">막대</span>
                  </th>
                  <th scope="col">새 사용자</th>
                  <th scope="col">메모</th>
                  <th scope="col">기록</th>
                </tr>
              </thead>
              <tbody>
                {(r.daily ?? []).map((d) => (
                  <tr key={d.day}>
                    <td>{md(d.day)}</td>
                    <td>{n(d.users)}</td>
                    <td className="admin-bar-cell">
                      <Bar value={d.users} max={maxUsers} />
                    </td>
                    <td>{n(d.newUsers)}</td>
                    <td>{n(d.memos)}</td>
                    <td>{n(d.actions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>기능별 횟수</h3>
          {r.actions?.length ? (
            <table className="admin-table num">
              <thead>
                <tr>
                  <th scope="col">기능</th>
                  <th scope="col" className="admin-bar-cell">
                    <span className="sr-only">막대</span>
                  </th>
                  <th scope="col">횟수</th>
                </tr>
              </thead>
              <tbody>
                {r.actions.map((a) => (
                  <tr key={a.action}>
                    <td className="admin-code">{a.action}</td>
                    <td className="admin-bar-cell">
                      <Bar value={a.total} max={maxAct} />
                    </td>
                    <td>{n(a.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="hint">기록이 없어요</p>
          )}

          <h3>메모 팝업</h3>
          <p className="admin-line num">
            남은 메모 {n(r.popup?.memos)} · 저장 {n(r.popup?.saved)} · 고침 {n(r.popup?.edited)} · 메모로만 {n(r.popup?.cancelled)}
          </p>

          <h3>AI 호출</h3>
          <p className="admin-line num">
            호출 {n(r.ai?.calls)}번 · 실패 {n(r.ai?.failures)}번 · 입력 토큰 {n(r.ai?.input)} · 출력 토큰 {n(r.ai?.output)} · 비용 {usd(r.ai?.costUsd)}(어림)
          </p>
          {(r.ai?.byModel ?? []).length > 0 && (
            <div className="admin-scroll" tabIndex={0} role="region" aria-label="모델별 AI 호출 표">
              <table className="admin-table num">
                <thead>
                  <tr>
                    <th scope="col">모델</th>
                    <th scope="col">쓰임</th>
                    <th scope="col">호출</th>
                    <th scope="col">평균 시간</th>
                    <th scope="col">비용</th>
                  </tr>
                </thead>
                <tbody>
                  {r.ai.byModel.map((x) => (
                    <tr key={`${x.model}-${x.use}`}>
                      <td className="admin-code">{x.model}</td>
                      <td className="admin-code">{x.use}</td>
                      <td>{n(x.calls)}</td>
                      <td>{x.avgMs == null ? '?' : `${n(x.avgMs)}ms`}</td>
                      <td>{usd(x.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>불러오기와 오류</h3>
          <ul className="admin-list num">
            <li>
              캘린더 주소 성공 {n(r.collect?.ics?.ok)}번 · 실패 {n(r.collect?.ics?.fail)}번
            </li>
            <li>
              eTL 성공 {n(r.collect?.etl?.ok)}번 · 실패 {n(r.collect?.etl?.fail)}번
            </li>
            <li>폰 캘린더 {n(r.collect?.device)}번</li>
            <li>
              밤 정리 {n(r.collect?.night?.ok)}번 · 실패 {n(r.collect?.night?.fail)}번
            </li>
            <li>
              오류 보고 {n(r.errors?.reports)}번 · 의견 {n(r.errors?.feedback)}개
            </li>
          </ul>

          <h3>표마다 줄 수</h3>
          <p className="admin-line num">
            사용자 {n(r.tables?.users)} · 일정 {n(r.tables?.events)} · 할 일 {n(r.tables?.tasks)} · 메모 {n(r.tables?.memos)} · 기록 {n(r.tables?.log_about)}쯤
          </p>
          <p className="hint num">이번에 읽은 줄 {n(r.rowsRead)}</p>
        </>
      )}
      {r !== undefined && r !== 'no' && (
        <div className="sheet-actions">
          <button type="button" className="btn-text" onClick={onReload}>
            다시 불러오기
          </button>
        </div>
      )}
    </div>
  );
}
