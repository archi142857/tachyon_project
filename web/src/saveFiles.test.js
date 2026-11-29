// 강의자료 과목 폴더 저장(saveFiles.js): 이름 고치기, 컴퓨터 폴더(이미 있으면 건너뜀 · 빈 파일은 다시 받음 · 받다 끊긴 파일은 지움 · 같은 이름엔 번호 ·
// 끊김 · 로그인 풀림 · eTL 연결 끝남은 멈춤), 폰 앱(전에 받은 것 건너뜀 · 받을 때마다 기억 · 못 받은 것만 다시 · 경로의 # % · 안드로이드 9 이하). 자료는 지어낸 예시다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGNED_OUT } from './api.js';
import { FOLDER, safeName, saveFiles } from './saveFiles.js';

// 가짜 폴더: { name, kids: Map }. 파일은 문자열
function folder(name, kids = new Map()) {
  return {
    name,
    kids,
    async getDirectoryHandle(n, { create } = {}) {
      if (!kids.has(n)) {
        if (!create) throw new DOMException('없음', 'NotFoundError');
        kids.set(n, folder(n));
      }
      return kids.get(n);
    },
    async getFileHandle(n, { create } = {}) {
      if (!kids.has(n)) {
        if (!create) throw new DOMException('없음', 'NotFoundError');
        kids.set(n, '');
      }
      return {
        getFile: async () => new Blob([kids.get(n)]),
        createWritable: async () => {
          let text = '';
          return new WritableStream({ write: (c) => void (text += new TextDecoder().decode(c)), close: () => void kids.set(n, text) });
        },
      };
    },
    async removeEntry(n) {
      kids.delete(n);
    },
  };
}

const files = [
  { id: 1, course: '예시 생물', title: '1주차.pdf' },
  { id: 2, course: '예시 생물', title: '2주차.pdf' },
  { id: 3, course: '예시/화학', title: '잠긴 자료.pdf' },
];

beforeEach(() => {
  const store = new Map();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
});
afterEach(() => vi.unstubAllGlobals());

describe('saveFiles', () => {
  it('파일 이름에 못 쓰는 글자는 _로', () => {
    expect(safeName('a/b:c?.pdf')).toBe('a_b_c_.pdf');
    expect(safeName('끝 점. ')).toBe('끝 점');
    expect(safeName('')).toBe('이름 없음');
    expect(safeName('3장 정리...pdf')).toBe('3장 정리.pdf'); // 폰 앱은 '..'가 든 경로를 막는다
    expect(safeName(`${'가'.repeat(100)}.pdf`)).toBe(`${'가'.repeat(76)}.pdf`); // 길면 확장자를 남기고 80자로
  });

  it('컴퓨터: Tachyon 강의자료/<과목>/<파일>, 이미 있으면 건너뛰고 못 받은 것(403)은 못 받음으로 센다', async () => {
    const picked = folder('문서');
    window.showDirectoryPicker = async () => picked;
    vi.stubGlobal('fetch', async (url) => (url.endsWith('/3') ? new Response('잠김', { status: 403 }) : new Response(`내용${url.at(-1)}`)));
    expect(await saveFiles(files)).toEqual({ phone: false, saved: 2, skipped: 0, failed: 1 });
    const root = picked.kids.get(FOLDER);
    expect(root.kids.get('예시 생물').kids.get('1주차.pdf')).toBe('내용1');
    expect(root.kids.get('예시_화학').kids.size).toBe(0);
    expect(await saveFiles(files)).toEqual({ phone: false, saved: 0, skipped: 2, failed: 1 }); // 다시 누르면 새 것만
    root.kids.get('예시 생물').kids.set('2주차.pdf', ''); // 받다가 탭이 닫혀 남은 빈 파일
    expect(await saveFiles(files)).toEqual({ phone: false, saved: 1, skipped: 1, failed: 1 });
    expect(root.kids.get('예시 생물').kids.get('2주차.pdf')).toBe('내용2');
  });

  it('컴퓨터: 받다 끊기면 만든 빈 파일을 지운다', async () => {
    const picked = folder('문서');
    window.showDirectoryPicker = async () => picked;
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ start: (c) => c.error(new Error('예시: 끊김')) })));
    expect(await saveFiles(files.slice(0, 1))).toEqual({ phone: false, saved: 0, skipped: 0, failed: 1 });
    expect(picked.kids.get(FOLDER).kids.get('예시 생물').kids.has('1주차.pdf')).toBe(false); // 남으면 다음에 '이미 있음'으로 건너뛴다
  });

  it('컴퓨터: eTL 연결 끝남(400)은 서버 글로 멈추고, Tachyon 강의자료 폴더를 고르면 그 안에 바로', async () => {
    const picked = folder(FOLDER);
    window.showDirectoryPicker = async () => picked;
    vi.stubGlobal('fetch', async () => Response.json({ ok: false, error: '예시: eTL 연결이 끝났어요. 다시 연결해 주세요' }, { status: 400 }));
    await expect(saveFiles(files)).rejects.toThrow('eTL 연결이 끝났어요');
    expect(picked.kids.has(FOLDER)).toBe(false);
    expect(picked.kids.has('예시 생물')).toBe(true);
  });

  it('컴퓨터: 한 과목에 이름이 같은 자료는 모두 번호를 붙여 따로 저장한다', async () => {
    const picked = folder('문서');
    window.showDirectoryPicker = async () => picked;
    vi.stubGlobal('fetch', async (url) => new Response(`내용${url.at(-1)}`));
    const same = [
      { id: 4, course: '예시 생물', title: '강의자료.pdf' },
      { id: 5, course: '예시 생물', title: '강의자료.pdf' },
    ];
    expect(await saveFiles(same)).toEqual({ phone: false, saved: 2, skipped: 0, failed: 0 });
    expect([...picked.kids.get(FOLDER).kids.get('예시 생물').kids]).toEqual([
      ['강의자료 (4).pdf', '내용4'],
      ['강의자료 (5).pdf', '내용5'],
    ]);
  });

  it('컴퓨터: 끊김 · 로그인 풀림(401)은 자료마다 세지 않고 멈춘다', async () => {
    window.showDirectoryPicker = async () => folder('문서');
    window.dispatchEvent = vi.fn();
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(saveFiles(files)).rejects.toThrow('서버에 연결하지 못했어요');
    const fetch = vi.fn(async () => Response.json({ ok: false, error: '로그인이 필요해요' }, { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    await expect(saveFiles(files)).rejects.toThrow('로그인이 필요해요');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(window.dispatchEvent.mock.calls[0][0].type).toBe(SIGNED_OUT); // 화면 전체가 로그인으로
  });

  it('폴더 고르기를 취소하면 null', async () => {
    window.showDirectoryPicker = async () => {
      throw new DOMException('취소', 'AbortError');
    };
    expect(await saveFiles(files)).toBeNull();
  });

  it('폰 앱: 내려받기 관리자에 과목 폴더 경로로 맡기고, 다음엔 전에 받은 것을 건너뛴다', async () => {
    const download = vi.fn(async () => {});
    window.Capacitor = { isNativePlatform: () => true, Plugins: { TachyonWidget: { download } } };
    expect(await saveFiles(files.slice(0, 1))).toEqual({ phone: true, saved: 1, skipped: 0, failed: 0 });
    expect(download).toHaveBeenCalledWith({ api: '/api/etl/files/1', to: `${FOLDER}/예시 생물/1주차.pdf` });
    expect(await saveFiles(files.slice(0, 2))).toEqual({ phone: true, saved: 1, skipped: 1, failed: 0 });
  });

  it('폰 앱: 안 받아진 것은 못 받음으로 세고, 다음에 그것만 다시 받는다', async () => {
    let fail = true;
    const download = vi.fn(async ({ api }) => {
      if (fail && api.endsWith('/2')) {
        fail = false;
        throw new Error('예시: 공간 부족');
      }
    });
    window.Capacitor = { isNativePlatform: () => true, Plugins: { TachyonWidget: { download } } };
    expect(await saveFiles(files.slice(0, 2))).toEqual({ phone: true, saved: 1, skipped: 0, failed: 1 });
    expect(await saveFiles(files.slice(0, 2))).toEqual({ phone: true, saved: 1, skipped: 1, failed: 0 });
  });

  it('폰 앱: 받을 때마다 기억한다 — 도중에 멈춰도(앱이 꺼짐) 받은 것은 다음에 건너뛴다', async () => {
    window.Capacitor = { isNativePlatform: () => true, Plugins: { TachyonWidget: { download: async () => {} } } };
    const quit = () => {
      throw new Error('예시: 앱이 꺼짐');
    };
    await expect(saveFiles(files.slice(0, 2), quit)).rejects.toThrow('앱이 꺼짐'); // 첫 파일을 받은 뒤 멈춘다
    expect(await saveFiles(files.slice(0, 2))).toEqual({ phone: true, saved: 1, skipped: 1, failed: 0 });
  });

  it('폰 앱: 경로의 # · %는 _로(내려받기 관리자가 주소로 다시 읽는다), 안드로이드 9 이하는 부르지 않고 안내만', async () => {
    const download = vi.fn(async () => {});
    window.Capacitor = { isNativePlatform: () => true, Plugins: { TachyonWidget: { download } } };
    expect(await saveFiles([{ id: 6, course: 'C# 예시', title: 'HW#1 100%.pdf' }])).toEqual({ phone: true, saved: 1, skipped: 0, failed: 0 });
    expect(download).toHaveBeenCalledWith({ api: '/api/etl/files/6', to: `${FOLDER}/C_ 예시/HW_1 100_.pdf` });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 9; 예시 폰; wv)' });
    await expect(saveFiles([{ id: 7, course: '예시 생물', title: '3주차.pdf' }])).rejects.toThrow('안드로이드 9 이하');
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('옛 폰 앱(download 없음)이면 새로 깔라고', async () => {
    const err = Object.assign(new Error('not implemented'), { code: 'UNIMPLEMENTED' });
    window.Capacitor = { isNativePlatform: () => true, Plugins: { TachyonWidget: { download: async () => Promise.reject(err) } } };
    await expect(saveFiles(files)).rejects.toThrow('새 앱을 설치해 주세요(받는 곳: tachyon.tachyon-project.workers.dev/app)');
  });
});
