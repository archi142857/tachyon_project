// 빠른 메모 창(memo.html)의 다리: 메모 API는 main.js가 Tachyon 창 안에서 부른다(로그인 쿠키 그대로)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('memo', {
  post: (path, body) => ipcRenderer.invoke('memo-post', path, body), // → { status, data }
  close: () => ipcRenderer.send('memo-close'),
});
