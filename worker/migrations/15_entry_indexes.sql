-- 학번 칸 + 색인 넷(11-28, 사람 '다 적용해') — 있던 원격 D1에 한 번 넣는다:
--   npx wrangler d1 execute tachyon --remote --file worker/migrations/15_entry_indexes.sql
-- 새 DB는 schema.sql에 같은 것이 들어 있다.
-- 학번: 예전 화면은 학번을 그해 학년으로 바꿔 year에만 넣어, 해가 바뀌면 보이는 학번이 1씩 밀렸다.
-- 지금까지의 year는 모두 2026 학년도(3월~)에 넣은 것이라 학번 = 2026 - 학년 + 1.
ALTER TABLE users ADD COLUMN entry INTEGER;
UPDATE users SET entry = 2026 - year + 1 WHERE year IS NOT NULL AND entry IS NULL;
CREATE INDEX IF NOT EXISTS tasks_open_due ON tasks (user_id, due) WHERE done = 0 AND due IS NOT NULL;
CREATE INDEX IF NOT EXISTS memos_user ON memos (user_id, handled, id);
CREATE INDEX IF NOT EXISTS log_user_action_at ON log (user_id, action, at);
CREATE INDEX IF NOT EXISTS feeds_due ON feeds (last_try_at);
