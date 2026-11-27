# Tachyon 안드로이드 앱

배포된 사이트(`capacitor.config.json`의 `server.url`)를 그대로 띄우는 껍데기다. 화면을 고치면 앱도 바로 바뀌고, 앱을 다시 만들 필요가 없다.
앱이라서 되는 것:

| 기능 | 화면 쪽 | 서버 쪽 |
|---|---|---|
| 폰 캘린더 읽기(주소 없이) | `web/src/native.js` `syncDevice` | `worker/2_collect_ics.js` `POST /api/feeds/device` |
| 폰 캘린더에 쓰기(켜면 폰 안 'Tachyon' 캘린더를 서버 목록과 맞춤) | `web/src/native.js` `pushToDevice` | `GET /api/calendar/items` |
| 구글 로그인(폰 브라우저로 나갔다가 `tachyon://login`으로 돌아옴) | `web/src/native.js` `appLogin` | `worker/1_login.js` 앱 로그인 |
| eTL 원터치(11-20): 앱 안 창에서 서울대 로그인만 → 토큰 · eTL 캘린더 주소를 eTL 쪽에서 만들어 옴(`EtlPlugin.kt`, 돌릴 글은 화면이 줌) | `web/src/etlToken.js` `grab` · `native.js` `etlLogin` | `PUT /api/etl`(토큰 → 캘린더 주소도) |
| 구글 캘린더 연동(11-20, 폰 브라우저로 나갔다가 `tachyon://gcal`로 돌아옴) | `web/src/native.js` `gcalInApp` | `worker/12_gcal.js` `POST /api/gcal/app` |
| 알림(아침 브리핑 · 리마인드 · 마감 임박, 서버 푸시 없이 폰이 띄움) | `web/src/native.js` `planReminders` | `GET /api/reminders` |
| 강의자료 폰 저장(11-19, `Download/Tachyon 강의자료/<과목>/`) | `web/src/saveFiles.js` → `TachyonWidget.download()` | `GET /api/etl/files/:id` |
| 홈 화면 위젯(할 일 · 오늘 일정 · 11-27 지금 · 다음 · 빠른 메모, 아래 칸) | `web/src/api.js` `widgetsChanged` | 있던 `/api/tasks` · `/api/events` 그대로 |
| eTL 새 소식 폰 알림(11-27, 아래 칸): 새 과제 · 마감 바뀜 · 제출 확인 · 안 낸 과제 · 성적 · 새 공지 · 새 강의자료 중 ☰ 메뉴 → 알림에서 고른 것을 30분쯤마다 확인해 폰 알림 | `web/src/news.js` · ☰ 메뉴 → 알림 `NewsRow.jsx` | `GET /api/news`(`worker/17_news.js`, 9_etl.js가 받을 때 적음) |
| 메신저에서 일정 찾기(11-26, 아래 칸): 사람이 켜고 폰 '알림 접근'을 허용하면 카톡 · 문자 등 고른 앱 알림에서 날짜 · 시각 · 마감 말이 있는 메시지만 폰 안에 담음 | `web/src/chatFind.js` · ☰ 메뉴 → 알림 `ChatFindRow.jsx` | `POST /api/chat/find`(`worker/16_chat.js`, 저장 안 함) |

## 만들기

이 폴더에는 설정만 있고 `android/` 폴더는 없다. [.github/workflows/android.yml](../.github/workflows/android.yml)이 매번 새로 만든다.

1. `npm install` → `npx cap add android` (안드로이드 프로젝트 생성 + 플러그인 연결)
2. `AndroidManifest.xml`에 `tachyon://` 주소(로그인 돌아오기)와 초대 링크 `https://<서버>/j/<코드>`(앱 링크, 11-28)로 앱이 열리게 두 줄 넣기
3. 앱 아이콘·첫 화면을 Tachyon 것으로: [`android-res/res/`](android-res/res)를 덮어쓴다(기본 `splash.png`는 지움). 그림은 웹 아이콘(`web/public/icons/icon.svg`)과 같고, 바꾸려면 `python3 app/android-res/make_icons.py`로 다시 만든다(Pillow).
4. Kotlin 층 · 위젯 붙이기: `python3 android-native/apply.py android` (아래 칸)
5. 저장소 비밀값 `ANDROID_KEYSTORE_B64` · `ANDROID_KEYSTORE_PASSWORD`가 있으면 `assembleRelease bundleRelease`(고정 서명 APK + 플레이 콘솔용 AAB), 없으면 `assembleDebug`. versionCode = 1000 + 실행 번호(플레이는 올릴 때마다 더 큰 수를 원한다)

### 서명 열쇠 · 앱 링크 (11-28)

- 열쇠는 저장소에 넣지 않는다. 한 사람이 가진 `android-upload.jks`(별칭 `tachyon`)를 저장소 관리자가 비밀값 두 개로 넣는다: `gh secret set ANDROID_KEYSTORE_B64 < <(base64 -w0 android-upload.jks)` · `gh secret set ANDROID_KEYSTORE_PASSWORD`.
- 그 열쇠의 SHA-256 지문(공개 값)은 [wrangler.toml](../wrangler.toml) `ANDROID_CERT_SHA256`에 있고, 서버가 `/.well-known/assetlinks.json`으로 내보낸다([worker/index.js](../worker/index.js)). 폰은 이 파일을 보고 `/j/` 링크를 묻지 않고 앱으로 연다.
- 플레이 콘솔에 올리면 구글이 다른 열쇠로 다시 서명한다('앱 무결성 › 앱 서명'의 SHA-256). 그 지문도 쉼표로 `ANDROID_CERT_SHA256`에 더해야 플레이에서 받은 앱도 링크를 받는다.
- 카톡 안에서 초대 링크를 열면(안드로이드) 로그인 화면 대신 `intent://…/j/<코드>`로 앱을 바로 연다. 앱이 없으면 그 화면에 `web=1`을 붙여 돌아온다([Login.jsx](../web/src/screens/Login.jsx)).
- 앱 안의 eTL 링크(공지 · 강의자료)는 바깥 크롬 대신 eTL 원터치 창으로 연다(서울대 로그인이 그 창에 있다, `native.js` `openEtlLinksInApp`).

`app/`이나 그 워크플로를 고쳐 main에 올리면 돌고, GitHub Actions 화면에서 손으로 돌릴 수도 있다.
APK는 그 실행의 Artifacts에 올라가고, main에서 돈 것만 Releases의 `앱-시험판`에도 올라간다.

## 홈 화면 위젯 (`android-native/`, 11-15)

화면은 여전히 웹(React)이고, Kotlin은 위젯과 그 다리만 맡는다. 새 라이브러리 없이 안드로이드 기본 부품만 쓴다.

- **할 일**: 끝나지 않은 할 일 8개(여유 적은 순)와 마감 말('오늘 18:00' · '내일' · '3일 남음'). 오른쪽 동그라미를 누르면 끝내고 목록에서 빠진다(그 할 일의 폰 알림 — 리마인드 · 마감 임박 · 미룬 것 — 도 지운다).
- **오늘 일정**: 한국 시간 오늘. 종일 먼저, 그다음 시각 순, 끝난 것은 흐리게.
- 줄이나 머리를 누르면 앱이 열린다. 앱에서 로그인한 쿠키를 그대로 쓴다 → 로그인 전이면 '로그인이 필요해요. 앱을 열어 로그인해 주세요', 인터넷이 없으면 마지막 목록 + 'HH:MM에 받음'(오늘 받은 게 아니면 '11/21 23:10에 받음'), 한 번도 못 받았으면 '불러오지 못했어요. 새로고침을 눌러 주세요'.
- 다시 받는 때(홈 화면에 놓인 위젯만): 30분마다(안드로이드가 정함) · 새로고침 단추 · 앱을 나갈 때 · 화면에서 할 일·일정을 바꾼 뒤 1.5초(`TachyonWidget.refresh()`).

| 파일 | 하는 일 |
|---|---|
| `apply.py` | 생성된 프로젝트에 아래를 붙임: Kotlin 복사(생성된 `MainActivity.java` 지움) · `res/` 복사 · manifest 조각 넣기 · Gradle에 Kotlin 켜기. 두 번 돌려도 같음 |
| `kotlin/.../MainActivity.kt` | 앱 시작(위젯 다리 · eTL 원터치 창 등록, 앱을 나갈 때 위젯 갱신) |
| `widget/TachyonApi.kt` · `WidgetStore.kt` · `WidgetRefresh.kt` | 서버에서 받기 · 마지막 결과 저장 · 받아서 두 위젯 다시 그리기 |
| `widget/TasksWidget*.kt` · `TodayWidget*.kt` | 위젯 두 개(틀 + 목록 줄) |
| `widget/WidgetTapActivity.kt` | 줄·체크 누름을 받는 보이지 않는 창(안드로이드 14부터 뒤에서 앱 열기가 막혀서) |
| `widget/WidgetPlugin.kt` | 화면 → 앱 다리: 위젯 새로 받기(`TachyonWidget.refresh()`) · 강의자료 폰 저장(`download({ api, to })` → `Download/<to>`) · 글자판 띄우기(`keyboard()`, 11-27 빠른 메모) |
| `widget/NextWidget.kt` | (11-27) 지금 · 다음 위젯 2×2: 지금 하는 일정(끝 시각까지) 또는 다음 일정을 크게 + 그다음 하나. 오늘 일정과 같은 저장분, 종일은 뺌, 시작 · 끝 · 자정에 다시 그리는 알람(정확하지 않은 알람) |
| `widget/MemoWidget.kt` | (11-27) 빠른 메모 위젯 2×1: 누르면 `tachyon://memo`로 앱을 열고 화면이 메모 칸에 초점 + 글자판(`web/src/native.js` `focusMemo`) |
| `EtlPlugin.kt` | eTL 원터치 창(`TachyonEtl.open({ url, script })`): 앱 안 WebView에 eTL → 로그인하면 eTL 쪽에서 script를 돌려 `TachyonEtl.done(JSON)`으로 받고 닫힘. 로그아웃 · 계정 지우기 뒤 `TachyonEtl.clear()` = 쿠키(서울대 로그인 포함)를 모두 지움 |
| `res/` · `AndroidManifest-application.xml` | 위젯 모양(밝은·어두운 카드) · 등록 |

이 노트북에서 만들어 보기(JDK 21 + Android SDK. 위젯만 볼 때는 2·3단계를 빼도 된다):

```bash
cd app && npm install && npx cap add android
python3 android-native/apply.py android
cd android && ./gradlew assembleDebug
```

## eTL 새 소식 폰 알림 (`android-native/kotlin/.../news/`, 11-27)

사람 11-27 B-27 '알림 · 제출 확인'. 서버가 eTL을 받을 때(한 시간쯤마다) 지난 모습과 견줘 새 소식을 적고(`worker/17_news.js`), 앱은 그 소식을 읽어 폰 알림으로 띄운다. 서버 푸시(FCM) 없이, 새 라이브러리 없이.

- **켜고 끄기:** ☰ 메뉴 → 알림 'eTL 새 소식 알림'(기본 끔). 받을 종류는 서버에(`PUT /api/news/prefs`) — 같은 계정의 브라우저 알림(웹 푸시)과 같은 설정. 로그아웃 · 계정 지우기는 이 폰의 일을 끈다.
- **확인:** 안드로이드 JobScheduler 일(`NewsJob`, 30분쯤마다 · 인터넷이 있을 때 · 폰을 다시 켜도 이어짐) → `GET /api/news?after=<마지막 번호>`(앱 로그인 쿠키) → 켠 종류만 알림, 4개를 넘으면 하나로 묶음. 켤 때까지의 소식은 알리지 않는다.
- **알림 글:** 성적은 점수 없이 '성적이 나왔어요'만(잠금 화면). 누르면 앱이 열린다. 글은 화면 `web/src/news.js` · `web/public/sw.js`와 같은 말.

| 파일 | 하는 일 |
|---|---|
| `news/NewsCheck.kt` | 켜짐 · 마지막 번호, 서버에서 읽기 → 알림(채널 'eTL 새 소식'), 알림 글 |
| `news/NewsJob.kt` | 30분쯤마다 도는 일(등록 · 지우기 · 있나) |
| `news/NewsPlugin.kt` | 화면 다리 `TachyonNews`: `start({ after })` · `stop` · `status` · `check` |

11-27 이 컨테이너에서 CI와 같은 순서로 APK 빌드됨, Robolectric으로 알림 글 · 켜기 · 일 등록을 봤다(시험 파일은 저장소 밖). 실제 폰 · 진짜 eTL은 아직.

## 메신저에서 일정 찾기 (`android-native/kotlin/.../chat/`, 11-26)

사람 11-26 "카톡 같은 거 자동으로 켜놓으면 수집하게 못하나? 설정으로 켜거나 끌 수 있게 하고". 안드로이드 '알림 접근'(NotificationListenerService)으로 만든다. 아이폰은 다른 앱 알림을 읽는 길이 없다.

- **켜고 끄기:** Tachyon ☰ 메뉴 → 알림 '메신저에서 일정 찾기'(기본 끔). 켜면 폰 설정의 Tachyon '알림 접근'을 허용하러 가는 단추. 끄면 폰 안에 담은 것도 지운다. 로그아웃 · 계정 지우기도 끈다.
- **읽는 것:** 고른 앱(기본 카카오톡 · 문자, 그 밖에 에브리타임 · 슬랙 · 디스코드 · 팀즈 · 텔레그램 · 라인 · 인스타그램)의 알림만 연다. 다른 앱 알림은 열지 않고 돌아간다.
- **담는 것:** 날짜 · 시각 · 마감 말이 있는 메시지만(`ChatRead.keep`) 폰 안(SharedPreferences, 50개 · 7일)에. 나머지는 바로 버린다. 서버로는 보내지 않는다 — 앱을 열 때 화면이 글 · 받은 시각만 서버에 보내 후보를 받고, 폰 안 것은 지운다. 방 이름 · 보낸 사람 이름은 폰 화면에만.
- **찾으면 알림:** 같은 줄에서 켜면(기본 끔) Tachyon 알림 하나 — 개수만, 메시지 글은 안 보인다.
- **못 읽는 것:** 알림이 안 오는 메시지(알림 끈 방 · 보고 있는 방 · 내가 보낸 것). 카톡은 설정 → 알림 → 알림 표시 → 알림 내용이 '이름 + 메시지'여야 글이 있다.
- **파일로 깐 APK(안드로이드 13+):** 알림 접근 허용이 '제한된 설정'으로 막힌다 → 앱 정보 → 오른쪽 위 ⋮ → '제한된 설정 허용' 뒤 다시 허용(☰ 메뉴 → 알림 '메신저에서 일정 찾기'에 단추와 안내가 있다).

| 파일 | 하는 일 |
|---|---|
| `chat/ChatCaptureService.kt` | 알림을 받는 서비스(manifest 조각에 등록). 켜짐 · 고른 앱 · 묶음 요약 아님 → 읽기 → 거르기 → 담기 → (켰으면) 알림 |
| `chat/ChatRead.kt` | 알림 → 메시지(대화 모양 알림은 메시지마다 받은 시각, 아니면 제목 · 부제 · 본문). 거르는 말(`keep`) |
| `chat/ChatStore.kt` | 켜기 · 고른 앱 · 알림 여부, 담은 것(같은 메시지는 한 번 · 오래된 것 버림) |
| `chat/ChatPlugin.kt` | 화면 다리 `TachyonChat`: `status` · `set` · `openAccess` · `openAppInfo` · `list` · `remove` · `clear` |
| `chat/ChatNotice.kt` | '찾으면 알림'(개수만) |

11-26 이 노트북(컨테이너)에서 CI와 같은 순서로 APK를 만들어 봤고(빌드 됨), Robolectric 시험으로 알림 읽기 · 거르기 · 담기 · 서비스 흐름을 봤다(시험 파일은 저장소에 넣지 않음). 실제 폰 · 카톡에서는 아직 안 봤다.

## 설치

폰에서 Releases의 `tachyon.apk`를 받아 연다(처음에는 '출처를 알 수 없는 앱' 허용이 필요하다).

## 아직 안 되는 것

- 서명 비밀값을 넣기 전까지는 새 APK로 바꿀 때 앱을 지우고 다시 깐다(시험용 서명 열쇠가 만들 때마다 달라서). 넣은 뒤에는 한 번만 지우고 깔면 다음부터 덮어 깔린다. 화면만 바뀐 것은 다시 깔 필요가 없다.
- 위젯: 실제 폰·런처(삼성 등)별 확인은 아직. 자정을 넘긴 뒤 머리 날짜·흐리게는 다음 갱신(최대 30분)까지 늦을 수 있다.
- 아이폰·아이패드: 같은 설정으로 `npx cap add ios`는 되지만, 기기에 깔려면 맥과 애플 개발자 서명이 필요하다. 그 전에는 사파리 '홈 화면에 추가' + 캘린더 주소 연결을 쓴다.
- 캘린더 종류별(구글·삼성·iCloud) 실기기 확인은 아직 안 했다 → `docs/tachyon/계획.md`.
