// 테스트용 가짜 D1: Node 내장 SQLite(node:sqlite, Node 22.13 이상) 위에 D1과 같은 모양
// (prepare → bind → first · all · run, batch)을 씌운다. 표는 저장소 맨 위 schema.sql을 그대로 읽어 만든다.
// → schema.sql이 바뀌면 테스트가 바로 알려 준다. 다른 세션 테스트도 가져다 써도 된다.
// AI 시험이 같이 쓰는 가짜 fetch(withFetch) · Claude 답(aiReply)도 여기 한 곳에 둔다.

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(new URL("../../../schema.sql", import.meta.url), "utf8"));
  return {
    prepare: (sql) => statement(db, sql, []),
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const out = statements.map((s) => s.runNow());
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    sqlite: db, // 테스트에서 바로 들여다볼 때
  };
}

function statement(db, sql, params) {
  const plain = (row) => (row ? { ...row } : row);
  const returnsRows = /^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql);
  // 실제 D1처럼 SELECT · RETURNING에도 meta를 준다. rows_read는 대략값(실제 D1은 훑은 줄 수, 여기서는 돌려준 줄 수)
  const writes = /\breturning\b/i.test(sql);
  const rowsMeta = (rows) => ({ changes: writes ? rows.length : 0, rows_read: rows.length, rows_written: writes ? rows.length : 0 });
  return {
    bind: (...args) => {
      // 실제 D1처럼 undefined는 받지 않는다(빠진 칸을 그대로 bind하면 배포 뒤에만 500) → 부르는 쪽에서 ?? null
      if (args.includes(undefined)) throw new Error(`D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined' (가짜 D1: ${sql.trim().slice(0, 60)})`);
      return statement(db, sql, args.map((v) => (typeof v === "boolean" ? Number(v) : v)));
    },
    async first(column) {
      const row = plain(db.prepare(sql).get(...params));
      if (row == null) return null;
      if (column && !(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`); // 실제 D1과 같게
      return column ? row[column] : row;
    },
    async all() {
      const results = db.prepare(sql).all(...params).map(plain);
      return { results, success: true, meta: rowsMeta(results) };
    },
    async run() {
      return this.runNow();
    },
    runNow() {
      const st = db.prepare(sql);
      if (returnsRows) {
        const results = st.all(...params).map(plain);
        return { results, success: true, meta: rowsMeta(results) };
      }
      const r = st.run(...params);
      return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid), rows_written: Number(r.changes) } };
    },
  };
}

/** 테스트용 사용자 한 명 넣기 (지어낸 값) → users 행 전체. helpers/server.js addTestUser도 이것을 쓴다 */
export function addUser(d1, { email = "tester@example.com", googleSub = "sub-test", name = "예시 학생" } = {}) {
  return { ...d1.sqlite.prepare("INSERT INTO users (google_sub, email, name) VALUES (?, ?, ?) RETURNING *").get(googleSub, email, name) };
}

/** ctx.waitUntil로 넘긴 일을 모았다가 기다린다 */
export function fakeCtx() {
  const pending = [];
  return { waitUntil: (p) => pending.push(p), settle: () => Promise.all(pending) };
}

/** fn이 도는 동안만 전역 fetch를 fake로 바꾼다(끝나거나 던져도 되돌림) */
export async function withFetch(fake, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

/** 가짜 Claude API 답: answer 도구를 input으로 한 번 부른 모양(usage는 지어낸 수, 어느 시험도 보지 않음) */
export function aiReply(input, model = "claude-sonnet-5-5") {
  return new Response(
    JSON.stringify({ model, stop_reason: "tool_use", content: [{ type: "tool_use", name: "answer", input }], usage: { input_tokens: 900, output_tokens: 150 } }),
    { status: 200 },
  );
}
