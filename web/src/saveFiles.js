// 강의자료를 과목 폴더로 나눠 저장(11-19 사람 "받은 자료들을 데스크탑 혹은 폰에 잘 정리해서 저장하는 옵션").
// 파일은 서버가 eTL에서 받아 그대로 흘려보낸다(GET /api/etl/files/:id — 서버에 남기지 않음, worker/9_etl.js download).
// - 컴퓨터(크롬 · 엣지): 고른 폴더 안 'Tachyon 강의자료/<과목>/<파일>'. 이미 있는 파일은 건너뛴다 → 다시 누르면 새 자료만.
// - 안드로이드 앱: 폰 내려받기 관리자가 'Download/Tachyon 강의자료/<과목>/<파일>'로(app WidgetPlugin.download).
//   폴더를 들여다볼 수 없어 이 기기에서 저장한 자료 번호를 기억해 건너뛴다.
// - 그 밖(폰 브라우저 · 사파리 · 파이어폭스): 폴더에 쓸 수 없다 → canSave() false, 화면이 안내만.
//   ponytail: 필요해지면 zip 한 개로 내려받기
import { OFFLINE_TEXT, SERVER_DOWN_TEXT, SIGNED_OUT } from './api.js';

export const FOLDER = 'Tachyon 강의자료';
const SAVED_KEY = 'tachyon_saved_files';
const BASE = import.meta.env?.VITE_API_BASE || ''; // 서버 주소(api.js와 같게 — 다른 주소에서 화면을 띄울 때만 들어 있다)

/**
 * 파일 · 폴더 이름에 못 쓰는 글자는 _로, 이어진 점은 하나로(폰 앱은 '..'가 든 경로를 막는다), 끝의 점 · 빈칸은 뺀다(윈도우).
 * 길면 확장자를 남기고 80자로 자른다(폰 · 리눅스는 이름 하나에 255바이트 = 한글 85자쯤)
 */
export const safeName = (s) => {
  let name = String(s ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/[. ]+$/, '')
    .trim();
  if (name.length > 80) {
    const ext = /\.[^.\s]{1,8}$/.exec(name)?.[0] || '';
    name = name.slice(0, 80 - ext.length).replace(/[. ]+$/, '') + ext;
  }
  return name || '이름 없음';
};

/** 파일 이름: 한 과목에 같은 이름이 둘 이상이면 모두 확장자 앞에 자료 번호를 붙인다('강의자료 (12).pdf') — 다시 눌러도 같은 이름 */
function fileNames(files) {
  const key = (f) => `${safeName(f.course)}/${safeName(f.title)}`.toLowerCase(); // 윈도우 · 맥은 대소문자를 가리지 않는다
  const count = new Map();
  for (const f of files) count.set(key(f), (count.get(key(f)) || 0) + 1);
  return (f) => (count.get(key(f)) > 1 ? safeName(f.title).replace(/(\.[^.\s]{1,8})?$/, ` (${f.id})$1`) : safeName(f.title));
}

// 자료 하나가 아니라 모두가 안 되는 오류(끊김 · 로그인 풀림 · eTL 연결) — 자료마다 '못 받음'으로 세지 않고 멈춘다
const stop = (text) => Object.assign(new Error(text), { stop: true });

const phone = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.TachyonWidget : null);
export const canSave = () => Boolean(phone() || window.showDirectoryPicker);

const readSaved = () => {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY)) || [];
  } catch {
    return [];
  }
};
// 받을 때마다 적는다 — 폰은 파일마다 받기 시작할 때까지 기다려 오래 걸려서, 도중에 앱이 꺼져도 받은 것은 다음에 건너뛰게
const writeSaved = (ids) => {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...ids]));
  } catch {
    // 기억을 못 해도 저장은 됐다(다음에 같은 걸 또 받을 뿐)
  }
};

/**
 * files = [{ id, course, title }]. onProgress({ saved, skipped, failed }) 한 개마다.
 * → { phone, saved, skipped, failed }, 폴더 고르기를 취소하면 null
 */
export async function saveFiles(files, onProgress = () => {}) {
  const r = { phone: false, saved: 0, skipped: 0, failed: 0 };
  const nameOf = fileNames(files);
  const app = phone();
  if (app) {
    r.phone = true;
    // 안드로이드 9 이하는 공용 Download에 쓸 권한이 없다(옛 앱은 통째로 꺼진다) → 부르지 않고 안내만. 앱 화면(WebView)의 사용자 에이전트는 실제 판을 적는다
    if (/Android [7-9][.;]/.test(globalThis.navigator?.userAgent)) throw new Error('이 폰(안드로이드 9 이하)에서는 저장할 수 없어요. 컴퓨터의 크롬 · 엣지에서 저장해 주세요');
    const seen = new Set(readSaved());
    for (const f of files) {
      if (seen.has(f.id)) r.skipped++;
      else {
        try {
          // 내려받기 관리자는 경로를 주소로 다시 읽어 '#' 뒤를 자르고 '%XX'를 푼다 → 폰 경로에서만 _로(자료 번호로 기억하니 이름이 바뀌어도 다시 받지 않는다)
          await app.download({ api: `/api/etl/files/${f.id}`, to: `${FOLDER}/${safeName(f.course)}/${nameOf(f)}`.replace(/[#%]/g, '_') });
          seen.add(f.id);
          writeSaved(seen);
          r.saved++;
        } catch (err) {
          if (err?.code === 'UNIMPLEMENTED' || /not implemented/i.test(err?.message)) throw new Error('지금 깔린 앱에서는 저장할 수 없어요. 지금 앱을 지우고 새 앱(Releases의 tachyon.apk)을 깔아 주세요. Releases 주소: github.com/archi142857/snu_second_brain_project/releases');
          r.failed++;
        }
      }
      onProgress(r);
    }
    return r;
  }

  let picked;
  try {
    picked = await window.showDirectoryPicker({ id: 'tachyon-files', mode: 'readwrite', startIn: 'documents' });
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
  const root = picked.name === FOLDER ? picked : await picked.getDirectoryHandle(FOLDER, { create: true });
  for (const f of files) {
    try {
      const dir = await root.getDirectoryHandle(safeName(f.course), { create: true });
      const name = nameOf(f);
      // 빈 파일(받다가 탭이 닫혀 남은 것)은 없는 것으로 보고 다시 받는다
      const old = await dir.getFileHandle(name).then((h) => h.getFile(), () => null);
      if (old?.size) r.skipped++;
      else {
        const res = await fetch(`${BASE}/api/etl/files/${f.id}`, { credentials: 'include' }).catch(() => {
          throw stop(globalThis.navigator?.onLine === false ? OFFLINE_TEXT : SERVER_DOWN_TEXT); // 다른 화면과 같은 말(api.js)
        });
        if (res.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT)); // 화면 전체가 로그인으로(api.js와 같게)
        if (res.status === 400 || res.status === 401) throw stop((await res.json().catch(() => null))?.error); // eTL 연결 없음 · 토큰 만료 · 로그인 풀림 — 서버 안내 글 그대로
        if (!res.ok) throw new Error(res.status);
        // 받다 끊기거나 쓰기를 못 열면 빈 파일을 지운다 — 남으면 다음에 '이미 있음'으로 건너뛰게 된다
        const file = await dir.getFileHandle(name, { create: true });
        await file
          .createWritable()
          .then((out) => res.body.pipeTo(out))
          .catch(async (err) => {
            await dir.removeEntry(name).catch(() => {});
            throw err;
          });
        r.saved++;
      }
    } catch (err) {
      if (err?.stop) throw err;
      r.failed++;
    }
    onProgress(r);
  }
  return r;
}
