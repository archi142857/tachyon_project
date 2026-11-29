# 화면(web/)이 부르는 API

화면이 서버에 보내는 것은 거의 [`src/api.js`](src/api.js)에 있다(앱 로그인 둘은 `native.js`, 강의자료 파일 받기는 `saveFiles.js`가 바로 부른다). 이 문서는 그 목록이다. **있음**은 이미 main에 올라온 것, **바람**은 화면 세션이 바라는 모양이라 맡은 세션이 정하면 이 문서와 `api.js`를 같이 고친다.

주소 길 나눔(`worker/index.js` `ROUTES`): `/api/health` → `index.js`가 바로 답함, `/api/login*` → `worker/1_login.js`, `/api/feeds*` → `2_collect_ics.js`, `/api/memo*` → `3_memo_popup.js`, `/api/briefing*` → `4_night.js`, `/api/timetable*` → `5_timetable_photo.js`, `/api/feedback*` → `6_feedback.js`, `/api/tasks*`·`/api/events*`·`/api/reminders` → `7_items.js`, `/api/calendar*` → `8_calendar_feed.js`, `/api/etl*` → `9_etl.js`, `/api/together*` → `10_together.js`, `/api/admin*` → `11_admin.js`, `/api/gcal*` → `12_gcal.js`, `/mcp`·`/oauth/*`·`/.well-known/*`·`/api/ai*` → `13_mcp.js`, `/api/activities` → `15_activities.js`, `/api/chat*` → `16_chat.js`, `/api/news*` → `17_news.js`.

- 같은 주소에서 `/api/*`·`/mcp`·`/oauth/*`·`/.well-known/*`(AI 앱 연결)는 Worker, 나머지는 `web/dist`의 화면 파일이다.
- 로그인은 쿠키 세션(`credentials: 'same-origin'`). 401이면 화면은 로그인 화면으로 간다.
- 시각은 `schema.sql` 머리말대로 **ISO 8601 + `+09:00`**(예: `2026-11-13T15:00:00+09:00`), 종일 일정은 **날짜만**(`2026-11-13`). 모르는 값은 `null`(팝업 칸만 `'?'`). 응답은 JSON.
- 캘린더(ICS) 주소는 비밀값이라 서버가 화면에 원문을 돌려주지 않는다(끝 4자만 보이는 `hint`).
- 서버 저장소(D1) 쪽 사정이면 어느 API든 **503 `{ error, code }`**: `code` `db_limit`(무료 하루 읽기·쓰기 한도, 한국 09:00에 풀림) · `db_busy`(잠깐 바쁨). `error`는 그대로 보여 줘도 되는 한국어 안내다(11-12, 서버). `/api/health`도 이 Worker가 10분 안에 한도 오류를 봤으면 503 `{ ok: false, problem: 'limit', seen }`(한도 날엔 작은 읽기는 지나가기도 해서).
- **화면(11-12, 서버 쪽지 1104):** 502·503이면 `error` 글을 그대로 보이고 `code`는 `error.code`로 넘긴다(`api.js` `call` — 저장소 사정 `db_limit`·`db_busy`, 같이 쓰기·eTL 준비 중 503, 지금 정리 실패·eTL에 닿지 못함 502). 그 밖의 5xx(JSON이 아닌 Cloudflare 502 화면 포함)는 '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요' 한 줄. `db_limit`은 로그인 화면·스낵바·창 어디서나 '오늘 서버 사용량을 모두 소진했어요. 오전 9시부터 다시 이용할 수 있어요'(사람 11-13 00:06이 고른 문구, `DB_LIMIT_TEXT`). 로그인 화면: `?login_error=db_limit` → 같은 글, `server` → '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요', 처음 열 때 `/api/login/me`가 503 + `code`면 서버 안내 글. eTL 창의 '준비 중' 글은 `code`가 없는 503에만.

## 1_login (서버 세션) — 있음 (`worker/1_login.js`)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/login?next=/` | 화면이 이 주소로 **이동**한다 | 구글 로그인 뒤 `next`로 돌아온다. 실패하면 `/?login_error=denied·state·google·email·config·db_limit·server`(뒤 둘은 DB 실패, 11-12) |
| `GET /api/login?app=<확인값>` | 안드로이드 앱(`native.js`)이 폰 브라우저로 연다. 확인값 = 앱이 만든 비밀 `v`의 SHA-256 base64url(43자, 아니면 `state`) | 구글 로그인 뒤 `tachyon://login?ticket=<2분짜리 서명 표>`로 앱에 돌아간다(이 브라우저에는 쿠키를 안 줌). 실패하면 `tachyon://login?error=<이유>` |
| `GET /api/login/ticket?t=&v=` | 앱 화면이 이 주소로 **이동**한다(같은 사이트에서 연 것만 — `Sec-Fetch-Site`, 없으면 `Referer`) | 표와 `v`가 맞으면 로그인 쿠키 + `/`, 아니면 `/?login_error=state` |
| `GET /api/login/me` | — | `{ ok, user: { id, email, name, dept, year }, needsSetup }` · 로그인 전 401 |
| `PUT /api/login/me` | `{ dept, year }` (빠진 칸은 지금 값 그대로. 합친 결과에 학과가 있고 학년이 1~8이어야 한다, 아니면 400) | `{ ok, user, needsSetup }` |
| `DELETE /api/login/me` | `{ confirm: true }` (없으면 400) | `{ ok, gcalLeft? }` + 로그인 쿠키 지움. 내 자료를 모두 지운다 → 화면은 로그인 화면에 '계정과 내 자료를 모두 지웠어요'. `gcalLeft: true` = 구글에 Tachyon 일정이 남았을 수 있음(구글 연결이 풀렸거나 끊다 멈춤) → 화면은 '계정과 내 자료를 모두 지웠어요. 다만 Tachyon이 구글에 넣은 일정은 지우지 못했으니 구글 캘린더에서 직접 지워 주세요'. 메뉴 맨 끝 '계정 지우기' 창과 다시 연 설정 맨 아래, 두 번 눌러야 지움 |
| `POST /api/login/logout` | — | `{ ok }` |

- `needsSetup`은 학과·학년이 비었을 때 true. 첫 설정을 건너뛰면 화면이 이 기기(localStorage)에 적어 두고 다시 띄우지 않는다.
- 화면은 11-11부터 **학번**(입학 연도)을 목록에서 고르게 하고, 보낼 때 이번 학년도 기준 학년으로 셈해 `year`에 넣는다(26학번 = 1, '19학번 이전' = 8, 학년도는 3월에 바뀜 — `web/src/setup.js` `gradeOf`·`entryOf`). 학과는 `web/src/departments.json` 목록에서 찾아 고르거나 쓴 그대로(컨셉, 사람 요청).
- 쓰기 요청은 같은 사이트에서 온 것만 받는다(`Origin` 확인).
- 쓰는 도중 어느 요청이든 401이 오면(쿠키 30일 끝) 화면 전체가 로그인으로 가고 '로그인이 풀렸어요. 다시 로그인해 주세요'(앱을 열 때의 `GET /api/login/me` 401은 로그인 전이라 뺀다). 처음 열 때 서버에 닿지 않으면(15초 안에 답이 없어도) '다시 시도' 화면에 'Tachyon 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요'(인터넷이 끊겼으면 `api.js` `OFFLINE_TEXT`)를 보이고, 연결이 돌아오거나 30초마다 저절로 다시 연다. 닿았는데 401이 아닌 오류면 로그인 화면에 '지금은 연결할 수 없어요. 잠시 후 다시 시도해 주세요'(로그인 전 401과 구분).

## 2_collect_ics (서버 세션) — 있음 (`worker/2_collect_ics.js`)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/feeds` | — | `{ ok, feeds: [{ kind, set: false } 또는 { kind, set: true, hint, count, okAt, triedAt, error, stopped }] }` |
| `PUT /api/feeds` | `{ etl?, google?, apple?, naver? }` 글 = 저장, `""`·`null` = 지우기, 칸이 없으면 그대로. `naver`만 글이 아니라 `{ id, password }`(네이버 아이디 + 애플리케이션 비밀번호 12자리 — 공백은 빼고 셈, 12자가 아니면 저장하지 않고 그 칸 `saved: false` + `error`(응답은 200), CalDAV로 읽기만 — 11-13 컨셉, 12자리는 11-15) | `{ ok, results, feeds }` 저장한 칸은 바로 한 번 받아 본다 |
| `POST /api/feeds/collect` | — | `{ ok, results, feeds }` 저장된 주소를 지금 다시 받는다(멈춘 주소도 한 번 더). 메뉴에서 다시 연 설정의 '지금 다시 받기' |
| `POST /api/feeds/device` | `{ events: [{ id, title, start, end, allDay, place }] }` (start·end는 ms) | `{ ok, count, same, unchanged?, cut? }` 안드로이드 앱이 읽은 폰 캘린더를 통째로 올린다(`native.js`). 빠진 것은 지우고, 다른 캘린더와 이름·시작이 같은 것은 뺀다(same). 6시간 안에 같은 목록이 다시 오면 DB에 넣지 않고 지난 결과에 `unchanged: true`(11-12). 기간 안 일정이 3000개를 넘으면 시작이 이른 것부터 3000개만 넣고 못 넣은 수를 `cut`으로(넘칠 때만). 본문이 1MB를 넘으면 413. 온 일정은 `source: 'device'`, 고칠 수 없음 |

```js
// results[] 한 칸 (PUT·collect)
{ kind, ok, saved /* false = 저장 안 됨 */, tasks, events, count, same /* 지난번과 같음 */, error, removed,
  changes /* 바뀐 줄 수 */, note /* 네이버: 0개일 때 진단 · 요청 수 한도로 일부만 받았을 때 안내 */, linked /* 구글 캘린더 연동 중이라 ICS는 안 받음 */, recent /* collect: 1분 안에 받아 건너뜀 */ }
```

- 주소 원문은 돌려주지 않는다(`hint` = 끝 4자). 칸마다 아는 모양만 받는다([캘린더 주소 찾기](../docs/tachyon/캘린더_주소_찾기.md)). 화면도 같은 규칙으로 먼저 거르고, 서버가 거절한 까닭(`error`)은 칸 아래에 그대로 보인다.
- 저장 바로 뒤 칸 아래 한 줄(`results`): eTL은 '과제 N개를 찾았어요'(일정도 있으면 ', 일정 N개'), 구글·애플은 '일정 N개를 찾았어요'. `ok: false`면 서버 문장 그대로(잠깐의 오류면 '…저장해 두고 15분 뒤에 다시 받아요').
- `saved: false`(모양이 틀리거나 이미 안 열리는 주소)는 저장이 안 된 것이라 그 칸의 오류로 보이고, 붙인 주소를 지우지 않고 남겨 고치게 한다. 첫 설정은 그 자리에서 머물고 [그대로 두고 넘어가기]를 준다.
- 메뉴에서 다시 열면 `feeds`의 지금 상태 한 줄: '항목 N개를 받았어요'(eTL)·'일정 N개를 받았어요'·'받는 중이에요', `error`는 그대로(`stopped`면 '…다시 복사해 붙여 주세요' 문장이 들어 있다).

## 7_items (서버 세션) — 있음 (`worker/7_items.js`)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/tasks` | `?limit=3`(없으면 200개까지) | `{ tasks: [{ id, title, due, minutes, ready, done, source, remind, days_left, slack_days }], warning }` 안 끝낸 할 일을 여유 적은 순(AI 세션 `4_night.js` 순서)으로, `warning` = 몰린 주 경고 한 줄 또는 null |
| `GET /api/tasks?done=1` | `done=1` 끝낸 것 · `done=all` 전부(안 끝낸 것 먼저), `limit` 기본 200(최대 500) | `{ tasks }` — `done=1`은 끝낸 시각 `done_at`(칸이 같이 옴)이 최근인 순. '끝낸 일' 창이 `?done=1&limit=100`. 0·1·all이 아니면 400 |
| `POST /api/tasks` | `{ title, due?, minutes?, remind? }` | 201 `{ task }` 할 일 바로 넣기(`source` memo — '활동'의 '신청 마감 할 일로' · 할 일을 지운 뒤 스낵바 '되돌리기' · AI 앱 연결 `add_task`) |
| `PATCH /api/tasks/:id` | `{ done, minutes, ready, remind, title, due }` 가운데 바꿀 것 (`done`·`ready`는 true·false 또는 1·0, `minutes`는 1~1440 정수) | `{ task }` |
| `DELETE /api/tasks/:id` | — | `{ ok }` Tachyon에서 넣은 할 일(`source` memo — 메모 팝업 · 밤 정리 · 지금 정리 · 바로 넣기)만. eTL에서 온 할 일은 409 'eTL에서 온 할 일은 지울 수 없어요. 끝냈으면 체크해 주세요' |
| `GET /api/events?from=2026-11-09&to=2026-11-16` | 한국 날짜, `to`는 빼고 센다(최대 62일) | `{ events }` 그 기간과 겹치는 일정. 여러 캘린더가 따로 가져온 같은 일은 한 줄로 합쳐 보낸다(`worker/lib/twins.js`, 11-19) — id는 남긴 줄, 제목은 가장 긴 것, 끝·장소·별표·리마인드는 합친 줄에서 채울 수 있다. DB 줄은 그대로라 고치기·지우기는 남긴 줄만 바꾼다(`important`·`remind`는 합친 줄 모두에) |
| `POST /api/events` | `{ title, start, end?, place?, remind? }` | 201 `{ event }` 달력 빈 칸을 눌러 바로 넣기 · '활동'의 '일정에 넣기'(`source` memo, 시각 일정의 끝이 없으면 시작 + 1시간) |
| `PATCH /api/events/:id` | `{ important, remind, title, start, end, place }` 가운데 바꿀 것 (시각을 모르면 `start`는 날짜만, `end`는 null) | `{ event }` 캘린더에서 온 일정의 이름·시간·장소를 바꾸면 **새 id의 사본**(`source` memo, `edited` 1)이 오고 원본은 가려진다 → 고친 뒤 목록을 다시 부른다. **시각 일정의 끝이 없으면(안 보냄·null, 시작을 옛 끝 뒤로 옮김, 종일 → 시각) 끝 = 시작 + 1시간**(11-13). 보낸 `end`가 `start`보다 앞이면 400. 끌어 옮기기는 `{ start, end }`를 놓을 때 한 번 — 쓰기 4~6줄 |
| `DELETE /api/events/:id` | — | `{ ok, restored }` 메모·시간표에서 온 것과 고친 사본만(캘린더에서 온 것은 409). 고친 사본 · 팝업 '일정 변경'으로 넣은 일정을 지우면 가려 둔 옛 일정(원본)이 다시 보인다 — 그때 `restored: true`, 화면은 '되돌리기'를 뺀다(되살리면 옛 일정과 둘 다 보여서) |
| `GET /api/reminders?wake=7&auto=1&morning=1` | `wake` = 기상 시각(4~12, 기본 7) | 폰 알림 거리(앞으로 14일) → `{ reminders: [{ id, title, body, at, kind, ref, auto? }], mornings?: [{ date, title, body, large }] }`. `auto=1` = 마감 임박 알림(리마인드를 안 켠 할 일, 마감 몇 시간 전 · 밤 23시~기상 시각은 전날 21시 · 하루 2개까지, 넘으면 묶음)도, `morning=1` = 아침 브리핑 글 8일치도(일정은 위 `GET /api/events`처럼 합쳐 셈). `kind` = `event`·`task`(`ref` = 그 줄 id) · `tasks`(묶은 마감 임박, `ref` null). `id` = 폰 알림 번호(일정 10000 + 2·id, 할 일 10001 + 2·id, 묶음 9001 + 며칠 뒤). 폰 앱(`native.js` `planReminders`)이 이 목록대로 잡고, 브라우저는 알림을 띄우지 않는다 |

```js
// event (schema.sql events 그대로)
{ id, title, start /* '…T15:00:00+09:00' 또는 종일이면 '2026-11-13' */, end /* 모르면 null, 종일이면 다음 날 날짜 */, place /* null */,
  source /* 'etl'|'google'|'apple'|'naver'|'device'|'memo'|'timetable'|'notice' */, important /* 0|1 */, remind /* 분 또는 null */,
  edited /* 1 = 캘린더에서 온 일정을 여기서 고친 사본 */, lecture /* 1 = eTL API로 넣은 수업(ext_id 'api-class-…') — 화면 '과목별' 묶기의 과목 이름 후보 */ }
```

- `remind` = 시작·마감 몇 분 전 폰 알림(0~1440 정수, `null` = 안 함, 울릴 목록은 위 `GET /api/reminders`). 캘린더에서 온 것도 사본 없이 켜고 끈다.
- 대시보드 오늘 쪽의 할 일 = `tasks`에서 이 기기에서 미룬 것을 빼고 맨 앞으로 당긴 것을 앞에 둔 차례(`taskLocal.js` `arrange`)의 앞 3개(넓은 화면은 6개), `warning`은 할 일 카드 머리에 그대로. '할 일' 쪽, 달력 맨 위 마감 줄도 같은 목록. 체크하거나 고친 뒤에는 다시 불러 순서를 새로 받는다.
- 화면 표시: `minutes` null이면 '시간 ?', `ready` 0이면 '수업·자료 뒤'(1은 `minutes`가 있을 때만 '지금 가능'), `slack_days`(소수)는 내림해서 '여유 N일', 1 미만은 '빠듯', 음수는 '시간 모자람'. 폰의 할 일 카드는 좁아서 마감·지금 가능만, '할 일' 쪽과 PC는 걸리는 시간·여유까지.
- eTL·구글·애플·폰 캘린더에서 온 **일정**도 이름·시간·장소를 고칠 수 있다(11-10). 서버는 원본을 건드리지 않고 고친 사본(`source` memo, `ext_id` 'edit:<원본 id>')을 넣고 원본을 가린다(`moved_to`). Tachyon 안에서만 바뀌고 그 캘린더는 그대로다. 사본을 지우면 원본이 다시 보인다. 화면은 고치는 창에 이 말을 적고, 칸을 안 바꿨으면 `important`만 보낸다(사본을 안 만들게).
- 캘린더에서 온 **할 일**은 그대로 잠금: 제목·마감 고치기를 서버가 막고(409) 화면은 걸리는 시간과 '수업·자료 뒤'(ready)만 고치게 한다.
- 종일 일정은 달력 맨 위 줄에 그린다.
- 지우기: 고치는 창의 [지우기] → [한 번 더 누르면 지워요]. 캘린더에서 온 것은 버튼이 없다. 고치기·지우기가 실패하면(400·409) 서버 문장을 창 안에 보인다.

## 8_calendar_feed (서버 세션) — 있음 (`worker/8_calendar_feed.js`)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/calendar` | — | `{ ok, url, webcal }` 내 구독 주소(사람마다 다른 비밀 주소) |
| `GET /api/calendar/<id>.<서명>.ics` | 로그인 없이(주소 자체가 비밀) | ICS(`text/calendar`, 5분 캐시) — 위 `url` · `webcal`이 이 주소. 서명이 틀리면 404 |
| `GET /api/calendar/items` | — | `{ ok, items: [{ key, title, start, end, allDay, place }] }` 구독 주소와 같은 줄을 ms 시각으로(종일은 UTC 자정, 끝 시각이 없으면 start와 같음). 안드로이드 앱이 폰 'Tachyon' 캘린더를 맞출 때(`native.js`, 11-10 컨셉) |

- 메뉴 '구글 캘린더 동기화 · 폰에서 보기' 창(`CalendarSheet.jsx`): 주소 칸(읽기만) + [주소 복사] + [구글 캘린더](`calendar.google.com/calendar/r?cid=` — 구글 캘린더 웹이 추가할지 묻는다) + [폰 달력에 추가](`webcal://`, 아이폰은 구독 창이 뜬다). 안드로이드 앱에서는 맨 위에 '이 폰 캘린더에 바로 넣기'(켜기·지금 맞추기·끄기)가 있고 webcal 단추는 없다(11-10 컨셉).
- 들어가는 것: 메모·시간표·eTL 일정 + 안 끝낸 할 일 마감. 구글·애플·네이버·기기 일정은 이미 그 캘린더에 있어서 뺀다(서버 `SKIP_SOURCES`). 구글 캘린더를 연동했으면 일정은 모두 빼고 할 일 마감만(아래 12_gcal).
- 주소는 화면에만 보이고 로그·오류 보고·스크린샷 어디에도 남기지 않는다.

## 4_night (AI 세션) — 있음, 화면은 '오늘 브리핑' 창(위 막대, `InboxSheet.jsx`) · '지금 정리'(메모 카드, `TidySheet.jsx`) · 밀도 고리

- `GET /api/briefing` → `{ briefing }` 오늘 브리핑 카드(못 받으면 화면이 할 일 순서로 같은 모양을 만든다), `POST /api/briefing/run` → 이 사용자 밤 정리를 지금 돌림(시험용, 관리자만 — 아니면 404, 10분에 3번까지).
- 카드 모양: `{ date, made_at, by, events, top3, postpone, warning, today: { event_min, task_min, extra_min, over_min }, new_tasks }`. `today`는 아래 날마다 몫의 오늘 칸과 같은 셈이다(11-11).

### 지금 정리 — 밤 01:30까지 기다리지 않고 (11-13, 사람 피드백 '할 일 바로 정리')

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `POST /api/briefing/now` | `{}` | **정리 보기** `{ plan: { memos: [{ id, text, task, title, due, minutes, ready, answered }], tasks: [{ id, title, due, minutes, ready }] }, summary }` — 아무것도 안 바꾼다(log만). 10분에 5번까지(429). 정리할 게 없으면 AI 없이 `plan` 빈 칸 + `summary` '정리할 메모가 없어요'. AI 없음 503, AI 실패 502(`error` 글을 그대로 보이면 된다) |
| `POST /api/briefing/now` | `{ apply: plan }` | **이대로 정리하기** `{ briefing, applied: { memos, tasks, minutes }, summary }` — 받은 안을 넣고 오늘 브리핑 카드를 새로 만든다(`by: 'now'`). AI는 다시 안 부른다. 카드 만들기 · 저장이 실패하면 `briefing`은 `null`(넣은 것 · `applied` · `summary`는 그대로, 화면은 `summary`만 쓴다) |

- 규칙은 밤 정리와 같다(`prompts/night.js`, Sonnet 한 번에 아직 정리 안 한 메모 40개·걸리는 시간이 빈 할 일 40개까지). `task: false`인 메모는 '그냥 메모'로 정리됐다고 표시만 한다(할 일 안 만듦). `answered: false`(AI가 답 안 한 메모)는 넣어도 그대로 남아 밤에 다시 읽는다.
- `due`: 메모에 쓴 날짜 말(쓴 때 기준)이 먼저, 없으면 AI 어림, 그것도 없으면 `null`. 모양은 `YYYY-MM-DD` 또는 `YYYY-MM-DDTHH:MM:SS+09:00`. `ready`: `now` = 지금 가능, `after` = 수업·자료 뒤.
- 화면은 `plan`에서 빼거나(그 줄을 안 보내면 그 메모는 그대로 남음) `title`·`due`·`minutes`를 고쳐 보낼 수 있다. 그사이 팝업으로 넣은 메모·이미 시간이 찬 할 일은 건너뛴다. 같은 안을 두 번 보내도 할 일은 한 번만 생긴다(ext_id `memo:<id>`).
- `summary` 예: '메모 2개 → 할 일 1개 · 그냥 메모 1개 · 걸리는 시간 1개 어림'.
- **화면(11-13, `TidySheet.jsx`):** 메모 카드 머리 '지금 정리'(오늘 쪽 메모 위젯 · 메모 쪽) → 창을 열면 정리 보기 → 줄마다 체크(뺀 줄은 안 보냄) → '이대로 정리하기' → 스낵바에 `summary`, 메모 · 할 일을 다시 부른다. 오류는 서버 문장 그대로. 예시 모드는 규칙으로 흉내(`example.js` `exampleTidy`).

### 날마다 몫 — 밀도 고리·주 '고르게' 줄 (11-11, 사람 요청 "날마다 밀도 고리 + 주간 밀도가 고르게")

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/briefing/plan?days=42` | — | `{ ok, awake: { from: '07:00', minutes: 1020 }, daily_min, guessed, warning, days: [{ date, event_min, room_min, task_min, extra_min, over_min, cram_min, items: [{ task_id, min }] }] }` 오늘부터 `days`일(1~42, 기본 42) |

- **규칙 하나(`4_night.js` `planDays`)**: 할 일 여유 순(`/api/tasks`), 몰린 주 `warning`, 브리핑의 할 일 3개·미룰 것·`today`가 모두 이 셈을 쓴다. 화면은 이 값을 그리기만 한다(화면 셈 `density.js`는 없어도 된다).
  - 하루 = 깨어 있는 7시~24시(`awake.minutes` 1020분). 오늘은 지금부터. `room_min` = 그 시간 − 시각 일정(겹침은 한 번만, 하루 종일 일정은 안 셈). `event_min` = 그날 7시~24시의 시각 일정.
  - 할 일은 마감이 이른 것부터 오늘 ~ 마지막 날에 15분씩, **가장 덜 찬 날(일정 + 나눈 할 일)부터** 나눈다. 마지막 날 = 정오 이후 마감이면 마감 날, 정오 전이면 전날. 날짜만 있는 마감은 그날 23:59, 지난 할 일은 오늘, 마감 없는 일은 2주 안. 걸리는 시간을 모르면 1시간(`guessed` = 그렇게 센 수).
  - `task_min` = 하루 편한 몫(`daily_min`, 기본 180분 — 빈 시간이 더 적으면 빈 시간) 안에서 나눈 할 일. `extra_min` = 편한 몫이 모자라 빈 시간까지 더 넣은 몫(빠듯). `over_min` = 빈 시간도 모자라 마지막 날에 넘친 몫. `cram_min` = 견주기용, 마지막 날에 몰아서 할 때의 할 일.
  - `items` = 그날 나뉜 할 일과 분(`task_id`는 `/api/tasks`의 `id`).
- **그리는 법(제안)**: 고리 한 바퀴 = `awake.minutes`. 일정 `event_min`, 할 일 `task_min`, 빠듯 `extra_min`(다른 색), 넘치면(`over_min > 0`) 붉은 테. 주 '고르게' 줄 = 날마다 `event_min + task_min + extra_min + over_min` 막대와 평균선, 옅은 테두리 = `event_min + cram_min`(몰아서 할 때).
- 여유(`slack_days`) = 마지막 날까지 편한 몫의 합 − 그 마감까지 할 양(앞 마감 것 포함), 하루 편한 몫 단위. 0보다 작으면 그 마감 앞의 날들에 `extra_min`·`over_min`이 생기고 `warning`이 '… 하루 3시간으로는 N시간쯤 모자라요'가 된다.

## 3_memo_popup (AI 세션) — 있음

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/memo?limit=50` | `limit` 1~200(기본 50), `before` = 이 번호보다 앞 메모만(더 오래된 것) | `{ memos: [{ id, text, created_at, handled, event_id, task_id, file? }] }` 최근 `limit`개를 오래된 것부터. `event_id`가 있으면 '달력에 넣었어요', `task_id`(팝업 · 밤 정리)면 '할 일에 넣었어요' |
| `POST /api/memo` | `{ text, suggest? }` · `suggest: false` = 팝업을 만들지 않음(AI 안 부름, `popup` null — 메신저에서 찾은 후보를 '저장'할 때, 11-26) | `{ memo, popup }` · `popup` = `null`(그냥 메모), 일정 `{ title, date, time, end_time, end_date?, place, by, guessed?, from?, free?, change?, repeat?, usual?, prep? }`, 할 일 `{ kind: 'task', title, date, time, minutes?, also?, plan?, by }`(마감, 모르면 `'?'`, 11-10). `?` 붙은 칸은 있을 때만 — 뜻은 아래 줄 · `3_memo_popup.js` 머리말 |
| `POST /api/memo/:id/save` | `{ title, date, time, end_time, end_date?, place, suggested, change_id?, repeat?, remind?, prep?, edited? }` · `end_date` = 끝 날짜(시작 날짜보다 뒤일 때만 — 밤을 넘는 일정 · 여러 날 종일, 11-15), `suggested` = 받았던 popup 그대로, `change_id` = 옮길 일정(`popup.change.id`, 주면 그 일정은 달력에서 가려진다), `repeat: true` = 매주 넣기(`popup.repeat`가 있을 때 체크 칸을 켠 채 저장), `remind` = 시작 몇 분 전 알림(0~1440, 할 일은 마감 몇 분 전 — 마감 없으면 안 함), `prep: [{ title, minutes }]` = 일정 전에 끝낼 할 일(마감 = 일정 시작), `suggested`가 없으면 `edited`(true = 고친 것으로 셈). 할 일은 `{ kind: 'task', title, date, time, minutes?, also?, remind?, suggested, edited? }`(`also: [{ title, minutes }]` = 같은 메모의 나머지 할 일, 마감은 같게) | `{ event }`(매주로 넣었으면 `repeat: 넣은 횟수`, `event` = 첫 주 일정, `prep`을 넣었으면 `tasks`도) · 할 일은 `{ task, tasks }`(`tasks` = 넣은 할 일 모두, source `memo`, 마감 날짜만 있으면 23:59, 없으면 마감 없음) |
| `POST /api/memo/:id/cancel` | `{ kind?, app? }` | `{ ok }` · 일정 팝업: 메모는 남고 밤 정리가 읽는다. 할 일 팝업(`kind: 'task'`, 화면 '메모로만'): 메모로만 남고 밤 정리도 할 일로 안 만든다. `app: true` = 앱이 쓴 메모의 팝업('이 시간에 넣기' · 모임 잡기): 취소 기록(`popup_cancel`)을 남기지 않아 팝업 정확도에 섞이지 않는다(handled = 1은 `kind: 'task'`로) |
| `DELETE /api/memo/:id` | — | `{ ok }` 메모 하나 지우기(그 메모로 만든 일정·할 일은 남음). 붙은 파일도 지운다. 없으면 404 |
| `POST /api/memo/:id/file?name=` | 본문 = 파일 그대로(`Content-Type` = 파일 종류), 10 MB까지 | `{ file: { name, type, size } }` 메모에 사진 · 파일 하나(11-29, `api.uploadMemoFile`). 다시 올리면 바뀐다. R2 `PHOTOS`의 `memo/<사용자>/<메모>/<이름>`(DB 표 바꿈 없음). 글이 `📎 `로 시작하는 파일만 메모는 `handled = 1`(밤 정리가 읽지 않음). 빈 파일 400, 큰 파일 413, 남의 메모 404, 저장소 없으면 503 |
| `GET /api/memo/:id/file` | — | 파일 그대로(본인만, `content-disposition: inline`). 목록(`GET /api/memo`)의 메모마다 파일이 있으면 `file: { name, type, size }` |
| `DELETE /api/memo` | `{ confirm: true }`(없으면 400) | `{ ok, deleted }` 메모 모두 지우기(11-15 사람 — 메모 카드 '모두 지우기', `api.clearMemos`). 메모로 만든 일정·할 일은 그대로 |

- 날짜·시각 말이 없어도 지난 일(~했다)·한 글자가 아니면 AI가 일정·할 일·그냥 메모를 가린다(AI가 없거나 실패하면 규칙: '-기'·'할 것'·'해야 함'·제출·신청·전화… 끝말, 마감 말 '까지'). 화면은 할 일이면 '할 일로 넣을까요?'(넣기·고치기·메모로만).
- 모르는 칸은 `'?'`, 화면도 '?'로 보인다(시각을 모르면 `time` · `end_time` 둘 다). 예: `내일 3시 301동 스터디` → `{ title: '스터디', date: '2026-11-10', time: '15:00', end_time: '16:00', place: '301동', by: 'ai', guessed: ['end_time'] }`(끝을 안 써서 시작 + 1시간 — 아래 '끝을 안 정한 일정').
- 시각 없이 시간대만 쓴 일정 메모(`12일 늦은 밤에 회의`)는 서버가 그날 내 일정을 읽어 그 시간대의 비어 있는 1시간을 `time`·`end_time`에 넣고 `popup.free`(= '늦은 밤')를 붙인다(11-11, AI 없이 `lib/known.js` `suggestFree`). 화면은 '‘늦은 밤’에서 비어 있는 시간으로 골랐어요' 한 줄. 빈 1시간이 없거나 시간대 말이 없으면 지금처럼 `'?'`(종일). 시간대: 아침 8~10 · 오전 9~12 · 점심 12~14 · 낮 13~17 · 오후 13~18 · 저녁 18~21 · 밤 20~24 · 늦은 밤(밤늦게·심야) 22~24.
- 메모에 길이를 쓰면(`운동 2시간`, `1시간 반`, `40분`. '2시간 뒤'는 아님) 그 길이를 쓴다(11-11, `lib/known.js` `lengthOf`·`useLength`): 빈 시간 고르기는 그 길이로(1시간보다 길면 시작 뒤 1시간까지만 시간대 안이면 됨, 자정은 안 넘음), 시작 시각만 아는 일정은 `end_time` = 시작 + 길이, 이름에서 그 말은 뺀다. 안 쓰면 지금처럼 1시간 / 끝 `'?'`.
- 매주 메모(`매주 목요일 …`, `목요일마다 …`. 격주·'2주마다'·매일은 아님)는 `popup.repeat = { until: '2026-12-14' }`(학기 끝, 시간표와 같은 `semesterEnd`)가 붙는다(11-11). 화면은 '매주 같은 요일·시간으로 12월 14일(학기 끝)까지 넣어요' 체크 칸(끌 수 있음)을 보이고, 켠 채 저장하면 `repeat: true`를 보낸다. 서버는 그날부터 학기 끝까지 주마다 일정을 한 줄씩 넣는다(`ext_id` 첫 주 `memo:<id>`, 다음부터 `memo:<id>:w1` …). 묶음은 따로 없어서 지우기·고치기는 하나씩이고, 빈 시간 확인은 첫 주만 한다.
- 저장할 때 이름·날짜는 꼭 있어야 한다(없으면 400). 그래서 화면은 이름이나 날짜가 '?'면 '저장' 대신 고치기 칸부터 연다. 시각이 '?'면 종일 일정으로 저장된다.
- **할 일을 하기로 한 날·때 `popup.plan`(11-15 사람 "월요일 오전에 국축연 전화해보기 → 추천 시간대가 오전이 아닌 것 같은데"):** 할 일 팝업에만. 마감 말(까지·마감·제출·내기·'수업 전에'·기한) 없이 날짜·시각·시간대를 쓴 할 일이면 `{ date, from?, to?, said? }`(`from`·`to` = 0시부터 분, `said` = '오전' · '10:00'). 시간대 범위는 위 빈 시간 고르기와 같다. 날짜 없이 시간대만 쓰면 오늘 그때가 남았으면 오늘, 지났으면 내일. 오늘이고 때가 없으면 칸 없음. 화면은 팝업 추천을 그날 그때의 빈 시간으로 보이고('추천 내일 9:00–9:15'), 저장하면 이 기기에 적어 둔다(`taskLocal` `planTask`) — 그날 전에는 오늘 자리를 안 잡고 '내일 오전에 하기로 했어요', 그날엔 그때에서 먼저 자리를 찾는다. DB 칸은 안 늘렸다.
- **끝을 안 정한 일정은 1시간(11-13 사람 요청):** 시각이 있고 끝을 안 썼으면 `end_time` = 시작 + 1시간(자정 앞에서는 23:59)으로 채워 온다. 끝 없이 저장해도 서버가 시작 + 1시간으로 넣는다(자정을 넘으면 다음 날).
- **추천 칸 `popup.guessed`(11-13, 사람 피드백 5 '추천/고르기 명확하게'):** 사람이 쓰지 않았는데 서버가 채운 칸의 이름 배열(`'date'`·`'time'`·`'end_time'`·`'place'`, 없으면 칸 자체가 없음). `date` = 날짜 말 없이 시각만 써서 오늘·내일로 짐작, `time`·`end_time` = 빈 시간에 넣어 봄(`free`)·내 일정에서 가져옴(`from`)·1시간 끝, `place` = 내 일정에서 가져옴. 쓴 길이('2시간')로 낸 끝은 정한 것. 화면은 이 칸을 추천처럼(점선·연하게 — 디자인 규칙), 나머지는 정한 것처럼 보이면 된다. 사람이 그 칸을 고치거나 그대로 저장하면 정한 것이 된다(저장할 때 `guessed`는 안 보내도 된다).
- 고쳤는지는 서버가 `suggested`와 견줘 `log`에 남긴다(팝업 정확도). 응답이 짧은 메모는 2.5초, 긴 메모(120자 이상이나 3줄 이상, 똑똑한 모델)는 8초까지 걸릴 수 있어 화면은 메모를 먼저 붙이고 '살펴보는 중…'을 보인다.
- 아직 화면에 없는 것: 메모 하나 지우기(`DELETE /api/memo/:id`), 더 오래된 메모 불러오기(`before`). 메모 모두 지우기(`DELETE /api/memo`)는 메모 카드가 쓴다.

## 6_feedback (서버 세션) — 있음 (`worker/6_feedback.js`)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `POST /api/feedback` | `{ kind, text, screen }` · kind = `'bug'`(버그) / `'pain'`(불편) / `'idea'`(추가) | `{ ok, issue, url }` → GitHub 이슈(종류·화면·시각·기기·'사용자 #번호'). 한 사람 하루 20개 |
| `POST /api/feedback/error` | `{ message, stack, screen }` (로그인 없어도 됨) | `{ ok, issue, duplicate, capped? }` 같은 오류는 이슈 하나. `capped: true` = 오늘 새 오류 이슈 한도(전체 하루 30개, 로그인 없는 보고는 그날 앞 10개 안에서만 — D1로 기록을 못 보거나 못 남길 때는 이 Worker의 한도)를 넘겨 이슈를 만들지 않음. 로그인 없는 보고는 IP마다 1분에 10개(넘으면 429) |

- 시각·기기(User-Agent)는 서버가 붙인다. 화면은 `screen` 뒤에 `· Android · 홈 화면 앱 · 412×915`처럼 앱 모양·화면 크기를 붙인다(이름·이메일 없음).
- 서버가 이메일·전화번호·긴 숫자·주소(URL)를 지우고 올린다. 화면에도 '개인 정보는 쓰지 마세요'를 붙였다(저장소를 공개하면 누구나 본다).
- 4xx(하루 한도 등)와 503(저장소 사정 안내)은 서버 문장을 창 안에 그대로, 연결 끊김은 `api.js`의 연결 안내 글, 그 밖에는 '의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요'. `GITHUB_TOKEN`이 없으면 서버는 이슈 없이 `log`에만 남긴다.
- 모든 요청 공통(`api.js` `call`): 502·503은 서버 `error` 글 그대로(`db_limit`은 `DB_LIMIT_TEXT`), 그 밖의 5xx(JSON이 아닌 Cloudflare 502 화면 포함)는 서버가 스스로 보고하므로 화면은 '잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요'만, 4xx는 서버 문장(`error`) 그대로(없으면 '문제가 생겼어요. 잠시 후 다시 시도해 주세요'). 서버에 닿지 못하면 연결 안내 글(`error.offline`).
- 화면 오류는 `main.jsx`가 `error`·`unhandledrejection`을 받아 보낸다. 한 번 열었을 때 같은 메시지는 한 번만, 다 합쳐 5개까지, 실패해도 다시 보내지 않는다.

## 9_etl (컨셉 세션, 11-10) — `worker/9_etl.js`, 화면은 메뉴 'eTL 연결·강의자료'(`EtlSheet.jsx`)·'TT Wizard 시간표'(`TtwSheet.jsx`, 11-11)

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/etl` | | `{ ok, connected, last_ok_at, last_error, dead, counts: { notice, file } }` (토큰은 안 돌려줌) |
| `PUT /api/etl` | `{ token }` | 짧거나 띄어쓰기 있는 글(비밀번호 모양)은 400으로 eTL에 보내지도 않음. 1분 안에 다시 연결하면 429 '방금 연결했어요. 잠시 후 다시 시도해 주세요'(이것도 eTL에 보내지 않음). eTL `/users/self`가 받으면 저장하고 바로 한 번 받음 → 위 상태 + `result { ok, courses, tasks, notices, files, calendar, classes, ai }`(classes = 수강편람에서 시간표를 찾은 과목 수). eTL 캘린더 주소가 없으면 eTL `/users/self/profile`의 `calendar.ics`로 같이 넣음 → `calendar { ok, saved, count } \| null`(11-20, 주소는 응답에 안 넣음) |
| `DELETE /api/etl` | | `{ ok, connected: false }` — 토큰 · 공지 · 강의자료 목록과 eTL로 넣은 수업 시간표 · 과목 일정(ext_id `api-…`)을 지움(살아 있는 eTL ICS 주소가 없으면 과제도). 공지에서 찾은 시험·휴강(source `notice`)은 남김 |
| `POST /api/etl/collect` | | 위 상태 + `result`(1분 안에 받았으면 `{ ok, recent: true }`). 이번 요청 한도가 모자라면 `result` `{ ok: false, budget: true, error }` — 아무것도 넣지 않고 다음 차례(Cron) 맨 앞에 선다(연결 `PUT`의 `result`도 같다). Tachyon 쪽 오류(코드 · D1)는 `result` 없이 500(D1 하루 한도 · 잠깐 바쁨이면 503 `{ error, code }`), 이때 상태 `last_error`는 (적을 수 있으면) 'Tachyon 서버 문제로 eTL을 받지 못했어요. 잠시 뒤 다시 해 볼게요'(연결 `PUT`도 같다) |
| `GET /api/etl/items` | | `{ notices: [{ id, course, title, url, posted_at, tag }], files: [...] }` 새 것 먼저, 100개까지. tag = exam·cancel·makeup·none |
| `GET /api/etl/files/:id` | | 강의자료 한 개(`etl_items.id`)를 eTL에서 받아 파일 그대로 흘려보낸다(서버에 남기지 않음, 11-19 — `saveFiles.js`). 404 목록에 없음 · 400 연결 없음·토큰 만료 · 403 잠김 · 502 eTL 실패 |
| `POST /api/etl/ttwizard` | `{ link, save? }` | TT Wizard 시간표 링크(`…#t=<글>`, `#ttw=`, 글만도 됨 — `worker/ttwizard.js`, 11-11 컨셉). `save` 없으면 살펴보기 `{ ok, sem, title, classes: [{ title, found, custom, times: [{ day: '월', start, end(분), place }] }], from, until, replaces }`, `save: true`면 오늘(개강 전이면 개강일)부터 그 학기 종강까지(1학기 3/2~6/15, 2학기 9/1~12/14) 매주 넣기 `{ ok, saved, classes, from, until }`(`classes` = 시각을 아는 수업 수, 살펴보기의 '수업 N개'와 같음) — 시간표 사진과 같은 `source 'timetable'`(새 목록에 없는 시간표 줄과 앞으로의 eTL 수업 `api-class-`만 지우고, 남은 줄은 바뀐 칸만 고침 — 리마인드 · 중요 · 구글 짝 · 일정 변경 표시가 남음). 넣기는 1분에 한 번(그 안이면 429 '방금 넣었어요. 잠시 후 다시 시도해 주세요'). 지금은 `2026-2` 학기만. 400 = 깨진 링크 · 다른 학기('이 링크는 2027년 1학기 시간표라 넣을 수 없어요. 2026년 2학기 TT Wizard 시간표 링크로 다시 넣어 주세요' 꼴) · 끝난 학기('이 시간표의 학기는 이미 끝나 넣을 수 없어요. …', 살펴보기부터) · 한 주 수업 칸 60개 넘음 · 수업이 하나도 없는 링크. 수업은 있는데 시각을 하나도 모르면 살펴보기는 200(넣기는 400) |
| `GET /api/etl/ttwizard` | | 앞으로 2주의 매주 수업(시간표·eTL 수업) → `{ ok, link, count, matched }` — TT Wizard에서 여는 주소(수강편람에서 이름·시각이 맞으면 강좌, 아니면 직접 넣은 일정). 수업이 없으면 404 |

- 원격 D1에 `etl`·`etl_items` 표가 아직 없으면 모두 503(화면: 'eTL 연결은 준비 중이에요').
- 수업 시간표는 events(source `etl`, ext_id `api-class-…`, 잠김, 이름 = 과목 이름, 장소 = '39동 409호') — 수업 사이 동선이 바로 쓴다. 과제는 tasks(source `etl`, ICS와 같은 줄), 공지에서 찾은 시험·휴강·보강은 events(source `notice` — 잠기지 않아 고치기·지우기 됨), 교수가 넣은 과목 일정은 events(source `etl`, ext_id `api-calendar-…`, 잠김).

## 10_together (서버 세션, 11-11) — 있음, 원격 D1에 표가 생기기 전에는 503 (`worker/10_together.js`)

친구 · 그룹 · 그룹별 모임 시간표(when2meet 모양). 모두 로그인 필요. **남에게는 빈/바쁨만** 간다(일정 이름·장소·출처·이메일은 안 보냄). 친구·그룹은 **초대 링크로만** 맺는다(이메일로 사람 찾기 없음). 표가 아직 없으면 모든 요청이 503 `'같이 쓰기를 준비 중이에요…'`.

| 요청 | 보냄 | 받음 |
| --- | --- | --- |
| `GET /api/together` | — | `{ ok, friends: [{ id, name }], groups: [{ id, name, owner, members }] }` (owner = 내가 방장, members = 인원) |
| `POST /api/together/invite` | — | 친구 초대 `{ ok, code, url, expiresAt }`. `url` = `<사이트>/?join=<code>`(7일, 여러 사람이 써도 됨). 카톡 등으로 보낸다. 하루 넘게 남은 내 링크가 있으면 그것을 다시 준다. 한 사람이 살아 있는 링크 20개까지(429) |
| `GET /api/together/join/:code` | — | 미리 보기 `{ ok, kind: 'friend'\|'group', from: { name }, mine, group?: { name, members } }` · 없는 링크 404, 지난 링크 410 |
| `POST /api/together/join` | `{ code }` | `{ ok, kind: 'friend', friend: { id, name }, already? }` 또는 `{ ok, kind: 'group', group: { id, name }, already? }`(`already` = 이미 친구 · 멤버라 바뀐 것 없음) · 내 친구 링크 400, 그룹 30명·내 그룹 20개 넘으면 409 |
| `DELETE /api/together/friends/:id` | — | `{ ok }` 둘 다에서 끊김 · 내 친구 링크도 거둠(끊긴 쪽이 옛 링크로 다시 친구가 되지 않게, 다시 초대하면 새 링크) · 친구 아니면 404 |
| `POST /api/together/groups` | `{ name }` (40자) | `{ ok, group: { id, name, owner: true, members: 1 } }` |
| `GET /api/together/groups/:id` | — | `{ ok, group: { id, name, owner }, members: [{ id, name, owner, me }], meets: [{ id, title, from, to, length, mine }] }` · 멤버가 아니면 404 |
| `PATCH /api/together/groups/:id` | `{ name }` | 방장만(403) |
| `POST /api/together/groups/:id/invite` | — | 그룹 초대 링크(멤버 누구나), 모양은 친구 초대와 같다 |
| `POST /api/together/groups/:id/members` | `{ friendId }` | 내 친구를 바로 넣기 `{ ok, member }`(이미 멤버면 `{ ok, already: true }`) · 친구가 아니면 404(그 사람은 링크로) |
| `DELETE /api/together/groups/:id/members/me` | — | 나가기. 방장이 나가면 가장 먼저 들어온 멤버가 방장, 마지막 사람이면 그룹을 지움 |
| `DELETE /api/together/groups/:id/members/:userId` | — | 내보내기(방장만). 그 그룹 초대 링크를 모두 거둠(내보낸 사람이 옛 링크로 다시 들어오지 않게, 멤버는 새 링크를 만든다) |
| `POST /api/together/groups/:id/meets` | `{ title, from, to, dayStart, dayEnd, slot, length }` | 모임 시간표 만들기 `{ ok, meet }`. 날짜 `YYYY-MM-DD`(끝 날 포함, 14일까지, 다 지난 날짜는 안 됨), 하루 `'09:00'`~`'22:00'`(기본), `slot` 15·30·60분(기본 30), `length` 모임 길이(분, slot 단위, 기본 60) · 틀리면 400 + 알아듣는 문장 |
| `GET /api/together/meets/:id` | — | 아래 '모임 시간표 응답' |
| `GET /api/together/groups/:id/free?from=2026-11-16&days=7&start=08:00&end=24:00` | — | 내 달력에 겹쳐 그릴 '다 같이 빈 시간'(11-13). 기본 오늘부터 7일(14일까지), 08:00~24:00, 30분 칸. `{ ok, group: { id, name }, from, days, dayStart, dayEnd, slot: 30, members, known, slots: [{ start, free }], together: [{ start, end }] }` — `known` = 달력(시각 있는 일정)이 있어 셀 수 있는 사람, `free` = 그 칸이 빈 사람 수, `together` = `known` 모두가 빈 이어진 구간(같은 날 안). **사람 수만** 온다(이름·일정 없음). 끝난 칸(시작 + 30분 <= 지금)은 `free` 0이고 `together`에도 없다(지난 빈/바쁨은 보내지 않음 — 두 사람 그룹이면 상대의 지난 일정이 보여서). 바쁨 셈은 모임 시간표와 같다(시각 일정만, 끝 없으면 1시간). 멤버가 아니면 404, 틀린 값은 400. 읽기만 |
| `PUT /api/together/meets/:id/marks` | `{ marks: [{ start, state }] }` | 내 칸 칠하기. `state` `'free'`(된다)·`'busy'`(안 된다)·`null`(달력대로 되돌림), `start`는 응답 `slots[].start` 그대로 · 응답은 GET과 같음(바로 다시 그리면 됨) |
| `DELETE /api/together/meets/:id` | — | 만든 사람이나 방장만(`meet.canDelete`) |

**모임 시간표 응답:** `{ ok, meet: { id, groupId, group, title, from, to, dayStart, dayEnd, slot, length, canDelete }, members: [{ id, name, me, known }], known, unknown, slots: [{ start, free, who, me, mark }], best: [{ start, end, free, who }] }`

- `slots`는 시간 순(날짜마다 dayStart~dayEnd를 slot분씩). `free` = 그 칸에 되는 사람 수, `who` = 그 사람들 `id`(이름은 `members`에서), `me` = 내 칸 `'free'|'busy'`, `mark` = 내가 칠한 칸이면 `'free'|'busy'`, 아니면 `null`(달력대로).
- 빈/바쁨 정하기: 칠한 칸이 먼저. 안 칠한 칸은 그 사람 달력에 **시각이 있는** 일정이 겹치면 바쁨(종일 일정·마감은 바쁨 아님, 옮긴 일정은 뺌). 달력이 없는 사람(시각 있는 일정이 하나도 없음)은 when2meet처럼 **칠한 '된다' 칸만** 된다.
- `known: false` = 달력도 칠한 칸도 없는 사람(아직 모름). 셈에 안 들어간다 → 화면은 '아직 안 칠한 사람 N명'.
- `best` = 모임 길이만큼 같은 날 이어진 칸 가운데 처음부터 끝까지 되는 사람이 많은 순, 겹치지 않게 3개까지(시간 순으로 줌). 되는 사람이 0이면 없음.
- 칸 진하기는 `free / known`으로 그리면 된다(디자인 '같이' 쪽, 컨셉 11-11 22:27).
- **화면(11-13, 겹쳐 보기):** 주 달력에 `together` 구간을 띠로 그린다(`WeekCalendar.jsx`). 주를 넘기거나 내 일정이 다시 오면 그 주 `from`으로 다시 받는다(7일, 기본 08:00~24:00). `known < members`면 칩에 'n/m명'. 404면 겹쳐 보기를 끈다. 띠를 누르면 메모 하나를 보내고(`POST /api/memo`) 팝업 칸은 고른 시각 그대로, 받은 popup은 `suggested`로만 저장에 보낸다.
- **화면(11-11, `TogetherPage.jsx`·`MeetGrid.jsx`·`JoinSheet.jsx`):** 쪽 '같이' = 친구(초대 링크 복사·보내기, 끊기는 두 번) · 그룹(만들기, 멤버, 초대 링크, 친구 넣기, 나가기·내보내기는 두 번, 방장만 이름 바꾸기) · 모임 시간표(만들기 폼, 진하기 = `free / known`, 흰 점 = 내가 되는 칸, '보기'에서 칸을 누르면 되는 사람 이름, '내 칸 칠하기'에서 누르거나 끌어서 `PUT …/marks` 한 번, '달력대로 되돌리기'). 지난 칸은 옅게·칠하지 않고, 후보에 지난 시각이 섞이면 같은 규칙(`web/src/meet.js`)으로 지금부터 다시 고른다. 503이면 서버 문장만. `?join=<code>`는 로그인 전에 받아 두었다가(`sessionStorage`) 대시보드에서 '초대 받기' 창(미리 보기 → 받기, 404·410은 알아듣는 문장). 예시 모드는 `togetherExample.js`(지어낸 친구 둘·그룹·모임).

## 11_admin (서버 세션, 11-13) — 있음, 개발자만 (`worker/11_admin.js`)

사람 요청 11-13 01:03 '사용자 활동을 개발자가 보는 화면'. 화면은 '개발자 보기' 창(`web/src/components/AdminSheet.jsx`, 11-28): 개발자 계정으로 로그인한 브라우저에서 숨은 주소 `/?admin`으로 처음 열고, 합계를 한 번 받은 기기에는 ☰ 메뉴에 '개발자 보기' 줄이 생긴다(`api.js` `adminSeen`, 로그아웃 · 계정 삭제 때 지움). 열 때 · 기간(7 · 14 · 30일)을 바꿀 때 · '다시 불러오기'를 누를 때만 부르고 자동 새로고침은 없다. 예시는 `/?example&admin`(`adminExample.js`).

| 주소 | 보냄 | 받음 |
|---|---|---|
| `GET /api/admin/summary?days=14` | days 1~30(오늘 포함, 기본 14) | 아래 합계. **개발자가 아니면(로그인 안 함 포함) 404**. 개발자 = 런타임 비밀값 `ADMIN_EMAILS`(쉼표로 이은 이메일)에 든 로그인 이메일, 값이 없으면 아무도 못 봄 · days가 틀리면 400 |

- 받음: `{ ok, from, to, days, activeUsers, daily: [{ day, users, newUsers, memos, actions }], actions: [{ action, total, days: { 'YYYY-MM-DD': n } }], popup: { memos, saved, edited, cancelled }, ai: { calls, failures, failuresByUse, input, output, costUsd, byModel: [{ model, use, calls, avgMs, input, output, costUsd }] }, collect: { ics: { ok, fail }, etl: { ok, fail }, device, night: { ok, fail } }, errors: { reports, feedback }, tables: { users, events, tasks, memos, log_about }, rowsRead }`
- `errors.reports` = 기간에 새 오류 이슈를 만들려 한 횟수(`error_report` 줄 수 — 오류가 난 횟수도, 오류 종류 수도 아님). 30일 안에 처음 본 오류, 완료로 닫은 이슈의 오류가 다시 난 것, 이슈 없이 남은 오류가 다시 난 것(GitHub 연결 전에 난 것은 연결 뒤, GitHub이 못 만든 것은 다음 날부터 — 그래서 GitHub이 며칠 못 만들면 같은 오류가 날마다 하나씩 는다)을 센다. 열린 이슈의 오류 · 하루 새 오류 한도를 넘긴 것은 세지 않는다. `ai`에는 공부방 자료 읽기(`study_read` · `study_read_fail`, `use` `'study_read'`)도 든다.
- `daily.memos` · `popup.memos` · `tables.memos` = 지금 남아 있는 메모 수(지운 메모는 빠져 지난 날 수도 준다) — 팝업 비율은 `popup.saved` · `edited` · `cancelled`(log 수)끼리 볼 것.
- `users`·`activeUsers` = 무엇이든 한 사람 수(Cron·밤 정리·AI 호출·오류 보고 줄은 빼고). 메모만 쓴 사람도 든다(메모 쓰기는 log 줄이 없어 memos 표로 센다). 사람 번호·이름·이메일·메모 글·일정 이름은 오지 않는다.
- `costUsd`는 토큰 × 목록 가격(Claude 문서 11-13: Haiku 5.5 입력 $0.10·출력 $0.50, Sonnet 5.5 $2·$10 / 백만 토큰)으로 어림한 값이다. 캐시·10만 토큰 넘는 프롬프트 값은 따지지 않는다.
- `tables.log_about`은 log 번호 끝이다(지운 줄도 세어 대략). `rowsRead`는 이 합계를 만드느라 D1이 읽은 줄이다. 기간 log 줄 × 2쯤 + 1천쯤이고, 무료 하루 읽기는 500만이다.

## 12_gcal (11-18, 사람 요청) — 있음, 원격 D1에 표가 생기고 구글 콘솔 설정 전에는 `ready: false` (`worker/12_gcal.js`)

구글 기본 캘린더와 일정을 양쪽으로 바로 맞춘다(노션 캘린더는 구글 캘린더를 보여 줘서 같이 맞춰짐). 화면은 메뉴 '구글 캘린더 동기화 · 폰에서 보기'(`CalendarSheet.jsx`).

| 주소 | 하는 일 |
|---|---|
| `GET /api/gcal` | `{ ok, ready, linked, error, pulled_at }` — `error` = `'reconnect'`(토큰이 죽어 다시 연결해야 함 — '끊김'은 이것만) · `'failed'`(그 밖의 잠깐 실패, 원문은 서버 기록에만 — 다음 맞추기 · Cron이 다시 한다) · `null` |
| `GET /api/gcal/connect` | 화면 전체를 옮김 → 구글 동의 → `/?gcal=ok\|denied\|scope\|state\|google\|config\|server\|db_limit`로 돌아옴(뒤 둘은 서버 · DB 실패, `gcalBackText`) |
| `POST /api/gcal/app` | (11-20, 안드로이드 앱) `{ url }` = `/api/gcal/connect?t=<2분짜리 서명 표>`. 앱이 폰 브라우저로 열면(로그인 쿠키 없음) 표로 누구인지 알고, 끝나면 `tachyon://gcal?r=ok\|…`로 앱에 돌아감(`native.js` `gcalInApp`) |
| `POST /api/gcal/sync` | 지금 맞추기 → 맞춘 뒤의 상태 `{ ok, ready, linked, error, pulled_at, changed? }`(`GET /api/gcal`과 같은 모양 + `changed`, 11-21). `changed` = 받아서 바뀐 일정 줄 수(맞췄을 때만 — 0이면 대시보드가 다시 받지 않고, 칸이 없으면 예전처럼 다시 받는다). 실패해도 500 대신 그 상태(`error`), 30초 안에 다시 부르면 구글에 묻지 않고 상태만. 대시보드가 화면에 돌아올 때 부른다('끊김'은 `error: 'reconnect'`일 때만) |
| `DELETE /api/gcal` | 끊기(Tachyon이 넣은 구글 일정 · 아직 못 보낸 지우기도 구글에서 지움 · 구글에서 받아 온 일정은 Tachyon에서 뺌 · 알림 채널 끄기 · 권한 폐기) → `{ ok, linked: false, cleaned }` — `cleaned: false`면 구글에 Tachyon 일정이 남았을 수 있음(화면이 구글 캘린더에서 직접 지우라고 알림). 연결이 없었으면 `cleaned` 없이 `{ ok, linked: false }` |
| `POST /api/gcal/push` | 구글이 부르는 알림(화면은 안 씀) |

연동 중에는 구글 일정(`source: 'google'`)도 고치기 · 지우기가 되고(`fromFeed`가 false), 구독 주소 · 폰 'Tachyon' 캘린더에는 할 일 마감만 들어간다.

## 13_mcp (11-19, 사람 요청) — 있음, 원격 D1에 `ai_links` 표 넣음(11-19) (`worker/13_mcp.js`)

Claude · ChatGPT · Gemini 같은 AI 앱이 Tachyon을 읽고(일정 · 빈 시간 · 할 일 · eTL 공지와 강의자료 · 브리핑 · 메모) 일정 · 할 일을 넣게 하는 원격 MCP 서버. 화면은 메뉴 'AI 앱 연결'(`AiSheet.jsx`): 앱마다 단추 하나로 넣는 화면까지(Claude = 주소를 미리 채운 커넥터 추가 창 `claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Tachyon&connectorUrl=…` · Claude Code = 명령이 채워진 `claude-cli://open?q=` · `vscode://anthropic.claude-code/open?prompt=` · ChatGPT = 주소 복사 + `chatgpt.com/plugins` · Gemini = 주소 복사 + `gemini.google.com/devmode`) · 주소 복사 · 연결된 앱 끊기.

| 주소 | 하는 일 |
|---|---|
| `GET /api/ai` | `{ mcp, links: [{ id, client, host, created_at, used_at }], ready? }` — `mcp`가 AI 앱에 넣을 주소 |
| `DELETE /api/ai/:id` | 연결 끊기(그 앱의 토큰이 바로 안 먹음) |
| `POST /mcp` | AI 앱이 부르는 MCP(JSON-RPC, Bearer 토큰). 도구: `get_briefing` `get_schedule` `find_free_time` `list_tasks` `get_etl` `list_memos`(읽기) · `add_event` `add_task`(넣기) · 공부방 `study_rooms` `study_read` `study_map`(읽기) · `study_room` `study_set_scope` `study_save_map` `study_record`(쓰기, 아래 14_study). `resources/list` · `resources/read` = 학습 지도 창(MCP Apps) 하나 |
| `/.well-known/oauth-*`, `/oauth/*` | AI 앱의 로그인(OAuth 2.1 + PKCE). `/oauth/authorize`는 Tachyon 허락 화면(로그인 안 했으면 로그인부터) |

`POST /api/tasks { title, due?, minutes?, remind? }` → `{ task }`(할 일 바로 넣기, 7_items)도 이때 생김. 화면은 11-19부터 '활동'의 '신청 마감 할 일로'와 할 일을 지운 뒤 스낵바 '되돌리기'가 씀(`api.createTask`).

## 14_study (11-19, 사람 요청) — 있음, 주소 없음(도구는 `13_mcp.js`가 냄) (`worker/14_study.js`)

AI 앱에서 쓰는 시험 공부방 · 튜터. 방 = 이번 학기 eTL 과목 하나(eTL을 연결해 두면 바로 보이고, 처음 열 때 줄이 생김). 튜터는 사용자의 AI 앱, Tachyon은 자료를 찾아 쪽마다 빠짐없이 옮겨 주고 범위 · 개념 지도 · 진도를 지킨다. 화면은 'AI 앱 연결' 창에서 알려 주기만 한다(계정 지우기 때 같이 지움).

- 도구 일곱: `study_rooms`(공부방 목록 · 규칙) · `study_room`(열기 — eTL 자료 맞추기) · `study_set_scope`(시험 범위 안 · 밖, 사용자가 말했을 때만) · `study_read`(자료 읽기 — Claude 빠른 모델 한 번, 하루 `STUDY_READS_PER_DAY`번, 기본 60) · `study_save_map`(학습 지도 저장 — 자료의 모든 쪽이 개념이나 '건너뜀'에 들어가야) · `study_record`(채점 기록) · `study_map`(학습 지도). 그 사람의 eTL 토큰으로만 읽는다.
- 표 `study`(사람 × 과목 한 줄: 시험 · 범위 · 자료 목록 · 읽은 쪽 · 개념 지도 · 결과 · 오답 노트, `worker/migrations/14_study.sql`). 파일 · 옮겨 적은 글은 저장하지 않는다. 원격 D1에 표가 없으면 '공부방은 아직 준비 중이에요'.

## 15_activities (컨셉 세션, 11-19 사람 요청) — 있음 (`worker/15_activities.js`), 화면은 '활동' 쪽(`ActivitiesPage.jsx`)

서울대 공개 게시판(SNU 캘린더 · 일반공지 — 로그인 없이 보이는 페이지)의 새 글을 서버가 가끔 읽어, AI(Haiku, `prompts/activities.js`)가 종류 · 관심 태그 · 한 줄 요약 · 신청 마감 · 행사 때 · 대상을 붙인 카드 목록. 모두에게 같은 공개 자료라 R2 한 파일(`activities/list.json`), DB 표 바꿈 없음. 본문 · 첨부는 저장하지 않는다(카드 칸 + 원문 링크). 메일은 보류(사람 11-19 12:50), SNU비교과(extra.snu.ac.kr)는 학교 로그인 안이라 안 읽음.

| 주소 | 하는 일 |
|---|---|
| `GET /api/activities` | `{ items, kinds, updated_at, refreshing, waiting }` — 로그인 없이도 됨. 2시간 지났으면(못 읽은 글이 남았으면 20초) 답한 뒤 뒤에서 한 걸음(첫 쪽 + 새 글 본문 6개 + AI 한 번) |

item = `{ id, src, url, title, from, to, posted, kind, tags, summary, apply_until('YYYY-MM-DD' 또는 'YYYY-MM-DDTHH:MM'), date, time, end_time, end_date, place, level('학부'|'대학원'|'전체'|null), years, colleges, who, seen }` — 모르는 칸은 null · 빈 배열. 마감이 가까운 순. '안내'(행정 알림)는 빼고 보냄.
거르기(신청 가능 · 관심사 · 시간 됨)와 관심사 · 별표 · 숨기기는 화면이 이 기기에서(`web/src/activities.js`, localStorage `tachyon_activities_v1`). '일정에 넣기'는 `POST /api/events`.

## 16_chat (컨셉 세션, 11-26 사람 요청) — 있음 (`worker/16_chat.js`), 화면은 ☰ 메뉴 → 알림 '메신저에서 일정 찾기'(`ChatFindRow.jsx`, `MeSheet.jsx`의 `AlertRows`가 묶음) · 머리 줄 '메신저 N'(`Dashboard.jsx`, `chatFind.js`)

안드로이드 앱이 폰 알림(카톡 · 문자 · 고른 앱)에서 날짜 · 시각 · 마감 말이 있는 메시지만 폰 안에 담고(`app/android-native/.../chat/`), 화면이 앱을 열 때 그 글 · 받은 시각만 보낸다. 서버는 메모 팝업과 같은 길(`3_memo_popup.js suggestEvent`)로 후보만 만들고 **아무것도 저장하지 않는다**(로그에는 개수만). 방 이름 · 보낸 사람은 오지 않는다.

| 주소 | 보내는 것 | 받는 것 |
|---|---|---|
| `POST /api/chat/find` | `{ items: [{ text, at }] }` — 8개까지(넘으면 400), `text` 600자까지 읽음, `at` = 받은 시각(밀리초 · ISO, '내일'은 받은 날 기준, 2주보다 오래되면 빠짐) | `{ found: [{ i, popup }] }` — `i` = items 번호, `popup` = 메모 팝업 모양. 일정 · 할 일이 아니거나 날짜가 이미 지난 것은 빠짐. 10분에 6번까지(넘으면 429) |

사람이 후보에서 '저장'을 누르면 화면이 그때 메모를 넣고(`POST /api/memo { text: '[카카오톡] …', suggest: false }`) 메모 팝업 저장(`POST /api/memo/:id/save`)과 같은 길로 넣는다. '버리기'는 서버에 아무것도 보내지 않는다.

## 17_news (컨셉 세션, 11-27 사람 B-27) — 있음 (`worker/17_news.js`), 화면은 ☰ 메뉴 → 알림 'eTL 새 소식 알림'(`NewsRow.jsx`, `AlertRows`) · 소식 창(`NewsSheet.jsx`) · 대시보드 알림 줄(`news.js`)

`9_etl.js`가 eTL을 받을 때마다 과제(마감 · 제출 · 성적 · 안 냄) · 공지 · 강의자료를 지난 모습과 견줘 새 소식을 R2(`news/<사용자 번호>/state.json`, 최근 60개)에 적는다. 처음 받을 때는 모습만(소식 없음). DB 표 바꿈 없음. eTL 연결 끊기 · 계정 지우기가 지운다.

| 주소 | 보내는 것 | 받는 것 |
|---|---|---|
| `GET /api/news?after=<번호>` | — | `{ news: [{ id, kind, title, course?, at, due?, prev_due?, submitted_at?, url?, posted? }], last, kinds, etl }` — `kind` = `assignment` 새 과제 · `due` 마감 바뀜 · `submitted` 제출 확인 · `missing` 안 냄 · `graded` 성적(점수 없음) · `notice` 새 공지 · `file` 새 강의자료 |
| `PUT /api/news/prefs` | `{ kinds }` | `{ kinds }` 알림으로 받을 종류(기본 없음, 모르는 종류는 버림) |
| `GET /api/news/push` | — | `{ ready, key }` 웹 푸시 준비(Cloudflare 비밀값 `VAPID_PUBLIC_KEY` · `VAPID_PRIVATE_KEY`) · 공개 키 |
| `PUT /api/news/push` | `{ subscription }` | `{ ok }` 이 브라우저 받기(알려진 푸시 서버 주소만, 한 사람 5개) |
| `DELETE /api/news/push` | `{ endpoint }` | `{ ok }` |

웹 푸시는 내용 없는 깨우기만 보낸다(암호화 · 글 실림 없음) → 서비스 워커(`web/public/sw.js`)가 `GET /api/news`로 읽어 켠 종류의 최근 소식을 띄운다. 9_etl.js의 요청 한도(무료 요금제 한 번 바깥 요청 50개) 안에서 보낸다. 안드로이드 앱은 웹 푸시 대신 폰 안 일(`app/android-native/.../news/`)이 30분쯤마다 읽는다.

## 아직 화면이 없는 것 (2단계)

- 시간표 사진: `POST /api/timetable` → 확인 팝업 → `POST /api/timetable/save` / `cancel` (AI · 서버만 있음 — 화면은 아직 없음, 계획.md '시간표 사진' 칸). `POST /api/timetable`(사진 바이트 3.7MB까지, 10분에 5번 — 넘으면 429) → `{ photo: null, classes, dropped, note, from, until }` — `dropped` = 요일 · 시각이 이상해 뺀 칸 수, 0보다 크면 확인 팝업에서 'n칸은 읽지 못해 뺐어요. 빠진 수업은 직접 넣어 주세요'처럼 알린다. 저장은 수업 60개까지 · `from`이 오늘 앞이면 오늘부터 · 그 기간에 넣을 수업이 없으면 400 · 다시 저장해도 안 바뀐 수업의 리마인드 · 중요 표시는 남는다. 올리는 곳에 "이름·학번이 보이면 가리고 올려 주세요" 한 줄을 꼭 넣는다(사진이 그대로 Claude API로 감, 컨셉 11-09 19:50 · 개인정보처리방침 초안 1절). eTL을 연결하면 시간표가 저절로 들어오니(컨셉 d53b360) 사진은 eTL을 안 쓰는 사람용.

## 빌드·배포

- `wrangler.toml`의 `[build]`가 `wrangler dev`·`wrangler deploy` 때마다 `web/`을 빌드하고, `[assets]`가 `web/dist`를 내보낸다. `/api/*`·`/mcp`·`/oauth/*`·`/.well-known/*`는 늘 Worker가 먼저 받고(`run_worker_first`), 그 밖의 없는 주소는 `index.html`(한 페이지 앱).
- `web/public/_headers`가 `dist`로 들어간다: `sw.js`·`index.html`은 `no-cache`, `/assets/*`는 1년.
- 서비스 워커(`web/public/sw.js`)는 `/api/*`를 저장하지 않는다.
- 화면만 고칠 때: `npm --prefix web run dev`(5173, `/api`는 `wrangler dev`의 8787로 넘긴다).
