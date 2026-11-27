// 시험용 가짜 R2(Map 위에): get → { text() } · put · delete(열쇠 하나 또는 여럿) · list({ prefix }). puts = 쓴 횟수.
// 17_news.test.js · 9_etl.test.js가 쓴다. 다른 세션 시험도 가져다 써도 된다.

export function fakeR2() {
  const store = new Map();
  const r2 = {
    store,
    puts: 0,
    async get(key) {
      return store.has(key) ? { text: async () => store.get(key) } : null;
    },
    async put(key, value) {
      r2.puts++;
      store.set(key, String(value));
    },
    async delete(keys) {
      for (const k of [].concat(keys)) store.delete(k);
    },
    async list({ prefix = '' } = {}) {
      return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
  };
  return r2;
}
