// 개발자 보기(AdminSheet.jsx)의 예시 합계 — 주소 끝 ?example&admin. 서버 worker/11_admin.js summary()와 같은 모양에 지어낸 수.
// 서버도 사람 번호 · 이름 · 이메일 · 메모 글은 보내지 않으니 여기도 합계만 둔다. 같은 날이면 늘 같은 수(날 순서로 정한다).
const DAY_MS = 86400000;
const kstDay = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const wave = (i, base, amp) => Math.max(0, Math.round(base + amp * Math.sin(i * 1.3) + (i % 3)));

// [행동 이름, 크기]: 서버 log의 action 이름 그대로(개발자가 보는 쪽이라 이름을 바꾸지 않는다)
const ACTIONS = [
  ['ics_sync', 9],
  ['etl_sync', 6],
  ['popup_save', 4],
  ['task_done', 4],
  ['device_sync', 3],
  ['login', 2],
  ['popup_edit', 1],
  ['popup_cancel', 1],
  ['ai_tool', 1],
  ['night_run', 1],
  ['feedback', 0],
];

export function exampleAdmin(days = 14, now = Date.now()) {
  const list = Array.from({ length: days }, (_, i) => kstDay(now - (days - 1 - i) * DAY_MS));
  const daily = list.map((day, i) => ({ day, users: wave(i, 6, 3), newUsers: i % 4 === 0 ? 1 : 0, memos: wave(i, 14, 6), actions: wave(i, 40, 15) }));
  const actions = ACTIONS.map(([action, k], n) => {
    const per = Object.fromEntries(list.map((d, i) => [d, k ? wave(i + n, k * 2, k) : i % 5 === 0 ? 1 : 0]));
    return { action, total: Object.values(per).reduce((a, b) => a + b, 0), days: per };
  }).sort((a, b) => b.total - a.total);
  const total = (name) => actions.find((a) => a.action === name)?.total ?? 0;
  const byModel = [
    { model: 'claude-haiku-5-5', use: 'memo', calls: 12 * days, avgMs: 1400, input: 9000 * days, output: 1300 * days },
    { model: 'claude-sonnet-5-5', use: 'night', calls: 2 * days, avgMs: 9800, input: 26000 * days, output: 4200 * days },
  ].map((x) => ({ ...x, costUsd: Math.round(((x.input * (x.model.includes('haiku') ? 0.1 : 2) + x.output * (x.model.includes('haiku') ? 0.5 : 10)) / 1e6) * 10000) / 10000 }));
  return {
    ok: true,
    example: true,
    from: list[0],
    to: list.at(-1),
    days,
    activeUsers: Math.max(...daily.map((d) => d.users)) + 3,
    daily,
    actions,
    popup: { memos: daily.reduce((s, d) => s + d.memos, 0), saved: total('popup_save'), edited: total('popup_edit'), cancelled: total('popup_cancel') },
    ai: {
      calls: byModel.reduce((s, x) => s + x.calls, 0),
      failures: Math.round(days / 7),
      failuresByUse: { memo: Math.round(days / 7) },
      input: byModel.reduce((s, x) => s + x.input, 0),
      output: byModel.reduce((s, x) => s + x.output, 0),
      costUsd: Math.round(byModel.reduce((s, x) => s + x.costUsd, 0) * 10000) / 10000,
      byModel,
    },
    collect: { ics: { ok: total('ics_sync'), fail: 2 }, etl: { ok: total('etl_sync'), fail: 1 }, device: total('device_sync'), night: { ok: total('night_run'), fail: 0 } },
    errors: { reports: 3, feedback: total('feedback') },
    tables: { users: 18, events: 640, tasks: 212, memos: 480, log_about: 5200 },
    rowsRead: 2400 + days * 160,
  };
}
