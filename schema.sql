-- Tachyon Project DB 표 (11-09 합의: 컨셉·서버·AI 세션 의견 반영)
-- 이 파일이 일을 나누는 경계다. 칸을 바꾸면 docs/tachyon/소통.md에 '알림'으로 남긴다.
-- 시각은 한국 시간 ISO 8601 글자 한 모양(2026-11-13T15:00:00+09:00) → 글자 비교로 정렬·기간 조회가 맞다(gcal 표의 ms 숫자 칸 셋만 예외).
--   ICS의 UTC(Z)·TZID 시각은 넣기 전에 +09:00로 바꾼다. 기본값도 같은 모양(KST)으로 만든다.
-- 종일 일정은 날짜만(2026-11-13), end는 ICS처럼 끝난 다음 날(11/12 하루 = 2026-11-12 ~ 2026-11-13).
-- 로컬: npm run db:local · Cloudflare: npm run db:remote

CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,           -- 가입 때 1_login.js가 정한다: 지운 계정의 번호는 다시 주지 않는다(log의 account_delete 줄로 셈)
  google_sub TEXT NOT NULL UNIQUE,        -- 구글 계정 고유 번호 (이메일은 바뀔 수 있어서 이걸로 찾는다)
  email      TEXT NOT NULL,
  name       TEXT,
  dept       TEXT,                        -- 학과
  year       INTEGER,                     -- 학년(저장한 해 기준). 화면에 보내는 학년은 entry로 그때그때 센다
  entry      INTEGER,                     -- 학번 = 입학 연도(2025). 11-28 추가: worker/migrations/15_entry_indexes.sql
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
  -- 로그인 세션은 표 없이 서명 쿠키(APP_SECRET HMAC, 30일) — worker/lib/auth.js
  -- eTL 토큰은 아래 etl 표(3단계, 11-10)
);

-- 캘린더 주소: 사용자 × 칸(etl·google·apple·naver)마다 한 줄. 담당 worker/2_collect_ics.js
CREATE TABLE IF NOT EXISTS feeds (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,              -- etl · google · apple · naver (= 거기서 온 events/tasks의 source)
  url         TEXT NOT NULL,              -- APP_SECRET으로 잠근 주소(naver는 아이디·비밀번호 JSON). 원문은 어디에도 안 둔다
  last_hash   TEXT,                       -- 마지막으로 반영한 내용의 지문(같으면 건너뜀)
  last_try_at TEXT,                       -- 마지막 시도
  last_ok_at  TEXT,                       -- 마지막 성공
  last_error  TEXT,                       -- 마지막 실패 이유(성공하면 NULL). 사람에게 보이는 글이라 GET /api/feeds가 그대로 화면에 보낸다
  item_count  INTEGER,                    -- 마지막 반영 때 일정·할 일 수
  dead_count  INTEGER NOT NULL DEFAULT 0, -- 다시 넣어야 하는 실패(401·403·404·410·캘린더 아님·5MB 넘음·네이버 로그인 실패 등)가 마지막 성공 뒤 몇 번인지. 2번이면 Cron이 멈춤
  UNIQUE (user_id, kind)
);
-- Cron이 오래 안 본 주소부터 고를 때 feeds 표 전체를 훑지 않게(11-28)
CREATE INDEX IF NOT EXISTS feeds_due ON feeds (last_try_at);

CREATE TABLE IF NOT EXISTS events (
  id        INTEGER PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title     TEXT NOT NULL,
  start     TEXT NOT NULL,
  end       TEXT,
  place     TEXT,
  source    TEXT NOT NULL,                -- etl · google · apple(ICS 칸 이름) · naver(네이버 캘린더 칸, CalDAV) · device(앱이 읽은 폰 캘린더) · memo · timetable · notice(eTL 공지에서 찾은 시험·휴강, 고치기·지우기 됨)
  ext_id    TEXT,                         -- ICS의 UID 등. 메모에서 나온 것은 'memo:<메모 id>'(메모 하나에 하나), 캘린더 일정을 앱에서 고친 사본은 source memo + 'edit:<원본 id>'
  important INTEGER NOT NULL DEFAULT 0,
  remind    INTEGER,                      -- 리마인드: 시작 몇 분 전에 폰 알림(0~1440, NULL = 안 함, 11-16 사람 "하고 싶은 일정에만"). 종일 일정은 그날 9시 기준. 11-16 추가: ALTER TABLE events ADD COLUMN remind INTEGER;
  moved_to  INTEGER,                      -- 메모로 '일정 변경'을 하거나 캘린더 일정을 앱에서 고치면 옛 일정에 새 일정 id를 적는다 → 달력·브리핑에서 가린다(NULL = 보임).
                                          -- 새 일정을 지우면 NULL로 돌아온다. 11-10 추가: 있던 DB는 ALTER TABLE events ADD COLUMN moved_to INTEGER;
  gcal_id   TEXT,                         -- 구글 캘린더 연동(12_gcal.js, 11-18): 짝인 구글 일정 id. Tachyon이 넣은 것은 'tc…', 구글에서 온 것(source google)은 ext_id와 같음
  gcal_seen TEXT,                         -- 마지막으로 구글과 맞춘 내용(이름·시각·장소). 지금 내용과 다르면 구글에 고쳐 보낸다(NULL = 아직 안 넣음)
                                          -- 있던 DB는 worker/migrations/12_gcal.sql
  UNIQUE (user_id, source, ext_id)
);
CREATE INDEX IF NOT EXISTS events_gcal ON events (user_id, gcal_id) WHERE gcal_id IS NOT NULL;
-- 사람 × 시작 시각. 기간으로 읽기(달력·밀도·브리핑)와 폰 캘린더 겹침 확인이 그 사람 일정 전체를 훑지 않게.
-- 없을 때 폰 캘린더 올리기 한 번이 D1 읽기 83만 줄이었다(일정 1232개, 11-12 무료 하루 읽기 500만 줄 초과의 원인). 원격 D1에는 11-12 10:13 넣음.
CREATE INDEX IF NOT EXISTS events_user_start ON events (user_id, start);
-- 리마인드 목록(GET /api/reminders)이 켠 줄만 읽게(11-16)
CREATE INDEX IF NOT EXISTS events_remind ON events (user_id, start) WHERE remind IS NOT NULL;

CREATE TABLE IF NOT EXISTS tasks (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,               -- 사용자가 쓴 말 그대로
  due        TEXT,                        -- eTL 종일 마감 과제는 '…T23:59:00+09:00'
  minutes    INTEGER,                     -- 걸리는 시간 (AI 추정, 사용자가 고칠 수 있음)
  ready      INTEGER NOT NULL DEFAULT 1,  -- 1 = 지금 시작 가능, 0 = 수업·자료 뒤
  done       INTEGER NOT NULL DEFAULT 0,  -- 완료율(날짜별)은 log의 task_done 줄(at)로 센다
  source     TEXT NOT NULL,               -- events.source와 같은 이름
  ext_id     TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')), -- 브리핑의 '새로 생김'
  remind     INTEGER,                     -- 리마인드: 마감 몇 분 전(events.remind와 같음, 마감 없으면 안 울림). 11-16 추가: ALTER TABLE tasks ADD COLUMN remind INTEGER;
  UNIQUE (user_id, source, ext_id)
);
CREATE INDEX IF NOT EXISTS tasks_remind ON tasks (user_id, due) WHERE remind IS NOT NULL;
-- 구독 주소 · 앱 목록의 열린 할 일(8_calendar_feed)이 그 사람 할 일 전부를 읽고 정렬하지 않게(11-28)
CREATE INDEX IF NOT EXISTS tasks_open_due ON tasks (user_id, due) WHERE done = 0 AND due IS NOT NULL;

CREATE TABLE IF NOT EXISTS memos (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')),
  handled    INTEGER NOT NULL DEFAULT 0   -- 1 = 처리 끝(즉시 팝업에서 저장했거나 밤 정리가 읽음) → 밤 정리가 다시 안 읽는다
);
-- 밤 정리 · 메모 목록이 사람마다 메모 표 전체를 훑지 않게(11-28)
CREATE INDEX IF NOT EXISTS memos_user ON memos (user_id, handled, id);

CREATE TABLE IF NOT EXISTS briefings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,                  -- 2026-11-14
  text    TEXT NOT NULL,                  -- 브리핑 카드 JSON(오늘 일정·할 일 3개·미룰 것 1개·경고)
  PRIMARY KEY (user_id, date)
);

-- 측정용 (제출 때 사용 수치를 여기서 뽑는다)
CREATE TABLE IF NOT EXISTS log (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER,
  action  TEXT NOT NULL,                  -- popup_save · popup_edit · popup_cancel · task_done · briefing_open · ics_sync · ics_fail …
  detail  TEXT,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
);
-- 의견 한도·같은 오류 찾기(6_feedback)와 수치 뽑기가 action으로 찾는다. 없으면 부를 때마다 log 전체를 읽는다.
CREATE INDEX IF NOT EXISTS log_action_at ON log (action, at);
-- 끝낸 할 일 목록(7_items task_done) · 폰 캘린더 받기(device_sync)가 모든 사람의 기록을 훑지 않게(11-28)
CREATE INDEX IF NOT EXISTS log_user_action_at ON log (user_id, action, at);

-- eTL API(학생 개인 액세스 토큰, 선택). 사용자마다 한 줄. 담당 worker/9_etl.js (소통판 11-10 제안)
CREATE TABLE IF NOT EXISTS etl (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token       TEXT NOT NULL,              -- APP_SECRET으로 잠근 토큰(seal). 원문은 어디에도 안 둔다
  term        TEXT,                       -- 가져올 학기(eTL term 이름, 예 '2026년 2학기'). NULL이면 날짜로 고름
  last_try_at TEXT,
  last_ok_at  TEXT,
  last_error  TEXT,                       -- 화면에 'eTL 연결 실패'
  dead_count  INTEGER NOT NULL DEFAULT 0  -- 401(토큰 지움·만료) 연속 횟수. 2번이면 Cron이 멈춤
);

-- eTL에서 가져온 공지·강의자료 목록. 과제는 tasks(source etl)로, 공지에서 찾은 시험·휴강·보강은 events(source notice)로 간다
CREATE TABLE IF NOT EXISTS etl_items (
  id        INTEGER PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL,                -- notice(공지) · file(강의자료)
  course    TEXT NOT NULL,                -- 과목 이름(eTL 그대로)
  title     TEXT NOT NULL,
  url       TEXT,                         -- eTL 화면 주소(로그인해야 열림). 파일 내려받기 주소(검증값 붙음)는 안 넣는다
  posted_at TEXT,                         -- 올린 시각(+09:00)
  tag       TEXT,                         -- 공지를 읽은 결과: exam · cancel · makeup · none · NULL(아직 안 읽음). 공지 글 자체는 저장 안 함
  ext_id    TEXT NOT NULL,                -- 'notice-<id>' · 'file-<id>'
  UNIQUE (user_id, ext_id)
);

-- 같이 쓰기(worker/10_together.js): 친구·그룹·모임 시간표. 모두 사용자·그룹을 지우면 같이 지워진다. 원격 D1에는 11-12 10:13 넣음.
-- 친구: 둘이 친구가 되면 두 줄(나 → 친구, 친구 → 나). 끊으면 두 줄 다 지운다.
CREATE TABLE IF NOT EXISTS friends (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')),
  PRIMARY KEY (user_id, friend_id)
);
-- 그룹: 방장(owner_id)이 이름을 바꾸고 멤버를 내보낸다. 방장 계정이 지워지면 NULL → 가장 먼저 들어온 멤버가 방장 노릇.
CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_user ON group_members (user_id);
-- 초대 링크: 무작위 코드(22자). kind friend = 만든 사람과 친구, group = 그 그룹에 들어감. 7일 동안 여러 번 쓸 수 있다.
CREATE TABLE IF NOT EXISTS invites (
  code       TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id   INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  uses       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
);
-- 모임 시간표: 날짜 from~to(끝 날 포함, 14일까지), 하루 day_start~day_end(분), 칸 slot_min분, 모임 길이 length_min분.
CREATE TABLE IF NOT EXISTS meets (
  id         INTEGER PRIMARY KEY,
  group_id   INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  from_date  TEXT NOT NULL,
  to_date    TEXT NOT NULL,
  day_start  INTEGER NOT NULL,
  day_end    INTEGER NOT NULL,
  slot_min   INTEGER NOT NULL DEFAULT 30,
  length_min INTEGER NOT NULL DEFAULT 60,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
);
-- 손으로 칠한 칸만 저장한다(나머지는 각자 달력으로 셈). slot = 칸 시작 '2026-11-16T09:30:00+09:00'.
CREATE TABLE IF NOT EXISTS meet_marks (
  meet_id INTEGER NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot    TEXT NOT NULL,
  state   TEXT NOT NULL,
  PRIMARY KEY (meet_id, user_id, slot)
);
-- 친구 코드·별명(사람 11-13 '초대 쉽게'): 아직 쓰는 코드가 없다(10_together.js는 초대 링크만, worker/migrations에도 없음).
-- 들일지 · 지울지는 사람이 정한다. 들이면 남에게는 별명(없으면 이름)만 보이고 이메일은 안 보인다.
CREATE TABLE IF NOT EXISTS profiles (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  friend_code TEXT NOT NULL UNIQUE,        -- 8자(헷갈리는 0·O·1·I·L 뺀 대문자·숫자), '다시 만들기'로 바뀜
  nickname    TEXT UNIQUE COLLATE NOCASE,  -- 2~20자, 사람이 정함. 찾기는 정확히 같은 것만
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours'))
);
-- 친구 요청(위 profiles와 함께 아직 쓰는 코드가 없다): 코드·별명으로 보낸 것. 받으면 friends 두 줄, 거절·취소하면 지운다.
CREATE TABLE IF NOT EXISTS friend_requests (
  from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')),
  PRIMARY KEY (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests (to_id);

-- 구글 캘린더 실시간 양방향 연동(12_gcal.js, 11-18 사람 "구글/노션 캘린더랑 연동되어서 실시간으로 둘 다 반영되게"). 한 사람에 하나(구글 기본 캘린더)
CREATE TABLE IF NOT EXISTS gcal (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh     TEXT NOT NULL,              -- APP_SECRET으로 잠근 refresh 토큰(seal). 원문은 어디에도 안 둔다
  hook        TEXT NOT NULL,              -- 구글이 바뀜 알림을 보낼 이 사이트 주소(origin). Cron이 채널을 새로 열 때 쓴다
  channel     TEXT,                       -- 구글 알림 채널 id(무작위 UUID — 알림이 진짜인지 이것으로 안다)
  resource    TEXT,                       -- 구글이 준 resourceId
  channel_exp INTEGER,                    -- 채널이 끝나는 시각(ms). 하루 안 남으면 새로 연다
  pulled_at   INTEGER,                    -- 마지막으로 받아 온 시각(ms) → 다음엔 그 뒤에 바뀐 것만
  full_at     INTEGER,                    -- 기간 전체를 받은 시각(ms). 하루에 한 번
  error       TEXT                        -- 마지막 실패(성공하면 NULL). 'reconnect' = 토큰이 죽어 다시 연결해야 함
);
-- 일정을 지우면(어느 길로든) 그 구글 id를 남겨 12_gcal.js가 구글에서도 지운다.
-- users 참조는 걸지 않는다: 사람을 지울 때 연쇄 삭제 도중 트리거가 넣는 줄이 막히지 않게(남은 줄은 Cron이 치운다)
CREATE TABLE IF NOT EXISTS gcal_gone (
  user_id INTEGER NOT NULL,
  gcal_id TEXT NOT NULL,
  PRIMARY KEY (user_id, gcal_id)
);
CREATE TRIGGER IF NOT EXISTS events_gcal_gone AFTER DELETE ON events WHEN OLD.gcal_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO gcal_gone (user_id, gcal_id) VALUES (OLD.user_id, OLD.gcal_id);
END;

-- AI 앱 연결(worker/13_mcp.js, 11-19 사람 "클로드·gpt·gemini가 타키온 항목을 읽고 답변"). 연결 하나(AI 앱이 허락받고 토큰을 받은 것) = 줄 하나.
-- 토큰은 표에 두지 않는다(APP_SECRET으로 잠근 글). 줄을 지우면 그 연결의 토큰이 바로 안 먹는다.
-- 있던 원격 D1에 한 번 넣는다: npx wrangler d1 execute tachyon --remote --file worker/migrations/13_mcp.sql
CREATE TABLE IF NOT EXISTS ai_links (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client     TEXT NOT NULL,               -- AI 앱이 알려 준 이름(앱이 지어 낼 수 있어 host와 같이 보인다)
  host       TEXT,                        -- 허락 뒤 돌아간 주소의 호스트(claude.ai, chatgpt.com, localhost …)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S+09:00', 'now', '+9 hours')),
  used_at    TEXT                         -- 마지막으로 토큰을 새로 받은 시각
);
CREATE INDEX IF NOT EXISTS ai_links_user ON ai_links (user_id);

-- 공부방(worker/14_study.js, 11-19 사람 "tachyon mcp를 연결했을 때 쓸 수 있는 튜터"). 사람 × eTL 과목 = 줄 하나.
-- 강의자료 파일·옮긴 글·내려받기 주소는 두지 않는다. 두는 것 = 파일 id·제목·쪽 수·범위, 개념 이름과 쪽 번호, 문제 결과, 오답 노트.
-- 있던 원격 D1에 한 번 넣는다: npx wrangler d1 execute tachyon --remote --file worker/migrations/14_study.sql
CREATE TABLE IF NOT EXISTS study (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id  TEXT NOT NULL,                -- eTL 과목 id
  course     TEXT NOT NULL,                -- 과목 이름
  exam       TEXT,                         -- 사용자가 말한 시험 이름(중간고사 …). NULL = 아직 범위를 안 물음
  exam_date  TEXT,                         -- YYYY-MM-DD
  scope_note TEXT,                         -- 사용자가 말한 범위 그대로
  data       TEXT NOT NULL DEFAULT '{"turn":0,"files":[],"wrong":[]}', -- 자료 목록·범위·읽은 쪽·개념 지도·결과·오답 노트(14_study.js 머리말)
  updated_at TEXT,
  PRIMARY KEY (user_id, course_id)
);
