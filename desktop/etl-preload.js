// eTL 로그인 창에만 넣는 다리: 화면이 준 script가 TachyonEtl.done(JSON)으로 토큰 · 캘린더 주소를 돌려준다(main.js가 eTL 쪽인지 확인)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('TachyonEtl', { done: (json) => ipcRenderer.send('etl-done', String(json)) });
