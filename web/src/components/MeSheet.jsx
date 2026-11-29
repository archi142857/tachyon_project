// 나(마이페이지) — 사람 11-13 결정 '나 · 메뉴': "마이페이지랑 메뉴(설정)은 구분해서 만들기".
// 나 = 앱이 나에 대해 아는 것(일어나는 시각 · 집중 길이) + 이번 주 집중한 시간 · 끝낸 일. 메뉴 = 연결 · 알림 · 화면 · 도움 · 계정(MenuSheet).
// 11-27 사람 "메뉴들이 상당히 난잡 … 간소화 · 서랍장처럼": 알림 줄(AlertRows)은 메뉴 → 알림 서랍으로, 첫 화면 · 글자 크기(ScreenRows)는
// 메뉴 → 화면 서랍으로 옮겼다. 메뉴와 겹치던 '캘린더 가져오기 · 학과'는 뺐다(메뉴 → 연결에 있다).
import { useEffect, useState } from 'react';
import { FIRSTS, FOCUSES, TEXTS, WAKES, applyText, readPrefs, savePrefs } from '../prefs.js';
import { setWake } from '../slots.js';
import { dateKey } from '../density.js';
import { focusWeek } from '../taskLocal.js';
import { canMorning, dueSoonOn, inApp, morningOn, notifyState, planMorning, turnDueSoon, turnMorningOff, turnMorningOn } from '../native.js';
import { isExample } from '../api.js';
import { canChat } from '../chatFind.js';
import ChatFindRow from './ChatFindRow.jsx';
import NewsRow from './NewsRow.jsx';
import Sheet from './Sheet.jsx';

const NO_PERM = '알림 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 알림에서 켜 주세요';

export function Pick({ label, items, value, onChange }) {
  return (
    <div className="field">
      <span>{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {items.map(([k, text]) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

// 시작 질문 값(prefs.js) 읽기 · 바꾸기. 바꾸면 바로 저장하고 하루 고리 · 글자 크기 · 아침 알림 시각에 반영한다
function usePrefs() {
  const [p, setP] = useState(readPrefs);
  const change = (k, v) => {
    const next = { ...readPrefs(), [k]: v }; // 저장된 값에 더한다 — 같은 창의 다른 줄(ScreenRows 등)이 따로 바꾼 값을 덮지 않게
    setP(next);
    savePrefs(next);
    if (k === 'wake') setWake(v);
    if (k === 'text') applyText(v);
    if (k === 'wake') planMorning().catch(() => null); // 아침 브리핑 시각 · 마감 임박의 조용한 시간도 같이 옮긴다(앱 밖에서는 바로 끝난다)
  };
  return [p, change];
}

// 알림 서랍(메뉴)에 보일 것이 있는지 — 예시 모드는 알림 줄을 숨긴다: 켜고 끄면 이 폰의 알림 설정 · 잡아 둔 알림이 바뀌어 로그인한 뒤에도 남는다
export const hasAlerts = () => !isExample();

// 알림(메뉴 → 알림 서랍): 아침 브리핑 · 마감 임박(앱만) · eTL 새 소식(NewsRow) · 메신저에서 일정 찾기(ChatFindRow, 안드로이드 앱만)
export function AlertRows({ onNews, onEtl }) {
  const [p] = usePrefs();
  // 알림 둘은 앱에서만 보인다 — 웹에서는 읽지 않는다(사이트 데이터를 막은 브라우저는 localStorage만 건드려도 오류를 낸다)
  const [morning, setMorning] = useState(() => canMorning() && morningOn());
  const [note, setNote] = useState(''); // 알림 안내 한 줄(두 알림이 같이 쓴다)
  const [dueSoon, setDueSoon] = useState(() => canMorning() && dueSoonOn());
  useEffect(() => {
    // 켜 둔 알림이 권한이 없어 울리지 않으면 열 때 알린다(마감 임박은 처음부터 켬)
    // 아직 안 물어본 폰(prompt…)은 마감 임박을 끔으로 보인다: 권한 없이는 울리지 않고, ‘켬’을 누르면 바로 묻는다(turnDueSoon)
    if (canMorning() && (morningOn() || dueSoonOn()))
      notifyState().then((d) => {
        if (d === 'granted') return;
        const ask = d !== 'denied' && dueSoonOn();
        if (ask) setDueSoon(false);
        setNote(ask ? '마감 임박 알림을 받으려면 ‘켬’을 눌러 알림 권한을 허락해 주세요' : NO_PERM);
      }, () => null);
  }, []);
  const toggleMorning = async (on) => {
    if (on === morning) return;
    if (!on) {
      await turnMorningOff().catch(() => null);
      setMorning(false);
      return;
    }
    const ok = await turnMorningOn().catch(() => null); // null = 오류. 권한을 받아 켬으로 적은 뒤 예약(서버 · 폰)만 못 했으면 켬 그대로 — 앱을 다시 열 때 잡는다
    const saved = morningOn();
    setMorning(saved);
    if (ok === false) setNote(NO_PERM);
    else if (ok === null) setNote(saved ? '알림을 예약하지 못했어요. 앱을 다시 열면 다시 예약해요' : '알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요');
    else setNote('');
  };
  if (!hasAlerts()) return null;
  return (
    <>
      {canMorning() && (
        <>
          <Pick label={`아침 브리핑 알림(${p.wake}시, 하루 1번)`} items={[[false, '끔'], [true, '켬']]} value={morning} onChange={toggleMorning} />
          {note && (
            <p className="hint" role="status">
              {note}
            </p>
          )}
          <Pick
            label="마감 임박 알림(마감 몇 시간 전, 하루 2번까지)"
            items={[[false, '끔'], [true, '켬']]}
            value={dueSoon}
            onChange={(on) => {
              turnDueSoon(on).then(
                (ok) => {
                  setDueSoon(ok);
                  if (on) setNote(ok ? '' : NO_PERM); // 켜다가 권한이 막히면 까닭을 말한다(아침 브리핑과 같이)
                },
                () => {
                  if (!on) setDueSoon(dueSoonOn()); // 끄기는 먼저 적은 뒤 잡아 둔 알림을 지우다 실패할 수 있다 — 적힌 값으로(아침 브리핑과 같이)
                  setNote('알림을 바꾸지 못했어요. 잠시 후 다시 시도해 주세요');
                },
              );
            }}
          />
        </>
      )}
      {/* eTL 새 소식 알림(11-27, NewsRow): 앱 · 브라우저 모두. 받을 길은 기기마다(앱 = 폰 알림, 브라우저 = 웹 푸시, 그 밖 = 열 때) */}
      <NewsRow onNews={onNews} onEtl={onEtl} />
      {/* 메신저에서 일정 찾기(11-26, ChatFindRow): 안드로이드 앱에서만. 그 전 APK(플러그인 없음)에는 새 앱을 깔라는 한 줄 */}
      {canChat() && <ChatFindRow />}
      {inApp() && !canChat() && (
        <p className="hint">
          메신저(카톡, 문자)에서 일정 찾기는 새 앱에서 돼요. 지금 앱을 삭제하고{' '}
          <a href="/app" target="_blank" rel="noopener noreferrer">
            새 앱
          </a>
          을 설치해 주세요. 일정과 할 일은 그대로 남아요.
        </p>
      )}
    </>
  );
}

// 화면(메뉴 → 화면 서랍): 앱을 열면 어디부터 · 글자 크기
export function ScreenRows() {
  const [p, change] = usePrefs();
  return (
    <>
      <Pick label="앱을 열면 어디부터 볼까요?" items={FIRSTS} value={p.first} onChange={(v) => change('first', v)} />
      <Pick label="글자 크기" items={TEXTS} value={p.text} onChange={(v) => change('text', v)} />
    </>
  );
}

// user · onSetup = 학과 · 학번을 보고 바꾸러 가기(11-29 50명 점검: '나'에서 학과 · 학번을 볼 수 없었다)
export default function MeSheet({ user, onSetup, onClose, onDoneList }) {
  const [p, change] = usePrefs();
  const week = focusWeek(dateKey(new Date()));

  return (
    <Sheet title="나" onClose={onClose} front>
      {onSetup && (
        <div className="menu-list me-links">
          <button type="button" onClick={onSetup}>
            <span className="menu-name">
              학과 · 학번
              <span className="inbox-sub">{user?.dept ? `${user.dept}${user.entry ? ` · ${user.entry}학번` : ''}` : '아직 정하지 않았어요 · 정하면 맞는 활동을 골라 줘요'}</span>
            </span>
          </button>
        </div>
      )}
      <Pick label="몇 시에 일어나요?" items={WAKES.map((h) => [h, `${h}시`])} value={p.wake} onChange={(v) => change('wake', v)} />
      <Pick label="한 번에 몇 분 집중해요?" items={FOCUSES.map((m) => [m, `${m}분`])} value={p.focus} onChange={(v) => change('focus', v)} />
      <p className="hint num">이번 주 집중한 시간: {week ? `${week}분` : '아직 없어요'} (할 일을 눌러 ‘지금 집중’을 시작하면 쌓여요)</p>
      <div className="menu-list me-links">
        <button type="button" onClick={onDoneList}>
          끝낸 일
        </button>
      </div>
    </Sheet>
  );
}
