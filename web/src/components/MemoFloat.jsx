// 데스크탑 작은 메모 창(11-17 사람 목록 '데스크탑용 어플에서는 우측 하단에 항상 메모 입력할 수 있는 공간을 띄우도록').
// 앱 안 메모 칸은 11-15 사람 요청대로 아래 전체 폭에 두고, 이건 따로 '다른 창 위에 늘 떠 있는 작은 창'이다:
// 크롬 · 엣지 PC의 Document Picture-in-Picture(늘 맨 위, 116+). 자리는 사이트가 못 정하고(사람이 끌어 옮김),
// Tachyon 탭(또는 설치한 앱 창)을 닫으면 같이 닫힌다. 폰 · 사파리 · 파이어폭스에는 없어서 단추도 안 보인다.
// 창 안 글은 본 화면 React 트리의 포털이다(createPortal → 작은 창 body): 보내기는 Dashboard sendMemo 그대로라
// 메모 목록은 Tachyon 창에 쌓인다. 팝업('넣을까요?')은 11-19 사람 "다른 창을 보고 있을 때도 위로 팝업으로 … 타키온 창을 보고 있으면
// 그냥 저대로"에 따라: Tachyon 창이 안 보이면(visibilityState hidden — 다른 탭 · 최소화 · 다른 앱에 다 가림) 작은 창을 키워 그 안에(FloatPopup),
// 보이면 지금처럼 Tachyon 창에. 창 키우기는 브라우저가 손 누름 바로 뒤(몇 초)에만 허락해서(Document PiP 규칙),
// AI 답이 늦어 못 키우면 팝업은 Tachyon 창에 두고 작은 창 한 줄에 '창 띄우기' 단추 — 누르면 그 손 누름으로 옮긴다.
// 11-20 사람 "새로운 창으로 가운데에 띄워줘": 작은 창 안 대신 화면 가운데 새 창(openCenterWindow)을 먼저, 막히면 위의 작은 창 길로.
// '창 띄우기'도 가운데 창을 먼저 열고, 막히면 작은 창을 키워 그 안에. 작은 창 · 가운데 창 모두 글에 딱 맞는 높이(밑 여백 없음), 오른쪽 위 ×.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// 팝업을 띄울 때 창 크기. 닫으면 그 전 크기로 되돌린다(사람이 끌어 바꾼 크기 그대로)
export const POPUP_SIZE = [470, 560];
const FLOAT_SIZE = [420, 150]; // 작은 창을 처음 열 때 크기(메모 칸 한 줄 + 알림 한 줄)
const before = new WeakMap(); // 창 → 키우기 전 [너비, 높이]

// 작은 창을 팝업 크기로 → 됐으면 true. 손 누름 뒤가 아니면 브라우저가 NotAllowedError를 던져 false
export function growFloat(win, [w, h] = POPUP_SIZE) {
  if (!win) return false;
  try {
    const size = [win.outerWidth, win.outerHeight];
    win.resizeTo(Math.max(w, size[0]), Math.max(h, size[1]));
    if (!before.has(win)) before.set(win, size);
    return true;
  } catch {
    return false;
  }
}

// 팝업이 닫히면 키우기 전 크기로(저장 · 그만 단추를 누른 바로 뒤라 허락된다). 못 줄이면 그대로 둔다
export function shrinkFloat(win) {
  const size = win && before.get(win);
  if (!size) return;
  before.delete(win);
  try {
    win.resizeTo(size[0], size[1]);
  } catch {
    /* 사람이 직접 줄이면 된다 */
  }
}

// 창 높이를 팝업 글에 딱 맞춘다(11-20 사람 "크기 밑에 여백 안 남게" — 늘리고 줄이기 둘 다). 160 ~ 화면 높이 - 40,
// 이미 4px 안이면 그대로. 작은 창은 손 누름 뒤가 아니면 못 바꿔서 그때는 창 안에서 굴린다 → 맞춘 높이(못 바꾸면 null)
export function fitFloat(win, contentHeight) {
  try {
    const frame = win.outerHeight - win.innerHeight; // 창 위 제목 줄
    const want = Math.max(160, Math.min(Math.ceil(contentHeight + frame), (win.screen?.availHeight || 900) - 40));
    if (Math.abs(want - win.outerHeight) > 4) win.resizeTo(win.outerWidth, want);
    return want;
  } catch {
    return null; // 손 누름 뒤가 아님 — 굴려서 본다
  }
}

// 가운데 새 창(11-20 사람 "새로운 창으로 가운데에 띄워줘" → 물음에 '화면 가운데 새 창'):
// 팝업 막기 규칙 때문에 손 누름(키 · 클릭) 바로 뒤에만 열린다 → 그 손이 있는 창(작은 창 또는 본 창)에서 연다.
// 위의 주소 줄은 브라우저가 늘 보여 준다(사이트가 다른 앱인 척 못 하게 — 뺄 수 없음). 창 크기는 팝업 글에 딱 맞추고 그 화면 가운데로.
const CENTER_SIZE = [460, 420];
const CENTER_NAME = 'tachyon-popup';

/** 방금 손 누름이 있었던 창(없으면 null) — 그 창에서만 새 창이 열린다 */
export function activeWindow(...wins) {
  return wins.find((w) => w && !w.closed && w.navigator?.userActivation?.isActive) || null;
}

/** from 창의 화면 가운데에 [너비, 높이] 창을 둘 왼쪽 · 위 */
export function centerOf(scr = {}, w, h) {
  const left = (scr.availLeft || 0) + Math.max(0, ((scr.availWidth || w) - w) / 2);
  const top = (scr.availTop || 0) + Math.max(0, ((scr.availHeight || h) - h) / 2);
  return [Math.round(left), Math.round(top)];
}

/** 가운데 새 창 열기 → 창 또는 null(막힘). CSS · 테마를 옮기고 앞으로 */
export function openCenterWindow(from, [w, h] = CENTER_SIZE) {
  if (!from) return null;
  const [left, top] = centerOf(from.screen, w, h);
  let win = null;
  try {
    win = from.open('', CENTER_NAME, `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  } catch {
    return null;
  }
  if (!win || win.closed) return null;
  try {
    if (!win.document.head.childElementCount) copyLook(document, win.document);
    win.document.body.className = 'float-body has-popup';
    win.document.title = 'Tachyon 메모 확인'; // 할 일 팝업('넣을까요?') · 일정 팝업('저장할까요?') 어느 쪽에도 맞게
    win.focus();
    return win;
  } catch {
    try {
      win.close();
    } catch {
      /* 이미 닫힘 */
    }
    return null;
  }
}

/** 가운데 창: 높이를 글에 딱 맞추고(작은 창과 같은 셈) 다시 가운데로(고치기를 열어 길어져도) */
export function fitCenter(win, contentHeight) {
  const h = fitFloat(win, contentHeight);
  if (h == null) return;
  try {
    const [left, top] = centerOf(win.screen, win.outerWidth, h);
    win.moveTo(left, top);
  } catch {
    /* 사람이 옮긴 뒤 등 — 그대로 */
  }
}

export const canFloat = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

// <html> 속성(data-theme · style · class · lang)을 똑같이: 본 창에서 없어진 것은 지운다(바우하우스 · 가져온 테마는 data-theme을 지움).
// data-idle(본 창이 뒤로 간 표시, main.jsx)은 옮기지 않는다 — 작은 창을 누르면 본 창이 뒤로 가서 작은 창 움직임까지 멈춘다
export function copyAttrs(from, to) {
  for (const { name } of [...to.attributes]) if (!from.hasAttribute(name)) to.removeAttribute(name);
  for (const { name, value } of [...from.attributes]) if (name !== 'data-idle') to.setAttribute(name, value);
}

// 본 창의 CSS를 작은 창에 한 번 옮긴다(공식 안내 그대로: 읽히는 규칙은 <style>로, 못 읽으면 <link>로).
// 테마 · 글자 크기는 <html>의 속성을 같이 옮겨 같은 모양이 되게
function copyLook(from, to) {
  for (const sheet of [...from.styleSheets]) {
    try {
      const style = to.createElement('style');
      style.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n');
      to.head.append(style);
    } catch {
      if (!sheet.href) continue;
      const link = to.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      to.head.append(link);
    }
  }
  copyAttrs(from.documentElement, to.documentElement);
  to.body.className = 'float-body';
  to.title = 'Tachyon 메모';
}

// 작은 창 칸에 쓰던 글(작은 창은 하나뿐). 팝업이 작은 창에 들어오면 Dashboard가 이 칸(FloatMemo)을 내렸다가 다시 그려서 여기에 둔다
let draft = '';

// [창, 열기, 닫기]. 열기는 사람이 누른 그 순간에만 된다(브라우저 규칙). 창이 닫히면(× · Tachyon 탭 닫기) null로
export function useFloatWindow() {
  const [win, setWin] = useState(null);
  const open = useCallback(async () => {
    if (!canFloat()) return;
    try {
      const next = await window.documentPictureInPicture.requestWindow({ width: FLOAT_SIZE[0], height: FLOAT_SIZE[1] });
      copyLook(document, next.document);
      next.addEventListener(
        'pagehide',
        () => {
          draft = ''; // 창과 같이 쓰던 글도 버린다(로그아웃으로 닫혀도 다음 사람에게 남지 않게)
          setWin(null);
        },
        { once: true },
      );
      setWin(next);
    } catch {
      setWin(null);
    }
  }, []);
  const close = useCallback(() => win?.close(), [win]);
  // 테마를 바꾸면 작은 창도 따라 바꾼다(<html> 속성). 나중에 붙는 CSS(고를 때 받는 그림 테마 글꼴 · 늦게 받는 화면 조각)도 옮긴다
  useEffect(() => {
    if (!win) return undefined;
    const watch = new MutationObserver(() => copyAttrs(document.documentElement, win.document.documentElement));
    watch.observe(document.documentElement, { attributes: true });
    const sheets = new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) {
          if (!node.matches?.('style, link[rel="stylesheet"]')) continue;
          const copy = node.cloneNode(true);
          if (node.href) copy.href = node.href; // 작은 창에서도 같은 주소로(온전한 주소)
          win.document.head.append(copy);
        }
    });
    sheets.observe(document.head, { childList: true });
    return () => {
      watch.disconnect();
      sheets.disconnect();
    };
  }, [win]);
  return [win, open, close];
}

// 다른 창 안의 팝업 틀(작은 창 = mode 'float', 가운데 새 창 = 'center'): 창 몸에 has-popup을 달아 팝업이 창에 꽉 차게(memofloat.css),
// 창 높이를 글에 딱 맞추고(가운데 창은 다시 가운데로), 오른쪽 위 ×와 Esc = 그만(메모로만)
// label = 팝업의 그만 단추 글(할 일 '메모로만' · 일정 '취소') — ×도 같은 말로
export function FloatPopup({ win, onCancel, mode = 'float', label = '메모로만', children }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const body = win.document.body;
    body.classList.add('has-popup');
    return () => body.classList.remove('has-popup');
  }, [win]);
  useEffect(() => {
    const el = box.current;
    if (!el || !win.ResizeObserver) return undefined;
    const fit = () => (mode === 'center' ? fitCenter : fitFloat)(win, el.scrollHeight);
    fit();
    const watch = new win.ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [win, mode]);
  const cancel = useRef(onCancel); // Dashboard가 그릴 때마다 새 함수라 Esc 듣기를 다시 붙이지 않게
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && cancel.current();
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [win]);
  return (
    <div ref={box} className="float-popup">
      <button type="button" className="pop-x" aria-label={`닫기(${label})`} title={`닫기(${label})`} onClick={onCancel}>
        ×
      </button>
      {children}
    </div>
  );
}

// 작은 창 안: 입력 한 칸 + 보내기, 밑에 한 줄(살펴보는 중 · 남겼어요 · 팝업이 Tachyon 창에 있음)
// pending = 지금 Tachyon 창에 떠 있는 팝업의 이름(없으면 null, 모르면 '?'), onHere = '창 띄우기' — 그 팝업을 누른 손으로 가운데 새 창에(막히면 이 창을 키워 그 안에),
// note = Tachyon 창 아래 알림 글(‘…’ 할 일에 넣었어요 등) — 작은 창에서 고른 결과를 여기서도 보이게
// pendingAt = 그 팝업이 떠 있는 곳('main' Tachyon 창 · 'center' 가운데 새 창)
// onSend가 false를 돌려주면(못 보냄) 쓴 글을 이 칸에 되돌린다 — 작은 창을 쓰는 동안 본 창 메모 칸은 가려져 있다
export function FloatMemo({ onSend, waiting = false, pending = null, pendingAt = 'main', onHere = null, note = null }) {
  const [text, setText] = useState(draft);
  const [sent, setSent] = useState(false);
  const input = useRef(null);
  useEffect(() => {
    input.current?.ownerDocument?.defaultView?.focus();
    input.current?.focus();
  }, []);
  const write = (value) => {
    draft = value;
    setText(value);
  };
  const send = async () => {
    const value = text.trim();
    if (!value || waiting) return;
    write('');
    setSent(false);
    input.current?.focus();
    const ok = await onSend(value);
    if (ok !== false) setSent(true);
    else if (!draft) write(value); // 그새 새로 쓴 글이 있으면 덮지 않는다
  };
  // 어디에 떠 있는지를 앞에 둔다(한 줄이라 길면 끝이 잘린다, 다 보려면 title)
  const where = pendingAt === 'center' ? '가운데 창' : 'Tachyon 창';
  const name = pending && pending !== '?' ? `‘${pending}’` : '메모를';
  const line = waiting ? '살펴보는 중…' : pending ? `${where}에서 ${name} 넣을지 물어봐요` : note || (sent ? '남겼어요' : 'Enter로 남겨요. 일정 · 할 일이면 넣을지 물어봐요');
  return (
    <div className="float-memo">
      <form
        aria-label="작은 창 메모 쓰기"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          ref={input}
          value={text}
          maxLength={1000}
          autoComplete="off"
          aria-label="메모"
          placeholder="적기만 하세요 (예: 내일 3시 팀플)"
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            send();
          }}
        />
        <button type="submit" className="send" disabled={!text.trim() || waiting}>
          남기기
        </button>
      </form>
      <div className="float-status">
        <p className="float-line" role="status" title={line}>
          {line}
        </p>
        {pending && onHere && pendingAt !== 'center' && !waiting && (
          <button type="button" className="float-here" onClick={onHere}>
            창 띄우기
          </button>
        )}
      </div>
    </div>
  );
}
