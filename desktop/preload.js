// Tachyon 창(배포 사이트)에 넣는 다리: 화면 web/src/native.js가 window.TachyonDesktop을 보고 데스크톱 앱인 줄 안다
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('TachyonDesktop', {
  /** eTL 로그인 창 → { token, ics } | { error } | { closed: true }(창을 닫음) */
  etlLogin: (url, script) => ipcRenderer.invoke('etl-login', url, script),
  /** 로그아웃 뒤: eTL 창의 서울대 로그인을 지운다 */
  etlClear: () => ipcRenderer.invoke('etl-clear'),
  /** 빠른 메모 창 띄우기 */
  quickMemo: () => ipcRenderer.invoke('quick-memo'),
});
