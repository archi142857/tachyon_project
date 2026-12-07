// 예시 자료: 모두 지어낸 것이다(실제 사람·수업·일정이 아니다).
// 서버 없이 화면을 볼 때('예시로 둘러보기', 주소 끝 ?example)만 쓰고, 화면 위에 '예시 자료'를 띄운다.
// 모양은 서버와 같다: 시각은 '…T15:00:00+09:00', 종일 일정은 날짜만, 팝업의 모르는 칸은 '?'.
import { fromKst, kst, plusHourText, toKstIso, weekStart } from './time.js';

const two = (n) => String(n).padStart(2, '0');
const ymd = (p) => `${p.y}-${two(p.m)}-${two(p.d)}`;

export function makeExample(now = new Date()) {
  const mon = kst(weekStart(now));
  const at = (day, h, min = 0) => toKstIso(fromKst(mon.y, mon.m, mon.d + day, h, min));
  const todayWd = kst(now).wd; // 0 = 월
  const demoDay = todayWd <= 4 ? todayWd : 7; // 동선 예시를 둘 날: 평일이면 오늘, 주말이면 다음 월요일
  const ago = (minutes) => toKstIso(new Date(new Date(now).getTime() - minutes * 60000));
  let n = 0;
  const id = () => ++n;
  const ev = (day, [h1, m1], [h2, m2], title, place, source, important = 0) => ({
    id: id(),
    title,
    start: at(day, h1, m1),
    end: at(day, h2, m2),
    place,
    source,
    important,
  });

  const events = [
    ev(0, [10, 0], [11, 15], '미적분학', '26동', 'timetable'),
    ev(0, [13, 0], [14, 15], '일반화학', '500동', 'timetable'),
    ev(1, [9, 30], [10, 45], '유기화학', '500동', 'timetable'),
    ev(1, [13, 0], [14, 50], '생명과학 실험', '500동', 'timetable'),
    ev(2, [10, 0], [11, 15], '미적분학', '26동', 'timetable'),
    ev(2, [13, 0], [14, 15], '일반화학', '500동', 'timetable'),
    ev(3, [9, 30], [10, 45], '유기화학', '500동', 'timetable'),
    ev(3, [20, 0], [21, 0], '조별 과제 회의', '온라인', 'google'), // 목요일 동선 예시(공학수학 ~19:30)와 겹치지 않게
    ev(4, [10, 0], [11, 15], '영어 글쓰기', '2동', 'timetable'),
    ev(4, [15, 0], [16, 0], '일반화학 퀴즈', '500동', 'timetable', 1),
    ev(5, [11, 0], [15, 0], '알바', null, 'memo'),
    ev(6, [18, 0], [20, 0], '가족 저녁', null, 'google'),
    // 다음 주 수업(시간표는 매주 같다) — 달력이 오늘부터 7일이라 주말에 열어도 다음 주가 비지 않게
    ev(7, [10, 0], [11, 15], '미적분학', '26동', 'timetable'),
    ev(7, [13, 0], [14, 15], '일반화학', '500동', 'timetable'),
    ev(8, [9, 30], [10, 45], '유기화학', '500동', 'timetable'),
    ev(8, [13, 0], [14, 50], '생명과학 실험', '500동', 'timetable'),
    ev(9, [10, 0], [11, 15], '미적분학', '26동', 'timetable'),
    ev(9, [13, 0], [14, 15], '일반화학', '500동', 'timetable'),
    ev(10, [9, 30], [10, 45], '유기화학', '500동', 'timetable'),
    ev(11, [10, 0], [11, 15], '영어 글쓰기', '2동', 'timetable'),
    ev(11, [14, 0], [16, 0], '동아리 정기 모임', '학생회관', 'google'),
    // 수업 사이 동선(TT Wizard 걷는 시간)을 보이는 오후 세 수업 — 주간 달력이 오늘부터라 오늘(주말이면 다음 월요일)에 둔다.
    // 500동 → 43-1동은 걷기 7분·쉬는 시간 15분으로 괜찮고, 43-1동 → 301동은 걷기 17분인데 쉬는 시간 15분 → '2분 지각'
    ev(demoDay, [16, 30], [17, 20], '공학수학 실습', '500동', 'timetable'),
    ev(demoDay, [17, 35], [18, 25], '물리학', '43-1동', 'timetable'),
    ev(demoDay, [18, 40], [19, 30], '공학수학', '301동 118호', 'timetable'),
    // 11-28 달력 개편을 보이는 둘: 수업과 겹친 내 일정(계단식으로 겹쳐 그림) · 며칠 이어지는 종일 일정(이어진 막대 하나)
    ev(9, [13, 30], [14, 30], '조교 면담', '500동', 'memo'),
    { id: id(), title: '학술제 준비 주간', start: ymd(kst(fromKst(mon.y, mon.m, mon.d + todayWd + 1))), end: ymd(kst(fromKst(mon.y, mon.m, mon.d + todayWd + 4))), place: null, source: 'google', important: 0 },
  ];
  const alba = events.find((e) => e.title === '알바');

  return {
    user: { id: 0, email: 'example@example.com', name: '예시 사용자', dept: null, year: null, setup_done: false },
    // 구글 캘린더 주소는 붙여 둔 것으로(위 'google' 일정 4개가 여기서 온 것)
    feeds: [{ kind: 'etl', set: false }, { kind: 'google', set: true, hint: 'calendar.google.com/…예시', count: 4, error: null }, { kind: 'apple', set: false }, { kind: 'naver', set: false }],
    events,
    // 마감은 오늘에서 며칠 뒤 — 어느 요일에 열어도 '마감 지남'으로 시작하지 않게
    tasks: [
      { id: id(), title: '유기화학 문제풀이 3장', due: at(todayWd + 1, 23, 59), minutes: 120, ready: 1, done: 0, source: 'etl' },
      { id: id(), title: '생명과학 실험 보고서', due: at(todayWd + 2, 18, 0), minutes: 180, ready: 0, done: 0, source: 'etl' },
      { id: id(), title: '영어 에세이 초안', due: at(todayWd + 3, 23, 59), minutes: 120, ready: 1, done: 0, source: 'etl' },
      { id: id(), title: '토론 글 올리기', due: at(todayWd + 5, 23, 59), minutes: 30, ready: 1, done: 0, source: 'etl' },
      { id: id(), title: '미적분학 과제 5', due: at(todayWd + 8, 23, 59), minutes: 90, ready: 1, done: 0, source: 'etl' },
    ],
    memos: [
      { id: id(), text: '토요일 알바 11시–3시', created_at: ago(20 * 60), handled: 1, event_id: alba.id },
      { id: id(), text: '과제 3장까지 풀기', created_at: ago(6 * 60), handled: 0, event_id: null },
      { id: id(), text: '동아리 회비 걷기 물어보기', created_at: ago(3 * 60), handled: 0, event_id: null },
    ],
    // eTL 연결(9_etl) 예시: 강의자료·공지 목록. 지어낸 글이라 원문이 없어 주소는 eTL 첫 화면
    etl: {
      status: { connected: true, last_ok_at: ago(25), last_error: null, dead: false, counts: { notice: 3, file: 3 } },
      notices: [
        { id: id(), course: '일반화학', title: '[중간고사 안내] 시험 시간·장소', url: 'https://myetl.snu.ac.kr/', posted_at: ago(2 * 24 * 60), tag: 'exam' },
        { id: id(), course: '유기화학', title: '다음 주 목요일 휴강·보강 안내', url: 'https://myetl.snu.ac.kr/', posted_at: ago(4 * 24 * 60), tag: 'cancel' },
        { id: id(), course: '미적분학', title: '과제 5 올렸습니다', url: 'https://myetl.snu.ac.kr/', posted_at: ago(5 * 24 * 60), tag: 'none' },
      ],
      files: [
        { id: id(), course: '일반화학', title: '10주차 강의자료.pdf', url: 'https://myetl.snu.ac.kr/', posted_at: ago(26 * 60), tag: null },
        { id: id(), course: '유기화학', title: '중간고사 범위 정리.pdf', url: 'https://myetl.snu.ac.kr/', posted_at: ago(3 * 24 * 60), tag: null },
        { id: id(), course: '미적분학', title: '연습문제 5장.pdf', url: 'https://myetl.snu.ac.kr/', posted_at: ago(6 * 24 * 60), tag: null },
      ],
    },
    // 활동 모아보기(15_activities) 예시: 지어낸 행사 · 모집. 원문이 없어 주소는 SNU 캘린더 목록
    activities: exampleActivities(now),
  };
}

// 날짜는 오늘에서 며칠 뒤로(예시가 늘 '앞으로의 일'이 되게)
function exampleActivities(now) {
  const day = (n) => {
    const p = kst(new Date(new Date(now).getTime() + n * 86400000));
    return ymd(p);
  };
  const url = 'https://www.snu.ac.kr/snunow/events'; // 실제 글 번호(bbsidx)를 붙이면 예시와 무관한 실제 글이 열린다
  const a = (n, more) => ({ id: `e${n}`, src: 'SNU 캘린더', url, from: null, to: null, posted: null, tags: [], summary: null, apply_until: null, date: null, time: null, end_time: null, end_date: null, place: null, level: null, years: [], colleges: [], who: null, seen: toKstIso(now), ...more });
  return [
    a(1, { title: '[경력개발센터] 예시바이오 현직자 특강 참여자 모집', kind: '특강·세미나', tags: ['바이오', '취업', '현직자'], summary: '바이오 기업 연구직 현직자가 들려주는 직무 이야기', apply_until: day(2), date: day(4), time: '19:00', end_time: '20:30', place: '예시관 101호', level: '전체', who: '학부생, 대학원생 누구나', from: day(-3), to: day(2) }),
    a(2, { title: '예시 생활관 학부생 멘토 모집 공고', kind: '모집·프로그램', tags: ['멘토', '생활관', '리더십'], summary: '신입생과 함께 생활하며 돕는 학부생 멘토 모집', apply_until: `${day(5)}T13:00`, level: '학부', years: [2, 3, 4], who: '학부 2학년 이상, 평점 2.4 이상', from: day(-1), to: day(5) }),
    a(3, { title: '2027 예시 데이터 분석 공모전', kind: '공모전·대회', tags: ['데이터', 'AI', '분석'], summary: '공공 데이터로 캠퍼스 문제를 푸는 아이디어 공모', apply_until: day(12), level: '학부', colleges: ['공과대학'], who: '공과대학 학부생', from: day(-5), to: day(12) }),
    a(4, { title: '예시 장학재단 2027년 장학생 모집', kind: '장학', tags: ['장학금'], summary: '학업 우수 학부생 생활비 장학생 선발', apply_until: day(9), level: '학부', who: '학부 재학생', from: day(-2), to: day(9) }),
    a(5, { title: 'SNU 예시 오케스트라 정기 연주회', kind: '문화·공연', tags: ['음악', '공연'], summary: '학생 오케스트라 정기 연주회, 누구나 무료', date: day(1), time: '19:30', end_time: '21:30', place: '예시 콘서트홀', level: '전체', from: day(1), to: day(1) }),
    a(6, { title: '[예시연구소] 대학생 수면 습관 설문 참여자 모집', kind: '연구 참여', tags: ['설문', '수면'], summary: '20분 온라인 설문, 참여하면 커피 쿠폰', apply_until: day(7), place: '온라인', level: '학부', who: '서울대 학부생', from: day(-4), to: day(7) }),
    a(7, { title: '겨울방학 예시국가 단기 연수 참가자 모집', kind: '해외·교류', tags: ['해외', '어학', '연수'], summary: '방학 2주 현지 대학 연수, 계절학기 학점 인정', apply_until: day(3), date: day(40), end_date: day(54), level: '학부', years: [1, 2, 3], who: '학부 1~3학년', from: day(-6), to: day(3) }),
  ];
}

// 예시 모드에서만 쓰는 '일정·할 일처럼 보이나' 흉내. 진짜 판단은 서버(worker/3_memo_popup.js, 정규식 + Claude)가 한다.
// 서버와 같은 모양: 일정 { title, date, time, end_time, place, by }, 할 일 { kind: 'task', title, date, time, by }(마감 모르면 '?').
// 둘 다 아니면 null. 할 일 끝말은 서버 TODO_END와 같다(11-10 사람 "할 일만 딱 적으면 메모가 안 생김").
const WD = '월화수목금토일';

// 할 일 팝업: 서버처럼 쉼표로 여러 할 일을 나눈다(also). ponytail: 예시에서는 걸리는 시간을 모두 30분으로 어림한다(진짜는 서버 AI가 어림)
function taskPopup(title, date, time) {
  const [first, ...rest] = title.split(/\s*[,，、]\s*/).filter((x) => x.length >= 2);
  const also = rest.map((t) => ({ title: t, minutes: 30 }));
  return { kind: 'task', title: first || '?', date, time, minutes: 30, ...(also.length ? { also } : {}), by: 'rule' };
}

// 메모 '…일정에서 지우기'(12-04): 서버 findDeletion(worker/3_memo_popup.js)의 줄인 판. 끝말이 지우기 · 삭제 · 취소 · 빼기이고
// 다가오는 일정 이름이 글에 있으면 묶음(같은 이름 · 같은 출처)마다 다음 것 하나 + 앞으로 몇 번. ponytail: 날짜 · 줄임말 · 토씨는 읽지 않는다(서버는 읽는다)
const DELETE_END = /(지우기|지워\s?줘|지워|삭제(해\s?줘|하기)?|취소|빼기|빼\s?줘|없애\s?줘)[.!\s]*$/;
const STOP_END = /(종료|종강|중단|폐지|그만)(\s?(됨|했어|함|해|둠))?[.!~\s]*$/; // 12-07 '…오늘부로 종료': 앞으로 모두(서버는 '부터 · 까지만'의 날짜도 읽는다)
const FEEDS = ['etl', 'google', 'apple', 'naver', 'device'];
export function exampleDelete(text, events, now = new Date()) {
  const stop = !DELETE_END.test(text) && STOP_END.test(text);
  if (!DELETE_END.test(text) && !stop) return null;
  const flat = text.replace(/\s/g, '');
  const nowIso = toKstIso(now);
  const ahead = events.filter((e) => !e.moved_to && e.start >= (e.start.length > 10 ? nowIso : nowIso.slice(0, 10))).sort((a, b) => (a.start < b.start ? -1 : 1));
  const hit = [...new Set(ahead.map((e) => e.title))].filter((t) => flat.includes(t.replace(/\s/g, '')));
  const names = hit.filter((t) => !hit.some((o) => o !== t && o.includes(t))); // '일반화학 퀴즈'를 썼으면 '일반화학'은 빼기
  if (!names.length) return /일정|약속/.test(text) ? { kind: 'delete', by: 'rule', date: null, items: [], missing: [], none: [] } : null;
  const items = names.flatMap((title) =>
    [...new Set(ahead.filter((e) => e.title === title).map((e) => e.source))].map((source) => {
      const rows = ahead.filter((e) => e.title === title && e.source === source);
      const days = [...new Set(rows.map((e) => new Date(`${e.start.slice(0, 10)}T00:00:00Z`).getUTCDay()))].sort(); // 서버처럼 0 = 일요일
      return { id: rows[0].id, title, start: rows[0].start, end: rows[0].end, source, count: rows.length, days, hide: FEEDS.includes(source) };
    }),
  );
  return { kind: 'delete', by: 'rule', date: null, ...(stop ? { from: true } : {}), items, missing: [], none: [] };
}

export function examplePopup(text, now = new Date()) {
  let rest = ` ${text} `;
  const today = kst(now);
  let offset = null;
  let m = rest.match(/\s(오늘|내일|모레)\s?/);
  if (m) {
    offset = { 오늘: 0, 내일: 1, 모레: 2 }[m[1]];
    rest = rest.replace(m[0], ' ');
  } else if ((m = rest.match(/\s(다음\s?주\s?)?([월화수목금토일])요일\s?/))) {
    let diff = WD.indexOf(m[2]) - today.wd;
    if (m[1]) diff += 7;
    else if (diff < 0) diff += 7;
    offset = diff;
    rest = rest.replace(m[0], ' ');
  } else if ((m = rest.match(/\s(\d{1,2})\s?(?:\/|월\s?)(\d{1,2})일?/)) && m[1] >= 1 && m[1] <= 12 && m[2] >= 1 && m[2] <= 31) {
    // '12/2까지' · '12월 2일'(11-28 달력 비교 20: 예시가 날짜를 못 읽어 '날짜를 모르는 앱'으로 보였다). 지난 날이면 내년
    const day0 = fromKst(today.y, today.m, today.d).getTime();
    const at = (y) => Math.round((fromKst(y, Number(m[1]), Number(m[2])).getTime() - day0) / 86400000);
    offset = at(today.y) >= 0 ? at(today.y) : at(today.y + 1);
    rest = rest.replace(m[0], ' ');
  }

  let time = '?';
  let endTime = null; // '11시–3시' · '14:00~16:00'처럼 끝을 쓰면 그 시각
  // 오후 · 저녁 · 밤은 12를 더하고 오전 · 아침 · 새벽은 그대로, 때 말이 없으면 1~8시는 오후('3시 스터디'는 보통 오후 3시, 서버 to24와 같게)
  const hour24 = (period, h) => ((/오후|저녁|밤/.test(period) && h < 12) || (!period && h >= 1 && h <= 8) ? h + 12 : h);
  if ((m = rest.match(/(오전|오후|아침|새벽|저녁|밤)?\s?(\d{1,2})\s?시(?![간작험])\s?(반|(\d{1,2})\s?분)?(?:\s?[~–-]\s?(\d{1,2})\s?시(?![간작험]))?/))) { // 2시간 · 3시작 · 1시험은 시각이 아니다(서버와 같게)
    const hour = hour24(m[1], Number(m[2]));
    const minute = m[3] === '반' ? 30 : Number(m[4] || 0);
    time = `${two(hour)}:${two(minute)}`;
    const endHour = m[5] ? hour24(m[1], Number(m[5])) : 0;
    if (endHour > hour && endHour < 24) endTime = `${two(endHour)}:00`;
    rest = rest.replace(m[0], ' ');
  } else if ((m = rest.match(/(\d{1,2}):(\d{2})(?:\s?[~–-]\s?(\d{1,2}):(\d{2}))?/))) {
    time = `${two(Number(m[1]))}:${m[2]}`;
    if (m[3] && `${two(Number(m[3]))}:${m[4]}` > time) endTime = `${two(Number(m[3]))}:${m[4]}`;
    rest = rest.replace(m[0], ' ');
  }
  if (offset === null && time === '?') return looksLikeTodo(text) ? taskPopup(tidyTask(text), '?', '?') : null;
  // 날짜 없이 시각만 쓰면 아직 안 지났을 때 오늘, 지났으면 내일(서버 findWhen과 같게)
  const late = offset === null && time <= `${two(today.h)}:${two(today.min)}`;
  const due = ymd(kst(fromKst(today.y, today.m, today.d + (offset ?? (late ? 1 : 0)))));
  if (/까지|마감|제출/.test(rest)) return taskPopup(tidyTask(rest), due, time);

  let place = '?';
  if ((m = rest.match(/\d{1,3}(-\d)?동(\s?\d{2,4}호)?/))) {
    place = m[0];
    rest = rest.replace(m[0], ' ');
  }
  // 날짜 낱말만 있고 시각 · 장소 없이 '…음' · '…다'로 끝나면 일기 · 생각(11-28 친절 점검 19: '오늘 기분 좋음'이 종일 일정으로 뜰 뻔했다)
  if (time === '?' && place === '?' && /(음|다)$/.test(rest.trim()) && !looksLikeTodo(text)) return null;
  // 일정 전에 할 일(11-14, 서버는 AI의 prep): '… 전에 A, B' → A·B. ponytail: 예시에서는 쉼표·'랑'·'하고'로만 나눈다
  let prep = [];
  if ((m = rest.match(/^(.*?)[,，]?\s*(?:그\s*)?전에\s+(.+)$/))) {
    prep = m[2].split(/\s*(?:[,，]|이랑|랑|하고)\s*/).filter((x) => x.trim().length >= 2).map((t) => ({ title: t.trim(), minutes: 30 }));
    rest = ` ${m[1]} `;
  }
  // 서버(AI b5fe7db)처럼 적지 않았는데 채운 칸을 guessed로: 날짜를 안 쓰면 오늘, 끝을 안 쓰면 시작 + 1시간
  const end = endTime || (time === '?' ? '?' : plusHourText(time) || '?');
  const guessed = [offset === null && 'date', !endTime && end !== '?' && 'end_time'].filter(Boolean);
  return {
    title: tidyTask(rest) || '?',
    date: due,
    time,
    end_time: end,
    place,
    by: 'rule',
    ...(prep.length ? { prep } : {}),
    ...(guessed.length ? { guessed } : {}),
  };
}

const PAST = /(었|았|였|했)(다|음|어)/;
const TODO_END = /(?:기|할\s*것|할것|해야\s*(?:함|됨|돼|해|지|할\s*듯)?|하자|제출|신청|예약|연락|전화|구매|결제|준비|정리|확인|복습|예습|공부|등록|납부|반납|수정|출력|인쇄)$/;
const looksLikeTodo = (text) => !PAST.test(text) && TODO_END.test(text.trim().replace(/[\s.!~,;:]+$/, ''));
// 할 일 · 일정 이름: 앞뒤 빈칸과, 날짜 · 시각을 뗀 자리에 남은 맨 앞 · 맨 끝 조사만 뗀다('3시에 스터디' → '스터디', 나머지는 쓴 말 그대로. 서버 tidy와 같게)
const PARTICLE = '(?:에서|에는|에|까지|부터|쯤|경|으로|로)';
const tidyTask = (text) => text.replace(/\s+/g, ' ').trim().replace(new RegExp(`^${PARTICLE}(?=\\s|$)\\s*`), '').replace(new RegExp(`\\s${PARTICLE}$`), '');

// 지금 정리 예시(11-13): 서버(AI) 대신 규칙으로 — 아직 안 다룬 메모는 할 일 같으면 할 일, 아니면 '그냥 메모'. 걸리는 시간 모르는 할 일은 1시간 어림
const TIDY_MAX = 40; // 한 번에 보는 메모 · 할 일 수(서버 4_night.js MAX_MEMOS · MAX_TASKS와 같게)
export function exampleTidy(ex, now = new Date()) {
  const memos = ex.memos
    .filter((m) => !m.handled && !m.event_id && !m.task_id)
    .slice(0, TIDY_MAX)
    .map((m) => {
      const p = examplePopup(m.text, now); // null = 할 일도 일정도 아님(할 일 같은지는 examplePopup이 이미 looksLikeTodo로 봄)
      const task = p?.kind === 'task';
      if (!task) return { id: m.id, text: m.text, task: false, answered: true };
      const due = p.date !== '?' ? (p.time && p.time !== '?' ? `${p.date}T${p.time}:00+09:00` : p.date) : null;
      return { id: m.id, text: m.text, task: true, title: p.title, due, minutes: p.minutes ?? 60, ready: 'now', answered: true };
    });
  const tasks = ex.tasks.filter((t) => !t.done && t.minutes == null).slice(0, TIDY_MAX).map((t) => ({ id: t.id, title: t.title, due: t.due, minutes: 60, ready: 'now' }));
  const n = memos.filter((m) => m.task).length;
  const parts = [n && `할 일 ${n}개`, memos.length - n && `그냥 메모 ${memos.length - n}개`].filter(Boolean).join(' · ');
  const summary = memos.length || tasks.length ? [memos.length && `메모 ${memos.length}개 → ${parts}`, tasks.length && `걸리는 시간 ${tasks.length}개 어림`].filter(Boolean).join(' · ') : '정리할 메모가 없어요';
  return { plan: { memos, tasks }, summary, example: true };
}

export function applyExampleTidy(ex, plan) {
  let made = 0;
  let notes = 0;
  for (const [i, m] of (plan.memos ?? []).entries()) {
    const memo = ex.memos.find((x) => x.id === m.id);
    if (!memo || memo.handled) continue;
    memo.handled = 1;
    if (!m.task) {
      notes += 1;
      continue;
    }
    const id = Date.now() + i;
    const due = m.due && m.due.length === 10 ? `${m.due}T23:59:00+09:00` : m.due || null;
    ex.tasks.push({ id, title: m.title, due, minutes: m.minutes ?? null, ready: m.ready === 'after' ? 0 : 1, done: 0, source: 'memo' });
    memo.task_id = id;
    made += 1;
  }
  let timed = 0;
  for (const t of plan.tasks ?? []) {
    const task = ex.tasks.find((x) => x.id === t.id);
    if (task && task.minutes == null && t.minutes) {
      task.minutes = t.minutes;
      timed += 1;
    }
  }
  // 서버 4_night.js doneSummaryOf와 같은 차례 · 글
  const summary = [made && `할 일 ${made}개를 넣었어요`, notes && `메모 ${notes}개는 메모로 뒀어요`, timed && `걸리는 시간 ${timed}개를 채웠어요`].filter(Boolean).join(' · ') || '새로 넣은 것은 없어요';
  return { ok: true, applied: { memos: (plan.memos ?? []).length, tasks: made, minutes: timed }, summary };
}
