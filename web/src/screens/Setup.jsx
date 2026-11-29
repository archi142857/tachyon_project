// 첫 설정: 학과·학번 + 캘린더(ICS) 주소 칸 3개(eTL·구글·애플) + 네이버 캘린더(아이디·애플리케이션 비밀번호, components/NaverFeed.jsx). 모두 건너뛸 수 있다.
// 캘린더 칸은 한눈에 보이게 이름과 칸만 두고, 찾는 법은 이름 옆 '찾는 법'을 눌러야 펼친다(11-13 사람 "설명이 너무 난잡").
// 처음에는 두 장이다(11-11 사람 요청): ① 학과·학번만 있는 화면(학과는 칸 밑 목록에서 찾아 고르기, 학번은 목록) → ② 캘린더 연결.
// 학번(입학 연도)을 그대로 보낸다(users.entry, 11-28). 학번이 없는 옛 계정은 학년(year)으로 거꾸로 센다(setup.js entryOf).
// 메뉴에서 다시 열면(again) 한 장에 둘 다, '건너뛰기' 대신 '닫기'. 넣어 둔 학과·학번은 그대로 채워져 있고,
// 이미 연결한 캘린더는 빈칸 대신 '연결됨 · 주소 끝 4자'로 보인다(다시 넣을 필요 없음, '주소 바꾸기'를 눌러야 칸이 열린다).
// '복사한 주소 붙여넣기' 한 번이면 어느 캘린더 주소인지 알아서 맞춰 바로 연결한다(클립보드를 못 읽는 브라우저는 칸에 직접 붙인다).
// 저장하면 서버가 주소를 바로 한 번 받아 보고 칸마다 결과를 준다('과제 3개를 찾았어요').
// 저장하지 못한 칸(saved: false)은 주소를 남겨 두고 까닭을 칸 아래에 그대로 보인다.
// 원터치(11-20 사람 "달력 연동 · eTL 토큰 원터치로"): 주소 칸 위에 eTL 로그인으로 연결(EtlSheet — 토큰 + eTL 캘린더 주소)과
// 구글 캘린더 연결(CalendarSheet GoogleSync — 구글 동의만). 아래 주소 칸은 그 밖의 캘린더 · 직접 넣을 때.
// 11-23 사람 "이것도 이렇게 줄줄줄 배치해두지 말고 etl 연결처럼 편하게 자동으로 되도록 해봐": 캘린더마다 한 줄 + 단추 하나(CalRow).
// 한 번에 되는 것(eTL 원터치 · 구글 동의 · 앱의 폰 캘린더)은 그 단추로 끝, 주소 · 아이디가 꼭 필요한 것(애플 · 네이버 · 직접 주소)만
// 아래 '주소 · 아이디로 직접 연결'을 펼쳐 그 칸으로 — 칸들과 저장 · 붙여넣기 · 끊기는 그 안에 예전 그대로.
import { useCallback, useEffect, useRef, useState } from 'react';
import { collectFeeds, gcalBackText, gcalConnectUrl, getEtl, getFeeds, getGcal, markSetupSkipped, saveFeeds, saveProfile } from '../api.js';
import { BACK, GCAL_BACK, deviceLinked, gcalInApp, inApp, stopDevice, syncDevice } from '../native.js';
import FeedbackSheet from '../components/FeedbackSheet.jsx';
import TopBar from '../components/TopBar.jsx';
import DeptPicker from '../components/DeptPicker.jsx';
import NaverFeed from '../components/NaverFeed.jsx';
import NaverConnect from '../components/NaverConnect.jsx';
import EtlSheet, { oneTouchKind } from '../components/EtlSheet.jsx';
import { onEtlLinked } from '../etlToken.js';
import { GoogleSync } from '../components/CalendarSheet.jsx';
import Sheet from '../components/Sheet.jsx';
import { Pick } from '../components/MeSheet.jsx';
import { WAKES, readPrefs, savePrefs } from '../prefs.js';
import { setWake } from '../slots.js';
import { FEEDS, detectFeed, entryOf, entryYears, feedResult, normalizeIcs, resultLine, unsavedErrors } from '../setup.js';

const EMPTY = { etl: '', google: '', apple: '' };

export default function Setup({ user, example, again, onDone, onDeleted, onLogout }) {
  const [dept, setDept] = useState(user.dept || '');
  const [entry, setEntry] = useState(user.entry ?? entryOf(user.year)); // 학번(입학 연도)
  // 구글 동의 화면에서 돌아옴(/?gcal=…, GoogleSync가 페이지를 옮긴다): 첫 설정이면 캘린더 장을 다시 열고 결과를 한 줄로
  const [gcal, setGcal] = useState(() => (again ? null : new URLSearchParams(window.location.search).get('gcal')));
  const [gcalTurn, setGcalTurn] = useState(0); // 앱에서 구글 연결을 마치고 돌아올 때마다 하나씩 — 구글 칸(GoogleSync)을 새로 그려 연결 상태를 다시 읽게
  const [step, setStep] = useState(again ? 'all' : gcal ? 'feeds' : 'me'); // 처음: 'me'(학과·학번) → 'feeds'(캘린더). 다시 열면 'all'
  const [profileSaved, setProfileSaved] = useState(false);
  // 일어나는 시각(하루 고리의 잠 구간 · 추천 시간이 시작하는 때). 11-28: 길잡이 뒤 따로 뜨던 '처음 설정' 창 대신 여기서 한 번 묻는다
  const [wake, setWakeH] = useState(() => readPrefs().wake);
  const pickWake = (h) => {
    setWakeH(h);
    savePrefs({ ...readPrefs(), wake: h });
    setWake(h);
  };
  const [urls, setUrls] = useState(EMPTY);
  const [feeds, setFeeds] = useState(null); // 연결 상태(GET /api/feeds). null = 받기 전 · 못 받음 → 칸 대신 한 줄
  const [feedsError, setFeedsError] = useState(null);
  const [errors, setErrors] = useState({});
  const [lines, setLines] = useState({}); // 방금 저장·다시 받기 한 칸의 결과 한 줄
  // 하는 일: 'me'(학과·학번 저장) · 'paste' · 'save' · 'collect' · 'leave'(끝내는 중) · 'logout'(다른 계정으로) · 끊는 칸(etl …). 그 단추에만 '…하는 중', 다른 단추는 막는다
  const [busy, setBusy] = useState(null);
  const [feedback, setFeedback] = useState(false); // 의견 보내기 창
  const [sent, setSent] = useState(null); // 의견 보내기 결과 한 줄
  const [editing, setEditing] = useState({}); // 연결된 캘린더의 '주소 바꾸기'를 누른 칸
  const [howOpen, setHowOpen] = useState({}); // 칸마다 '찾는 법'을 펼쳤는지
  const [naverTyped, setNaverTyped] = useState(false); // 네이버 칸에 쳐 두고 아직 '연결'을 안 누름(NaverFeed onTyped)
  const [sure, setSure] = useState(null); // '한 번 더 누르면 끊어요'를 띄운 칸(네이버 · 구글 캘린더 연결 끊기와 같게)
  const feedOf = (kind) => feeds?.find((f) => f.kind === kind);
  const [etlOpen, setEtlOpen] = useState(false); // eTL 연결 창(EtlSheet)
  const [etlState, setEtlState] = useState(null); // eTL 토큰 연결 상태(GET /api/etl) — 줄의 '연결됨'
  const [naverOpen, setNaverOpen] = useState(false); // 네이버 연결 창(NaverConnect — 그림 + 단추 하나, 11-23)
  const [more, setMore] = useState(false); // '주소 · 아이디로 직접 연결': false · 'all'(전부) · 'apple' · 'naver'(줄 단추로 연 그 캘린더만)
  const loadEtl = useCallback(() => getEtl().then(setEtlState, () => null), []);
  useEffect(() => {
    loadEtl();
  }, [loadEtl]);

  // 연결 상태 받기(처음 열 때 · '다시 불러오기' · eTL 로그인 창을 닫은 뒤) → 받은 목록. 못 받으면 빈 칸 대신 까닭을 보인다
  // (빈 칸이면 연결한 캘린더가 끊긴 것처럼 보인다). 그사이 저장 · 붙여넣기로 받은 새 목록은 덮지 않는다
  function loadFeeds() {
    const before = feeds;
    setFeedsError(null);
    return getFeeds().then(
      (list) => {
        setFeeds((now) => (now === before ? list : now));
        return list;
      },
      (err) => {
        setFeeds((now) => (now === before ? null : now));
        setFeedsError(err.message || '연결 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요');
      },
    );
  }
  useEffect(() => {
    loadFeeds();
  }, []);

  // PC eTL 북마크의 작은 창(EtlLink.jsx)이 다른 창에서 연결을 마치면 여기 eTL 칸도 다시 읽는다(창을 닫지 않았어도)
  const afterEtlRef = useRef(null);
  afterEtlRef.current = () => afterEtl();
  useEffect(() => onEtlLinked(() => afterEtlRef.current()), []);

  // eTL 로그인 창을 닫은 뒤: 연결 상태를 다시 읽고, eTL 캘린더가 그 창에서 새로 연결됐으면 eTL 칸에 남은 옛 주소 · 오류 · 결과 줄을 지운다
  // (안 지우면 연결됐는데도 실패한 주소 칸이 남고, 아래 '저장'이 그 주소를 다시 보낸다)
  function afterEtl() {
    loadEtl();
    const had = feedOf('etl')?.set;
    loadFeeds().then((list) => {
      if (had || !list?.find((f) => f.kind === 'etl')?.set) return;
      setUrls((u) => ({ ...u, etl: '' }));
      setErrors((e) => ({ ...e, etl: undefined }));
      setLines((l) => ({ ...l, etl: undefined }));
      setEditing((x) => ({ ...x, etl: false }));
    });
  }

  // 구글에서 돌아온 표시(?gcal=)는 한 번 읽었으면 주소에서 뺀다(Dashboard.jsx와 같이)
  useEffect(() => {
    if (!gcal) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('gcal');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
  }, [gcal]);

  // 앱: 폰 브라우저에서 구글 연결을 마치고 돌아오면(native.js GCAL_BACK) 화면을 새로 열지 않고 이 자리에서 결과를 보인다
  // (새로 열면 쳐 둔 주소가 사라지고, 학과를 저장했거나 메뉴에서 연 화면은 대시보드로 가 버린다)
  useEffect(() => {
    const onGcal = (e) => {
      e.preventDefault();
      setGcal(e.detail);
      setGcalTurn((n) => n + 1);
    };
    window.addEventListener(GCAL_BACK, onGcal);
    return () => window.removeEventListener(GCAL_BACK, onGcal);
  }, []);

  // 웹: 첫 설정 캘린더 장에 있는 동안 적어 둔다 — 구글 동의 화면에서 돌아오면(/?gcal=) 학과를 저장했어도 App이 대시보드 대신
  // 이 장을 다시 연다(App.jsx load가 읽고 지운다). 장을 떠나면 지운다(페이지를 옮길 때는 남는다)
  useEffect(() => {
    if (again || step !== 'feeds') return;
    try {
      sessionStorage.setItem('tachyon.setup-resume', '1');
    } catch {
      /* 저장이 막힌 브라우저면 지금처럼 대시보드로 */
    }
    return () => {
      try {
        sessionStorage.removeItem('tachyon.setup-resume');
      } catch {
        /* 위와 같음 */
      }
    };
  }, [again, step]);

  // 누른 단추가 사라지는 동작 뒤에는 초점을 옮긴다(그대로 두면 문서 맨 앞으로 떨어진다).
  // 장이 바뀌면 그 장 제목으로, '주소 바꾸기' · '그대로 두기' · '연결 끊기' 뒤에는 그 칸 · 단추로(focusTo에 id를 적어 둔다)
  const focusTo = useRef(null);
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) focusTo.current = step === 'me' ? 'setup-me' : 'setup-feeds';
    lastStep.current = step;
    if (focusTo.current) document.getElementById(focusTo.current)?.focus();
    focusTo.current = null;
  });

  // 안드로이드 뒤로 단추(native.js listenBack — 열린 창은 먼저 닫힘): 첫 설정 둘째 장은 '이전'과 같게, 첫 장이면 앱을 내린다.
  // 메뉴에서 다시 연 화면(again)의 '닫기'는 App.jsx가 받는다
  useEffect(() => {
    if (again || step !== 'feeds') return;
    const onBack = (e) => {
      e.preventDefault();
      setErrors({}); // '이전'과 같이: 캘린더 장의 실패 글이 학과·학번 장에 뜨지 않게
      setStep('me');
    };
    window.addEventListener(BACK, onBack);
    return () => window.removeEventListener(BACK, onBack);
  }, [again, step]);

  const typed = naverTyped || FEEDS.some((f) => urls[f.key].trim());
  const failed = FEEDS.some((f) => errors[f.key]) || Object.values(lines).some((l) => l && !l.ok);

  // 서버 결과 → 칸마다 한 줄. 저장 못 한 칸은 오류로, 그 칸의 주소는 그대로 둔다.
  // raw(붙인 주소)를 주면 저장된 칸은 비우고 저장 못 한 칸만 남긴다. 다시 받기에서는 칸을 건드리지 않는다.
  function showResults(results, raw) {
    const bad = unsavedErrors(results);
    // 결과가 온 칸의 오류만 바꾼다(다른 칸 · 학과에 띄운 오류는 그대로). 지난 붙여넣기 · 저장 실패 글은 지운다
    setErrors((e) => ({ ...e, paste: undefined, form: undefined, ...Object.fromEntries(results.map((r) => [r.kind, bad[r.kind]])) }));
    setLines((old) => {
      const out = { ...old };
      for (const r of results) out[r.kind] = r.kind in bad ? null : resultLine(r);
      return out;
    });
    if (raw) {
      // 결과가 온 칸만 건드린다(붙여넣기로 한 칸만 연결할 때 다른 칸에 쓰던 주소가 지워지지 않게)
      setUrls((old) => ({ ...old, ...Object.fromEntries(results.map((r) => [r.kind, r.kind in bad ? raw[r.kind] || '' : ''])) }));
      setEditing((old) => ({ ...old, ...Object.fromEntries(results.filter((r) => !(r.kind in bad)).map((r) => [r.kind, false])) }));
    }
  }

  // 복사한 주소 붙여넣기: 클립보드 → 어느 캘린더인지 알아냄 → 바로 저장하고 받아 본다.
  // 저장된 칸은 비우고, 저장 못 한 칸에만 붙인 주소를 남겨 고치게 한다(기록에는 남기지 않는다).
  async function paste() {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setErrors((e) => ({ ...e, paste: '복사한 주소를 바로 읽지 못했어요. 맞는 캘린더 칸에 직접 붙여 넣고 ‘저장’을 눌러 주세요' }));
      return;
    }
    const kind = detectFeed(text);
    if (!kind) {
      // 어느 캘린더인지는 알겠는데 주소 종류만 틀리면(구글 공개 주소 · http 주소 등) 그 칸의 까닭을 그대로 보인다
      const host = /^\s*[a-z]+:\/\/([^/?#\s]+)/i.exec(text)?.[1] || '';
      const near = host.endsWith('google.com') ? 'google' : host.endsWith('icloud.com') ? 'apple' : host.endsWith('snu.ac.kr') ? 'etl' : null;
      setErrors((e) => ({ ...e, paste: (near && normalizeIcs(near, text).error) || '복사한 것이 캘린더 주소가 아니에요. eTL, 구글, 애플 캘린더에서 주소를 복사한 뒤 다시 눌러 주세요' }));
      return;
    }
    setBusy('paste');
    try {
      const { results, feeds: list } = await saveFeeds({ [kind]: normalizeIcs(kind, text).url });
      setFeeds(list);
      showResults(results, { [kind]: text.trim() });
    } catch (err) {
      // 누른 단추 바로 밑에(카드 맨 아래 오류 자리는 폰에서 화면 밖이다)
      setErrors((e) => ({ ...e, paste: err.message || '연결하지 못했어요. 잠시 후 다시 시도해 주세요' }));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const errs = {};
    const clean = {};
    for (const feed of FEEDS) {
      const r = normalizeIcs(feed.key, urls[feed.key]);
      if (r.error) errs[feed.key] = r.error;
      else if (r.url) clean[feed.key] = r.url;
    }
    const profile = step === 'all' ? checkProfile() : { wants: false };
    if (profile.error) errs.profile = profile.error;
    // 네이버는 칸 안 '연결'로만 연결된다 — 쳐 둔 채 여기서 끝내면 말없이 사라지니 멈춘다
    if (naverTyped) errs.form = '네이버 캘린더는 아직 연결되지 않았어요. 네이버 칸의 ‘연결’을 눌러 주세요';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(Object.keys(clean).length ? 'save' : 'me');
    try {
      // 메뉴에서 다시 열면 넣어 둔 학과·학번이 채워져 있다 — 안 바꿨으면 다시 보내지 않는다
      const changed = dept.trim() !== (user.dept || '') || entry !== (user.entry ?? entryOf(user.year));
      if (profile.wants && changed) await saveProfile({ dept: dept.trim(), entry });
      else if (!again && !profileSaved) markSetupSkipped(user.id);
      if (!Object.keys(clean).length) {
        onDone(again && profile.wants && changed ? '학과와 학번을 저장했어요' : undefined); // 메뉴에서 연 화면은 저장했다고 한 줄(11-29 50명 점검: 아무 말 없이 돌아갔다)
        return;
      }
      const { results, feeds: list } = await saveFeeds(clean);
      setFeeds(list);
      showResults(results, urls);
    } catch (err) {
      setErrors({ form: err.message || '저장하지 못했어요. 잠시 후 다시 시도해 주세요' });
    } finally {
      setBusy(null);
    }
  }

  // 학과·학번: 둘 다 비우면 건너뜀, 하나만 있으면 다시 묻는다
  function checkProfile() {
    const wants = Boolean(dept.trim() || entry);
    if (wants && !(dept.trim() && entry)) return { wants, error: '학과와 학번을 둘 다 골라 주세요' };
    return { wants };
  }

  // 첫 화면(학과·학번)의 [다음]: 고른 것이 있으면 저장하고 캘린더 화면으로
  async function next() {
    const profile = checkProfile();
    if (profile.error) {
      setErrors({ profile: profile.error });
      return;
    }
    setErrors({});
    if (!profile.wants) {
      setStep('feeds');
      return;
    }
    setBusy('me');
    try {
      await saveProfile({ dept: dept.trim(), entry });
      setProfileSaved(true);
      setStep('feeds');
    } catch (err) {
      setErrors({ form: err.message || '저장하지 못했어요. 잠시 후 다시 시도해 주세요' });
    } finally {
      setBusy(null);
    }
  }

  async function collect() {
    setBusy('collect');
    try {
      const { results, feeds: list } = await collectFeeds();
      setFeeds(list);
      showResults(results);
    } catch (err) {
      setErrors((e) => ({ ...e, form: err.message || '다시 불러오지 못했어요. 잠시 후 다시 시도해 주세요' }));
    } finally {
      setBusy(null);
    }
  }

  // 끊으면 서버가 그 캘린더에서 온 일정을, eTL이면 과제 할 일(끝낸 표시 포함)도 지운다 — eTL 토큰을 연결했으면 과제는 토큰 쪽이 맡아 남는다
  // (worker/2_collect_ics.js removeFeedStatements). 첫 누름은 이 글을 칸 아래에 보이고, 한 번 더 누르면 끊는다
  const goneText = (feed) =>
    feed.key === 'etl' ? 'eTL에서 온 일정은 달력에서 빠져요. eTL 창에서 과제 · 공지 연결을 하지 않았다면 과제도 할 일에서 빠지고 끝낸 표시도 지워져요.' : `${feed.label}에서 온 일정은 달력에서 빠져요.`;
  async function remove(kind) {
    if (sure !== kind) {
      setSure(kind);
      return;
    }
    setSure(null);
    setBusy(kind);
    try {
      const { feeds: list } = await saveFeeds({ [kind]: null });
      focusTo.current = `feed-${kind}`; // 누른 '연결 끊기'가 사라지니 비워진 그 칸으로
      setFeeds(list);
      setLines((l) => ({ ...l, [kind]: null }));
      setErrors((e) => ({ ...e, [kind]: undefined }));
    } catch (err) {
      // 실패는 연결됨 칸 안의 한 줄로(칸 오류로 넣으면 아직 연결된 칸이 빈 주소 칸으로 바뀌어 끊긴 것처럼 보인다)
      setLines((l) => ({ ...l, [kind]: { ok: false, text: err.message || '연결을 끊지 못했어요. 잠시 후 다시 시도해 주세요' } }));
    } finally {
      setBusy(null);
    }
  }

  // 끝내기(다음 · 건너뛰기 · 나중에 하기 · 닫기). 첫 설정에서 학과·학번을 안 넣었으면 건너뛴 것으로 적어 둔다 —
  // 안 적으면 App이 첫 설정을 다시 열어 눌러도 그대로다. 첫 설정은 서버에 한 번 더 묻는 동안 단추를 막는다(못 넘어가면 다시 풀린다)
  function finish() {
    if (!again && !profileSaved) markSetupSkipped(user.id);
    setBusy('leave');
    Promise.resolve(onDone()).finally(() => setBusy(null));
  }

  // 다른 계정으로: 로그아웃하고 로그인 화면으로(App.jsx logout — 서버에 닿지 못하면 오류를 던져 이 화면에 남는다). 오류 글은 대시보드 메뉴 로그아웃과 같게
  function switchAccount() {
    setBusy('logout');
    onLogout()
      .catch((err) => setErrors({ account: err?.offline || err?.status === 503 ? err.message : '로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요' }))
      .finally(() => setBusy(null));
  }

  // 아래 버튼. 첫 설정: 주소를 쳐 두었으면 [건너뛰기][저장], 아니면 [시작하기] 하나. 못 읽은 칸이 있으면 끝내기 이름이 [나중에 하기]
  // 메뉴에서 다시 열면 늘 [닫기][저장]
  const saveButton = { label: busy === 'save' ? '불러오는 중' : busy === 'me' ? '저장하는 중' : '저장', onClick: save };
  const finishButton = { label: busy === 'leave' ? '여는 중' : failed ? '나중에 하기' : typed ? '건너뛰기' : '시작하기', onClick: finish }; // 마지막 쪽이라 '다음' 대신(11-29 50명 점검 E38)
  const primary = again || typed ? saveButton : finishButton;
  const secondary = again ? { label: '닫기', onClick: finish } : typed ? finishButton : null;
  const anySaved = feeds?.some((f) => f.set);
  // 캘린더 줄(11-23): eTL은 토큰 연결 또는 eTL 캘린더 주소가 살아 있으면 연결됨
  const kind = oneTouchKind();
  const etlOn = Boolean((etlState?.connected && !etlState.dead) || (feedOf('etl')?.set && !feedOf('etl').stopped));
  const etlSub = etlOn
    ? '과제, 공지, 강의자료와 eTL 캘린더를 받아요' // 받기가 끝나도 '불러오는 중'으로 남았다(11-29 50명 점검 E37)
    : kind === 'app'
      ? '로그인 한 번이면 과제, 공지, 강의자료와 eTL 캘린더까지'
      : kind === 'pc'
        ? '북마크 한 번이면 과제, 공지, 강의자료와 eTL 캘린더까지'
        : kind === 'android-web'
          ? '앱에서 로그인 한 번이면 과제, 공지, 강의자료와 eTL 캘린더까지'
        : '토큰을 붙여 넣으면 과제, 공지, 강의자료와 eTL 캘린더까지';
  const rowState = (k) => (feedOf(k)?.set ? (feedOf(k).stopped ? 'stopped' : 'on') : null);
  // 쳐 둔 것 · 못 읽은 칸 · 붙여넣기 실패가 있으면 접지 않는다(접으면 쳐 둔 것이 안 보여 말없이 남는다)
  const moreShown = Boolean(more) || typed || failed || Boolean(errors.paste);
  // 줄 단추로 열면 그 캘린더 칸만(다시 줄줄이 늘어놓지 않게). 쳐 둔 · 못 읽은 칸은 늘 보인다
  const showAll = more === 'all' || !more;
  const showFeed = (k) => showAll || more === k || Boolean(urls[k]?.trim()) || Boolean(errors[k]);
  // 애플 · 네이버 줄의 단추: 직접 연결을 펼치고 그 칸으로(연결됨이면 그 캘린더의 연결됨 칸으로). 이미 펼쳐져 있으면 다시 그리지 않으니
  // 그린 뒤(다음 그림 때) 직접 옮긴다 — 초점이 가면 화면도 그 칸으로 굴러간다
  function openDirect(k) {
    setMore(k);
    if (k !== 'naver' && !feedOf(k)?.set) setHowOpen((h) => ({ ...h, [k]: true })); // 처음이면 찾는 법도 펼쳐 둔다(네이버 칸은 자기 것을 든다)
    const id = k === 'naver' ? (feedOf('naver')?.set ? 'feed-naver-box' : 'feed-naver-id') : feedOf(k)?.set ? `feed-${k}-change` : `feed-${k}`;
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  const profileCard = (
    <section className="card" aria-labelledby="setup-me">
      <h2 id="setup-me" tabIndex={-1}>학과와 학번</h2>
      {step === 'me' && <p className="setup-intro">학과 · 학번에 맞는 비교과 활동과 행사를 골라 보여 줘요. 나중에 오른쪽 위 ‘나’에서 바꿀 수 있어요.</p>}
      <div className="field">
        <span>학과</span>
        <DeptPicker value={dept} onChange={setDept} invalid={Boolean(errors.profile) && !dept.trim()} describedBy={errors.profile ? 'setup-profile-err' : undefined} />
      </div>
      <label className="field">
        <span>학번</span>
        <select
          className="input"
          value={entry ?? ''}
          aria-invalid={errors.profile && !entry ? 'true' : undefined}
          aria-describedby={errors.profile ? 'setup-profile-err' : undefined}
          onChange={(e) => setEntry(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">학번 고르기</option>
          {entryYears().map((y) => (
            <option key={y.value} value={y.value}>
              {y.label}
            </option>
          ))}
        </select>
      </label>
      {errors.profile && (
        <p className="error" role="alert" id="setup-profile-err">
          {errors.profile}
        </p>
      )}
      {step === 'me' && <Pick label="몇 시에 일어나요? (그 전은 잠으로 보고 할 일을 넣지 않아요)" items={WAKES.map((h) => [h, `${h}시`])} value={wake} onChange={pickWake} />}
    </section>
  );
  // 첫 설정 몇 장째인지(11-28 첫사용자 시험: "몇 장 남았는지 표시가 없다")
  // 메뉴에서 연 화면(again)은 제목 + '← 돌아가기'(11-29 50명 점검: 제목 · 뒤로가 없어 어디인지 몰랐다)
  const stepLine = again ? (
    <div className="setup-again-head">
      <button type="button" className="btn-text" onClick={finish}>
        ← 돌아가기
      </button>
      <h1>애플 · 네이버 캘린더와 학과</h1>
    </div>
  ) : (
    <p className="setup-step num">첫 설정 {step === 'me' ? 1 : 2} / 2</p>
  );

  // 의견 보내기(대시보드 메뉴와 같은 창): 첫 설정에서 막혀도 알릴 수 있게
  const feedbackPart = (
    <>
      <button
        type="button"
        className="btn-text quiet"
        style={{ justifySelf: 'start' }}
        onClick={() => {
          setSent(null);
          setFeedback(true);
        }}
      >
        의견 보내기
      </button>
      {sent && (
        <p className="hint" role="status">
          {sent}
        </p>
      )}
      {feedback && <FeedbackSheet screen={again ? '캘린더와 학과' : `첫 설정 · ${step === 'me' ? '학과와 학번' : '캘린더 연결'}`} onClose={() => setFeedback(false)} onSent={setSent} />}
    </>
  );

  // 처음 첫 장: 학과·학번만. 맨 위에 들어온 구글 계정 — 학교 계정이 아니면 여기서 바로 바꾼다
  if (step === 'me')
    return (
      <>
        <TopBar example={example} />
        <main className="setup first">
          {!example && user.email && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0 8px' }}>
              <p className="hint">{user.email}로 로그인했어요</p>
              <button type="button" className="btn-text quiet" disabled={busy !== null} onClick={switchAccount}>
                {busy === 'logout' ? '로그아웃하는 중' : '다른 계정으로'}
              </button>
            </div>
          )}
          {errors.account && (
            <p className="error" role="alert">
              {errors.account}
            </p>
          )}
          {stepLine}
          {profileCard}
          {errors.form && <p className="error" role="alert">{errors.form}</p>}
          {feedbackPart}
          <div className="actions">
            <button
              type="button"
              className="btn-text quiet"
              disabled={busy !== null}
              onClick={() => {
                setErrors({});
                setStep('feeds');
              }}
            >
              건너뛰기
            </button>
            <button type="button" className="btn" disabled={busy !== null} onClick={next}>
              {busy === 'me' ? '저장하는 중' : '다음'}
            </button>
          </div>
        </main>
      </>
    );

  return (
    <>
      <TopBar example={example} />
      <main className={again ? 'setup' : 'setup first'}>
        {stepLine}
        {step === 'all' && profileCard}

        <section className="card" aria-labelledby="setup-feeds">
          <div className="feeds-head">
            <h2 id="setup-feeds" tabIndex={-1}>캘린더 연결</h2>
            <span className="feeds-sub">쓰는 캘린더만 연결하면 돼요</span>
          </div>
          {gcal && (
            <p className="hint" role="status">
              {gcalBackText(gcal)}
            </p>
          )}
          <ul className="cal-links" aria-label="캘린더">
            {/* 메뉴에서 연 화면에서는 eTL · 구글 줄을 뺀다 — 메뉴에 제 줄이 따로 있다(11-28 '두 군데라 헷갈린다', 11-29 50명 점검) */}
            {!again && (
            <CalRow name="eTL" sub={etlSub} state={etlOn ? 'on' : feedOf('etl')?.stopped ? 'stopped' : null}>
              <button type="button" className={etlOn ? 'btn-line' : 'btn'} disabled={busy !== null} onClick={() => setEtlOpen(true)}>
                {etlOn ? '보기' : '연결'}
              </button>
            </CalRow>
            )}
            {!again && <GoogleRow key={gcalTurn} app={inApp()} disabled={busy !== null} />}
            {inApp() && !example && <PhoneCalendar />}
            <CalRow name="애플 캘린더" sub="아이폰 캘린더의 공개 캘린더 주소로" state={rowState('apple')}>
              <button type="button" className="btn-line" disabled={busy !== null} onClick={() => openDirect('apple')}>
                {feedOf('apple')?.set ? '관리' : '연결'}
              </button>
            </CalRow>
            <CalRow name="네이버 캘린더" sub={lines.naver?.text || '네이버 아이디 + 앱 비밀번호로(만드는 법은 연결을 누르면 나와요)'} subError={lines.naver?.ok === false} state={rowState('naver')}>
              {/* 11-23 02:28 사람 "어려워 … 어떻게든 더 쉽고 자동으로": 연결 전이면 그림 + 단추 하나 창, 연결됐으면 아래 직접 연결의 네이버 칸(바꾸기 · 끊기) */}
              <button type="button" className="btn-line" disabled={busy !== null} onClick={() => (feedOf('naver')?.set ? openDirect('naver') : setNaverOpen(true))}>
                {feedOf('naver')?.set ? '관리' : '연결'}
              </button>
            </CalRow>
          </ul>
          {naverOpen && (
            <Sheet title="네이버 캘린더 연결" onClose={() => setNaverOpen(false)}>
              <NaverConnect onFeeds={setFeeds} onLine={(l) => setLines((o) => ({ ...o, naver: l }))} onDone={() => setNaverOpen(false)} />
            </Sheet>
          )}
          {etlOpen && (
            <EtlSheet
              autoLogin={kind === 'app'}
              onClose={() => {
                setEtlOpen(false);
                afterEtl();
              }}
            />
          )}
          <details className="cal-more" open={moreShown} onToggle={(e) => {
              const open = e.currentTarget.open; // 바꾸는 함수가 돌 때는 이벤트가 비어 있어 먼저 읽어 둔다
              setMore((m) => (open ? m || 'all' : false));
            }}>
            <summary>주소나 아이디로 직접 연결</summary>
            <div className="cal-more-body">
          {showAll && (
          <button type="button" className="btn-line" disabled={busy !== null} onClick={paste} aria-describedby="feeds-paste-how">
            {busy === 'paste' ? '연결하는 중' : '복사한 주소 붙여넣기'}
          </button>
          )}
          {showAll && (
          <p className="hint" id="feeds-paste-how">
            주소를 복사해 두고 누르면 어느 캘린더인지 찾아서 연결해요
          </p>
          )}
          {errors.paste && <p className="error" role="alert">{errors.paste}</p>}
          {!feeds &&
            (feedsError ? (
              <>
                <p className="error" role="alert">
                  {feedsError}
                </p>
                <button type="button" className="btn-text" style={{ justifySelf: 'start' }} onClick={loadFeeds}>
                  다시 불러오기
                </button>
              </>
            ) : (
              <p className="hint">연결 상태를 불러오는 중</p>
            ))}
          {feeds && FEEDS.filter((feed) => showFeed(feed.key)).map((feed) => {
            const saved = feedOf(feed.key);
            const line = lines[feed.key] !== undefined ? lines[feed.key] : feedResult(saved);
            // 이미 연결한 캘린더: 빈칸을 보이지 않는다(다시 넣어야 하는 것처럼 보여서). '주소 바꾸기'를 눌러야 칸이 열린다.
            if (saved?.set && !editing[feed.key] && !errors[feed.key])
              return (
                <div className="feed" key={feed.key} role="group" aria-label={feed.label}>
                  <div className="feed-saved">
                    <span className="name">{feed.label}</span>
                    {/* 더 이상 안 열리는 주소(stopped)는 대시보드처럼 '끊김' · '다시 붙이기' */}
                    <span className={saved.stopped ? 'tag warn' : 'tag ok'}>{saved.stopped ? '끊김' : '연결됨'}</span>
                    <span className="addr">{saved.hint}</span>
                  </div>
                  {line && (
                    <p className={line.ok ? 'hint' : 'error'} role="status">
                      {line.text}
                    </p>
                  )}
                  {sure === feed.key && (
                    <p className="hint" role="status">
                      끊으면 {goneText(feed)} 다시 연결하려면 주소를 다시 복사해야 해요.
                    </p>
                  )}
                  <div className="feed-acts">
                    <button
                      type="button"
                      id={`feed-${feed.key}-change`}
                      className="btn-text quiet"
                      disabled={busy !== null}
                      onClick={() => {
                        focusTo.current = `feed-${feed.key}`;
                        setSure(null);
                        setEditing({ ...editing, [feed.key]: true });
                      }}
                    >
                      {saved.stopped ? '다시 붙이기' : '주소 바꾸기'}
                    </button>
                    <button type="button" className="btn-text quiet" disabled={busy !== null} onClick={() => remove(feed.key)}>
                      {busy === feed.key ? '끊는 중' : sure === feed.key ? '한 번 더 누르면 끊어요' : '연결 끊기'}
                    </button>
                  </div>
                </div>
              );
            return (
              <div className="feed" key={feed.key} role="group" aria-label={feed.label}>
                <div className="feed-head">
                  <label className="feed-name" htmlFor={`feed-${feed.key}`}>
                    {feed.label}
                  </label>
                  <button type="button" className="how-toggle" aria-expanded={!!howOpen[feed.key]} aria-controls={`feed-${feed.key}-how`} onClick={() => setHowOpen({ ...howOpen, [feed.key]: !howOpen[feed.key] })}>
                    찾는 법
                  </button>
                </div>
                <input
                  id={`feed-${feed.key}`}
                  className="input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck="false"
                  placeholder={saved?.set ? `${saved.stopped ? '끊김' : '연결됨'} · ${saved.hint}` : 'https:// 주소 붙여넣기'}
                  value={urls[feed.key]}
                  readOnly={busy !== null}
                  enterKeyHint="done"
                  onChange={(e) => setUrls({ ...urls, [feed.key]: e.target.value })}
                  onKeyDown={(e) => {
                    // Enter(폰 키보드의 완료 키) = 아래 '저장'. 빈칸이면 하지 않는다(첫 설정을 끝내 버리지 않게)
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && busy === null && urls[feed.key].trim()) save();
                  }}
                  aria-describedby={[howOpen[feed.key] && `feed-${feed.key}-how`, errors[feed.key] && `feed-${feed.key}-err`].filter(Boolean).join(' ') || undefined}
                  aria-invalid={errors[feed.key] ? 'true' : undefined}
                />
                {/* 붙인 바로 밑에 누를 단추(11-28 첫사용자: 붙인 뒤 무엇을 눌러야 할지 몰랐다 — 아래 '저장'은 화면 끝에 있다) */}
                {urls[feed.key].trim() && (
                  <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={busy !== null} onClick={save}>
                    {busy === 'save' ? '연결하는 중' : '연결'}
                  </button>
                )}
                <div className="how-panel" id={`feed-${feed.key}-how`} hidden={!howOpen[feed.key]}>
                  <ol>
                    {feed.steps.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ol>
                  {feed.open && (
                    <a className="feed-open" href={feed.open} target="_blank" rel="noreferrer" aria-label="주소 있는 곳 열기(새 창)">
                      주소 있는 곳 열기 ↗
                    </a>
                  )}
                </div>
                {errors[feed.key] && (
                  <p className="error" role="alert" id={`feed-${feed.key}-err`}>
                    {errors[feed.key]}
                  </p>
                )}
                {!errors[feed.key] && line && (
                  <p className={line.ok ? 'hint' : 'error'} role="status">
                    {line.text}
                  </p>
                )}
                {saved?.set && (
                  <button type="button" className="btn-text quiet" style={{ justifySelf: 'start' }} disabled={busy !== null} onClick={() => {
                      // 연결됨 보기로 돌아간다: 이 칸에 띄운 오류 · 결과 줄도 지운다(오류가 남으면 칸이 안 닫힌다)
                      focusTo.current = `feed-${feed.key}-change`;
                      setEditing({ ...editing, [feed.key]: false });
                      setUrls({ ...urls, [feed.key]: '' });
                      setErrors({ ...errors, [feed.key]: undefined });
                      setLines({ ...lines, [feed.key]: undefined });
                    }}
                  >
                    그대로 두기
                  </button>
                )}
              </div>
            );
          })}
          {/* 네이버 칸의 연결 · 끊기 결과도 다시 받기 결과와 한 곳(lines)에 — 칸 안에 따로 들면 다시 받기 결과를 가린다 */}
          <div id="feed-naver-box" tabIndex={-1} hidden={!(showAll || more === 'naver' || naverTyped)}>
            {feeds && <NaverFeed saved={feedOf('naver')} line={lines.naver !== undefined ? lines.naver : feedResult(feedOf('naver'))} onLine={(l) => setLines((o) => ({ ...o, naver: l }))} disabled={busy !== null} onFeeds={setFeeds} onTyped={setNaverTyped} />}
          </div>
          {anySaved && (
            <button type="button" className="btn-text" style={{ justifySelf: 'start' }} disabled={busy !== null} onClick={collect}>
              {busy === 'collect' ? '불러오는 중' : '지금 다시 불러오기'}
            </button>
          )}
          <p className="feeds-note">이 주소를 아는 사람은 누구나 그 일정을 볼 수 있어요. 다른 사람에게 보여 주지 마세요.</p>
          {/* 애플 · 네이버 줄에서 열면 그 칸만 보인다. 다른 캘린더는 그 칸 아래에서(11-28 첫사용자: 위에 있으면 무엇이 애플용인지 헷갈린다) */}
          {!showAll && (
            <button type="button" className="btn-text quiet" style={{ justifySelf: 'start' }} onClick={() => setMore('all')}>
              다른 캘린더도 주소로 연결
            </button>
          )}
            </div>
          </details>
        </section>

        {errors.form && <p className="error" role="alert">{errors.form}</p>}
        {!again && feedbackPart}
        <div className="actions">
          {step === 'feeds' && (
            <button
              type="button"
              className="btn-text quiet"
              style={{ marginRight: 'auto' }}
              disabled={busy !== null}
              onClick={() => {
                setErrors({}); // 캘린더 장의 저장 실패 글이 학과·학번 장에 뜨지 않게
                setStep('me');
              }}
            >
              이전
            </button>
          )}
          {secondary && (
            <button type="button" className="btn-text quiet" disabled={busy !== null} onClick={secondary.onClick}>
              {secondary.label}
            </button>
          )}
          <button type="button" className="btn" disabled={busy !== null} onClick={primary.onClick}>
            {primary.label}
          </button>
        </div>
        {/* 의견 보내기 · 계정 삭제는 메뉴에 있다 — 메뉴에서 연 화면에는 다시 두지 않는다(11-29 50명 점검) */}
      </main>
    </>
  );
}

// 캘린더 한 줄(11-23): 이름 · 연결됨 표 · 한 줄 설명 | 단추
function CalRow({ name, sub, subError = false, state, children }) {
  return (
    <li className="cal-row">
      <span className="what">
        <span className="name">
          {name}
          {state === 'on' && <span className="tag ok">연결됨</span>}
          {state === 'stopped' && <span className="tag warn">끊김</span>}
        </span>
        <span className={subError ? 'sub error' : 'sub'} role={subError ? 'alert' : undefined}>
          {sub}
        </span>
      </span>
      <span className="act">{children}</span>
    </li>
  );
}

// 구글 캘린더 줄: 연결 전이면 단추 하나로 구글 동의(웹은 화면을 옮김, 앱은 폰 브라우저 — 돌아오면 Setup이 다시 그림 gcalTurn),
// 연결됐으면 '관리' → 지금 동기화 · 끊기(GoogleSync 그대로). 비공개 주소로 읽기만 하는 길은 아래 직접 연결의 구글 칸
function GoogleRow({ app, disabled }) {
  const [st, setSt] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback(() => getGcal().then((s) => (setSt(s), setError(null)), (err) => setError(err.message || '구글 캘린더 상태를 불러오지 못했어요')), []);
  useEffect(() => {
    load();
  }, [load]);
  async function connectInApp() {
    setBusy(true);
    try {
      await gcalInApp();
    } catch (err) {
      setError(err.message || '구글 캘린더에 연결하지 못했어요. 잠시 후 다시 시도해 주세요');
    } finally {
      setBusy(false);
      load();
    }
  }
  const broken = st?.error === 'reconnect';
  const on = st?.linked && !broken;
  const ready = st?.ready && !st.example;
  const sub = error
    ? error
    : !st
      ? '연결 상태를 불러오는 중'
      : st.example
        ? '예시에서는 연결하지 않아요'
        : !st.ready
          ? '아직 준비 중이에요'
          : broken
            ? '연결이 끊겼어요. 다시 연결해 주세요'
            : on
              ? '양쪽으로 동기화하는 중 · 노션 캘린더에도 보여요'
              : '구글 동의 한 번이면 양쪽으로 동기화해요';
  const again = broken ? '다시 연결' : '연결';
  const action = on ? (
    <button type="button" className="btn-line" disabled={disabled} onClick={() => setOpen(true)}>
      관리
    </button>
  ) : !ready ? (
    <button type="button" className="btn-line" disabled>
      연결
    </button>
  ) : app ? (
    <button type="button" className="btn" disabled={disabled || busy} onClick={connectInApp}>
      {again}
    </button>
  ) : disabled ? (
    <button type="button" className="btn" disabled>
      {again}
    </button>
  ) : (
    <a className="btn" href={gcalConnectUrl()}>
      {again}
    </a>
  );
  return (
    <>
      <CalRow name="구글 캘린더" sub={sub} subError={Boolean(error) || broken} state={on ? 'on' : broken ? 'stopped' : null}>
        {action}
      </CalRow>
      {open && (
        <Sheet
          title="구글 캘린더"
          onClose={() => {
            setOpen(false);
            load();
          }}
        >
          <GoogleSync app={app} />
        </Sheet>
      )}
    </>
  );
}

// 앱에서만: 폰에 들어 있는 캘린더(구글·삼성 등)를 주소 없이 한 번에 잇는다
function PhoneCalendar() {
  const [busy, setBusy] = useState(false); // 읽는 동안 또 누르면 권한 묻기 · 서버 올리기가 겹쳐 돈다
  const [line, setLine] = useState(null); // 결과 한 줄 { ok, text }
  const [linked, setLinked] = useState(deviceLinked); // 지금 계정이 이 폰 캘린더를 가져오는 중 — 그때만 '연결 끊기'
  const [sure, setSure] = useState(false); // '한 번 더 누르면 끊어요'(네이버 · 구글 캘린더 연결 끊기와 같게)
  async function connect() {
    setBusy(true);
    setSure(false);
    setLine({ ok: true, text: '읽는 중' });
    try {
      const got = await syncDevice(true);
      setLine(
        got
          ? {
              ok: true,
              // cut: 기간 안 일정이 너무 많아 서버가 이른 것부터 3000개만 넣고 못 넣은 수(넘칠 때만, worker/2_collect_ics.js saveDeviceEvents)
              text: `폰 캘린더 일정 ${got.count}개를 넣었어요${got.same ? ` (다른 캘린더와 같은 ${got.same}개는 뺐어요)` : ''}.${got.cut ? ` 일정이 너무 많아 먼 날 일정 ${got.cut}개는 넣지 못했어요. 폰 캘린더 앱에서 쓰지 않는 캘린더를 꺼 주세요.` : ''} 앱을 열 때마다 다시 동기화해요`,
            }
          : { ok: false, text: '캘린더 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 권한에서 캘린더를 허용해 주세요' },
      );
    } catch (err) {
      // 서버 · 인터넷 글(api.js)은 그대로, 폰 캘린더 플러그인 글(영어일 수 있음)은 보이지 않는다
      setLine({ ok: false, text: (err.status || err.offline) && err.message ? err.message : '폰 캘린더를 읽지 못했어요. 잠시 후 다시 눌러 주세요' });
    } finally {
      setBusy(false);
      setLinked(deviceLinked()); // 보내다 멈춰도 이어진 것으로 적혔으면(다음에 열 때 다시 보냄) 끊기를 보인다
    }
  }
  // 끊기: 더 가져오지 않고, 가져온 폰 일정을 서버에서 뺀다(native.js stopDevice). '폰 캘린더 연결'을 다시 누르면 다시 이어진다
  async function stop() {
    if (!sure) return setSure(true);
    setBusy(true);
    setLine({ ok: true, text: '끊는 중' });
    try {
      await stopDevice();
      setLinked(false);
      setLine({ ok: true, text: '폰 캘린더에서 불러온 일정을 달력에서 뺐어요. 다시 연결하기 전에는 불러오지 않아요' });
    } catch (err) {
      setLine({ ok: false, text: (err.status || err.offline) && err.message ? err.message : '폰 캘린더를 끊지 못했어요. 잠시 후 다시 눌러 주세요' });
    } finally {
      setBusy(false);
      setSure(false);
    }
  }
  // 캘린더 한 줄(11-23): 결과 · 오류는 설명 자리에, 이어져 있으면 '다시 맞추기'와 '연결 끊기'
  return (
    <CalRow name="폰 캘린더" sub={line?.text || '이 폰 캘린더 앱(구글, 삼성 등)의 일정을 주소 없이 바로'} subError={line?.ok === false} state={linked ? 'on' : null}>
      <button type="button" className={linked ? 'btn-line' : 'btn'} disabled={busy} onClick={connect}>
        {linked ? '다시 동기화' : '연결'}
      </button>
      {linked && (
        <button type="button" className="btn-text quiet" disabled={busy} onClick={stop}>
          {sure ? '한 번 더 누르면 끊어요' : '연결 끊기'}
        </button>
      )}
    </CalRow>
  );
}
