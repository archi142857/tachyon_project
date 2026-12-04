// 대시보드 틀(11-11 사람 피드백 → 컨셉): 모든 기기에서 화면을 꽉 채우고, 전체 화면은 스크롤하지 않고 칸 안에서만 스크롤한다.
// 넓은 화면(900px부터) = 왼쪽 메뉴(오늘 · 달력 · 할 일 · 메모 · 같이 · 활동) + 오른쪽 내용, 폰 = 위 막대 + 작은 탭 + 한 번에 한 칸(덜 복잡하게).
// 모양은 dhsrua555 시연 9판(100dvh 앱 틀). 색은 테마 여섯(바우하우스 · 입자 밤 · 입자 낮 · 태양계 · 오선지 · 뉴모피즘, themes.js). 메모 칸은 늘 맨 아래.
// 일정처럼 보이는 메모를 보내면 메모 칸 바로 위에 '이대로 저장할까요?' 팝업이 뜬다. 내 설정은 머리의 '나', 연결 · 테마 · 사용법은 햄버거 메뉴.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as api from '../api.js';
import { dayLegs, loadCampus } from '../campus.js';
import Composer from '../components/Composer.jsx';
import { FloatMemo, FloatPopup, activeWindow, canFloat, growFloat, openCenterWindow, shrinkFloat, useFloatWindow } from '../components/MemoFloat.jsx';
import { EventEditSheet, EventInfoSheet, TaskEditSheet } from '../components/EditSheets.jsx';
import SearchSheet from '../components/SearchSheet.jsx';
import { onEtlLinked, takeHashGift } from '../etlToken.js';
import { canChat, dropFound, foundList, memoText, onAppBack, sourceLine, takeChats } from '../chatFind.js';
import { freshNews } from '../news.js';
import NewsSheet from '../components/NewsSheet.jsx';
import InboxSheet from '../components/InboxSheet.jsx';
import GuideSheet, { guideSeen } from '../components/GuideSheet.jsx';
import Icon from '../components/Icon.jsx';
import JoinSheet from '../components/JoinSheet.jsx';
import Logo from '../components/Logo.jsx';
import MemoCard from '../components/MemoCard.jsx';
import MeSheet from '../components/MeSheet.jsx';
import MenuSheet from '../components/MenuSheet.jsx';
import MemoPopup from '../components/MemoPopup.jsx';
import TaskActSheet from '../components/TaskActSheet.jsx';
import { BACK, cancelSnooze, dueSoonOn, focusMemo, GCAL_BACK, gcalInApp, inApp, launchedForMemo, MEMO_OPEN, NOTIFY_ASKED_KEY, NOTIFY_TAP, notifyState, planReminders, snoozeNotify, syncDevice, takeNotify, tick, turnDueSoon } from '../native.js';
import { readPrefs } from '../prefs.js';
import { addFocus, arrange, fixTask, fixedOn, pinTask, planTask, plansFrom, snoozeTask, unpinTask, unsnoozeTask } from '../taskLocal.js';
import { planLabel } from '../tasks.js';
import MonthCalendar from '../components/MonthCalendar.jsx';
import { ThemeBackdrop } from '../components/art/Backdrop.jsx'; // 그림 테마의 화면 뒤 그림(11-13 02:47)
import Sheet from '../components/Sheet.jsx';
import Snackbar from '../components/Snackbar.jsx';
import TaskList from '../components/TaskList.jsx';
import TodayView from '../components/TodayView.jsx';
import WidgetGrid from '../components/WidgetGrid.jsx';
import { DEFAULT_ORDER, FIRST, LAYOUTS, readLayout, swapOrder, writeLayout } from '../todayLayout.js';
import WeekCalendar, { calPad } from '../components/WeekCalendar.jsx';
import AgendaList from '../components/AgendaList.jsx';
import { dropDeadlineTwins, endOf, isAllDay } from '../layout.js';
import { setCourses, useThemeName } from '../themeName.js';
import { PARTICLE, applyTheme } from '../themes.js';
import { PLAN_DAYS, dateKey, eventOnlyDay, fromServerPlan, planDensity } from '../density.js';
import { WEEKDAYS, addDays, dateInput, dayStart, dueAt, fromKst, hhmm, isDateOnly, isoFromInputs, kst, minuteOfDay, monthGrid, sameDay, shiftMonth, shortDate, timeInput, toKstIso } from '../time.js';

// 가끔 여는 창 · 쪽은 열 때 받는다(11-21 — 첫 화면에 실리는 코드를 줄인다). 받는 동안은 처음엔 아무것도 안 그린다(보통 한 장면 안).
// 0.4초를 넘기면(느린 망 · 새 판을 처음 받음) 그 자리에 '불러오는 중…'(창이면 창으로) — 누른 것이 무시된 것처럼 보이지 않게(11-22)
function Loading({ onClose }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(t);
  }, []);
  if (!slow) return null;
  return onClose ? <Sheet title="불러오는 중" onClose={onClose} /> : <p className="hint">불러오는 중</p>;
}
// 못 받으면(끊김 · 새 판이 올라가 옛 조각이 없어짐) 앱 전체가 내려가지 않게 그 자리에 한 줄 + [다시 불러오기](창이면 창 안에)
function LoadFailed({ onClose }) {
  const line = (
    <p className="empty" role="alert">
      화면을 불러오지 못했어요{navigator.onLine ? '' : '. 인터넷 연결을 확인해 주세요'}{' '}
      <button type="button" className="btn-text" onClick={() => window.location.reload()}>
        다시 불러오기
      </button>
    </p>
  );
  return onClose ? (
    <Sheet title="불러오지 못했어요" onClose={onClose}>
      {line}
    </Sheet>
  ) : (
    line
  );
}
function later(load) {
  const C = lazy(() => load().catch(() => ({ default: LoadFailed })));
  return function Later(props) {
    return (
      <Suspense fallback={<Loading onClose={props.onClose} />}>
        <C {...props} />
      </Suspense>
    );
  };
}
const CalendarSheet = later(() => import('../components/CalendarSheet.jsx'));
const AiSheet = later(() => import('../components/AiSheet.jsx'));
const AdminSheet = later(() => import('../components/AdminSheet.jsx'));
const DeleteAccount = later(() => import('../components/DeleteAccount.jsx'));
const DoneSheet = later(() => import('../components/DoneSheet.jsx'));
const EtlSheet = later(() => import('../components/EtlSheet.jsx'));
const FeedbackSheet = later(() => import('../components/FeedbackSheet.jsx'));
const InstallSheet = later(() => import('../components/InstallSheet.jsx'));
const ThemeSheet = later(() => import('../components/ThemeSheet.jsx'));
const TogetherPage = later(() => import('../components/TogetherPage.jsx'));
const ActivitiesPage = later(() => import('../components/ActivitiesPage.jsx'));
const TidySheet = later(() => import('../components/TidySheet.jsx'));
const TtwSheet = later(() => import('../components/TtwSheet.jsx'));

// 넓은 화면(900px부터)인가 — 오늘 쪽 위젯 칸은 넓은 화면에서만(폰은 지금 탭)
const WIDE = '(min-width: 900px)';
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? true);
  useEffect(() => {
    const m = window.matchMedia?.(WIDE);
    if (!m) return undefined;
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

// 1분마다 지금 시각. 창이 안 보이면 다시 그리지 않고(작은 메모 창이 떠 있으면 그대로) 다시 보일 때 바로 맞춘다
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => (!document.hidden || window.documentPictureInPicture?.window) && setNow(new Date());
    const timer = setInterval(update, 60 * 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return now;
}

// 실패 글(11-21 문구 규칙): 끊김 · 서버 안내(한도 · 붐빔, 503)는 api.js가 만든 어디서나 같은 글 그대로, 나머지는 무엇이 안 됐는지 + 다음 할 일
const why = (err, text) => (err?.offline || err?.status === 503 ? err.message : text);

// '이 시간에 넣기'로 정한 자리(taskLocal.js fixed) = 그 일정이 오늘 몇 분째부터 몇 분째까지인가. 자정을 넘으면 그날 끝까지
const spanOf = (ev) => {
  const from = minuteOfDay(ev.start);
  return { from, to: Math.min(1440, from + Math.round((Date.parse(ev.end) - Date.parse(ev.start)) / 60000)) };
};

// 이미 홈 화면 앱이거나 Capacitor 앱이면 '홈 화면에 추가'를 숨긴다
// 그냥 메모 뒤의 '할 일로 넣기' 제안은 잇달아 3번 안 누르면 그날은 더 묻지 않는다(11-28 친절 점검 10: 생각을 자주 적는 사람에게는 매번 묻는 셈이었다).
// 이 기기에만 'YYYY-MM-DD:안 누른 수'로 적는다. 누르면 0부터
const OFFER_KEY = 'tachyon_todo_offer';
const offerSeen = (now) => {
  try {
    const [d, n] = (localStorage.getItem(OFFER_KEY) || '').split(':');
    return d === dateInput(now) ? Number(n) || 0 : 0;
  } catch {
    return 0;
  }
};
const offerLeft = (now) => offerSeen(now) < 3;
const countOffer = (now, used) => {
  try {
    localStorage.setItem(OFFER_KEY, `${dateInput(now)}:${used ? 0 : offerSeen(now) + 1}`);
  } catch {
    /* 저장이 막힌 창(사생활 보호)은 늘 묻는다 */
  }
};
// 알림 한 줄의 '언제': 오늘이면 '15:00에' · '오늘 종일로', 다른 날이면 '12/3(목) 15:00에' · '12/3(목) 종일로'
// 매주 반복: '매주 목요일 15:00에 15주 동안'(11-29 써 보기: '매주 15번'은 무엇이 15번인지 몰랐다)
const weeklyText = (ev, allDay, n) => `매주 ${WEEKDAYS[kst(ev.start).wd]}요일${allDay ? '' : ` ${hhmm(ev.start)}에`} ${n}주 동안`;
const whenText = (ev, allDay, now) => (sameDay(ev.start, now) ? (allDay ? '오늘 종일로' : `${hhmm(ev.start)}에`) : `${shortDate(ev.start)}${allDay ? ' 종일로' : ` ${hhmm(ev.start)}에`}`);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true || !!window.Capacitor?.isNativePlatform?.();

// 겹쳐 보기 고른 그룹 · 켜짐(이 기기, 11-13). 계정에 두려면 표를 바꿔야 해서 나중에.
// 예시(?example)는 따로 적는다 — 예시 그룹을 골라도 이 기기에서 진짜로 골라 둔 것을 덮지 않게
const OVERLAY_KEY = 'tachyon_together_overlay';
const overlayKey = () => (api.isExample() ? `${OVERLAY_KEY}_example` : OVERLAY_KEY);
function readOverlay() {
  try {
    const v = JSON.parse(localStorage.getItem(overlayKey()) || 'null');
    if (v && typeof v === 'object') return { groupId: Number.isInteger(v.groupId) ? v.groupId : null, on: v.on === true };
  } catch {
    /* 저장이 막혔거나 깨진 값 */
  }
  return { groupId: null, on: false };
}

// 달력 보기: 날 수(1~14일, − · +로) 또는 월(11-14 피드백 '달력도 하루 3일 (지정 가능)', 11-19 사람 "1, 3, 7로 지정하는게 아니라, 숫자를 직접 조절할 수 잇게").
// 고른 것은 이 기기에(CAL_KEY = 'month' 또는 날 수, CAL_DAYS_KEY = 월로 가도 기억하는 날 수), 처음엔 폰 3일 · 넓은 화면 7일
const CAL_KEY = 'tachyon_cal_mode';
const CAL_DAYS_KEY = 'tachyon_cal_days';
const LIST_ONCE_KEY = 'tachyon_cal_list_once'; // 폰에서 목록 보기를 한 번 열어 보였다
const CAL_MAX = 14;
const OLD_DAYS = { day: 1, three: 3, week: 7 }; // 11-19 전에 기억해 둔 값
const LIST_PAST = 7; // 목록 보기: 지난 며칠(위로 굴리면 옅게)
const LIST_DAYS = 56; // 목록 보기: 오늘부터 8주
function readCal(wide) {
  let v = null;
  let d = null;
  try {
    v = localStorage.getItem(CAL_KEY);
    d = localStorage.getItem(CAL_DAYS_KEY);
  } catch {
    /* 저장이 막힌 브라우저 */
  }
  const n = Number(d) || OLD_DAYS[v] || Number(v);
  // 11-28 달력 개편: 폰은 처음엔 '목록'(시간 칸이 좁아 제목이 잘리던 3일 대신). 고른 보기는 그대로 기억한다.
  // 목록이 생기기 전에 날 수를 골라 둔 폰도 한 번은 목록으로 연다(11-28 사람 '다 적용해'). 월을 고른 사람과 그 뒤에 고른 것은 그대로
  let firstList = false;
  if (!wide && v !== 'month' && v !== 'list') {
    try {
      firstList = !localStorage.getItem(LIST_ONCE_KEY);
      localStorage.setItem(LIST_ONCE_KEY, '1');
    } catch {
      firstList = v == null;
    }
  }
  return { days: n >= 1 && n <= CAL_MAX ? Math.round(n) : wide ? 7 : 3, month: v === 'month', list: v === 'list' || (v == null && !wide) || firstList };
}

const PAGES = [
  ['today', '오늘'],
  ['cal', '달력'],
  ['tasks', '할 일'],
  ['memo', '메모'],
  ['together', '같이'],
  ['activities', '활동'], // 11-19 사람 "서울대 비교과 … 활동 / 행사 안내 … 모아볼 수 있는 섹션"(ActivitiesPage.jsx)
];
// 이름이 아래 탭 '할 일' · 달력 보기 '하루'와 겹치지 않게(11-29 써 보기). 고리 = 길잡이의 '하루 고리'
const PANES = [
  ['ring', '고리'],
  ['day', '일정'],
  ['tasks', '오늘 할 일'],
];

// 보던 쪽을 새로 고쳐도 그대로(이 탭에만, 11-21). 홈 화면 바로가기는 /?page=cal처럼 온다(manifest shortcuts)
const PAGE_KEY = 'tachyon_page';
function startPage() {
  let p = new URLSearchParams(window.location.search).get('page');
  try {
    p ||= sessionStorage.getItem(PAGE_KEY);
  } catch {
    /* 저장이 막힌 브라우저 */
  }
  return PAGES.some(([k]) => k === p) ? p : readPrefs().first;
}

// 연결 상태 한 줄(11-21): 끊긴 연결을 메뉴 안까지 들어가지 않아도 알게
const FEED_LABEL = { etl: 'eTL', google: '구글', apple: '애플', naver: '네이버' };
const HINT_KEY = 'tachyon_conn_hint'; // '0' = '연결한 캘린더가 없어요' 안내를 닫음
const flag = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    /* 저장이 막힌 브라우저 */
  }
  return null;
};

// 두 목록을 id로 합친다(같은 일정이 오늘부터 6주 목록과 보이는 달력 목록에 같이 있을 수 있다)
function mergeEvents(a, b) {
  const seen = new Map();
  for (const ev of [...a, ...b]) seen.set(ev.id, ev);
  return [...seen.values()];
}

// 집중 타이머 막대(9판 '집중 N분'): 머리 밑 한 줄. 1초마다 남은 시간, 끝나면 onEnd, '집중 끝내기'는 지난 분만 적는다
function FocusBar({ focus, onStop, onEnd, inert }) {
  const [left, setLeft] = useState(() => focus.end - Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      const ms = focus.end - Date.now();
      if (ms <= 0) {
        clearInterval(id);
        onEnd();
      } else setLeft(ms);
    }, 1000);
    return () => clearInterval(id);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = Math.max(0, Math.ceil(left / 1000));
  return (
    <div className="focus-bar" role="timer" aria-live="off" inert={inert}>
      <span className="focus-dot" aria-hidden="true" />
      <span className="focus-title">집중 · {focus.task.title}</span>
      <strong className="num">
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </strong>
      <button type="button" className="btn-text quiet" onClick={() => onStop(Math.floor((focus.min * 60 - s) / 60))}>
        집중 끝내기
      </button>
    </div>
  );
}

function Segmented({ label, items, value, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {items.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export default function Dashboard({ user, example, installPrompt, installed, ttwLink, joinCode, onOpenSetup, backNote, onLogout, onDeleted }) {
  const now = useNow();
  const today = dayStart(now).toISOString(); // 자정이 지나면 저절로 하루 밀린다
  const [page, setPageState] = useState(startPage); // 보던 쪽(이 탭) → 없으면 '첫 화면'으로 고른 쪽
  const setPage = useCallback((p) => {
    setPageState(p);
    try {
      sessionStorage.setItem(PAGE_KEY, p);
    } catch {
      /* 이번에만 */
    }
  }, []);
  const [guide, setGuide] = useState(() => !guideSeen()); // 처음 길잡이(이 기기에서 한 번)
  const [pane, setPane] = useState('ring'); // 폰의 오늘 쪽에서 보이는 한 칸
  const [join, setJoin] = useState(() => (joinCode && !example ? joinCode : null)); // 초대 링크(?join=)로 들어왔으면 받기 창
  const [togetherKey, setTogetherKey] = useState(0); // 받은 뒤 '같이' 쪽을 새로 불러오게
  const [togetherStart, setTogetherStart] = useState(false); // 달력 '같이 보기'로 들어옴 → 그룹이 없으면 만들기 칸을 연다
  const doneTogetherStart = useCallback(() => setTogetherStart(false), []);
  const [joinedGroup, setJoinedGroup] = useState(null); // 초대로 막 든 그룹 id → '같이' 쪽이 그 그룹을 바로 연다(한 번 쓰면 onOpenUsed로 비움)
  const doneJoinedGroup = useCallback(() => setJoinedGroup(null), []);
  // 다 같이 빈 시간 겹쳐 보기(11-13 사람 "다 같이 되는 시간은 내 시간표에 오버레이해서 다른 색으로"): 고른 그룹 · 켜짐은 이 기기에
  const [overlay, setOverlayState] = useState(readOverlay); // { groupId, on }
  const setOverlay = useCallback((next) => {
    setOverlayState(next);
    try {
      localStorage.setItem(overlayKey(), JSON.stringify(next));
    } catch {
      /* 저장이 막힌 브라우저면 이번에만 */
    }
  }, []);
  const [groups, setGroups] = useState(null); // 내 그룹(달력 쪽에서 받는다. null = 아직 · 못 받음)
  const [free, setFree] = useState(null); // { key, data } 고른 그룹의 그 주 '다 같이 빈' 구간
  // 오늘 쪽 위젯 배치(11-13, 디자인 넷째 묶음 ②): 고른 배치 · 차례는 이 기기에, '배치 바꾸기'를 눌렀을 때만 옮긴다
  const wide = useWide();
  const [todayLayout, setTodayLayout] = useState(readLayout); // { layout, order }
  const [arranging, setArranging] = useState(false);
  const saveLayout = useCallback((next) => {
    setTodayLayout(next);
    writeLayout(next);
  }, []);
  const swapWidgets = useCallback(
    (i, j) =>
      setTodayLayout((prev) => {
        const next = { ...prev, order: swapOrder(prev.order, i, j) };
        writeLayout(next);
        return next;
      }),
    [],
  );
  useEffect(() => {
    if (page !== 'today' || !wide) setArranging(false);
  }, [page, wide]);
  const [cal, setCalState] = useState(() => readCal(wide));
  // save = false: 날짜 머리로 잠깐 연 하루 보기처럼 고른 보기가 아닌 것은 다음에 열 때 보기로 남기지 않는다(11-29 50명 점검 E08)
  const setCal = useCallback((patch, save = true) => {
    setCalState((c) => {
      const next = { ...c, ...patch };
      if (save) try {
        localStorage.setItem(CAL_KEY, next.month ? 'month' : next.list ? 'list' : String(next.days));
        localStorage.setItem(CAL_DAYS_KEY, String(next.days));
      } catch {
        /* 이번에만 */
      }
      return next;
    });
  }, []);
  const calDays = cal.month || cal.list ? 0 : cal.days; // 0 = 월 · 목록
  // 폰 달력 쪽의 보기 고르기: 11-19엔 조절 단추 뒤에 접어 두었다(사람 "옵션들을 토글로 만들어 숨기고, 최대한 달력이 크게"). 11-28 개편에서 보기 고르기만 얇은 한 줄로 늘 보이게 했다(월까지 두 번 · 7일까지 다섯 번 누르던 것), 나머지(+ 할 일)는 넓은 화면에만
  const [typingDays, setTypingDays] = useState(false); // 'N일'을 눌러 날 수를 직접 적는 중(11-21)
  const daysBtn = useRef(null); // 다 적으면(Enter · Esc) 초점을 'N일' 단추로 돌려준다
  const [weekFrom, setWeekFrom] = useState(today); // 주간 달력 첫 칸(처음엔 오늘)
  const [month, setMonth] = useState(() => ({ y: kst(now).y, m: kst(now).m }));

  const [planEvents, setPlanEvents] = useState([]); // 오늘부터 6주: 오늘 화면 · 밀도
  const [calEvents, setCalEvents] = useState([]); // 달력에 보이는 기간
  const [calFailed, setCalFailed] = useState(false); // 그 기간을 못 받음 → 달력 머리에 [다시 시도]
  const [rank, setRank] = useState({ tasks: [], warning: null });
  const [memos, setMemos] = useState([]);
  const [popup, setPopup] = useState(null); // { memoId, popup }
  const popupNow = useRef(null); // 지금 떠 있는 팝업 — 메모 답이 늦게 오면 그 사이 앞 팝업을 닫았는지 본다(sendMemo)
  // 메신저에서 찾은 후보(11-26, chatFind.js): 이 기기에 적힌 목록 → 머리 줄 '메신저 N'. 저장할 때 넣은 메모(저장이 실패해 다시 누를 때 또 넣지 않게)
  const [chatFound, setChatFound] = useState(() => (canChat() && !example ? foundList() : []));
  const chatMemo = useRef(null);
  const openChatRef = useRef(null);
  const popupQueue = useRef([]); // 앞 팝업이 떠 있어 기다리는 팝업들({ memoId, popup }) — 앞 것이 닫히면 하나씩
  const todaySlots = useRef({}); // 오늘 화면이 잡은 할 일 추천 시간(id → [시작분, 끝분]) — 브리핑이 같은 추천을 보인다
  popupNow.current = popup;
  useEffect(() => {
    if (popup || !popupQueue.current.length) return;
    setPopupWhere('main');
    setPopup(popupQueue.current.shift());
  }, [popup]);
  const [waiting, setWaiting] = useState(false);
  const [floatWin, openFloat, closeFloat] = useFloatWindow(); // 데스크탑 작은 메모 창(11-17, MemoFloat.jsx)
  const [popupWhere, setPopupWhere] = useState('main'); // 'float' = 팝업을 작은 창 안에(11-19 사람 "다른 창을 보고 있을 때도 위로 팝업으로"), 'center' = 가운데 새 창(11-20)
  const [popWin, setPopWin] = useState(null); // 가운데 새 창(11-20 사람 "새로운 창으로 가운데에 띄워줘")
  const [busy, setBusy] = useState(false);
  const [popupError, setPopupError] = useState(null); // 팝업 저장 실패 { memoId, text } — 팝업 안에 보인다(작은 창 · 가운데 창엔 스낵바가 없다)
  const [memoJump, setMemoJump] = useState(null); // 찾기에서 누른 메모 id(MemoCard가 그 말풍선으로 굴려 잠깐 칠한다)
  const [sheet, setSheet] = useState(null); // 'menu' | 'inbox' | 'me' | 'done' | 'feedback' | 'install' | 'calendar' | 'etl' | 'ttw' | 'ai' | 'theme' | 'tidy' | 'delete' | 'news' | { event, edit? } | { newEvent } | { task } | { act, slot? }
  // 메뉴에서 연 창(eTL · 구글 · 시간표 · AI · 테마 · 의견 · 계정 삭제)은 닫으면 메뉴로 돌아간다(11-29 50명 점검: 줄마다 ☰ → 서랍 → 줄을 다시 눌러야 했다)
  const fromMenu = useRef(false);
  const backToMenu = () => setSheet(fromMenu.current ? 'menu' : null);
  useEffect(() => {
    if (!sheet || sheet === 'menu') fromMenu.current = false;
  }, [sheet]);
  const [snack, setSnack] = useState(null);
  const [searchQ, setSearchQ] = useState(''); // 찾기 창을 닫았다 열어도 남는 찾을 말
  useEffect(() => {
    if (backNote) setSnack({ text: backNote }); // 메뉴에서 연 설정을 저장하고 돌아옴
  }, [backNote]);
  // 집중 타이머 { task, min, end }. 기기에 적어 두어 새로 고침 · 새 판 · 앱 내려감 뒤에도 이어진다(11-29 점검: 사라지고 집중한 분도 안 적혔다).
  // 끝난 지 3시간 넘은 것은 버린다(이미 끝난 것은 FocusBar가 첫 셈에서 '마쳤어요'로 적는다)
  const focusKey = api.isExample() ? 'tachyon_focus_ex' : 'tachyon_focus';
  const [focus, setFocus] = useState(() => {
    try {
      const f = JSON.parse(localStorage.getItem(focusKey));
      return f?.task && f.end > Date.now() - 3 * 3600000 ? f : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (focus) localStorage.setItem(focusKey, JSON.stringify(focus));
      else localStorage.removeItem(focusKey);
    } catch {
      /* 저장이 막힌 브라우저: 이 화면 동안만 */
    }
  }, [focus, focusKey]);
  const [seed, setSeed] = useState(null); // 달력 '+ 일정' · '+ 할 일' · 날짜 누르기 → 메모 칸에 날짜를 미리 적는다
  const [localTick, setLocalTick] = useState(0); // 이 기기에 적은 할 일 차례(taskLocal.js)가 바뀌면 다시 셈
  // TT Wizard의 'Tachyon으로 보내기'로 들어왔으면(App.jsx가 받아 둔 #ttw=…) 그 시간표 창을 바로 연다(11-11 컨셉)
  const [ttwFrom, setTtwFrom] = useState(ttwLink || null); // 한 번만: 창을 닫거나 넣으면 비운다(메뉴로 다시 열 때 옛 링크를 또 살펴보지 않게)
  useEffect(() => {
    if (ttwLink) setSheet('ttw');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 전체 화면이 스크롤되지 않게(칸 안에서만). 로그인·첫 설정 화면은 그대로 스크롤된다
  useEffect(() => {
    document.documentElement.classList.add('locked');
    return () => document.documentElement.classList.remove('locked');
  }, []);

  // 자정이 지나 오늘이 바뀌면 주간 달력이 오늘에 있던 경우 함께 민다. 월 달력도 오늘이 있던 달을 보고 있었으면 새 달로(11-30 → 12-01)
  const [lastToday, setLastToday] = useState(today);
  if (lastToday !== today) {
    setLastToday(today);
    if (weekFrom === lastToday) setWeekFrom(today);
    const was = kst(new Date(lastToday));
    const is = kst(new Date(today));
    if (is.m !== was.m && month.y === was.y && month.m === was.m) setMonth({ y: is.y, m: is.m });
  }

  // 주간 달력은 보이는 날 앞뒤로 2·calPad일씩 더 불러 둔다(좌우로 굴려 볼 몫, 11-15). 달력은 멈출 때마다 다시 그리지 않고
  // start에서 calPad일까지 떨어진 자리를 가운데로 그려 둔 채 굴리니(11-16) 두 배를 불러야 그려 둔 칸이 다 찬다.
  // 하루씩 넘길 때마다 다시 받지 않게 첫날을 오늘부터 calPad일씩 나눈 칸에 맞춘다(같은 칸 안에서 넘기면 받아 둔 기간 그대로, 그만큼 calPad일 더 받는다)
  const pad = calPad(calDays);
  const block = Math.floor(Math.round((Date.parse(weekFrom) - Date.parse(today)) / 864e5) / pad) * pad; // weekFrom이 든 칸의 첫날(오늘부터 며칠째)
  // 목록 = 지난 7일(위로 굴리면) + 오늘부터 8주
  const calFrom = cal.list ? addDays(today, -LIST_PAST).toISOString() : calDays ? addDays(today, block - 2 * pad).toISOString() : monthGrid(month.y, month.m)[0].toISOString();
  const calLen = cal.list ? LIST_PAST + LIST_DAYS : calDays ? calDays + 5 * pad : 42;
  const calRange = useMemo(() => [calFrom, calLen], [calFrom, calLen]);

  // 처음 받기 전에는 '할 일이 없어요' 대신 '불러오는 중…'(11-21). 못 받으면 그 칸에 한 줄 + [다시 시도] — 누르면 전부 다시 받는다
  const [got, setGot] = useState({ plan: false, rank: false, memo: false }); // true = 받음 · false = 받는 중 · null = 처음 받기를 못 함
  const mark = (k, v = true) => setGot((g) => (g[k] ? g : { ...g, [k]: v }));
  const reloadRef = useRef(null);
  // 받기 실패 한 줄. 방금 한 일의 [되돌리기]는 덮지 않는다(다음 다시 받기에서 다시 알린다). 한도(오전 9시까지)는 다시 시도해도 안 되니 단추 없이
  const failed = useCallback(
    (what, err) =>
      setSnack((s) =>
        s?.actionLabel === '되돌리기'
          ? s
          : {
              text: why(err, `${what} 불러오지 못했어요. 잠시 후 다시 시도해 주세요`),
              ...(err?.code !== 'db_limit' && { actionLabel: '다시 시도', onAction: () => reloadRef.current() }),
            },
      ),
    [],
  );
  // 늦게 온 앞 답은 버린다(달력의 calSeq와 같은 셈). 끝냈다고 저장하는 중인 할 일은 그 사이 온 목록에서 뺀다(잇달아 체크할 때 되살아나지 않게)
  const seqs = useRef({ plan: 0, rank: 0, memo: 0 });
  const doing = useRef(new Set());
  const loadPlan = useCallback(() => {
    const seq = (seqs.current.plan += 1);
    return api
      .getEvents(today, PLAN_DAYS)
      .then((r) => seq === seqs.current.plan && (setPlanEvents(r.events), mark('plan')))
      .catch((err) => seq === seqs.current.plan && (mark('plan', null), failed('일정을', err)));
  }, [today, failed]);
  const calSeq = useRef(0); // 달력을 빨리 넘기면 늦게 온 앞 기간의 답은 버린다
  const calRangeRef = useRef(calRange); // 늦게 누른 '되돌리기'(옛 closure)가 불러도 지금 보는 기간을 받는다
  calRangeRef.current = calRange;
  const loadCal = useCallback(() => {
    const seq = (calSeq.current += 1);
    const [from, days] = calRangeRef.current;
    return api
      .getEvents(from, days)
      .then((r) => seq === calSeq.current && (setCalEvents(r.events), setCalFailed(false)))
      .catch((err) => seq === calSeq.current && (setCalFailed(err?.code !== 'db_limit'), failed('달력을', err)));
  }, [failed]);
  const loadEvents = useCallback(() => {
    loadPlan();
    loadCal();
  }, [loadPlan, loadCal]);
  const loadRank = useCallback(() => {
    const seq = (seqs.current.rank += 1);
    return api
      .getTasks()
      .then((r) => seq === seqs.current.rank && (setRank({ ...r, tasks: r.tasks.filter((t) => !doing.current.has(t.id)) }), mark('rank')))
      .catch((err) => seq === seqs.current.rank && (mark('rank', null), failed('할 일을', err)));
  }, [failed]);
  const loadMemos = useCallback(() => {
    const seq = (seqs.current.memo += 1);
    return api
      .listMemos()
      .then((r) => seq === seqs.current.memo && (setMemos(r.memos), mark('memo')))
      .catch((err) => seq === seqs.current.memo && (mark('memo', null), failed('메모를', err)));
  }, [failed]);
  reloadRef.current = () => {
    setGot((g) => (Object.values(g).includes(null) ? { plan: !!g.plan, rank: !!g.rank, memo: !!g.memo } : g)); // 못 받은 칸은 다시 '불러오는 중…'
    loadEvents();
    loadRank();
    loadMemos();
  };
  useEffect(() => {
    loadPlan();
  }, [loadPlan]);

  // 연결 상태(11-21): 구글 캘린더 · 캘린더 주소 · eTL이 끊겼는지 한 번에 받아 머리 한 줄과 메뉴 줄에 보인다. 처음 · 연결 창을 닫은 뒤 다시
  const [conn, setConn] = useState(null); // { gcal, feeds, etl } — 못 받은 칸은 null
  const loadConn = useCallback(
    () => Promise.allSettled([api.getGcal(), api.getFeeds(), api.getEtl()]).then(([g, f, e]) => setConn({ gcal: g.value ?? null, feeds: f.value ?? null, etl: e.value ?? null })),
    [],
  );
  useEffect(() => {
    loadConn();
  }, [loadConn]);
  const lastSheet = useRef(null);
  useEffect(() => {
    if (!sheet && ['calendar', 'etl', 'ttw'].includes(lastSheet.current)) loadConn();
    lastSheet.current = sheet;
  }, [sheet, loadConn]);

  // 화면에 돌아올 때: 앱이면 폰 캘린더를 다시 읽어 바뀐 것만 올리고(돌아올 때마다 — 폰 캘린더에 넣고 곧 돌아와도 보이게, 11-21),
  // 구글 캘린더(12_gcal.js, 11-18)와 맞춘다(30초에 한 번까지). 그 뒤 일정 · 할 일 · 메모를 다시 받는다 — 다른 기기에서 넣은 것이 보이게
  // (맞춘 것이 있으면 바로, 아니면 2분에 한 번까지. 앱은 30초 — 홈 화면 위젯에서 끝낸 할 일은 앱에 알려 주지 않는다). 연결이 돌아오면 막음 없이 바로.
  // 화면을 보는 동안에도(11-27 사람 "캘린더 수정하면 타키온에 실시간 반영"): 구글 연동 중이면 15초마다 서버가 구글에서 받은 시각(pulled_at)만 본다
  // (D1 한 줄). 구글 알림 채널이 고친 것을 몇 초 안에 받아 두니, 그 시각이 바뀌면 일정을 다시 받는다. 10분 동안 손대지 않으면 쉰다.
  // ponytail: 15초 주기 살펴보기 — 사람이 많아져 요청 수가 문제면 서버가 밀어 주기(Durable Objects 웹소켓)로
  useEffect(() => {
    let last = 0;
    let lastPhone = 0;
    let loaded = Date.now(); // 처음 받기는 위 effect들이 한다
    let first = true;
    let seen; // 지금 화면 일정에 들어 있는 구글 받기 시각(pulled_at)
    let linked = false;
    let active = Date.now();
    // 구글 상태 답(맞춤 · 살펴봄)으로 일정을 다시 받을지: 이번 맞추기가 바꿨거나(changed), 그 전에 다른 받기(구글 알림 · 다른 기기 · Cron)가 있었으면
    const stale = (r) => {
      linked = r.linked && !r.error;
      const out = linked && (r.changed > 0 || (seen !== undefined && (r.prev ?? r.pulled_at) !== seen));
      seen = r.pulled_at;
      if (out) api.widgetsChanged(); // 앱 위젯 · 리마인드도
      return out;
    };
    const reload = () => {
      loaded = Date.now();
      reloadRef.current();
    };
    // 새 판이 올라갔으면 돌아올 때 화면을 새로 연다(5분에 한 번 확인) — 켜 둔 탭 · 앱은 새로 열 때까지 옛 화면 코드로 돌아서
    // 고친 것이 안 닿았다(11-27 '실시간 반영'). 쓰던 글(글 칸에 든 것)이 있으면 그때는 건너뛴다. 첫 화면 HTML은 서비스 워커를 거치지 않는다(sw.js)
    const mine = document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src');
    let lastBuild = Date.now();
    const newBuild = () => {
      if (!mine || Date.now() - lastBuild < 300000) return;
      lastBuild = Date.now();
      fetch('/', { cache: 'no-store' })
        .then((r) => (r.ok ? r.text() : ''))
        .then((html) => {
          const typing = [...document.querySelectorAll('textarea, input[type=text], input[type=search], input:not([type])')].some((el) => el.value);
          // 열린 창 · 메모 팝업이 있으면 건너뛴다(11-29 점검: 고르던 팝업이 사라졌다). 집중 타이머는 기기에 적어 두어 새로 열어도 이어진다
          const busyUi = document.querySelector('dialog[open], [role="dialog"]');
          if (html.includes('/assets/index-') && !html.includes(mine) && !typing && !busyUi && !document.hidden) window.location.reload();
        })
        .catch(() => {});
    };
    const back = () => {
      if (document.hidden) return;
      const t = Date.now();
      active = t;
      newBuild();
      const readPhone = inApp() && !api.isExample() && t - lastPhone >= 5000; // focus · visibilitychange가 같이 와도 한 번
      const syncG = t - last >= 30000;
      if (!readPhone && !syncG) return;
      if (readPhone) lastPhone = t;
      if (syncG) last = t;
      // 앱을 연 첫 번째에는 폰 캘린더 권한을 한 번 묻는다('once') — 화면이 뜬 뒤에(빈 화면에서 묻지 않게)
      // 바뀐 것이 있을 때만 바로 다시 받는다: 폰은 서버가 같다고 하면(unchanged) 빼고, 구글은 받아 바뀐 줄 수(changed, 없는 옛 서버면 늘 다시)
      // 너무 많아 거절되면(413) 서버 안내(쓰지 않는 캘린더 끄기)를 한 번 보인다 — native.js가 그 목록은 바뀔 때까지 다시 안 보낸다
      const phone = readPhone
        ? syncDevice(first ? 'once' : false, !first).then(
            (r) => Boolean(r && !r.unchanged),
            (err) => (err?.status === 413 && setSnack((s) => (s?.actionLabel === '되돌리기' ? s : { text: err.message })), false),
          )
        : null;
      first = false;
      const gcal = syncG
        ? api.syncGcal().then(
            (r) => (setConn((c) => (c ? { ...c, gcal: r } : c)), stale(r)),
            () => false,
          )
        : null;
      Promise.all([gcal, phone]).then(([fromGoogle, sentPhone]) => {
        if (!fromGoogle && !sentPhone && Date.now() - loaded < (inApp() ? 30000 : 120000)) return;
        reload();
      });
    };
    const look = setInterval(() => {
      if (!linked || document.hidden || Date.now() - active > 600000) return;
      api.getGcal().then((r) => stale(r) && (setConn((c) => (c ? { ...c, gcal: r } : c)), reload()), () => {});
    }, 15000);
    const touch = () => (active = Date.now());
    const onOnline = () => {
      last = 0;
      loaded = 0;
      back();
    };
    back();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', onOnline);
    for (const k of ['pointermove', 'pointerdown', 'keydown']) window.addEventListener(k, touch, { passive: true });
    return () => {
      clearInterval(look);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', onOnline);
      for (const k of ['pointermove', 'pointerdown', 'keydown']) window.removeEventListener(k, touch);
    };
  }, []);
  // PC eTL 북마크의 작은 창(EtlLink.jsx, 11-23)이 다른 창에서 연결을 마치면 → 달력 · 할 일을 다시 읽고 한 줄로 알린다
  useEffect(
    () =>
      onEtlLinked(() => {
        loadEvents();
        loadRank();
        setSnack({ text: 'eTL을 연결했어요. 과제, 공지, 강의자료가 들어와요' });
      }),
    [loadEvents, loadRank],
  );
  // 메신저에서 일정 찾기(11-26, chatFind.js · 안드로이드 chat/): 화면을 열 때 · 앱으로 돌아올 때 폰 안에 담긴 메시지를 후보로 바꾼다
  // → 머리 줄 '메신저 N'. 새로 찾았으면 한 줄로 알리고 '보기'로 바로 연다(떠 있는 알림 줄은 덮지 않는다). 못 바꿨으면 다음에 다시(폰 안에 그대로)
  useEffect(() => {
    if (!canChat() || example) return;
    let live = true;
    const take = () =>
      takeChats().then(
        (n) => {
          if (!live) return;
          setChatFound(foundList());
          if (n) setSnack((s) => s ?? { text: `메신저에서 일정 같은 말 ${n}개를 찾았어요`, actionLabel: '보기', onAction: () => openChatRef.current?.() });
        },
        () => live && setChatFound(foundList()),
      );
    take();
    const stop = onAppBack(take);
    return () => {
      live = false;
      stop();
    };
  }, [example]);
  // 빠른 메모 위젯(11-27): tachyon://memo로 열렸으면 메모 칸에 바로(떠 있는 창이 있으면 그 창이 먼저 — 초점을 뺏지 않는다)
  useEffect(() => {
    const go = () => !popupNow.current && setTimeout(focusMemo, 150); // 화면이 다 그려진 뒤
    window.addEventListener(MEMO_OPEN, go);
    launchedForMemo().then((yes) => yes && go(), () => null);
    return () => window.removeEventListener(MEMO_OPEN, go);
  }, []);
  // eTL 새 소식(11-27, news.js): 화면을 열 때 · 돌아올 때 켠 종류의 안 본 소식이 있으면 한 줄로 알리고 '보기' = 소식 창. 떠 있는 알림 줄은 덮지 않는다
  useEffect(() => {
    if (example) return;
    let live = true;
    const look = () =>
      freshNews().then(
        ({ fresh }) => live && fresh.length && setSnack((s) => s ?? { text: fresh.length > 1 ? `eTL 새 소식 ${fresh.length}개` : `eTL 새 소식: ${fresh[0].title}`, actionLabel: '보기', onAction: () => setSheet('news') }),
        () => null,
      );
    look();
    const stop = onAppBack(look);
    return () => {
      live = false;
      stop();
    };
  }, [example]);
  // 옛 PC eTL 북마크(11-20~23판)가 이 탭을 연 경우(/#etl=…) → 주소에서 바로 지우고 eTL 창에서 연결
  const [etlGift, setEtlGift] = useState(takeHashGift);
  useEffect(() => {
    if (etlGift) setSheet('etl');
  }, [etlGift]);
  // 구글 동의 화면에서 돌아옴(/?gcal=ok|…) → 한 줄 알리고 주소에서 뺀다. 안 됐으면(취소 · 권한 빠짐) [다시 연결] — 한도는 오전 9시까지 안 되니 단추 없이
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('gcal');
    const text = api.gcalBackText(code);
    if (!text) return;
    setSnack(code === 'ok' || code === 'db_limit' ? { text } : { text, actionLabel: '다시 연결', onAction: () => setSheet('calendar') });
    params.delete('gcal');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
  }, []);
  // 폰 웹 '앱에서 연결'(11-28, native.js appIntent → tachyon://open?s=…)로 앱이 열렸으면 그 창을 연다
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const open = params.get('open');
    if (!['etl', 'calendar'].includes(open)) return;
    setSheet(open);
    params.delete('open');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
  }, []);
  // 개발자 보기 숨은 주소(/?admin, 쪽지 컨셉 261113-0104): 창을 열고 주소에서 뺀다. 개발자가 아니면 창이 한 줄로 알린다
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('admin')) return;
    setSheet('admin');
    params.delete('admin');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
  }, []);
  // 홈 화면 바로가기(/?page=…)로 왔으면 그 쪽을 이 탭에 적고 주소에서 뺀다 — 다른 쪽으로 옮긴 뒤 새로 고쳐도 보던 쪽 그대로
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('page')) return;
    setPage(page);
    params.delete('page');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 앱: 폰 브라우저에서 구글 캘린더를 연결하고 돌아옴(native.js) → 화면을 새로 열지 않고 그 자리에서 알리고 다시 받는다(11-21)
  useEffect(() => {
    const onGcal = (e) => {
      e.preventDefault();
      const ok = e.detail === 'ok';
      const text = api.gcalBackText(e.detail);
      if (ok) setSheet(null); // 안 됐으면 보던 창을 그대로 둬 그 창의 연결 단추로 다시 하게
      if (!ok || !['calendar', 'etl', 'ttw'].includes(lastSheet.current)) loadConn(); // 그 창들이 닫히면 위 effect가 다시 받는다(두 번 받지 않게)
      setSnack(ok || e.detail === 'db_limit' || lastSheet.current === 'calendar' ? { text } : { text, actionLabel: '다시 연결', onAction: () => setSheet('calendar') });
      api.syncGcal().then(() => reloadRef.current(), () => {});
    };
    window.addEventListener(GCAL_BACK, onGcal);
    return () => window.removeEventListener(GCAL_BACK, onGcal);
  }, [loadConn]);
  useEffect(() => {
    loadCal();
  }, [loadCal, calRange]);
  useEffect(() => {
    loadRank();
  }, [loadRank]);
  useEffect(() => {
    loadMemos();
  }, [loadMemos]);

  const allEvents = useMemo(() => mergeEvents(planEvents, calEvents), [planEvents, calEvents]);

  // 달력 쪽에 들어오면 내 그룹을 받는다(겹쳐 보기 칩). '같이' 쪽에서 그룹을 만들거나 나간 뒤에도 달력으로 오면 다시
  useEffect(() => {
    if (page !== 'cal') return undefined;
    let live = true;
    api.getTogether().then(
      (r) => live && setGroups(r.groups),
      () => live && setGroups(null),
    );
    return () => {
      live = false;
    };
  }, [page, togetherKey]);
  const overlayGroup = groups?.find((g) => g.id === overlay.groupId) || groups?.[0] || null; // 고른 그룹이 없어졌으면 첫 그룹(꺼진 채)
  const overlayOn = Boolean(overlay.on && overlayGroup && overlayGroup.id === overlay.groupId);
  const showOverlay = overlayOn && page === 'cal' && calDays > 0;
  // 그 주 다 같이 빈 시간: 내 일정이 다시 오면(옮기기·고치기 뒤 포함) 다시 받는다. 서버는 읽기만
  useEffect(() => {
    if (!showOverlay) return undefined;
    const from = toKstIso(weekFrom).slice(0, 10);
    const days = Math.max(7, calDays); // 보이는 날 수만큼(8~14일 보기도 끝 날까지. 서버는 14일 = CAL_MAX까지)
    const key = `${overlayGroup.id}|${from}|${days}`;
    let live = true;
    // 잇달아 오면(끌어 옮김 → 다시 받기) 마지막 한 번만 받는다
    const timer = setTimeout(
      () =>
        api.getGroupFree(overlayGroup.id, from, days).then(
          (data) => live && setFree({ key, data }),
          (err) => {
            if (!live) return;
            setFree(null);
            if (err.status === 404) {
              setOverlay({ groupId: null, on: false }); // 나간 그룹
              setGroups((list) => list?.filter((g) => g.id !== overlayGroup.id) ?? null);
            }
            // 떠 있는 되돌리기 알림은 덮지 않는다(11-29 50명 점검 E57: 일정을 옮긴 뒤 다시 받기가 실패하자 되돌릴 기회가 사라졌다)
            const text = err.status === 404 ? '그룹을 찾지 못해 다 같이 빈 시간 보기를 껐어요. ‘같이’에서 그룹을 다시 골라 주세요' : why(err, '다 같이 빈 시간을 불러오지 못했어요. 잠시 후 다시 시도해 주세요');
            setSnack((cur) => (cur?.onAction ? cur : { text }));
          },
        ),
      300,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // 하루씩 넘기면 받아 둔 기간 안이라 calEvents가 다시 오지 않을 수 있어 weekFrom · 날 수도 센다(잇달아 바뀌면 위 300ms로 한 번)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOverlay, overlayGroup?.id, calEvents, weekFrom, calDays]);
  // 넘기는 동안은 받아 둔 띠를 그대로 둔다(띠는 제 날짜 칸에만 그려지니 겹치는 날은 맞다) — 새 기간 것이 오면 바뀜
  const freeNow = showOverlay && free?.key.startsWith(`${overlayGroup.id}|`) ? free.data : null;

  // 켜고 끄기(달력 머리 칩 · '같이' 쪽 그룹 줄 칩). 다른 그룹을 켜면 그 그룹으로 바뀐다. → 켰으면 true
  // (내 그룹 목록은 달력 쪽에서만 받으니 여기서는 보지 않는다 — 없어진 그룹은 위 overlayOn이 꺼진 채로 다룬다)
  function toggleOverlay(groupId) {
    // 월 · 목록에서 켜진 칩을 누르면 끄지 않고 7일 보기로 간다(띠는 7일 보기에만 그려진다, 11-29 50명 점검: 켜진 색인데 아무것도 안 보이고 누르면 꺼졌다)
    if (overlay.on && overlay.groupId === groupId && !calDays && page === 'cal') return setCal({ month: false, list: false }), true;
    const on = !(overlay.on && overlay.groupId === groupId);
    setOverlay({ groupId, on });
    if (on && !calDays) setCal({ month: false, list: false });
    return on;
  }

  // 수업 사이 동선(TT Wizard 걷는 시간): 장소가 있는 일정이 보이면 캠퍼스 표를 한 번 받아 둔다. 못 받았으면 일정을 다시 받을 때 다시
  const [campus, setCampus] = useState(null);
  const hasPlace = allEvents.some((e) => e.place);
  useEffect(() => {
    if (!campus && hasPlace) loadCampus().then(setCampus, () => {});
  }, [campus, hasPlace, planEvents]);
  const legs = useMemo(() => dayLegs(allEvents, campus), [allEvents, campus]);

  const openTasks = useMemo(() => rank.tasks.filter((t) => !t.done), [rank.tasks]);
  // 달력에 그릴 일정: 마감(할 일)과 같은 날 · 같은 과제인 일정은 뺀다 — 마감 칩 하나만(layout.js dropDeadlineTwins, 11-28 수집 감사)
  const calShown = useMemo(() => dropDeadlineTwins(calEvents, openTasks), [calEvents, openTasks]);
  const todayKey = dateKey(now);
  // 오늘 목록: 미룬 것 빼고 당긴 것 먼저(taskLocal.js). 폰은 2~3개만(사람 결정 '오늘 화면 · 폰': "할 일은 2-3개 정도만 띄우고")
  const todayTasks = useMemo(() => arrange(openTasks, todayKey), [openTasks, todayKey, localTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    planReminders().catch(() => null); // 폰 알림(앱만): 아침 브리핑 · 리마인드 · 마감 임박을 다시 잡는다. 다시 볼 때·바꾼 뒤는 native.js·api.js가
  }, []);
  // 정함은 넣은 일정을 따라간다(일정 id를 적어 둔 것만, 일정을 받은 뒤): 되돌리거나 지우면 풀리고, 옮기면 그 시각으로
  const fixedToday = useMemo(() => {
    const fixed = fixedOn(todayKey);
    if (!got.plan) return fixed;
    return Object.fromEntries(
      Object.entries(fixed).flatMap(([id, f]) => {
        if (f.eventId == null) return [[id, f]];
        const ev = planEvents.find((e) => e.id === f.eventId && !e.all_day && dateKey(e.start) === todayKey);
        return ev ? [[id, { ...f, ...spanOf(ev) }]] : [];
      }),
    );
  }, [todayKey, localTick, got.plan, planEvents]); // eslint-disable-line react-hooks/exhaustive-deps
  const plansAhead = useMemo(() => plansFrom(todayKey), [todayKey, localTick]); // eslint-disable-line react-hooks/exhaustive-deps -- 하기로 한 날·때(11-15)
  // 과목 이름 후보: 시간표 수업 + eTL에서 받은 수업(서버 lecture 칸 — 시간표 사진 없이 eTL만 이은 사람)
  const subjects = useMemo(() => [...new Set(allEvents.filter((e) => e.source === 'timetable' || e.lecture).map((e) => e.title))], [allEvents]);
  setCourses(subjects); // 과목마다 다른 색(themeName.js) — 아래 달력 · 오늘 화면이 그리기 전에

  // 날마다 밀도(오늘부터 6주). 서버 셈(AI 4_night planDays — 할 일 순서·경고와 같은 셈)을 그리고, 예시 모드나 못 받았을 때만 화면 셈.
  // 할 일·일정이 바뀌면 다시 받는다. 지난날·6주 밖은 일정만
  const [daily, setDaily] = useState(null);
  // 처음 받기(일정 · 할 일) 전엔 부르지 않고, 잇달아 바뀌면(체크 → 다시 받기) 마지막 한 번만 받는다(42일 셈이라 가볍지 않다)
  useEffect(() => {
    if (!got.plan || !got.rank) return undefined;
    let live = true;
    const timer = setTimeout(
      () =>
        api
          .getDailyPlan(PLAN_DAYS)
          .then((res) => live && setDaily(res))
          .catch(() => live && setDaily(null)),
      300,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rank.tasks, planEvents, got.plan, got.rank]);
  const plan = useMemo(
    () => (daily?.days?.length ? fromServerPlan(daily, openTasks) : planDensity({ events: dropDeadlineTwins(planEvents, openTasks), tasks: openTasks, now })), // 달력에서 뺀 마감 쌍둥이는 시간에도 안 센다(11-28 재확인)
    [daily, planEvents, openTasks, now],
  );
  const densityOf = useMemo(() => {
    const byKey = new Map(plan.map((d) => [d.key, d]));
    const start = dayStart(now).getTime();
    const shown = dropDeadlineTwins(allEvents, openTasks);
    return (date) => byKey.get(dateKey(date)) || eventOnlyDay(shown, date, new Date(date).getTime() < start);
  }, [plan, allEvents, openTasks, now]);

  const closeSnack = useCallback(() => setSnack(null), []);
  // 되돌리기가 안 되면 다시 받고 말한다(조용히 넘어가거나 오류 자동 보고로 새지 않게). 4xx는 서버가 까닭을 말한다(다른 기기에서 지움 등 — 다시 해도 안 됨)
  const undoFailed = (reload) => (err) => {
    reload();
    setSnack({ text: err?.status < 500 ? err.message : why(err, '되돌리지 못했어요. 잠시 후 다시 시도해 주세요') });
  };
  // 방금 넣은 할 일을 한 번에 되돌린다(팝업 저장 · '할 일로 넣기', Ctrl+Z). 메모의 '할 일에 넣었어요'도 함께 뗀다
  const undoTasks = (tasks, memoId) => () =>
    Promise.all(tasks.map((t) => api.deleteTask(t.id))).then(
      () => (setMemos((m) => m.map((x) => (x.id === memoId ? { ...x, task_id: null } : x))), loadRank()),
      undoFailed(loadRank),
    );

  /* 메모 → 즉시 팝업. float = 작은 창에서 보냄(못 보내면 작은 창이 제 칸에 글을 되돌리니 본 창 메모 칸에는 넣지 않는다) */
  async function sendMemo(text, { float } = {}) {
    if (got.memo) seqs.current.memo += 1; // 그 전에 나간 메모 목록 답은 버린다(늦게 와 방금 보낸 메모를 지우지 않게). 첫 목록은 기다린다
    const temp = { id: `tmp-${Date.now()}`, text, created_at: new Date().toISOString(), handled: 0, event_id: null };
    setMemos((m) => [...m, temp]);
    setWaiting(true);
    try {
      const { memo, popup: found } = await api.sendMemo(text);
      setMemos((m) => m.map((x) => (x.id === temp.id ? memo : x)));
      // 앞 팝업이 아직 떠 있으면(작은 창 · 가운데 창에 둔 채 또 보냄) 덮거나 닫지 않는다 — 뒤 메모는 메모로 남는다.
      // 답이 온 지금 떠 있는지를 본다(기다리는 사이 앞 팝업을 저장하거나 닫았으면 뒤 팝업을 띄운다)
      // 마감 · 때 말이 하나도 없는 할 일('장학금 서류 내기')은 큰 창 대신 아래 한 줄로 묻는다(11-28 친절 점검 5: 쓸 때마다 창이 떠 거슬렸다).
      // 놓쳐도 메모는 남고 밤 정리가 다시 읽는다
      const quiet = found?.kind === 'task' && found.date === '?' && found.time === '?' && !found.plan;
      const show = found && !quiet && !popupNow.current;
      // Tachyon 창이 안 보이면(다른 탭 · 최소화 · 다른 앱에 가림) 화면 가운데 새 창에(11-20), 그게 막히면 작은 창을 키워 그 안에(11-19).
      // 보이면 지금처럼 이 창에. 둘 다 못 하면(AI 답이 늦어 손 누름 허락이 지남) 이 창에 두고 작은 창에 '창 띄우기'
      if (show) {
        const away = document.visibilityState === 'hidden';
        const center = away ? openCenterWindow(activeWindow(floatWin, window)) : null;
        if (center) setPopWin(center);
        setPopupWhere(center ? 'center' : floatWin && away && growFloat(floatWin) ? 'float' : 'main');
        setPopup((cur) => cur ?? { memoId: memo.id, popup: found });
        setSnack((sn) => (sn?.actionLabel === '다시 보기' ? null : sn)); // 옛 팝업의 '다시 보기'가 새 팝업을 덮지 않게
      }
      // 팝업 없이 메모로 남은 것: 어디로 갔는지 한 줄 + 한 번에 할 일로(11-21). 메모 쪽에서는 목록에 바로 보이니 조용히.
      // 할 일로 넣기는 팝업 저장과 같은 길(ext_id 'memo:<id>' + 메모 handled = 1)이라 밤 정리가 같은 할 일을 또 만들지 않는다.
      // AI가 못 읽은 것을 사람이 할 일로 정했으니 edited, 이름은 직접 넣기(POST /api/tasks)처럼 200자까지.
      // 떠 있는 창 때문에 못 띄운 것(found): 할 일이면 AI가 읽은 이름 · 마감 그대로(suggested = 읽은 것), 일정이면 할 일로 바꾸지 않고 까닭만
      // 앞 창 때문에 못 띄운 것은 줄 세워 두었다가 앞 창이 닫히면 이어서 묻는다(11-29 3차 점검: 두 번째 메모가 말없이 메모로만 남았다)
      const waiting = found && !quiet && !show;
      if (waiting) {
        popupQueue.current.push({ memoId: memo.id, popup: found });
        setSnack({ text: '떠 있는 창을 마치면 이어서 물어볼게요' });
      }
      if (!show && !waiting && (page !== 'memo' || quiet)) {
        const read = found?.kind === 'task' && found.title !== '?';
        const offer = found || offerLeft(now);
        if (!found && offer) countOffer(now, false);
        setSnack(
          found && found.kind !== 'task'
            ? { text: '떠 있는 창이 있어 메모로 남겼어요. 그 창을 닫고 다시 보내 주세요' }
            : !offer
              ? { text: '메모로 남겼어요' }
              : {
                  text: found && !quiet ? '떠 있는 창이 있어 메모로 남겼어요' : '메모로 남겼어요',
                  actionLabel: '할 일로 넣기',
                  onAction: () => {
                    countOffer(now, true);
                    return api.savePopup(memo.id, read ? { ...found, kind: 'task' } : { kind: 'task', title: text.slice(0, 200), edited: true }, read ? found : null).then(
                      ({ task, tasks = [task] }) => (
                        setMemos((m) => m.map((x) => (x.id === memo.id ? { ...x, handled: 1, task_id: task.id } : x))),
                        loadRank(),
                        tick(),
                        setSnack({ text: tasks.length > 1 ? `할 일 ${tasks.length}개를 넣었어요` : `‘${task.title}’ 할 일에 넣었어요`, actionLabel: '되돌리기', onAction: undoTasks(tasks, memo.id) })
                      ),
                      (err) => setSnack({ text: why(err, '할 일에 넣지 못했어요. 잠시 후 다시 시도해 주세요') }),
                    );
                  },
                },
        );
      }
    } catch (err) {
      setMemos((m) => m.filter((x) => x.id !== temp.id));
      if (!float) setSeed({ text }); // 쓴 글은 메모 칸에 그대로 돌려놓는다(11-21)
      setSnack({ text: why(err, '메모를 보내지 못했어요. 잠시 후 다시 시도해 주세요') });
      return false; // 못 보냄 — 작은 창이 제 칸에 글을 되돌릴 수 있게
    } finally {
      setWaiting(false);
    }
  }

  // 메모 칸 클립 단추(11-29, 합치기_결정 18 '나와의 채팅처럼'): 사진 · 파일 하나를 메모로. 글도 썼으면 그 글이 메모 글(밤 정리가 읽는다),
  // 안 썼으면 '📎 이름'(서버가 handled = 1로 두어 밤 정리가 읽지 않는다). 팝업은 띄우지 않는다. 올리지 못하면 메모도 지우고 글은 칸에 돌려놓는다
  async function sendFile(file, text) {
    if (file.size > api.FILE_MAX) return setSnack({ text: `파일은 10 MB까지 넣을 수 있어요(고른 파일 ${(file.size / 1024 / 1024).toFixed(1)} MB)` });
    if (got.memo) seqs.current.memo += 1;
    const label = text || `📎 ${file.name}`;
    const temp = { id: `tmp-${Date.now()}`, text: label, created_at: new Date().toISOString(), handled: 0, event_id: null, file: { name: file.name, type: file.type, size: file.size } };
    setMemos((m) => [...m, temp]);
    let memo = null;
    try {
      memo = (await api.sendMemo(label, { suggest: false })).memo;
      const { file: info } = await api.uploadMemoFile(memo.id, file);
      setMemos((m) => m.map((x) => (x.id === temp.id ? { ...memo, file: info } : x)));
      if (page !== 'memo') setSnack({ text: `‘${file.name}’ 메모에 넣었어요` });
    } catch (err) {
      setMemos((m) => m.filter((x) => x.id !== temp.id));
      if (memo) api.deleteMemo(memo.id).catch(() => {}); // 파일 없는 '📎' 메모가 남지 않게
      if (text) setSeed({ text });
      setSnack({ text: why(err, err?.status === 413 || err?.status === 400 ? err.message : '파일을 넣지 못했어요. 잠시 후 다시 시도해 주세요') });
    }
  }

  // 띠를 누르면 '이 시간으로 모임 잡기'(11-13): 메모 하나를 남기고, 팝업은 고른 시각 그대로(서버가 읽은 것은 suggested로만 — 팝업 정확도)
  const planTogether = (span) => planAt(`${overlayGroup.name} 모임`, span, { together: overlayGroup.name });

  // 추천 자리 → '이 시간에 넣기'(할 일 바로 다루기): 같은 길로 일정 팝업을 띄우고, 저장되면 그 할 일을 오늘 '정함'으로 적는다
  function placeTask(task, slot) {
    const d = new Date(today).getTime();
    setSheet(null);
    planAt(task.title, { start: new Date(d + slot[0] * 60000).toISOString(), end: new Date(d + slot[1] * 60000).toISOString() }, {}, { id: task.id, from: slot[0], to: slot[1] });
  }

  async function planAt(title, span, extra = {}, fix = null) {
    // 앞 메모를 받는 중이거나 팝업이 떠 있으면 말만 한다(빨리 두 번 눌러 메모가 둘 생기거나 떠 있는 팝업을 덮지 않게)
    if (waiting) return void setSnack({ text: '앞 메모를 살펴보는 중이에요. 잠시 후 다시 눌러 주세요' });
    if (popup) return void setSnack({ text: '아직 떠 있는 창이 있어요. 먼저 저장하거나 닫아 주세요' });
    if (got.memo) seqs.current.memo += 1; // sendMemo와 같이: 앞서 나간 메모 목록 답은 버린다
    const text = `${shortDate(span.start)} ${hhmm(span.start)}–${hhmm(span.end)} ${title}`;
    const temp = { id: `tmp-${Date.now()}`, text, created_at: new Date().toISOString(), handled: 0, event_id: null };
    setMemos((m) => [...m, temp]);
    setWaiting(true);
    try {
      const { memo, popup: found } = await api.sendMemo(text);
      setMemos((m) => m.map((x) => (x.id === temp.id ? memo : x)));
      const date = toKstIso(span.start).slice(0, 10);
      // 시각은 'HH:MM'(timeInput) — hhmm('9:00')은 서버가 시각으로 받지 않아 종일 일정이 된다. 위 메모 글은 사람이 읽으니 hhmm
      setPopup({ memoId: memo.id, suggested: found ?? null, fix, popup: { title, date, time: timeInput(span.start), end_time: timeInput(span.end), place: '?', ...extra } });
    } catch (err) {
      setMemos((m) => m.filter((x) => x.id !== temp.id));
      setSnack({ text: why(err, '일정 창을 열지 못했어요. 잠시 후 다시 시도해 주세요') });
    } finally {
      setWaiting(false);
    }
  }

  // 머리 줄 '메신저 N' · 알림 줄 '보기': 찾은 후보를 오래된 것부터 하나씩 메모 팝업으로(저장 · 고치기 · 버리기). 떠 있는 창이 있으면 말만
  function openChatFound() {
    if (waiting) return void setSnack({ text: '앞 메모를 살펴보는 중이에요. 잠시 후 다시 눌러 주세요' });
    if (popup) return void setSnack({ text: '아직 떠 있는 창이 있어요. 먼저 저장하거나 닫아 주세요' });
    const list = foundList();
    setChatFound(list);
    if (!list.length) return;
    setPopupWhere('main');
    setPopup({ memoId: `chat:${list[0].key}`, chat: list[0], suggested: list[0].popup, popup: list[0].popup });
  }
  openChatRef.current = openChatFound;

  function showWeekOf(date) {
    setPage('cal');
    if (!calDays) setCal({ month: false, list: false }); // 고른 날 수는 그대로
    setWeekFrom(dayStart(date).toISOString());
  }

  // 메신저 후보(popup.chat)는 '저장'을 누를 때 처음으로 메모를 넣는다(그 전에는 서버에 글이 없다) → 그 메모로 메모 팝업과 같은 길. 다른 팝업은 그 메모 그대로
  async function memoForPopup() {
    if (!popup.chat) return popup.memoId;
    if (chatMemo.current?.key === popup.chat.key) return chatMemo.current.id; // 메모까지 넣고 저장만 못 했으면(다시 누름) 그 메모로
    const { memo } = await api.sendMemo(memoText(popup.chat), { suggest: false });
    chatMemo.current = { key: popup.chat.key, id: memo.id };
    if (got.memo) seqs.current.memo += 1; // sendMemo와 같이: 앞서 나간 메모 목록 답은 버린다(방금 넣은 메모를 지우지 않게)
    setMemos((m) => [...m, memo]);
    return memo.id;
  }

  // 메신저 후보를 저장했거나 버렸다: 찾은 목록에서 빼고 머리 줄 수를 다시
  function doneChat(key) {
    dropFound(key);
    chatMemo.current = null;
    setChatFound(foundList());
  }

  async function savePopup(fields, changeId, weekly, at = null) {
    setBusy(true);
    setPopupError(null);
    try {
      const memoId = await memoForPopup();
      if (fields.kind === 'delete') {
        // 지우기 팝업(메모 '…일정에서 지우기', 12-04): 지운 이름을 말하고, 모두 가리기만 했으면(캘린더에서 온 것) 되돌리기 = 다시 보이기
        const r = await api.savePopup(memoId, fields);
        setMemos((m) => m.map((x) => (x.id === memoId ? { ...x, handled: 1 } : x)));
        setPopup(null);
        forgetEvent(r.ids);
        tick();
        const names = [...new Set(popup.popup.items.map((it) => `‘${it.title}’`))].join(' · ');
        setSnack({ text: `${names} 삭제했어요`, ...(r.hidden.length && !r.deleted ? { actionLabel: '되돌리기', onAction: () => api.showEvents(r.hidden).then(loadEvents, undoFailed(loadEvents)) } : {}) });
        return;
      }
      if (fields.kind === 'task') {
        // 할 일 팝업 → 할 일 목록에 바로(걸리는 시간은 팝업의 어림, 없으면 밤 정리가 채운다). 한 메모에 여럿이면 tasks
        const { task, tasks = [task] } = await api.savePopup(memoId, fields, 'suggested' in popup ? popup.suggested : popup.popup);
        if (popup.chat) doneChat(popup.chat.key);
        // 메모에 하기로 한 날·때를 썼으면(서버 popup.plan, 11-15 '월요일 오전에 …') 이 기기에 적어 둔다 → 그날 전엔 오늘 자리를 안 잡고 그날엔 그때 추천.
        // 고치기에서 마감 날짜를 바꿨으면 같은 날이던 계획도 따라간다
        const asked = popup.popup.plan;
        const when = asked && (fields.date === popup.popup.date ? asked : asked.date === popup.popup.date && /^\d{4}-\d{2}-\d{2}$/.test(fields.date) ? { ...asked, date: fields.date } : null);
        if (when) {
          tasks.forEach((t) => planTask(t.id, when, todayKey));
          setLocalTick((n) => n + 1);
        } else if (at) {
          // 팝업에서 '오늘 9:10~9:40에 하기'를 켰다 → 오늘 정함 + 오늘 맨 앞(11-28)
          fixTask(task.id, todayKey, at[0], at[1]);
          pinTask(task.id);
          setLocalTick((n) => n + 1);
        }
        setMemos((m) => m.map((x) => (x.id === memoId ? { ...x, handled: 1, task_id: task.id } : x)));
        setPopup(null);
        loadRank();
        const whenText = when && when.date !== todayKey ? ` · ${planLabel(when, now)}에` : '';
        const added = tasks.length > 1 ? `할 일 ${tasks.length}개를 넣었어요${whenText}` : `‘${task.title}’ 할 일에 넣었어요${whenText}`;
        tick();
        // 앱에서 마감 있는 할 일을 처음 넣었을 때 한 번만: 마감 알림을 켤지 묻는다(권한은 쓸모를 본 뒤에, 11-21). 내 설정에서 끈 사람에게는 묻지 않는다
        const perm = task.due && dueSoonOn() && !flag(NOTIFY_ASKED_KEY) ? await notifyState().catch(() => null) : null;
        if (perm && perm !== 'granted' && perm !== 'denied') {
          flag(NOTIFY_ASKED_KEY, '1');
          setSnack({
            text: `${added}. 마감 전에 알릴까요?`,
            actionLabel: '알림 켜기',
            // 알리는 때는 걸리는 시간 · 조용한 시간에 따라 달라진다(worker/7_items.js dueSoonOf) — 몇 시간 전이라고 못 박지 않는다
            onAction: () =>
              turnDueSoon(true).then(
                (ok) => setSnack({ text: ok ? '마감이 가까워지면 한 번 알려요' : '알림 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 알림에서 켜 주세요' }), // 내 설정 · 리마인드와 같은 말
                () => setSnack({ text: '알림을 켜지 못했어요. ☰ 메뉴 → 알림에서 다시 켤 수 있어요' }),
              ),
          });
          return;
        }
        // 방금 넣은 것은 한 번에 되돌린다(Ctrl+Z). 메모의 '할 일에 넣었어요'도 함께 뗀다
        setSnack({ text: added, actionLabel: '되돌리기', onAction: undoTasks(tasks, memoId) });
        return;
      }
      const { event, repeat, ids = [event.id], tasks: prepTasks = [] } = await api.savePopup(memoId, fields, 'suggested' in popup ? popup.suggested : popup.popup, changeId, weekly);
      if (popup.chat) doneChat(popup.chat.key);
      if (prepTasks.length) loadRank(); // 일정 전에 할 일(prep)도 넣었으면 할 일 목록을 다시
      setMemos((m) => m.map((x) => (x.id === memoId ? { ...x, handled: 1, event_id: event.id } : x)));
      setPopup(null);
      const shown = api.normalizeEvent(event);
      // '이 시간에 넣기': 저장된 시각으로 그 할 일을 오늘 '정함'에(고치기에서 바꿨으면 바꾼 대로, 다른 날 · 종일로 저장했으면 정하지 않는다).
      // 일정 id도 넘긴다 — 위 fixedToday가 그 일정을 따라간다
      if (popup.fix && !shown.all_day && sameDay(shown.start, now)) {
        const { from, to } = spanOf(shown);
        fixTask(popup.fix.id, todayKey, from, to, event.id);
        setLocalTick((n) => n + 1);
      }
      if (changeId) {
        setPlanEvents((list) => list.filter((e) => e.id !== changeId)); // 옮긴 옛 일정은 바로 빠진다
        setCalEvents((list) => list.filter((e) => e.id !== changeId));
      }
      if (sameDay(shown.start, now)) setPlanEvents((list) => [...list.filter((e) => e.id !== shown.id), shown]); // 바로 보이고, 서버 목록으로 다시 맞춘다
      loadEvents();
      const prepText = prepTasks.length ? ` · 그 전에 할 일 ${prepTasks.length}개도` : '';
      tick();
      // 넣은 날 · 시각을 말해 주고 한 번에 되돌린다(11-21 오늘 일정 → 11-28 친절 시험 1: 다른 날 · 매주 넣은 것도. 함께 넣은 '그 전에 할 일'도).
      // 옮긴 일정(changeId)은 되돌릴 옛 일정이 가려져 있어 되돌리기 대신, 다른 날이면 '달력에서 보기'
      const today = sameDay(shown.start, now);
      const when = repeat ? weeklyText(shown, shown.all_day, repeat) : whenText(shown, shown.all_day, now);
      setSnack({
        text: `‘${shown.title}’ ${when} 넣었어요${prepText}`,
        ...(changeId
          ? today
            ? {}
            : { actionLabel: '달력에서 보기', onAction: () => showWeekOf(shown.start) }
          : {
              actionLabel: '되돌리기',
              onAction: () =>
                Promise.all([...ids.map((id) => api.deleteEvent(id)), ...prepTasks.map((t) => api.deleteTask(t.id))]).then(
                  () => (forgetEvent(ids), prepTasks.length && loadRank(), loadMemos()),
                  undoFailed(() => (loadEvents(), loadRank())),
                ),
            }),
      });
    } catch (err) {
      // 다른 기기에서 지운 메모(404)는 다시 눌러도 안 된다 — 팝업을 닫고 서버 글 그대로, 메모 목록은 다시. 다른 4xx도 서버가 까닭을 말한다
      if (err?.status === 404) {
        setPopup(null);
        setSnack({ text: err.message });
        loadMemos();
        return;
      }
      const text = err?.status < 500 ? err.message : why(err, '저장하지 못했어요. 잠시 후 다시 시도해 주세요');
      setSnack({ text });
      setPopupError({ memoId: popup.memoId, text });
    } finally {
      setBusy(false);
    }
  }

  // 할 일 팝업 · 앱이 쓴 메모('이 시간에 넣기' · 모임 잡기 — suggested가 있음)는 메모로만 둔다(handled = 1): 밤 정리가 같은 할 일을 또 만들지 않게
  function cancelPopup() {
    if (busy) return; // 저장하는 중엔 닫지 않는다(막 · Esc · 뒤로 · 창 닫기 모두 여기를 지난다 — 저장과 취소가 같이 나가지 않게)
    if (popup.chat) {
      // 메신저 후보의 '버리기': 서버에는 아무것도 없다. 저장하다 실패해 메모만 생겼으면 메모로만(handled — 밤 정리가 읽지 않게)
      if (chatMemo.current?.key === popup.chat.key) api.cancelPopup(chatMemo.current.id, 'task', true).catch(() => null);
      doneChat(popup.chat.key);
      setPopup(null);
      return;
    }
    // 앱이 대신 쓴 메모('이 시간에 넣기' · 모임 잡기)를 취소하면 그 메모도 지운다(11-29 점검: 메모 목록에 남았다). 다시 넣으려면 같은 단추를 다시 누르면 된다
    if ('suggested' in popup && typeof popup.memoId === 'number') {
      const id = popup.memoId;
      api.deleteMemo(id).catch(() => api.cancelPopup(id, 'task', true).catch(() => null));
      setMemos((m) => m.filter((x) => x.id !== id));
      setPopup(null);
      setSnack({ text: '넣지 않았어요' });
      return;
    }
    const app = 'suggested' in popup; // 앱이 쓴 메모의 팝업 — AI가 고른 게 아니라 팝업 정확도(취소 기록)에 넣지 않는다
    const kind = app ? 'task' : ['task', 'delete'].includes(popup.popup.kind) ? popup.popup.kind : undefined; // 지우기 팝업도 메모로만(밤 정리가 다시 읽지 않게)
    const last = popup;
    api.cancelPopup(popup.memoId, kind, app).catch((err) => kind && setSnack({ text: why(err, '메모로만 두지 못했어요. 밤에 Tachyon이 메모를 정리하며 할 일로 만들면 그때 삭제해 주세요') }));
    if (kind) setMemos((m) => m.map((x) => (x.id === popup.memoId ? { ...x, handled: 1 } : x)));
    setPopup(null);
    // 11-28 친절 점검 2: 폰에서 막을 스쳐 닫아도 말없이 끝나 다시 넣을 길이 없었다 → 한 줄 알림 + 다시 보기(서버는 취소 뒤에도 같은 메모의 저장을 받는다)
    // 다시 보기: 다른 팝업이 떠 있으면 덮지 않고 알린다. 열린 창이 있으면 닫고 띄운다(팝업은 창 아래 층이라 가려졌다, 11-29 점검)
    setSnack({
      text: '메모로만 남겼어요',
      actionLabel: '다시 보기',
      onAction: () => {
        if (popupNow.current) return setSnack({ text: '떠 있는 팝업을 먼저 저장하거나 닫아 주세요' });
        setSheet(null);
        setPopupWhere('main');
        setPopup(last);
      },
    });
  }

  // 글자판 · 뒤로 단추(11-21 "거의 모든게 원터치"):
  //   Esc = 팝업 닫기 · Ctrl/⌘+Z = 방금 한 일 되돌리기 · 달력에서 ← → = 앞뒤 기간 · 아무 글자나 치면 메모 칸으로(창이 없을 때)
  //   안드로이드 뒤로 단추(native.js listenBack) = 팝업 닫기 → 첫 쪽으로 → (더 없으면 앱이 내려감)
  // 듣기는 한 번만 붙이고, 부를 때마다 이번 렌더의 함수를 쓴다(렌더마다 떼었다 붙이지 않게)
  const keys = useRef(null);
  keys.current = {
    onKey: (e) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') return void (popupHere && !sheet && cancelPopup()); // 이 창에 뜬 팝업만(작은 창 · 가운데 창 팝업은 그 창의 Esc가 닫는다)
      // 빈 메모 칸은 쓰는 중으로 보지 않는다(팝업이 닫히면 초점이 거기로 간다 — Ctrl+Z · ← →가 그대로 되게)
      const field = e.target.closest?.('input, textarea, select, [contenteditable]');
      const typing = field && !(field.id === 'memo-input' && !field.value);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing && snack?.actionLabel === '되돌리기') {
        e.preventDefault();
        snack.onAction();
        return void setSnack(null);
      }
      if (typing || mod || e.altKey || sheet || popup || guide || join || arranging || document.querySelector('dialog[open]')) return;
      if (e.key === '/') return void (e.preventDefault(), setSheet('search')); // 찾기(11-28)
      if (page === 'cal' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const k = e.key === 'ArrowLeft' ? -1 : 1;
        if (calDays) setWeekFrom((w) => addDays(w, k * calDays).toISOString());
        else if (cal.month) setMonth((m) => shiftMonth(m, k));
        return;
      }
      // 글자를 치기 시작하면 메모 칸으로 — 그 글자부터 그대로 적힌다(한글은 조합 시작 'Process')
      if ((e.key.length === 1 && e.key !== ' ') || e.key === 'Process') document.getElementById('memo-input')?.focus();
    },
    onBack: (e) => {
      const first = readPrefs().first;
      if (popup) cancelPopup();
      else if (page !== first) setPage(first);
      else return;
      e.preventDefault();
    },
  };
  useEffect(() => {
    const onKey = (e) => keys.current.onKey(e);
    const onBack = (e) => keys.current.onBack(e);
    window.addEventListener('keydown', onKey);
    window.addEventListener(BACK, onBack);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(BACK, onBack);
    };
  }, []);

  // 이 창의 팝업이 닫히면 초점을 메모 칸으로(body로 떨어지지 않게). 글자판이 뜨는 폰 · 작은 창 · 가운데 창 팝업은 빼고
  const hadPopup = useRef(false);
  useEffect(() => {
    if (hadPopup.current && !popup && popupWhere === 'main' && window.matchMedia?.('(pointer: fine)').matches) document.getElementById('memo-input')?.focus();
    hadPopup.current = Boolean(popup);
  }, [popup]); // eslint-disable-line react-hooks/exhaustive-deps

  // 작은 창 팝업(11-19): 팝업이 닫히거나 이 창으로 오면 작은 창을 키우기 전 크기로, 작은 창이 닫히면 팝업은 이 창으로
  const popupInFloat = Boolean(popup && floatWin && popupWhere === 'float');
  useEffect(() => {
    if (!popupInFloat) shrinkFloat(floatWin);
    if (popupWhere === 'float' && (!popup || !floatWin)) setPopupWhere('main');
  }, [popupInFloat, popup, popupWhere, floatWin]);
  // 가운데 창(11-20): 팝업이 닫히거나 다른 곳으로 가면 창을 닫고, 사람이 창을 직접 닫으면(제목 줄 ×) '메모로만'과 같게
  const popupInCenter = Boolean(popup && popWin && !popWin.closed && popupWhere === 'center');
  useEffect(() => {
    if (!popWin || popupInCenter) return;
    try {
      popWin.close();
    } catch {
      /* 이미 닫힘 */
    }
    setPopWin(null);
    if (popupWhere === 'center') setPopupWhere('main');
  }, [popWin, popupInCenter, popupWhere]);
  const closedByHand = useRef(null);
  closedByHand.current = () => popupInCenter && cancelPopup();
  useEffect(() => {
    if (!popWin) return undefined;
    const onHide = () => closedByHand.current?.();
    popWin.addEventListener('pagehide', onHide);
    return () => popWin.removeEventListener('pagehide', onHide);
  }, [popWin]);
  // 대시보드가 내려가면(로그아웃 · 예시 끝내기 · 첫 설정으로) 작은 창 · 가운데 창도 닫는다 — 안의 내용만 사라져 빈 창이 위에 남지 않게
  const wins = useRef({});
  wins.current = { floatWin, popWin };
  useEffect(
    () => () => {
      try {
        wins.current.floatWin?.close();
        wins.current.popWin?.close();
      } catch {
        /* 이미 닫힘 */
      }
    },
    [],
  );
  // 작은 창 '창 띄우기' — 누른 손으로 가운데 새 창을 연다(막히면 작은 창을 키워 그 안에)
  const showPopupHere = () => {
    const center = openCenterWindow(activeWindow(floatWin, window) || floatWin);
    if (center) {
      setPopWin(center);
      setPopupWhere('center');
      return;
    }
    growFloat(floatWin);
    setPopupWhere('float');
  };

  /* 할 일 체크 → 되돌리기 */
  async function doneTask(task) {
    doing.current.add(task.id); // 저장되는 사이 온 목록(앞서 한 체크의 loadRank)에 되살아나지 않게
    const at = rank.tasks.findIndex((t) => t.id === task.id); // 못 끝내면 이 자리에 되살린다(맨 뒤로 가 오늘 카드에서 빠지지 않게)
    setRank((r) => ({ ...r, tasks: r.tasks.filter((t) => t.id !== task.id) }));
    try {
      await api.setTaskDone(task.id, true);
      cancelSnooze(task.id).catch(() => null); // 미뤄 둔 그 할 일 알림(1시간 뒤 · 내일 아침)도 지운다
      // 집중하던 할 일을 끝내면 집중도 거기서 멈추고 지난 분을 적는다(11-29 3차 점검: 끝낸 뒤에도 막대가 계속 돌았다)
      if (focus?.task.id === task.id) {
        const spent = Math.floor(focus.min - Math.max(0, focus.end - Date.now()) / 60000);
        if (spent > 0) addFocus(spent, todayKey);
        setFocus(null);
      }
      loadRank(); // 체크하면 여유 순서가 바뀐다
      tick();
      setSnack({
        text: `‘${task.title}’ 끝냈어요`,
        actionLabel: '되돌리기',
        onAction: () => api.setTaskDone(task.id, false).then(loadRank, undoFailed(loadRank)),
      });
    } catch (err) {
      // 그 자리에서 되살린다(끊겼으면 다시 받기도 못 하고, 그 실패 글이 이 글을 덮는다). 서버 탓이면 다시 받아 맞춘다
      setRank((r) => (r.tasks.some((t) => t.id === task.id) ? r : { ...r, tasks: at < 0 ? [...r.tasks, task] : [...r.tasks.slice(0, at), task, ...r.tasks.slice(at)] }));
      if (!err?.offline) loadRank();
      setSnack({ text: err?.status < 500 ? err.message : why(err, '끝냈다고 표시하지 못했어요. 잠시 후 다시 시도해 주세요') }); // 4xx = 서버 까닭(다른 기기에서 지움 등)
    } finally {
      doing.current.delete(task.id);
    }
  }

  // 고친 줄로 목록을 바로 바꾼다: 캘린더에서 온 일정은 서버가 고친 사본(새 id)을 넣고 원본을 가려서, 다시 받기 전에 또 끌거나 고치면 가린 원본으로 가 409가 난다
  function swapEvent(id, row) {
    if (!row) return;
    const swap = (list) => list.map((e) => (e.id === id ? { ...e, ...api.normalizeEvent(row) } : e));
    setCalEvents(swap);
    setPlanEvents(swap);
  }

  // 고치기·지우기: 실패하면 오류를 던져서 고치는 창 안에 보이게 한다(창이 맨 위라 스낵바는 가려진다)
  async function saveEvent(id, fields) {
    const { event } = await api.updateEvent(id, fields);
    swapEvent(id, event);
    setSheet(null);
    loadEvents();
    if (event) setSnack({ text: `‘${event.title}’ ${shortDate(event.start)} ${isAllDay(event) ? '하루 종일' : hhmm(event.start)}로 고쳤어요` }); // 어디로 갔는지까지(E23)
  }

  // 달력 빈 칸 → 일정 넣기 창 → 저장(11-14). 메모를 거치지 않는다
  async function addEvent(fields) {
    const { event, repeat, ids = [event?.id] } = await api.createEvent(fields);
    setSheet(null);
    loadEvents();
    tick();
    // 매주 반복이면 넣은 줄을 다 되돌린다. 언제 넣었는지도 말한다(11-28 친절 점검 9: 빈 칸을 눌러 넣으면 시각이 누른 자리로 정해지는데 확인할 길이 없었다)
    // 서버가 종일을 날짜만('2026-12-01')으로 돌려주면 그대로는 '9:00에'로 읽혔다(11-29 점검) → 화면과 같은 꼴로 바꿔 읽는다
    const shown = api.normalizeEvent(event);
    const allDay = shown.all_day || isAllDay(shown);
    setSnack({ text: `‘${event.title}’ ${repeat ? weeklyText(shown, allDay, repeat) : whenText(shown, allDay, now)} 넣었어요`, actionLabel: '되돌리기', onAction: () => Promise.all(ids.map((id) => api.deleteEvent(id))).then(() => forgetEvent(ids), undoFailed(loadEvents)) });
  }

  // 일정 끌어 옮기기 · 길이 바꾸기(11-14): 바로 옮겨 보이고, 실패하면 되돌린다. '되돌리기'는 옛 시각으로 다시 보낸다
  async function dropEvent(ev, to) {
    const back = { start: ev.start, end: ev.end };
    const put = (list) => list.map((e) => (e.id === ev.id ? { ...e, ...to } : e));
    setCalEvents(put);
    setPlanEvents(put);
    try {
      const { event } = await api.updateEvent(ev.id, to);
      swapEvent(ev.id, event);
      loadEvents();
      tick();
      const day = sameDay(to.start, ev.start) ? '' : `${shortDate(to.start)} `; // 다른 날로 옮겼으면 날짜도
      const end = !sameDay(to.start, to.end) && hhmm(to.end) === '0:00' ? '24:00' : hhmm(to.end); // 자정까지 끌어 놓으면 끄는 중 표시처럼 24:00
      // 되돌리기: 캘린더 일정이라 사본(새 id)이 생겼으면 사본을 지워 원본을 되살린다(서버가 가림을 푼다). 아니면 옛 시각으로
      // 시작은 그대로 끝만 바꿨으면 '늘렸어요 · 줄였어요'(3차 점검 T63: 길이를 바꿔도 '놓았어요'였다)
      const resized = Date.parse(to.start) === Date.parse(ev.start);
      const longer = resized && Date.parse(to.end) > endOf(ev);
      setSnack({
        text: `‘${ev.title}’ ${day}${hhmm(to.start)}~${end}${resized ? (longer ? '로 늘렸어요' : '로 줄였어요') : '에 놓았어요'}`,
        actionLabel: '되돌리기',
        onAction: () => (event.id !== ev.id ? api.deleteEvent(event.id) : api.updateEvent(event.id, back)).then(loadEvents, undoFailed(loadEvents)),
      });
    } catch (err) {
      // 그 자리에서 옛 시각으로 되돌린다(끊겼으면 다시 받기도 못 하고, 그 실패 글이 이 글을 덮는다)
      const undo = (list) => list.map((e) => (e.id === ev.id ? { ...e, ...back } : e));
      setCalEvents(undo);
      setPlanEvents(undo);
      if (!err?.offline) loadEvents();
      // 4xx는 서버가 까닭을 말한다(eTL에서 온 것 등). 5xx는 '잠깐 문제가 생겼어요'뿐이라 무엇이 안 됐는지를 붙인다
      setSnack({ text: err.status < 500 ? err.message : why(err, '옮기지 못했어요. 잠시 후 다시 시도해 주세요') });
    }
  }

  /* 마감 지난 일을 한 번에 '내일 같은 시각'으로(11-21). 되돌리기 = 옛 마감 */
  async function laterTask(task) {
    const day = dateInput(addDays(new Date(now), 1));
    const due = isDateOnly(task.due) ? day : isoFromInputs(day, timeInput(task.due)); // 날짜만 있는 마감은 날짜만(9시 시각 마감이 되지 않게)
    try {
      await api.updateTask(task.id, { due });
      loadRank();
      tick();
      setSnack({ text: `‘${task.title}’ 마감을 내일로 옮겼어요`, actionLabel: '되돌리기', onAction: () => api.updateTask(task.id, { due: task.due }).then(loadRank, undoFailed(loadRank)) });
    } catch (err) {
      setSnack({ text: err.status < 500 ? err.message : why(err, '옮기지 못했어요. 잠시 후 다시 시도해 주세요') });
    }
  }

  // 오늘 목록에서 내일로 미루기(할 일 창 · 오늘 브리핑이 같이 쓴다). 세 번째부터는 지워도 된다고 한 줄 더(eTL · 캘린더 할 일은 지우기가 없어 '끝내기'로).
  // [되돌리기] = 미룸 풀기(오늘 목록에 다시, 미룬 횟수도 하나 덜)
  function snooze(task) {
    const n = snoozeTask(task.id, dateKey(addDays(today, 1)));
    setLocalTick((k) => k + 1);
    // 오늘까지인 일은 내일 하면 늦는다 — 마감은 과제가 정한 것이라 몰래 옮기지 않고 알려만 준다(11-29 50명 점검 E15)
    const lateTomorrow = task.due && dueAt(task.due) < addDays(today, 1);
    setSnack({
      text: n >= 3 ? `‘${task.title}’ ${n}번 미뤘어요. ${api.fromFeed(task) ? '안 할 일이면 ‘끝내기’로 목록에서 빼도 돼요' : '안 해도 되는 일이면 ‘고치기’에서 삭제해도 돼요'}` : `‘${task.title}’ 내일 하기로 했어요 · ${lateTomorrow ? '마감이 오늘이라 내일이면 늦어요' : '마감은 그대로예요'}`,
      actionLabel: '되돌리기',
      onAction: () => (unsnoozeTask(task.id), setLocalTick((k) => k + 1)),
    });
    tick();
  }

  async function addTask({ ready, ...fields }) {
    const { task } = await api.createTask(fields);
    if (ready === 0) await api.updateTask(task.id, { ready: 0 }); // 넣기 주소는 ready를 안 받는다(7_items createTask)
    setSheet(null);
    loadRank();
    setSnack({ text: `‘${task.title}’ 넣었어요`, actionLabel: '되돌리기', onAction: () => api.deleteTask(task.id).then(loadRank, undoFailed(loadRank)) });
  }
  // [+ 할 일] = 할 일 넣기 창(마감은 보이는 날, 지난 기간이면 오늘)
  const newTaskOn = (day) => setSheet({ newTask: { id: null, title: '', due: day ? `${dateInput(new Date(day))}T23:59:00+09:00` : null, minutes: null, ready: 1, remind: null, source: 'memo' } });

  async function saveTask(id, fields) {
    const { task } = (await api.updateTask(id, fields)) ?? {};
    setSheet(null);
    loadRank();
    setSnack({ text: `‘${task?.title ?? fields.title ?? '할 일'}’ 고쳤어요` }); // 저장됐는지 말해 준다(11-29 50명 점검 E23)
  }

  /* 지우기. 직접 넣은 것은 지운 뒤 [되돌리기]로 같은 내용을 다시 넣는다(11-21 — 그래서 지울 때 두 번 묻지 않는다).
     캘린더에서 온 것은 Tachyon에서만 가리고(12-04) 되돌리기 = 다시 보이기. scope = 반복 일정의 범위('one' · 'after' · 'all', EditSheets DeleteButton) */
  // id 하나 또는 여럿(매주 반복 되돌리기). 목록은 한 번만 다시 받는다(11-29 점검: 반복 횟수 × 2번 받았다)
  function forgetEvent(idOrIds) {
    const gone = new Set([].concat(idOrIds));
    setPlanEvents((list) => list.filter((e) => !gone.has(e.id)));
    setCalEvents((list) => list.filter((e) => !gone.has(e.id)));
    setMemos((m) => m.map((x) => (gone.has(x.event_id) ? { ...x, event_id: null } : x)));
    loadEvents();
  }
  async function deleteEvent(event, scope = 'one') {
    const r = await api.deleteEvent(event.id, scope);
    setSheet(null);
    forgetEvent(r?.ids?.length ? r.ids : event.id);
    const again = { title: event.title, place: event.place || null, ...(event.all_day ? { start: event.start.slice(0, 10), end: event.end.slice(0, 10) } : { start: event.start, end: event.end }) };
    // 메모 '일정 변경'으로 넣은 일정이면 지우면서 가려 둔 옛 일정이 다시 보인다(서버 restored) — 새로 넣는 되돌리기는 둘 다 보이게 해서 뺀다
    const undo = scope === 'one' && event.source === 'memo' && !event.edited && !r?.restored;
    const hidden = r?.hidden ?? [];
    setSnack({
      text: `‘${event.title}’ ${{ all: '반복 일정을 모두 ', after: '이 일정부터 ' }[scope] ?? ''}삭제했어요`,
      ...(hidden.length && !r.deleted && { actionLabel: '되돌리기', onAction: () => api.showEvents(hidden).then(loadEvents, undoFailed(loadEvents)) }),
      ...(undo && {
        actionLabel: '되돌리기',
        onAction: () =>
          api
            .createEvent(again)
            .then(({ event: made }) => (event.important || event.remind != null ? api.updateEvent(made.id, { important: event.important ? 1 : 0, remind: event.remind ?? null }) : null))
            .then(loadEvents, undoFailed(loadEvents)),
      }),
    });
  }

  async function deleteTask(task) {
    await api.deleteTask(task.id);
    cancelSnooze(task.id).catch(() => null); // 미뤄 둔 그 할 일 알림(1시간 뒤 · 내일 아침)도 지운다
    setSheet(null);
    setRank((r) => ({ ...r, tasks: r.tasks.filter((t) => t.id !== task.id) }));
    setMemos((m) => m.map((x) => (x.task_id === task.id ? { ...x, task_id: null } : x)));
    loadRank();
    setSnack({
      text: `‘${task.title}’ 삭제했어요`,
      // 되돌리기 = 같은 내용을 다시 넣기. '수업·자료 뒤'(ready 0)는 넣기가 받지 않아 뒤따라 고친다(일정 되돌리기의 중요 · 알림처럼)
      ...(task.source === 'memo' && {
        actionLabel: '되돌리기',
        onAction: () =>
          api
            .createTask({ title: task.title, due: task.due ?? null, minutes: task.minutes ?? null, remind: task.remind ?? null })
            .then(({ task: made }) => (task.ready === 0 ? api.updateTask(made.id, { ready: 0 }) : null))
            .then(loadRank, undoFailed(loadRank)),
      }),
    });
  }

  // 폰 알림을 눌러 들어옴(native.js listenNotify, 11-21): 그 일정 · 할 일을 바로 연다. 할 일 알림의 단추(끝내기 · 1시간 뒤 · 내일 아침)는 여기서 바로 한다.
  // 앱이 꺼져 있다가 알림으로 켜지면 목록보다 먼저 오니, 목록을 받은 뒤에 처리한다
  const [tap, setTap] = useState(takeNotify);
  useEffect(() => {
    const onTap = () => setTap(takeNotify());
    window.addEventListener(NOTIFY_TAP, onTap);
    return () => window.removeEventListener(NOTIFY_TAP, onTap);
  }, []);
  useEffect(() => {
    // 일정 알림은 일정 목록만, 나머지(할 일 · 묶음 · 아침 브리핑)는 할 일 목록만 기다린다 — 다른 목록을 못 받아도 붙잡히지 않게(못 받았으면 [다시 시도] 뒤에)
    if (!tap || !(tap.kind === 'event' ? got.plan : got.rank)) return;
    setTap(null);
    if (tap.kind === 'morning') return void setSheet('inbox');
    if (tap.kind === 'event') {
      const ev = allEvents.find((e) => e.id === tap.ref);
      if (!ev) setSnack({ text: '이 알림의 일정을 찾지 못했어요. 달력에서 확인해 주세요' });
      return void (ev ? setSheet({ event: ev }) : setPage('cal'));
    }
    const task = tap.kind === 'task' && rank.tasks.find((t) => t.id === tap.ref && !t.done);
    if (!task) {
      if (tap.kind === 'task') setSnack({ text: '이 알림의 할 일은 이미 끝냈거나 삭제했어요' }); // 묶음 알림은 말없이 할 일 쪽으로
      return void setPage('tasks');
    }
    if (tap.action === 'done') return void doneTask(task);
    if (tap.action === 'later' || tap.action === 'tomorrow') {
      // '내일 아침' = 다음에 일어나는 시각(한국 시간) — 자정이 지나 아직 일어날 시각 전이면 그날 아침
      const wake = readPrefs().wake;
      const k = kst(new Date());
      const soon = k.h < wake;
      const at = tap.action === 'later' ? new Date(Date.now() + 60 * 60 * 1000) : addDays(fromKst(k.y, k.m, k.d, wake), soon ? 0 : 1);
      const body = task.due ? (task.due.length > 10 ? `마감 ${shortDate(task.due)} ${hhmm(task.due)}` : `${shortDate(task.due)}까지`) : '';
      snoozeNotify({ id: tap.id, kind: 'task', ref: task.id, title: task.title, body }, at).then(
        () => setSnack({ text: `‘${task.title}’ ${tap.action === 'later' ? '1시간 뒤에' : `${soon ? '아침' : '내일'} ${wake}시에`} 다시 알려요` }),
        () => setSnack({ text: '알림을 다시 잡지 못했어요. 폰 설정 → 앱 → Tachyon → 알림이 켜져 있는지 확인해 주세요' }),
      );
      return;
    }
    setSheet({ act: task });
  }, [tap, got]); // eslint-disable-line react-hooks/exhaustive-deps

  // 머리 아래 연결 한 줄: 끊긴 연결(다시 연결 한 번에) · 아직 아무 캘린더도 안 이은 사람에게 한 번(닫을 수 있음)
  const [hintOff, setHintOff] = useState(() => flag(HINT_KEY) === '0');
  const deadFeed = conn?.feeds?.find((f) => f.stopped);
  // 구글은 토큰이 죽은 것('reconnect')만 끊김 — 'failed'(잠깐 안 됨)는 Cron이 다시 맞춘다(구글 캘린더 창은 '마지막 동기화가 안 됐어요'). 다시 연결은 창을 거치지 않고 바로 구글로
  const gcalDead = conn?.gcal?.linked && conn.gcal.error === 'reconnect';
  const reconnectGcal = () => (inApp() ? gcalInApp().catch((err) => setSnack({ text: why(err, '구글 캘린더에 연결하지 못했어요. 잠시 후 다시 시도해 주세요') })) : (window.location.href = api.gcalConnectUrl()));
  const connLine = !conn || example
    ? null
    : gcalDead
      ? { bad: true, text: '구글 캘린더 연결이 끊겼어요', actions: [['다시 연결', reconnectGcal]] }
      : conn.etl?.dead
        ? { bad: true, text: 'eTL 연결이 끊겼어요', actions: [['다시 연결', () => setSheet('etl')]] }
        : deadFeed
          ? deadFeed.kind === 'naver' // 네이버는 주소가 아니라 아이디 · 애플리케이션 비밀번호로 잇는다
            ? { bad: true, text: '네이버 캘린더 연결이 끊겼어요', actions: [['다시 연결', onOpenSetup]] }
            : { bad: true, text: `${FEED_LABEL[deadFeed.kind] || ''} 캘린더 주소가 더 이상 열리지 않아요`, actions: [['다시 붙이기', onOpenSetup]] }
          : !hintOff && got.plan && conn.gcal && conn.feeds && conn.etl && !conn.gcal.linked && !conn.etl.connected && !conn.feeds.some((f) => f.set) && !planEvents.some((e) => e.source !== 'memo')
            ? { text: '아직 연결한 캘린더가 없어요', actions: [['eTL 연결', () => setSheet('etl')], ['구글 캘린더 연결', () => setSheet('calendar')]] }
            : null;
  // 구글 캘린더 주소로 붙인 것은 '구글 캘린더' 줄에, 나머지(애플 · 네이버 · eTL 주소)는 '애플 · 네이버 캘린더 · 학과' 줄에 센다(11-28 재확인: 구글 주소가 애플 줄의 '1개 연결됨'으로 보이고 구글 줄은 비었다)
  const other = conn?.feeds?.filter((f) => f.set && f.kind !== 'google') || [];
  const gFeed = conn?.feeds?.find((f) => f.set && f.kind === 'google');
  const menuState = {
    feeds: other.some((f) => f.stopped) ? '끊김' : other.length ? `${other.length}개 연결됨` : '',
    etl: conn?.etl?.dead ? '끊김' : conn?.etl?.connected ? '연결됨' : '',
    gcal: conn?.gcal?.linked ? (gcalDead ? '끊김' : '연결됨') : gFeed ? (gFeed.stopped ? '끊김' : '주소로 연결됨') : '',
  };

  const themeName = useThemeName();
  const date = kst(now);
  const dateText = `${date.m}월 ${date.d}일 ${WEEKDAYS[date.wd]}요일`;
  // 날 수 보기로(달력 머리 '−' · 'N일' · '+'). 월 보기에서 나갈 때 첫 칸이 보던 달에 없으면 그 달로(이번 달이면 오늘, 아니면 1일) — 보던 날짜를 잃지 않게
  const toDays = (days) => {
    const w = kst(weekFrom);
    if (cal.month && (w.y !== month.y || w.m !== month.m)) setWeekFrom(month.y === date.y && month.m === date.m ? today : fromKst(month.y, month.m, 1).toISOString());
    if (cal.list) setWeekFrom(today);
    setCal({ month: false, list: false, days });
  };
  // 아직 정리 안 된 메모(밤 정리 후보와 같은 기준, example.js) → 하루 고리 바깥 점(적은 시각). 오늘 고리라 오늘 적은 것만(지난 것은 메모 칸에)
  const looseMin = memos.filter((m) => !m.handled && !m.event_id && !m.task_id && sameDay(m.created_at, now)).map((m) => {
    const p = kst(new Date(m.created_at));
    return p.h * 60 + p.min;
  });
  const clearMemos = () =>
    api
      .clearMemos()
      .then(({ deleted }) => {
        seqs.current.memo += 1; // 지우기 전에 나간 메모 목록 답이 늦게 와 지운 메모를 되살리지 않게
        setMemos([]);
        setSnack({ text: `메모 ${deleted}개를 삭제했어요` });
      })
      .catch((err) => setSnack({ text: why(err, '메모를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요') }));
  // 메모 하나 고치기 · 지우기(11-28 달력 비교 3). 넣은 일정 · 할 일은 그대로. '달력에 넣었어요 ›'는 그 일정, '할 일에 넣었어요 ›'는 그 할 일 창
  const editMemo = (memo, text) => api.editMemo(memo.id, text).then(() => setMemos((m) => m.map((x) => (x.id === memo.id ? { ...x, text } : x))));
  const deleteMemo = async (memo) => {
    // 붙은 파일은 되돌리기에 쓰려고 지우기 전에 받아 둔다(서버는 메모와 함께 파일도 지운다). 못 받으면 글만 되돌린다
    const blob = memo.file ? await fetch(api.memoFileUrl(memo), { credentials: 'include' }).then((r) => (r.ok ? r.blob() : null), () => null) : null;
    await api.deleteMemo(memo.id);
    setMemos((m) => m.filter((x) => x.id !== memo.id));
    // 되돌리기 = 같은 글을 메모로만 다시 적는다(시각은 지금, 넣은 일정 · 할 일은 처음부터 그대로라 잇지 않는다)
    const again = () => api.sendMemo(memo.text, { suggest: false }).then(({ memo: m }) => blob && api.uploadMemoFile(m.id, new File([blob], memo.file.name, { type: blob.type })));
    setSnack({ text: '메모를 지웠어요', actionLabel: '되돌리기', onAction: () => again().then(loadMemos, undoFailed(loadMemos)) });
  };
  const openMemoEvent = (id) => {
    const ev = allEvents.find((e) => String(e.id) === String(id));
    if (ev) setSheet({ event: ev });
    else setSnack({ text: '그 일정을 찾지 못했어요. 지웠거나 다른 기간이에요' });
  };
  const openMemoTask = (id) => {
    const t = rank.tasks.find((x) => String(x.id) === String(id));
    if (t) setSheet({ act: t });
    else setSnack({ text: '그 할 일을 찾지 못했어요. 끝냈거나 지웠어요' });
  };
  const memoCardOf = (widget) => (
    <MemoCard
      memos={memos}
      now={now}
      activeId={popup?.memoId}
      jump={memoJump}
      waiting={waiting}
      loading={!got.memo}
      failed={got.memo === null}
      onRetry={() => reloadRef.current()}
      widget={widget}
      onTidy={() => setSheet('tidy')}
      onClear={clearMemos}
      onEdit={editMemo}
      onDelete={deleteMemo}
      onCopied={() => setSnack({ text: '복사했어요' })}
      onOpenEvent={openMemoEvent}
      onOpenTask={openMemoTask}
    />
  );
  // 메모 팝업은 이 창 · 작은 창 · 가운데 창 가운데 한 곳에만 뜬다. 이 창이면 뒤(옆 메뉴 · 머리 · 쪽 · 메모 칸)는 inert — Tab이 막 뒤로 나가지 않게
  const popupHere = Boolean(popup && !popupInFloat && !popupInCenter);
  // 고치기 칸이 열린 팝업의 memoId(MemoPopup onEditing) — 그동안은 막을 눌러도 닫지 않는다(폰에서 글자판을 내리려다 고친 값을 잃지 않게)
  const editingPopup = useRef(null);
  // 추천 시간은 오늘 화면(TodayView)과 같은 목록 · 정한 자리 · 하기로 한 날로 센다 — 넣은 뒤 오늘 화면에서도 같은 자리에 오게
  const popupView = popup && <MemoPopup key={popup.memoId} popup={popup.popup} plan={{ events: planEvents, tasks: todayTasks.slice(0, wide ? 6 : 3), fixed: fixedToday, plans: plansAhead, today, now }} busy={busy} error={popupError?.memoId === popup.memoId ? popupError.text : null} onSave={savePopup} onCancel={cancelPopup} onEditing={(on) => (editingPopup.current = on ? popup.memoId : null)} source={popup.chat ? { line: sourceLine(popup.chat), text: popup.chat.text } : null} />;

  // '+ 일정' · '+ 할 일'은 넣기 창(11-28). 날 = 보이는 기간에 오늘이 있으면 오늘, 아니면 그 기간 첫날(월 보기는 그 달 1일).
  // 지난 기간에서는 '+ 할 일'의 마감을 오늘로
  const t0 = Date.parse(today);
  // 목록 보기는 늘 오늘부터라 기준 날도 오늘(11-29 점검: 예전에 넘겨 둔 달로 갔다)
  const calDay = cal.list
    ? today
    : calDays
    ? (Date.parse(weekFrom) <= t0 && t0 < addDays(weekFrom, calDays).getTime() ? today : weekFrom)
    : (month.y === date.y && month.m === date.m ? today : fromKst(month.y, month.m, 1).toISOString());
  const pastCal = Date.parse(calDay) < t0;
  // 일정 넣기 창(메모를 거치지 않는다): 그날 min분째부터 한 시간
  const newEventAt = (day, min) => setSheet({ newEvent: { title: '', start: toKstIso(new Date(day.getTime() + min * 60000)), end: toKstIso(new Date(day.getTime() + (min + 60) * 60000)) } });
  const monthOut = !calDays && `${cal.days}일 보기로`; // 월 · 목록 보기의 − · +는 날 수를 바꾸지 않고 그 날 수 보기로 간다
  const addEventNow = () => {
    const day = new Date(calDay);
    const nowMin = minuteOfDay(now);
    const m = Date.parse(calDay) === t0 && nowMin >= 7 * 60 ? Math.min(23 * 60, Math.ceil((nowMin + 1) / 30) * 30) : 9 * 60; // 새벽에 넣는 일정은 보통 그날 낮 일
    newEventAt(day, m);
  };
  // 'N일'을 한 번 더 누르면 날 수를 바로 적는다(1~14, Enter) — PC '− N일 +'와 폰 보기 줄의 가운데 칸이 같이 쓴다(11-29: 폰에서 사라졌던 것)
  const daysInput = (
    <input
      className="num cal-days-input"
      type="number"
      inputMode="numeric"
      min={1}
      max={CAL_MAX}
      defaultValue={cal.days}
      autoFocus
      aria-label={`보여 줄 날 수(1~${CAL_MAX})`}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        if (e.key === 'Escape') e.target.value = cal.days; // Esc = 그만두기(적던 값은 버린다)
        e.target.blur();
        requestAnimationFrame(() => daysBtn.current?.focus());
      }}
      onBlur={(e) => {
        const n = Math.round(Number(e.target.value));
        if (e.target.value !== '' && n) setCal({ month: false, list: false, days: Math.min(CAL_MAX, Math.max(1, n)) }); // 범위 밖이면 가까운 끝(1 · 14)으로
        setTypingDays(false);
      }}
    />
  );
  // 폰 보기 고르기: 목록 · 하루 · 3일(다른 날 수를 골라 두었으면 그 수) · 7일 · 월
  const midDays = [1, 7].includes(cal.days) ? 3 : cal.days;
  const phoneViews = [['list', '목록'], ['1', '하루'], [String(midDays), `${midDays}일`], ['7', '7일'], ['month', '월']];
  const prevView = useRef(null); // 날짜 머리로 하루 보기를 열기 전 보기(아래 focusDay)
  const pickView = (key) => {
    prevView.current = null; // 직접 고른 보기가 새 '돌아갈 보기'
    if (key === 'list') return setCal({ list: true, month: false });
    if (key === 'month') {
      if (cal.list) setMonth({ y: date.y, m: date.m }); // 목록(오늘부터)에서는 이번 달로
      else if (!cal.month) setMonth({ y: kst(weekFrom).y, m: kst(weekFrom).m }); // 주간에서 보던 달로
      return setCal({ month: true, list: false });
    }
    toDays(Number(key));
  };
  // 날짜 머리를 누르면 그날 하루 보기, 하루 보기에서 다시 누르면 보던 보기로(11-28 — 예전엔 메모 칸에 날짜를 적었다)
  const focusDay = (day) => {
    if (calDays === 1) {
      const back = prevView.current;
      if (back?.weekFrom) setWeekFrom(back.weekFrom); // 보던 주로(11-29 점검 E08: 돌아오면 누른 날부터 시작했다)
      setCal(back ? { list: back.list, month: back.month, days: back.days } : { days: wide ? 7 : 3 }, false);
      prevView.current = null;
      return;
    }
    prevView.current = { list: cal.list, month: cal.month, days: cal.days, weekFrom }; // 폰 월 칸을 눌러 왔으면 다시 월로(11-29 점검: 꽉 찬 날을 누르면 좁은 N일 보기로 가 읽을 수 없었다)
    setWeekFrom(dayStart(day).toISOString());
    setCal({ list: false, month: false, days: 1 }, false);
  };

  // 쪽마다 머리 줄에 붙는 고르기
  const controls =
    page === 'today' ? (
      <span className="only-narrow">
        <Segmented label="오늘 보기" items={PANES} value={pane} onChange={setPane} />
      </span>
    ) : page === 'cal' ? (
      <span className="cal-controls">
        {overlayGroup ? (
          // 폰은 다 같이 띠를 그리는 시간 칸 보기(하루 · N일)에서만 — 목록 · 월에선 보기 고르기 줄이 좁다
          (wide || calDays > 0) && (
          // 범례 겸 켜고 끄기(디자인 넷째 묶음 ① .together-key): 고른 그룹의 다 같이 빈 시간을 주 달력에 띠로
          <button
            type="button"
            className="together-key"
            aria-pressed={overlayOn && calDays > 0}
            title={overlayOn && !calDays ? '누르면 7일 보기에서 보여요' : freeNow && freeNow.known < freeNow.members ? `일정이 있는 ${freeNow.known}명 기준(${freeNow.members}명 중)` : `${overlayGroup.name} 사람들이 다 같이 빈 시간을 이 달력에 띠로 겹쳐 보기(켜고 끄기)`}
            onClick={() => toggleOverlay(overlayGroup.id)}
          >
            <span className="only-wide">다 같이 빈 시간 ·</span>
            <span className="only-narrow">다 같이</span>
            <span className="tk-name">{overlayGroup.name}</span>
            {freeNow && freeNow.known < freeNow.members && <span className="num">{`${freeNow.known}/${freeNow.members}명`}</span>}
          </button>
          )
        ) : groups?.length === 0 && wide ? (
          // 그룹이 없으면 '같이'로 들어가는 길(11-13 컨셉 쪽지: 그룹 만들기를 눈에 띄게) — 만들기 칸이 열린 채로 간다.
          // 그룹을 받는 중 · 못 받았을 때(groups null)는 숨긴다(있는 그룹을 또 만들지 않게)
          <button
            type="button"
            className="chip-btn"
            onClick={() => {
              setTogetherStart(true);
              setPage('together');
            }}
          >
            + 그룹 만들기
          </button>
        ) : null}
        {/* '+ 일정' = 일정 넣기 창 하나로(11-28 — 예전엔 메모 칸에 날짜만 적혀 아무 일도 안 일어난 것 같았다). 오늘이면 다음 30분 자리, 다른 날은 9시 */}
        <button type="button" className="chip-btn cal-add" onClick={addEventNow}>
          + 일정
        </button>
        <button type="button" className="chip-btn cal-add only-wide" onClick={() => newTaskOn(pastCal ? today : calDay)}>
          + 할 일
        </button>
        {/* 폰: 보기 고르기를 늘 보이는 한 줄로(11-28 — 예전엔 조절 단추 뒤에 숨어 월까지 두 번 · 7일까지 다섯 번 눌러야 했다) */}
        <span className="only-narrow cal-views">
          {typingDays && calDays ? (
            <span className="cal-days-typing">
              {daysInput}
              <span aria-hidden="true">일씩 보기 (1~{CAL_MAX})</span>
            </span>
          ) : (
            // 가운데 'N일'이 골라진 채로 한 번 더 누르면 날 수를 직접 적는다(▾ 표시, fix1129.css)
            <Segmented label="달력 보기" items={phoneViews} value={cal.list ? 'list' : cal.month ? 'month' : String(cal.days)} onChange={(k) => (calDays && k === String(cal.days) && k === String(midDays) ? setTypingDays(true) : pickView(k))} />
          )}
        </span>
        <span className="segmented cal-pick only-wide" role="group" aria-label="달력 보기">
          <button type="button" aria-pressed={cal.list} onClick={() => pickView('list')}>
            목록
          </button>
          <button type="button" aria-label={monthOut || '하루 줄이기'} title={monthOut || '하루 줄이기'} disabled={!cal.month && !cal.list && cal.days <= 1} onClick={() => toDays(Math.max(1, cal.days - (cal.month || cal.list ? 0 : 1)))}>
            −
          </button>
          {typingDays && calDays ? (
            daysInput
          ) : (
            <button ref={daysBtn} type="button" className="num" aria-pressed={calDays > 0} title={calDays ? '눌러서 날 수를 직접 적기' : undefined} onClick={() => (calDays ? setTypingDays(true) : toDays(cal.days))}>
              {cal.days}일
            </button>
          )}
          <button type="button" aria-label={monthOut || '하루 늘리기'} title={monthOut || '하루 늘리기'} disabled={calDays >= CAL_MAX} onClick={() => toDays(Math.min(CAL_MAX, cal.days + (calDays ? 1 : 0)))}>
            +
          </button>
          <button type="button" aria-pressed={cal.month} onClick={() => pickView('month')}>
            월
          </button>
        </span>
      </span>
    ) : page === 'tasks' ? (
      // 할 일 쪽에서도 한 번에 넣기(11-21) → 11-28부터 할 일 넣기 창
      <button type="button" className="chip-btn cal-add" onClick={() => newTaskOn(null)}>
        + 할 일
      </button>
    ) : null;

  // 그 기간 일정을 못 받았으면 달력 머리에 [다시 시도] — 알림 줄이 사라진 뒤에도 빈 달력이 왜 빈지 알게
  const calHead = (
    <>
      {calFailed && (
        <button type="button" className="btn-text nowrap" aria-label="달력을 불러오지 못했어요, 다시 시도" title="달력을 불러오지 못했어요" onClick={() => loadCal()}>
          불러오지 못함 · 다시 시도
        </button>
      )}
    </>
  );

  return (
    <div className="shell">
      <ThemeBackdrop />
      <aside className="side" inert={popupHere}>
        <div className="side-brand">
          <h1 className="wordmark">
            <Logo height={26} />
          </h1>
          {example && <span className="tag">예시 자료</span>}
        </div>
        <nav className="side-nav" aria-label="쪽">
          {PAGES.map(([key, label]) => (
            <button key={key} type="button" aria-current={page === key ? 'page' : undefined} onClick={() => setPage(key)}>
              {label}
              {key === 'tasks' && openTasks.length > 0 && <span className="count num">{openTasks.length}</span>}
            </button>
          ))}
        </nav>
      </aside>

      <div className="main">
        <header className="topbar" inert={popupHere}>
          <h1 className="wordmark only-narrow">
            <Logo height={24} />
          </h1>
          {example && <span className="tag only-narrow">예시 자료</span>}
          <span className="date only-wide num">{page === 'cal' ? '' : dateText}</span>{/* 달력 쪽은 카드 제목이 기간을 말한다(11-29 50명 점검 T39: 넘겨도 머리만 오늘로 남았다) */}
          <span className="only-wide">{controls}</span>
          <span className="grow" />
          {/* 11-27 간소화: '배치 바꾸기'는 자주 누르지 않아 메뉴 '화면' 서랍으로 옮겼다. 바꾸는 동안의 도구(배치 · 기본 배치로 · 완료)만 여기 */}
          {page === 'today' && arranging && (
            <span className="layout-tools only-wide">
              {/* 11-28 친절 점검 17: 어떻게 옮기는지 화면에도 짧게(전에는 화면 읽기 프로그램만 들었다) */}
              <span className="layout-how" aria-hidden="true">
                칸을 끌어 서로 바꿔요
              </span>
              <span className="layout-pick only-1200" role="group" aria-label="배치">
                {LAYOUTS.map(([k, label]) => (
                  <button key={k} type="button" className={k} aria-pressed={todayLayout.layout === k} aria-label={label} title={label} onClick={() => saveLayout({ layout: k, order: DEFAULT_ORDER[k] })}>
                    <i />
                    <i />
                    <i />
                    <i />
                  </button>
                ))}
              </span>
              <button
                type="button"
                className="btn-text quiet"
                onClick={() => {
                  const before = todayLayout;
                  saveLayout(FIRST);
                  setSnack({ text: '기본 배치로 돌렸어요', actionLabel: '되돌리기', onAction: () => saveLayout(before) });
                }}
              >
                기본 배치로
              </button>
              <button type="button" className="btn-text" onClick={() => setArranging(false)}>
                완료
              </button>
            </span>
          )}
          {(themeName === PARTICLE.night || themeName === PARTICLE.day) && (
            // 입자 테마의 밤 ↔ 낮(9판 스위치: 달이 미끄러져 해가 된다). 색이 천천히 넘어간다
            <button type="button" className="sw" aria-label={themeName === PARTICLE.night ? '낮으로' : '밤으로'} title={themeName === PARTICLE.night ? '낮으로' : '밤으로'} onClick={() => applyTheme(themeName === PARTICLE.night ? PARTICLE.day : PARTICLE.night)}>
              <i />
            </button>
          )}
          {chatFound.length > 0 && (
            <button type="button" className="btn-text chat-found num" aria-label={`메신저에서 찾은 일정 ${chatFound.length}개 보기`} title="메신저에서 찾은 일정" onClick={() => openChatRef.current?.()}>
              메신저 {chatFound.length}
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="찾기" title="찾기 — 일정 · 할 일 · 메모 (/)" onClick={() => setSheet('search')}>
            <Icon name="search" />
          </button>
          {/* 11-28 첫사용자: 받은함 아이콘은 '알림 · 받은 편지'로 읽혀 브리핑인 줄 몰랐다 → 글 단추 */}
          <button type="button" className="btn-text" title="오늘 브리핑 — 먼저 할 것 · 미뤄도 되는 것" onClick={() => setSheet('inbox')}>
            브리핑
          </button>
          {/* 11-27 간소화: 머리의 '의견'은 메뉴 안 '의견 보내기'와 겹쳐 뺐다 */}
          <button type="button" className="btn-text" title="나 — 학과 · 일어나는 시각 · 집중 길이 · 끝낸 일" onClick={() => setSheet('me')}>
            나
          </button>
          <button type="button" className={connLine?.bad ? 'icon-btn has-dot' : 'icon-btn'} aria-label={connLine?.bad ? '메뉴, 끊긴 연결이 있어요' : '메뉴'} title="메뉴" onClick={() => setSheet('menu')}>
            <Icon name="menu" />
          </button>
        </header>
        {/* 폰 할 일 쪽은 이 줄에 '+ 할 일' 하나뿐이라 한 줄(약 50 px)을 차지했다(3차 점검 T35) → 할 일 칸 머리로 옮겼다 */}
        {(page === 'today' || page === 'cal') && (
          <section className="subbar only-narrow" aria-label="보기 고르기" inert={popupHere}>
            <span className="date num">{page === 'today' ? dateText : ''}</span>
            <span className="grow" />
            {controls}
          </section>
        )}

        {focus && (
          <FocusBar
            focus={focus}
            inert={popupHere}
            onStop={(spent) => {
              if (spent > 0) addFocus(spent, todayKey);
              setFocus(null);
            }}
            onEnd={() => {
              addFocus(focus.min, todayKey);
              const task = focus.task;
              setFocus(null);
              setSnack({ text: `‘${task.title}’ 집중 ${focus.min}분을 마쳤어요`, actionLabel: '끝내기', onAction: () => doneTask(task) });
            }}
          />
        )}
        {connLine && (page === 'today' || page === 'cal') && (
          <div className={connLine.bad ? 'conn-line bad' : 'conn-line'} role="status" inert={popupHere}>
            <span>{connLine.text}</span>
            {connLine.actions.map(([label, go]) => (
              <button key={label} type="button" className="btn-text" onClick={go}>
                {label}
              </button>
            ))}
            {!connLine.bad && (
              <button
                type="button"
                className="btn-text quiet"
                onClick={() => {
                  flag(HINT_KEY, '0');
                  setHintOff(true);
                }}
              >
                닫기
              </button>
            )}
          </div>
        )}
        <main key={page} className={`page page-${page}`} data-pane={pane} inert={popupHere}>
          {page === 'today' && (
            <WidgetGrid wide={wide} layout={todayLayout.layout} order={todayLayout.order} editing={arranging} onSwap={swapWidgets}>
              {(widget) => (
                <>
              <TodayView
                today={today}
                events={planEvents}
                tasks={todayTasks.slice(0, wide ? 6 : pane === 'tasks' ? 10 : 3)} // 폰 '할 일' 칸은 그 칸만 보이니 더(11-28 첫사용자: 3개 아래가 비어 있었다)
                total={openTasks.length}
                fixed={fixedToday}
                plans={plansAhead}
                todayKey={todayKey}
                now={now}
                loading={!got.plan || !got.rank}
                failed={got.plan === null || got.rank === null}
                onRetry={() => reloadRef.current()}
                onDone={doneTask}
                onEvent={(event) => setSheet({ event })}
                onTask={(task, slot) => setSheet({ act: task, slot })}
                onAll={() => setPage('tasks')}
                onWeek={() => showWeekOf(today)}
                loose={looseMin}
                tidyCount={memos.filter((m) => !m.handled && !m.event_id && !m.task_id).length}
                onTidy={() => setSheet('tidy')}
                widget={widget}
                editing={arranging}
                layoutKey={todayLayout.layout}
                slotsRef={todaySlots}
              />
              {memoCardOf(widget('memo'))}
                </>
              )}
            </WidgetGrid>
          )}
          {page === 'cal' &&
            (cal.list ? (
              <AgendaList
                from={calFrom}
                n={LIST_PAST + LIST_DAYS}
                events={calShown}
                tasks={openTasks}
                now={now}
                onEvent={(event) => setSheet({ event })}
                onTask={(task) => setSheet({ act: task })}
                onDay={focusDay}
                onMonth={() => pickView('month')}
                tools={calHead}
                failed={calFailed}
                onRetry={() => loadCal()}
              />
            ) : calDays ? (
              <WeekCalendar
                start={weekFrom}
                n={calDays}
                events={calShown}
                tasks={openTasks}
                now={now}
                density={densityOf}
                isCurrent={weekFrom === today}
                onMove={(k) => setWeekFrom((w) => addDays(w, k).toISOString())}
                onToday={() => setWeekFrom(today)}
                onJump={showWeekOf}
                onEvent={(event) => setSheet({ event })}
                onTask={(task) => setSheet({ act: task })}
                onDay={focusDay}
                onAdd={newEventAt}
                onDrop={dropEvent}
                legs={legs}
                together={freeNow ? { name: overlayGroup.name, spans: freeNow.together } : null}
                onTogether={planTogether}
                tools={calHead}
              />
            ) : (
              <MonthCalendar
                anchor={month}
                events={calShown}
                tasks={openTasks}
                now={now}
                density={densityOf}
                onPrev={() => setMonth((m) => shiftMonth(m, -1))}
                onNext={() => setMonth((m) => shiftMonth(m, 1))}
                onToday={() => setMonth({ y: date.y, m: date.m })}
                onJump={(d) => setMonth({ y: kst(d).y, m: kst(d).m })}
                onDay={(day) => (wide ? showWeekOf(day) : focusDay(day))}
                tools={calHead}
              />
            ))}
          {page === 'tasks' && (
            <div className="tasks-grid">
              <TaskList tasks={openTasks} loading={!got.rank} failed={got.rank === null} onRetry={() => reloadRef.current()} now={now} plan={plan} subjects={subjects} onDone={doneTask} onEdit={(task) => setSheet({ act: task })} onLater={laterTask} onDoneList={() => setSheet('done')} onAdd={() => newTaskOn(null)} />
            </div>
          )}
          {page === 'memo' && <div className="memo-page">{memoCardOf()}</div>}
          {page === 'together' && <TogetherPage key={togetherKey} example={example} now={now} onSnack={(text) => setSnack({ text })} startCreate={togetherStart} onStartUsed={doneTogetherStart} openGroup={joinedGroup} onOpenUsed={doneJoinedGroup} overlay={overlay.on ? overlay.groupId : null} onPlan={(title, span, group) => planAt(title, span, { together: group })} onOverlay={(groupId) => {
                if (toggleOverlay(groupId)) setSnack({ text: '달력에 다 같이 빈 시간을 겹쳐 보여요', actionLabel: '달력 보기', onAction: () => setPage('cal') });
              }} />}
          {page === 'activities' && (
            <ActivitiesPage
              events={allEvents}
              tasks={openTasks}
              eventsReady={got.plan === true}
              now={now}
              onSnack={(text, undo) => setSnack(undo ? { text, actionLabel: '되돌리기', onAction: undo } : { text })}
              onChanged={(what) => (what === 'tasks' ? loadRank() : loadEvents())}
            />
          )}
        </main>

        {/* 정면 창(디자인 ⑤): 뒤를 막고 흐린다. 막을 누르면 '취소'와 같음(고치는 중엔 빼고 — 그땐 단추 · Esc로만) */}
        {popupHere && <div className="popup-scrim" aria-hidden="true" onClick={() => editingPopup.current !== popup.memoId && cancelPopup()} />}
        {popupHere && popupView}
        <Composer onSend={sendMemo} onFile={sendFile} waiting={waiting} seed={seed} onFloat={canFloat() ? (floatWin ? closeFloat : openFloat) : null} floating={!!floatWin} inert={popupHere} />
        {/* 폰 쪽 탭은 맨 아래, 메모 칸 밑(11-28 사람 "다 적용해" — 엄지 자리). 넓은 화면은 왼쪽 메뉴 */}
        <nav className="tabs only-narrow" aria-label="쪽" inert={popupHere}>
          {PAGES.map(([key, label]) => (
            <button key={key} type="button" aria-current={page === key ? 'page' : undefined} onClick={() => setPage(key)}>
              {label}
            </button>
          ))}
        </nav>
        {floatWin &&
          createPortal(
            popupInFloat ? (
              <FloatPopup win={floatWin} onCancel={cancelPopup} label={popup.chat ? '버리기' : '메모로만'}>
                {popupView}
              </FloatPopup>
            ) : (
              <FloatMemo onSend={(t) => sendMemo(t, { float: true })} waiting={waiting} pending={popup ? popup.popup?.title || '?' : null} pendingAt={popupInCenter ? 'center' : 'main'} note={snack?.text} onHere={popup ? showPopupHere : null} />
            ),
            floatWin.document.body,
          )}
        {popupInCenter &&
          createPortal(
            <FloatPopup win={popWin} onCancel={cancelPopup} mode="center" label={popup.chat ? '버리기' : '메모로만'}>
              {popupView}
            </FloatPopup>,
            popWin.document.body,
          )}
      </div>

      {/* 다른 창(TT Wizard · eTL 등)이 먼저 떠 있으면 닫은 뒤에(두 창이 겹치지 않게) */}
      {guide && !join && !sheet && (
        <GuideSheet
          onClose={() => setGuide(false)} // 11-28: 길잡이 뒤 '처음 설정' 창은 뺐다 — 일어나는 시각은 첫 설정 1장에서 묻고, 나머지는 기본값(☰ · 나에서 바꿈)
        />
      )}
      {sheet === 'inbox' && (
        <InboxSheet
          tasks={todayTasks}
          events={allEvents}
          now={now}
          warning={rank.warning}
          onClose={() => setSheet(null)}
          slots={todaySlots.current}
          onTask={(task, slot) => setSheet({ act: task, slot })}
          onEvent={(event) => setSheet({ event })}
          onSnooze={snooze}
          onChanged={loadRank}
        />
      )}
      {sheet === 'me' && <MeSheet user={user} onSetup={onOpenSetup} onClose={() => (setSheet(null), setLocalTick((n) => n + 1))} onDoneList={() => setSheet('done')} />}
      {sheet === 'news' && <NewsSheet onClose={() => setSheet(null)} />}
      {sheet?.act && (
        <TaskActSheet
          task={sheet.act}
          slot={sheet.slot}
          fixed={fixedToday[sheet.act.id]}
          now={now}
          focusMin={readPrefs().focus}
          onClose={() => setSheet(sheet.back ?? null)}
          onPlace={(slot) => placeTask(sheet.act, slot)}
          onFocus={() => {
            // 다른 집중이 돌던 중이면 지난 분을 먼저 적는다('집중 끝내기'와 같은 셈)
            const spent = focus ? Math.floor(focus.min - Math.max(0, focus.end - Date.now()) / 60000) : 0;
            if (spent > 0) addFocus(spent, todayKey);
            const min = readPrefs().focus;
            setFocus({ task: sheet.act, min, end: Date.now() + min * 60000 });
            setSheet(null);
          }}
          onPin={() => {
            const { id, title } = sheet.act;
            pinTask(id);
            setLocalTick((n) => n + 1);
            setSheet(null);
            setSnack({ text: `‘${title}’ 오늘 맨 먼저 하기로 했어요`, actionLabel: '되돌리기', onAction: () => (unpinTask(id), setLocalTick((n) => n + 1)) });
          }}
          onUnpin={() => {
            unpinTask(sheet.act.id);
            setLocalTick((n) => n + 1);
            setSheet(null);
            setSnack({ text: `‘${sheet.act.title}’ 맨 먼저 하기를 풀었어요` });
          }}
          onSnooze={() => {
            setSheet(null);
            snooze(sheet.act);
          }}
          onUnsnooze={() => {
            unsnoozeTask(sheet.act.id);
            setLocalTick((n) => n + 1);
            setSheet(null);
            setSnack({ text: `‘${sheet.act.title}’ 오늘 목록에 다시 넣었어요` });
          }}
          onEdit={() => setSheet({ task: sheet.act })}
          onLater={() => (setSheet(null), laterTask(sheet.act))}
          onDone={() => {
            const task = sheet.act;
            setSheet(null);
            doneTask(task);
          }}
        />
      )}
      {join && (
        <JoinSheet
          code={join}
          onClose={() => setJoin(null)}
          onJoined={(text, groupId) => {
            setJoin(null);
            setJoinedGroup(groupId ?? null);
            setTogetherKey((k) => k + 1);
            setPage('together');
            setSnack({ text });
          }}
        />
      )}
      {sheet === 'menu' && (
        <MenuSheet
          example={example}
          email={user?.email}
          state={menuState}
          admin={api.adminSeen()}
          canInstall={!standalone() && !installed}
          onInstall={() => {
            // 받아 둔 설치 창이 있으면(안드로이드 · PC 크롬) 메뉴를 닫고 바로 띄운다. 없으면(아이폰 · 이미 씀) 하는 법 안내 창. 이 탭에서 방금 설치했으면 숨긴다
            if (!installPrompt) return void setSheet('install');
            setSheet(null);
            installPrompt.prompt();
          }}
          onSetup={onOpenSetup}
          onOpen={(kind) => ((fromMenu.current = true), setSheet(kind))}
          // 오늘 쪽 위젯 배치는 넓은 화면에만 있다 — 메뉴를 닫고 오늘 쪽으로 가서 바꾸기 시작(도구는 머리 줄에)
          onArrange={
            wide
              ? () => {
                  setSheet(null);
                  setPage('today');
                  setArranging(true);
                }
              : undefined
          }
          onGuide={() => {
            setSheet(null);
            setGuide(true);
          }}
          // 서버가 로그아웃을 못 받으면(끊김 · 서버 오류) App이 오류를 던져 여기 남는다 — 쿠키가 남은 채 로그인 화면으로 가지 않게
          onLogout={() => onLogout().catch((err) => setSnack({ text: why(err, '로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요') }))}
          onNews={() => setSheet('news')}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'done' && (
        <DoneSheet
          now={now}
          onClose={() => setSheet(null)}
          onUndone={(task) => {
            loadRank();
            setSnack({ text: `‘${task.title}’ 할 일로 되돌렸어요` });
          }}
        />
      )}
      {sheet === 'feedback' && <FeedbackSheet screen={`대시보드 · ${PAGES.find(([k]) => k === page)[1]}`} onClose={backToMenu} onSent={(text) => setSnack({ text })} />}
      {sheet === 'install' && <InstallSheet prompt={installPrompt} onClose={() => setSheet(null)} />}
      {/* 닫으면 일정도 다시 받는다 — '연결 끊기'는 구글에서 온 일정을 지우고 '지금 동기화'는 새 일정을 받는다(TT Wizard · eTL 창처럼) */}
      {sheet === 'calendar' && <CalendarSheet gFeed={gFeed} onClose={() => (backToMenu(), loadEvents(), loadConn())} />}
      {sheet === 'ai' && <AiSheet onClose={backToMenu} />}
      {sheet === 'admin' && <AdminSheet onClose={backToMenu} />}
      {sheet === 'ttw' && (
        <TtwSheet
          initialLink={ttwFrom}
          onClose={() => {
            backToMenu();
            setTtwFrom(null);
          }}
          onSaved={(r) => {
            setSheet(null);
            setTtwFrom(null);
            loadEvents();
            setSnack({ text: `TT Wizard 시간표에서 수업 ${r.classes}개를 넣었어요(일정 ${r.saved}개)` });
          }}
        />
      )}
      {sheet === 'theme' && <ThemeSheet onClose={backToMenu} />}
      {sheet === 'tidy' && (
        <TidySheet
          onClose={() => setSheet(null)}
          onDone={(text) => {
            setSheet(null);
            setSnack({ text });
            loadMemos(); // 늦게 온 앞 답은 버린다(seq)
            loadRank();
          }}
        />
      )}
      {sheet === 'delete' && (
        <Sheet title="계정 삭제" onClose={backToMenu}>
          <DeleteAccount example={example} onDeleted={onDeleted} />
        </Sheet>
      )}
      {sheet === 'etl' && (
        <EtlSheet
          gift={etlGift}
          onClose={() => {
            backToMenu();
            setEtlGift(null);
          }}
          onChanged={() => {
            loadEvents();
            loadRank();
          }}
        />
      )}
      {/* 일정을 누르면 정보 창부터, '고치기'로 고치는 창(sheet.edit) */}
      {sheet?.event && !sheet.edit && (
        <EventInfoSheet
          event={sheet.event}
          leg={legs.get(sheet.event.id)}
          campus={campus}
          events={allEvents}
          onClose={() => setSheet(sheet.back ?? null)}
          onEdit={() => setSheet({ event: sheet.event, edit: true })}
          onDelete={(scope) => deleteEvent(sheet.event, scope)}
        />
      )}
      {sheet?.event && sheet.edit && (
        <EventEditSheet
          event={sheet.event}
          leg={legs.get(sheet.event.id)}
          campus={campus}
          events={allEvents}
          onClose={() => setSheet(null)}
          onSave={(fields) => saveEvent(sheet.event.id, fields)}
          onDelete={(scope) => deleteEvent(sheet.event, scope)}
        />
      )}
      {sheet?.newEvent && <EventEditSheet event={sheet.newEvent} events={allEvents} onClose={() => setSheet(null)} onSave={addEvent} />}
      {sheet === 'search' && (
        <SearchSheet
          events={dropDeadlineTwins(allEvents, openTasks)}
          tasks={rank.tasks}
          memos={memos}
          now={now}
          q={searchQ}
          setQ={setSearchQ}
          // 찾은 것을 열고 닫으면 찾기로 돌아온다(back), 찾을 말도 그대로(11-29 50명 점검: 여러 개를 차례로 보려면 매번 다시 쳐야 했다)
          onEvent={(event) => setSheet({ event, back: 'search' })}
          onTask={(task) => setSheet(task.done ? { task, back: 'search' } : { act: task, back: 'search' })}
          onMemo={(m) => (setSheet(null), setPage('memo'), setMemoJump(m.id), setTimeout(() => setMemoJump((j) => (j === m.id ? null : j)), 2500))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.newTask && <TaskEditSheet task={sheet.newTask} onClose={() => setSheet(null)} onSave={addTask} />}
      {sheet?.task && <TaskEditSheet task={sheet.task} onClose={() => setSheet(sheet.back ?? null)} onSave={(fields) => saveTask(sheet.task.id, fields)} onDelete={() => deleteTask(sheet.task)} />}
      {snack && <Snackbar {...snack} snack={snack} onDone={closeSnack} />}
    </div>
  );
}
