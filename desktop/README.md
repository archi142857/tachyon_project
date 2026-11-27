# Tachyon 데스크톱 앱

배포 사이트(https://tachyon.tachyon-project.workers.dev)를 창 하나에 띄우는 Electron 앱이다. 화면은 사이트 그대로라, 사이트를 고치면 앱도 바로 바뀐다(폰 앱 `app/`과 같은 생각).

## 앱만 하는 일

| 일 | 어떻게 |
|---|---|
| 구글 로그인 | 구글은 앱 안 화면의 로그인을 막는다. 그래서 기본 브라우저로 `/api/login?app=…`을 열고, 끝나면 `tachyon://login?ticket=…`으로 앱에 돌아온다(폰 앱과 같은 표 방식, `worker/1_login.js`) |
| 구글 캘린더 연결 | 같은 이유로 브라우저에서. `/api/gcal/app`이 준 2분짜리 표 주소를 열고 `tachyon://gcal?r=…`로 돌아온다 |
| eTL 원터치 | 작은 창에서 서울대 로그인만 하면 eTL 쪽에서 토큰 · 캘린더 주소를 만들어 온다(`web/src/etlToken.js` nativeScript — 폰 `EtlPlugin.kt`와 같은 script) |
| 빠른 메모 | 트레이 메뉴 또는 Ctrl+Alt+M(맥 ⌘+Alt+M)으로 작은 창. Enter로 보내고, 일정 · 할 일 같으면 '넣을까요?'를 한 번 묻는다 |
| 트레이 | 창을 닫아도 트레이에 남는다. 끝내기는 트레이 메뉴에서 |

바깥 주소(eTL 강의자료, 구글 문서 등)는 기본 브라우저로 연다.

## 파일

1. `main.js` — 창 · 트레이 · 단축키 · `tachyon://` 받기 · 브라우저 로그인 · eTL 창
2. `preload.js` — 사이트에 `window.TachyonDesktop`(eTL 로그인 · 빠른 메모)을 넣는다. 화면 `web/src/native.js`가 이것을 본다
3. `etl-preload.js` — eTL 창에 `TachyonEtl.done`을 넣는다
4. `memo.html` · `memo-preload.js` — 빠른 메모 창

## 실행 · 만들기

```sh
cd desktop
npm install
npm start                      # 개발: 창 띄우기 (TACHYON_URL=http://localhost:5173 npm start 로 다른 주소)
npm run dist                   # 이 기계용 설치 파일 → desktop/dist/
```

GitHub Actions `데스크톱 앱`(.github/workflows/desktop.yml)이 main에 올릴 때마다 윈도 · 맥 · 리눅스 설치 파일을 만들어 Releases '데스크톱-시험판'에 올린다.

- 윈도: `Tachyon-win-x64.exe`. 서명이 없어 SmartScreen이 막으면 '추가 정보 → 실행'
- 맥: `Tachyon-mac-*.dmg`. 서명이 없어 처음 한 번은 앱을 Control+클릭 → 열기
- 리눅스: `.AppImage`(실행 권한 주고 실행) 또는 `.deb`. `tachyon://` 돌아오기는 `.deb`가 확실하다(AppImage는 데스크톱 등록이 있어야 한다)

ponytail: 서명 · 자동 업데이트 없음. 사람이 늘면 electron-updater + 코드 서명.
