// 시험용 가짜 R2(Map 위에): get → { text(), body, httpMetadata } · put(열쇠, 글 또는 바이트, { httpMetadata }) · delete(열쇠 하나 또는 여럿) · list({ prefix }) → 열쇠 · 크기 · httpMetadata. puts = 쓴 횟수.
// 17_news.test.js · 9_etl.test.js가 쓴다. 다른 세션 시험도 가져다 써도 된다.

export function fakeR2() {
  const store = new Map();
  const meta = new Map(); // 열쇠 → httpMetadata(3_memo_popup.js 메모 파일, 11-29)
  const isBytes = (v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v);
  const size = (v) => (isBytes(v) ? v.byteLength : String(v).length);
  const r2 = {
    store,
    puts: 0,
    async get(key) {
      if (!store.has(key)) return null;
      const v = store.get(key);
      return { text: async () => (isBytes(v) ? new TextDecoder().decode(v) : v), body: v, httpMetadata: meta.get(key) ?? {} };
    },
    async put(key, value, opts = {}) {
      r2.puts++;
      store.set(key, isBytes(value) ? value : String(value)); // 글은 글로, 파일(바이트)은 그대로
      meta.set(key, opts.httpMetadata ?? {});
    },
    async delete(keys) {
      for (const k of [].concat(keys)) store.delete(k), meta.delete(k);
    },
    async list({ prefix = '' } = {}) {
      return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: size(store.get(key)), httpMetadata: meta.get(key) ?? {} })), truncated: false };
    },
  };
  return r2;
}
