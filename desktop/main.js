// Tachyon 데스크톱 앱(11-28 사람 "데스크탑 앱도 만들어줘"). 흐름과 실행법: desktop/README.md
//
// 배포 사이트를 창 하나에 그대로 띄운다(폰 앱 app/과 같은 생각 — 화면을 고치면 앱도 바로 바뀐다). 앱만 하는 일:
//   1. 구글 로그인 · 구글 캘린더 연결: 구글은 앱 안 화면에서 로그인을 막는다 → 기본 브라우저로 열고 tachyon:// 주소로 돌아온다
//      (폰 앱과 같은 표 방식, 서버 worker/1_login.js · 12_gcal.js, 화면 web/src/native.js 머리말)
//   2. eTL 원터치: 작은 창에서 서울대 로그인만 하면 eTL 쪽에서 토큰 · 캘린더 주소를 만들어 온다(폰 EtlPlugin.kt와 같은 script)
//   3. 빠른 메모: 트레이 메뉴 · 단축키(Ctrl+Alt+M, 맥 ⌘+Alt+M)로 작은 창(memo.html)을 띄워 바로 적는다
//   4. 창을 닫아도 트레이에 남는다(단축키 메모가 늘 되게). 끝내기는 트레이 메뉴에서
// 바깥 주소는 기본 브라우저로 연다.
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, session, shell } = require('electron');
const crypto = require('node:crypto');
const path = require('node:path');

const SITE = (process.env.TACHYON_URL || 'https://tachyon.tachyon-project.workers.dev').replace(/\/$/, '');
const ORIGIN = new URL(SITE).origin;
const ETL_HOST = 'myetl.snu.ac.kr';
const ICON = path.join(__dirname, 'build', 'icon.png');
const MEMO_KEY = 'CommandOrControl+Alt+M';

let win = null;
let memoWin = null;
let tray = null;
let quitting = false;
let loginV = null; // 브라우저 로그인 비밀(v). 표를 쿠키로 바꿀 때 같이 낸다
let pendingUrl = process.argv.find((a) => a.startsWith('tachyon://')) ?? null; // 꺼져 있을 때 tachyon://로 켜졌으면(윈도 · 리눅스)

if (!app.requestSingleInstanceLock()) app.quit();
// 개발 중(electron .)에는 실행 파일 + 이 폴더를 등록해야 tachyon://가 이 앱을 연다
if (process.defaultApp) app.setAsDefaultProtocolClient('tachyon', process.execPath, [path.resolve(process.argv[1] ?? '.')]);
else app.setAsDefaultProtocolClient('tachyon');
app.setAppUserModelId('com.tachyonproject.desktop'); // 윈도 알림에 앱 이름이 붙게

app.on('second-instance', (_e, argv) => {
  const url = argv.find((a) => a.startsWith('tachyon://'));
  if (url) openTachyonUrl(url);
  else show();
});
app.on('open-url', (e, url) => {
  // 맥은 tachyon://를 여기로 준다(켜지기 전에도 올 수 있다)
  e.preventDefault();
  if (app.isReady() && win) openTachyonUrl(url);
  else pendingUrl = url;
});

let memoKeyOk = false;
app.whenReady().then(() => {
  createWindow();
  // 다른 앱이 이미 쓰면 false — 그때는 트레이 메뉴에 단축키를 적지 않는다(3차 점검 T19: 안 되는 단축키를 계속 안내했다)
  memoKeyOk = globalShortcut.register(MEMO_KEY, quickMemo);
  createTray();
  if (pendingUrl) win.webContents.once('did-finish-load', () => openTachyonUrl(pendingUrl));
});
app.on('activate', show); // 맥: 독 아이콘을 누르면
app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {}); // 트레이에 남는다

function createWindow() {
  // 흔한 노트북 화면(1366×768 · 1280×720)보다 창이 컸다(3차 점검 T30) → 작업 영역의 90 %까지만
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, Math.round(area.width * 0.9)),
    height: Math.min(860, Math.round(area.height * 0.9)),
    minWidth: 380,
    minHeight: 560,
    title: 'Tachyon',
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: '#f4f1ea',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  guard(win.webContents);
  if (process.platform !== 'darwin') win.removeMenu(); // Alt를 누르면 영어 기본 메뉴줄이 나왔다(T91). 맥은 편집 단축키 때문에 둔다
  win.loadURL(SITE);
  win.on('close', (e) => {
    if (quitting || !tray) return;
    e.preventDefault(); // 닫기 = 숨기기(트레이에 남음)
    win.hide();
  });
}

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }));
  } catch {
    tray = null; // 트레이가 없는 데스크톱: 창 닫기 = 끝내기
    return;
  }
  tray.setToolTip('Tachyon');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Tachyon 열기', click: show },
      { label: memoKeyOk ? `빠른 메모 (${process.platform === 'darwin' ? '⌘+Alt+M' : 'Ctrl+Alt+M'})` : '빠른 메모', click: quickMemo },
      { type: 'separator' },
      { label: '끝내기', click: () => app.quit() },
    ]),
  );
  tray.on('click', show);
}

/** 화면이 다른 곳으로 가려 할 때: 바깥 사이트는 기본 브라우저, 구글 로그인 · 캘린더 연결은 브라우저 표 방식으로 */
function guard(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    let to;
    try {
      to = new URL(url);
    } catch {
      return;
    }
    if (to.origin !== ORIGIN) {
      e.preventDefault();
      outside(url);
    } else if (to.pathname === '/api/login' && !to.searchParams.has('app')) {
      e.preventDefault();
      browserLogin();
    } else if (to.pathname === '/api/gcal/connect' && !to.searchParams.has('t')) {
      e.preventDefault();
      gcalOutside();
    }
  });
}

function outside(url) {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
}

/** 화면 안에서 연 것처럼 옮긴다(Sec-Fetch-Site: same-origin — /api/login/ticket이 이것만 받는다) */
const go = (to) => win.webContents.executeJavaScript(`location.href = ${JSON.stringify(to)}`);

function browserLogin() {
  loginV = crypto.randomBytes(32).toString('hex');
  const check = crypto.createHash('sha256').update(loginV).digest('base64url');
  shell.openExternal(`${SITE}/api/login?app=${check}`);
}

async function gcalOutside() {
  // 2분짜리 표가 붙은 주소(브라우저엔 로그인 쿠키가 없어서). 끝나면 tachyon://gcal?r=…로 돌아온다
  const r = await page('/api/gcal/app', {}).catch(() => null);
  if (r?.data?.url) shell.openExternal(r.data.url);
  else go('/?gcal=server');
}

/** tachyon://login?ticket=… · tachyon://gcal?r=… · tachyon://memo */
function openTachyonUrl(url) {
  pendingUrl = null;
  let to;
  try {
    to = new URL(url);
  } catch {
    return;
  }
  if (to.host === 'memo') return quickMemo();
  show();
  if (to.host === 'gcal') {
    const r = JSON.stringify(to.searchParams.get('r') || 'state');
    // 대시보드가 떠 있으면 그 자리에서 알린다(native.js listenAppLogin과 같게)
    return win.webContents.executeJavaScript(
      `if (window.dispatchEvent(new CustomEvent('tachyon:gcal', { detail: ${r}, cancelable: true }))) location.href = '/?gcal=' + encodeURIComponent(${r})`,
    );
  }
  if (to.host !== 'login') return;
  const ticket = to.searchParams.get('ticket');
  const v = loginV;
  loginV = null;
  go(ticket && v ? `/api/login/ticket?t=${encodeURIComponent(ticket)}&v=${v}` : `/?login_error=${encodeURIComponent(to.searchParams.get('error') || 'state')}`);
}

/** 사이트 API를 화면 안에서 부른다(로그인 쿠키 · Origin 그대로) → { status, data } */
function page(p, body) {
  return win.webContents.executeJavaScript(
    `fetch(${JSON.stringify(p)}, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body ?? {}))} })
      .then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }))`,
  );
}

// ── 빠른 메모 ──

function quickMemo() {
  if (memoWin) {
    memoWin.show();
    memoWin.focus();
    return;
  }
  memoWin = new BrowserWindow({
    width: 440,
    height: 300,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    title: '빠른 메모',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'memo-preload.js') },
  });
  if (process.platform !== 'darwin') memoWin.removeMenu();
  memoWin.loadFile(path.join(__dirname, 'memo.html'));
  memoWin.on('closed', () => (memoWin = null));
}
ipcMain.handle('memo-post', (_e, p, body) => {
  if (!/^\/api\/memo(\/\d+\/(save|cancel))?$/.test(p)) return { status: 400, data: null }; // 메모 길만
  return page(p, body).catch(() => ({ status: 0, data: null }));
});
ipcMain.on('memo-close', () => memoWin?.close());

// ── eTL 원터치 ──

const etlSession = () => session.fromPartition('persist:etl'); // 서울대 로그인은 이 창에만 남는다(다음 연결은 바로)

ipcMain.handle(
  'etl-login',
  (_e, url, script) =>
    new Promise((resolve) => {
      const w = new BrowserWindow({
        width: 520,
        height: 760,
        parent: win,
        title: 'eTL 로그인',
        icon: ICON,
        autoHideMenuBar: true,
        webPreferences: { session: etlSession(), preload: path.join(__dirname, 'etl-preload.js') },
      });
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        if (!w.isDestroyed()) w.destroy();
        resolve(r);
      };
      const onEtl = () => {
        try {
          const u = new URL(w.webContents.getURL());
          return u.protocol === 'https:' && u.hostname === ETL_HOST;
        } catch {
          return false;
        }
      };
      // eTL 쪽이 뜰 때마다 화면이 준 script(web/src/etlToken.js nativeScript)를 돌린다 → TachyonEtl.done(JSON)
      w.webContents.on('did-finish-load', () => {
        if (onEtl()) w.webContents.executeJavaScript(script, true).catch(() => {});
      });
      w.webContents.ipc.on('etl-done', (_ev, json) => {
        if (!onEtl()) return; // 로그인 중 거치는 다른 사이트가 부르면 무시
        let r;
        try {
          r = JSON.parse(String(json));
        } catch {
          return;
        }
        if (r?.wait) return; // 아직 로그인 전 — 다음 쪽에서 다시
        finish(r);
      });
      w.webContents.setWindowOpenHandler(({ url: u }) => {
        outside(u);
        return { action: 'deny' };
      });
      w.on('closed', () => finish({ closed: true }));
      w.loadURL(url);
    }),
);
ipcMain.handle('etl-clear', () => etlSession().clearStorageData());
ipcMain.handle('quick-memo', () => quickMemo());
