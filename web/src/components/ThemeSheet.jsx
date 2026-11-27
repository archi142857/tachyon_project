// 테마 고르기 · 새 테마 가져오기(메뉴 → 테마). 기능과 자리는 그대로, 색 · 글꼴 · 움직임이 바뀐다(themes.js).
// 테마(사람 11-13 01:15 · 02:47): 바우하우스 · 입자(밤 · 낮을 고름, 머리 줄 해 · 달 단추와 같음) · 그림 테마 셋(태양계 · 오선지 · 뉴모피즘).
import { useCallback, useState } from 'react';
import { ART_THEMES, DEFAULT, MAX_MINE, PARTICLE, currentTheme, loadThemes, parseTheme, saveThemes, switchTheme, themeText } from '../themes.js';
import Drawer from './Drawer.jsx';
import Sheet from './Sheet.jsx';
import Snackbar from './Snackbar.jsx';

// 색 견본: 바탕 위에 카드 · 강조 · 수업 색
const Swatch = (props) => (
  <span className="swatch" aria-hidden="true" {...props}>
    <i />
    <i />
    <i />
  </span>
);

export default function ThemeSheet({ onClose }) {
  const [mine, setMine] = useState(loadThemes);
  const [now, setNow] = useState(currentTheme);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [gone, setGone] = useState(null); // 방금 지운 테마 { theme, at(목록 자리), was(쓰던 것) } — 이 기기에만 있던 것이라 [되돌리기]를 준다
  const [refill, setRefill] = useState(null); // 쓴 글이 있을 때 '지금 값 채우기'를 한 번 누른 그 글(한 번 더 눌러야 덮는다)

  const use = (name, list = mine) => {
    setNow(switchTheme(name, list)); // 바우하우스 ↔ 입자는 로딩 화면을 덮고 바꾼다
    setNote(`'${name}' 테마로 바꿨어요`); // 늘 있는 안내 칸(role=status)이 알린다 — 덮개는 꾸밈(aria-hidden)이라. 가져오기는 바꾼 뒤에 새로 적는다
  };
  function keep(list) {
    saveThemes(list);
    setMine(list);
  }

  function add() {
    try {
      const { dropped, ...theme } = parseTheme(text);
      const replaced = mine.some((t) => t.name === theme.name); // 이름이 같은 테마는 새 값으로 바꾼다 — 말없이 덮지 않게 알린다
      const list = [...mine.filter((t) => t.name !== theme.name), theme];
      if (list.length > MAX_MINE) throw new Error(`가져온 테마는 ${MAX_MINE}개까지 둘 수 있어요. 안 쓰는 것을 지워 주세요`);
      keep(list);
      use(theme.name, list);
      setText('');
      setError('');
      setNote(`${replaced ? `이름이 같은 '${theme.name}' 테마를 새 값으로 바꿨어요.` : `'${theme.name}' 테마를 넣고 바꿨어요.`}${dropped ? ` 모르는 값 ${dropped}개는 뺐어요.` : ''}`);
    } catch (e) {
      setError(e.message);
      setNote('');
    }
  }

  function remove(theme) {
    const list = mine.filter((t) => t.name !== theme.name);
    keep(list);
    if (now === theme.name) use(DEFAULT, list);
    setGone({ theme, at: mine.indexOf(theme), was: now === theme.name });
  }

  // 되돌리기는 원래 자리로. useCallback: 그릴 때마다 새 함수를 주면 알림 막대가 시간을 처음부터 다시 잰다(글을 치는 동안 안 사라짐)
  const undo = useCallback(() => {
    const list = mine.filter((t) => t.name !== gone.theme.name);
    list.splice(gone.at, 0, gone.theme);
    keep(list);
    if (gone.was) use(gone.theme.name, list);
  }, [gone, mine]);
  const dismiss = useCallback(() => setGone(null), []);

  return (
    <Sheet title="테마" onClose={onClose}>
      <div className="theme-list">
        <button type="button" className="theme" aria-pressed={now === DEFAULT} onClick={() => use(DEFAULT)}>
          <Swatch data-theme={DEFAULT} />
          {DEFAULT}
          <span className="tag">기본</span>
        </button>
        <div className="theme-row">
          <button type="button" className="theme" aria-pressed={now === PARTICLE.night || now === PARTICLE.day} onClick={() => use(now === PARTICLE.day ? PARTICLE.day : PARTICLE.night)}>
            <Swatch data-theme={now === PARTICLE.day ? PARTICLE.day : PARTICLE.night} />
            입자
          </button>
          <span className="seg" role="group" aria-label="입자 밤 · 낮">
            <button type="button" aria-pressed={now === PARTICLE.night} onClick={() => use(PARTICLE.night)}>
              밤
            </button>
            <button type="button" aria-pressed={now === PARTICLE.day} onClick={() => use(PARTICLE.day)}>
              낮
            </button>
          </span>
        </div>
        {ART_THEMES.map((name) => (
          <button key={name} type="button" className="theme" aria-pressed={now === name} onClick={() => use(name)}>
            <Swatch data-theme={name} />
            {name}
          </button>
        ))}
        {mine.map((t) => (
          <div key={t.name} className="theme-row">
            <button type="button" className="theme" aria-pressed={now === t.name} onClick={() => use(t.name)}>
              <Swatch data-theme={DEFAULT} style={t.vars} />
              {t.name}
              <span className="tag">가져옴</span>
            </button>
            <button type="button" className="btn-text danger" aria-label={`${t.name} 테마 지우기`} onClick={() => remove(t)}>
              지우기
            </button>
          </div>
        ))}
      </div>
      {/* 11-27 간소화(사람 "서랍장처럼"): 테마 코드 붙여 넣기는 드물게 써서 접어 둔다 */}
      <div className="drawers sheet-drawers">
        <Drawer title="새 테마 가져오기">
          <label className="field">
            <span>테마 코드</span>
            <textarea
              className="input theme-text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(''); // 고치기 시작하면 지난 가져오기 오류는 지운다
              }}
              placeholder={'{ "name": "내 테마", "dark": false, "vars": { "--bg": "#ffffff", "--accent": "#0b57d0" } }'}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {/* 안내 칸은 늘 두고 글만 바꾼다(빈 글이면 sr-only라 자리를 안 차지함): 글째 새로 생긴 role=status는 화면 낭독기가 못 읽을 때가 많다 */}
          <p className={note ? 'hint' : 'sr-only'} role="status">
            {note}
          </p>
          <p className="hint">테마 코드는 이름과 색 값을 적은 짧은 글이에요. ‘지금 값 채우기’로 본을 받아 색만 고쳐도 돼요. 가져온 테마는 이 기기에만 저장돼요.</p>
          <div className="sheet-actions">
            {/* 칸 글이 지금 값과 같으면 묻지 않고, 덮어쓴 뒤에는 단추 이름을 되돌린다 */}
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                const fresh = themeText();
                if (text.trim() && text !== fresh && refill !== text) return setRefill(text);
                setText(fresh);
                setRefill(null);
                setError('');
                setNote('');
              }}
            >
              {text.trim() && refill === text ? '한 번 더 누르면 덮어써요' : '지금 값 채우기'}
            </button>
            <button type="button" className="btn" disabled={!text.trim()} onClick={add}>
              가져오기
            </button>
          </div>
        </Drawer>
      </div>
      {gone && <Snackbar text={`'${gone.theme.name}' 테마를 지웠어요`} actionLabel="되돌리기" onAction={undo} onDone={dismiss} />}
    </Sheet>
  );
}
