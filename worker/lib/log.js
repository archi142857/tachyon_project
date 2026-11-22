// log 표 기록 (담당: 서버 세션)
//
// 측정(공모전 수치)과 실패 기록에 쓴다. 기록이 실패해도 본 작업은 멈추지 않는다.
// detail에는 개수·종류 같은 짧은 정보만 넣는다. 주소·토큰·일정 내용은 넣지 않는다.

import { kstIso } from './time.js';

/** batch에 끼워 넣을 수 있게 문장만 만든다. */
export function logStatement(env, userId, action, detail = null) {
  return env.DB.prepare('INSERT INTO log (user_id, action, detail, at) VALUES (?, ?, ?, ?)').bind(
    userId ?? null,
    action,
    detail == null ? null : packDetail(detail),
    kstIso(),
  );
}

/** detail을 1000자 안의 올바른 JSON으로(길면 글 칸을 줄인다 — 중간에 잘린 JSON을 남기지 않게) */
export function packDetail(detail) {
  let text = JSON.stringify(detail);
  if (text.length <= 1000) return text;
  const short = Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v]));
  text = JSON.stringify(short);
  return text.length <= 1000 ? text : JSON.stringify({ cut: true, keys: Object.keys(detail).slice(0, 20) });
}

export async function logAction(env, userId, action, detail = null) {
  try {
    await logStatement(env, userId, action, detail).run();
  } catch (err) {
    console.error('log 기록 실패', action, err && err.message);
  }
}

/** 서버 오류를 6_feedback.js(오류 자동 보고)에 넘긴다(index.js · 1_login.js). 응답은 기다리지 않고, 보고가 실패해도 원래 응답은 그대로. */
export function reportLater(env, ctx, err, info) {
  const job = import('../6_feedback.js').then((feedback) => feedback.reportServerError(env, err, info)).catch(() => {});
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
}
