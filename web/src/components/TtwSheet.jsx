// TT Wizard 시간표(11-11 사람 "가능하면 TT Wizard랑 연동", 컨셉): TT Wizard의 시간표 링크를 붙여 넣으면 이번 학기 수업을 달력에 넣고,
// 반대로 Tachyon의 수업을 TT Wizard에서 연다(그 학기 편람으로 걷는 길·지각 확인). 서버는 worker/9_etl.js + worker/ttwizard.js.
// TT Wizard의 'Tachyon으로 보내기'(…/#ttw=…)로 들어오면 initialLink에 그 글이 온다.
import { useEffect, useRef, useState } from 'react';
import * as api from '../api.js';
import { openOutside } from '../native.js';
import { hm } from '../slots.js';
import { dateInput } from '../time.js';
import Drawer from './Drawer.jsx';
import Sheet from './Sheet.jsx';

// [{ day, start, end, place }] → '월·수 10:00–11:15 · 26동 101' (같은 시각·장소끼리 묶는다)
function timesText(times) {
  const groups = new Map();
  for (const t of times) {
    const key = `${t.start}-${t.end}-${t.place || ''}`;
    groups.set(key, { ...t, days: [...(groups.get(key)?.days || []), t.day] });
  }
  return [...groups.values()].map((g) => `${g.days.join('·')} ${hm(g.start)}–${hm(g.end)}${g.place ? ` · ${g.place}` : ''}`).join(', ');
}

export default function TtwSheet({ initialLink, onClose, onSaved }) {
  const [link, setLink] = useState(initialLink || '');
  const [preview, setPreview] = useState(null); // 살펴본 결과 + 살펴본 링크(link) — 넣기는 이 링크로
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false); // 넣는 동안은 창을 닫지 않는다 — 늦게 온 결과가 그사이 연 다른 창을 닫지 않게(TidySheet와 같게)
  const [error, setError] = useState(null);
  const [out, setOut] = useState(null); // 내보내기 결과 { text, link }
  const [outBusy, setOutBusy] = useState(false); // 내보내기는 위 불러오기 · 넣기와 따로
  const [outError, setOutError] = useState(null);
  const asked = useRef(null); // 지금 살펴보는 링크. 칸을 고치면 비워서 늦게 온 옛 응답을 버린다
  const field = useRef(null);
  const head = useRef(null);

  async function look(value = link) {
    const v = value.trim();
    if (!v || busy) return;
    asked.current = v;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const p = await api.ttwizardPreview(v);
      if (asked.current === v) setPreview({ ...p, link: v });
    } catch (e) {
      if (asked.current === v) setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // 미리 보기가 오면 누른 '시간표 불러오기'가 사라진다 → 미리 보기 첫 줄로 초점
  useEffect(() => {
    if (preview) head.current?.focus();
  }, [preview]);

  // TT Wizard에서 보내 온 링크면 바로 살펴본다
  useEffect(() => {
    if (initialLink) look(initialLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    setBusy(true);
    setSaving(true);
    setError(null);
    try {
      const r = await api.ttwizardSave(preview.link);
      onSaved(r);
    } catch (e) {
      setError(e.message);
      setBusy(false);
      setSaving(false);
    }
  }

  async function exportLink() {
    setOutBusy(true);
    setOutError(null);
    setOut(null);
    try {
      const r = await api.ttwizardExport();
      openOutside(r.link); // 응답을 기다린 뒤라 브라우저가 새 창을 막을 수 있다(막혀도 알 수 없음) → 아래 링크로도 연다
      const unmatched = r.count > r.matched ? ` (수강편람에서 찾지 못한 ${r.count - r.matched}개는 ‘직접 넣은 일정’으로)` : '';
      setOut({ link: r.link, text: `수업 ${r.count}개를 TT Wizard 링크에 담았어요${unmatched}. 새 창이 안 열렸으면 ‘TT Wizard 열기’를 눌러 주세요` });
    } catch (e) {
      setOutError(e.message);
    } finally {
      setOutBusy(false);
    }
  }

  const missing = preview ? preview.classes.filter((c) => !c.times.length) : [];
  return (
    <Sheet title="TT Wizard 시간표" onClose={saving ? () => {} : onClose}>
      <p className="hint">TT Wizard에서 만든 시간표를 달력에 넣어요. TT Wizard에서 공유 → 링크 복사를 누른 뒤 여기서 ‘붙여넣기’를 눌러 주세요.</p>
      {/* 11-29 50명 점검: TT Wizard를 여는 길도, 붙여넣기 단추도 없어 앱을 오가며 칸을 길게 눌러야 했다 */}
      <div className="sheet-actions">
        <a className="btn-line" href="https://archi142857.github.io/tt-wizard/" target="_blank" rel="noopener noreferrer">
          TT Wizard 열기 ↗
        </a>
        {navigator.clipboard?.readText && (
          <button
            type="button"
            className="btn-line"
            disabled={busy}
            onClick={() =>
              navigator.clipboard.readText().then(
                (t) => t.trim() && (setLink(t.trim()), look(t)),
                () => setError('붙여넣지 못했어요. 칸을 길게 눌러 붙여 넣어 주세요'),
              )
            }
          >
            붙여넣기
          </button>
        )}
      </div>
      <label className="field">
        <span>TT Wizard 시간표 링크</span>
        <input
          ref={field}
          className="input"
          value={link}
          placeholder="여기에 시간표 링크 붙여넣기"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setLink(e.target.value);
            setPreview(null);
            asked.current = null;
          }}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && look()}
        />
      </label>
      {!preview && (
        <div className="sheet-actions">
          <button type="button" className="btn" disabled={busy || !link.trim()} onClick={() => look()}>
            {busy ? '읽는 중' : '시간표 불러오기'}
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {preview && (
        <>
          <p ref={head} tabIndex={-1} className="setup-intro num">
            {preview.sem.replace(/^(\d{4})-(\d)$/, '$1년 $2학기')} {preview.title && `‘${preview.title}’`} · 수업 {preview.classes.length - missing.length}개
          </p>
          <ul className="ttw-list">
            {preview.classes.map((c, i) => (
              <li key={i} className={c.times.length ? undefined : 'none'}>
                <span className="ttw-title">{c.title}</span>
                <span className="hint num">{c.times.length ? timesText(c.times) : '수강편람에 없어서 시각을 몰라 넣지 않아요'}</span>
              </li>
            ))}
          </ul>
          <p className="hint num">
            {/* 개강 전이면 서버가 from = 개강일(worker/9_etl.js ttwizardImport) */}
            {preview.from > dateInput(new Date()) ? `${preview.from.slice(5).replace('-', '/')}(개강)부터` : '오늘부터'} 학기 끝({preview.until.slice(5).replace('-', '/')})까지 매주 넣어요.
            {preview.replaces > 0 && ` 달력에 있는 앞으로의 수업 ${preview.replaces}칸(전에 넣은 시간표와 eTL 수업)은 이 시간표로 바뀌어요.`}
          </p>
          <div className="sheet-actions">
            <button
              type="button"
              className="btn-text quiet"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                field.current?.focus(); // 이 단추가 사라지므로 링크 칸으로
              }}
            >
              링크 다시 넣기
            </button>
            <button type="button" className="btn" disabled={busy || preview.classes.length === missing.length} onClick={save}>
              {busy ? '넣는 중' : '달력에 넣기'}
            </button>
          </div>
        </>
      )}

      {/* 11-27 간소화(사람 "서랍장처럼"): 이 창의 일은 '시간표 불러오기'. TT Wizard에서 거꾸로 열기 · 졸업 요건은 한 서랍에 접어 둔다 */}
      <div className="drawers sheet-drawers">
        <Drawer title="TT Wizard에서 더 보기">
          <div className="ttw-out">
            <p className="hint">반대로, 달력의 수업을 TT Wizard로 보내 걷는 길과 지각을 볼 수 있어요.</p>
            <button type="button" className="btn-line" disabled={outBusy} onClick={exportLink}>
              {outBusy ? '여는 중' : 'TT Wizard에서 열기'}
            </button>
            {outError && (
              <p className="error" role="alert">
                {outError}
              </p>
            )}
            {out && (
              <>
                <p className="hint" role="status">
                  {out.text}
                </p>
                <a className="btn-line" href={out.link} target="_blank" rel="noopener noreferrer">
                  TT Wizard 열기
                </a>
              </>
            )}
          </div>

          {/* 졸업 요건 미리 보기(11-19 사람 "졸업요건 … TT Wizard에 조사되었을 텐데 … 필요한 기능은 똑같이 써도 되고"):
              TT Wizard의 '졸업 요건' 탭(157과정 · 2019~2026학번, 학교 공개 문서 기반)으로 바로. 그 탭은 TT Wizard에서 학과 · 학번을 켜야 보인다 */}
          <div className="ttw-out">
            <p className="hint">졸업 요건 미리 보기도 TT Wizard에 있어요. 학과와 학번을 고르면 학기마다 수강한 과목으로 남은 요건과 다음 학기 추천을 볼 수 있어요. 학교의 공식 졸업 사정은 아니에요.</p>
            <a className="btn-line" href="https://archi142857.github.io/tt-wizard/#tab=grad" target="_blank" rel="noopener noreferrer">
              TT Wizard 졸업 요건 열기
            </a>
          </div>
        </Drawer>
      </div>
    </Sheet>
  );
}
