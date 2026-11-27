// 나(마이페이지) — 사람 11-13 결정 '나 · 메뉴': "마이페이지랑 메뉴(설정)은 구분해서 만들기".
// 나 = 앱이 나에 대해 아는 것(시작 질문 · 집중한 시간) + 끝낸 일 · 학과. 메뉴 = 연결 · 테마 · 로그아웃 같은 설정.
// start = 처음 길잡이 뒤 한 번 묻는 '시작 질문'(9판) 모양: 질문만, 단추 '시작하기'.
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

const NO_PERM = '알림 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 알림에서 켜 주세요.';

function Pick({ label, items, value, onChange }) {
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

export default function MeSheet({ start = false, onClose, onDoneList, onSetup, onNews }) {
  const [p, setP] = useState(readPrefs);
  // 알림 둘은 앱에서만 보인다 — 웹에서는 읽지 않는다(사이트 데이터를 막은 브라우저는 localStorage만 건드려도 오류를 낸다)
  const [morning, setMorning] = useState(() => canMorning() && morningOn());
  const [note, setNote] = useState(''); // 알림 안내 한 줄(두 알림이 같이 쓴다)
  const [dueSoon, setDueSoon] = useState(() => canMorning() && dueSoonOn());
  useEffect(() => {
    // 켜 둔 알림이 권한이 없어 울리지 않으면 열 때 알린다(마감 임박은 처음부터 켬). 처음 설정에서는 띄우지 않는다 — 권한은 쓸모를 본 뒤에 묻는다(Dashboard)
    // 아직 안 물어본 폰(prompt…)은 마감 임박을 끔으로 보인다: 권한 없이는 울리지 않고, ‘켬’을 누르면 바로 묻는다(turnDueSoon)
    if (!start && canMorning() && (morningOn() || dueSoonOn()))
      notifyState().then((d) => {
        if (d === 'granted') return;
        const ask = d !== 'denied' && dueSoonOn();
        if (ask) setDueSoon(false);
        setNote(ask ? '마감 임박 알림을 받으려면 ‘켬’을 눌러 알림 권한을 허락해 주세요.' : NO_PERM);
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
    else if (ok === null) setNote(saved ? '알림 예약을 하지 못했어요. 앱을 다시 열면 다시 예약해요.' : '알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요.');
    else setNote('');
  };
  const change = (k, v) => {
    const next = { ...p, [k]: v };
    setP(next);
    savePrefs(next);
    if (k === 'wake') setWake(v);
    if (k === 'text') applyText(v);
    if (k === 'wake') planMorning().catch(() => null); // 아침 브리핑 시각 · 마감 임박의 조용한 시간도 같이 옮긴다(앱 밖에서는 바로 끝난다)
  };
  const week = focusWeek(dateKey(new Date()));
  const finish = () => {
    savePrefs(readPrefs()); // 고르지 않고 '시작하기'만 눌러도 답한 것으로(다시 묻지 않게). 고른 값은 change가 이미 적었다
    onClose();
  };

  return (
    <Sheet title={start ? '처음 설정' : '내 설정'} onClose={finish} front>
      {start && <p className="hint">답하면 하루 고리와 추천 시간을 나에게 맞춰요. 나중에 위쪽 ‘나’(내 설정)에서 바꿀 수 있어요.</p>}
      <Pick label="몇 시에 일어나요?" items={WAKES.map((h) => [h, `${h}시`])} value={p.wake} onChange={(v) => change('wake', v)} />
      <Pick label="한 번에 몇 분 집중해요?" items={FOCUSES.map((m) => [m, `${m}분`])} value={p.focus} onChange={(v) => change('focus', v)} />
      <Pick label="앱을 열면 어디부터 볼까요?" items={FIRSTS} value={p.first} onChange={(v) => change('first', v)} />
      <Pick label="글자 크기" items={TEXTS} value={p.text} onChange={(v) => change('text', v)} />
      {/* 예시 모드는 알림 줄을 숨긴다: 켜고 끄면 이 폰의 알림 설정 · 잡아 둔 알림이 바뀌어 로그인한 뒤에도 남는다 */}
      {canMorning() && !isExample() && (
        <>
          <Pick label={`아침 브리핑 알림 (${p.wake}시, 하루 1번)`} items={[[false, '끔'], [true, '켬']]} value={morning} onChange={toggleMorning} />
          {note && (
            <p className="hint" role="status">
              {note}
            </p>
          )}
          <Pick
            label="마감 임박 알림 (마감 몇 시간 전, 하루 2번까지)"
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
                  setNote('알림을 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.');
                },
              );
            }}
          />
        </>
      )}
      {/* eTL 새 소식 알림(11-27, NewsRow): 앱 · 브라우저 모두. 받을 길은 기기마다(앱 = 폰 알림, 브라우저 = 웹 푸시, 그 밖 = 열 때) */}
      {!start && !isExample() && <NewsRow onNews={onNews} />}
      {/* 메신저에서 일정 찾기(11-26, ChatFindRow): 안드로이드 앱에서만. 그 전 APK(플러그인 없음)에는 새 앱을 깔라는 한 줄 */}
      {!start && !isExample() && canChat() && <ChatFindRow />}
      {!start && !isExample() && inApp() && !canChat() && <p className="hint">메신저(카톡 · 문자)에서 일정 찾기는 새 앱에서 돼요. GitHub Releases ‘앱-시험판’의 새 APK를 깔아 주세요.</p>}
      {!start && (
        <>
          <p className="hint num">이번 주 집중한 시간: {week ? `${week}분` : '아직 없어요'} (할 일을 눌러 ‘집중’을 시작하면 쌓여요)</p>
          <div className="menu-list">
            <button type="button" onClick={onDoneList}>
              끝낸 일
            </button>
            <button type="button" onClick={onSetup}>
              캘린더 가져오기 · 학과
            </button>
          </div>
        </>
      )}
      {start && (
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={finish}>
            시작하기
          </button>
        </div>
      )}
    </Sheet>
  );
}
