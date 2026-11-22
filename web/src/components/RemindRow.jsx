// 리마인드 켜기(11-16 사람 "모든 일정에 넣지는 말고 하고 싶은 일정에만 · 할 일이나 일정 모두 · 메모 팝업에서 바로 할지 말지").
// 기본은 꺼짐. 켜면 시작(할 일은 마감) 몇 분 전 — value = 분(null = 안 함, 서버 events·tasks.remind).
// 알림은 안드로이드 앱이 폰에서 띄운다(native.js planReminders ← 서버 GET /api/reminders). 브라우저만 쓰면 안 온다.
import { useEffect, useState } from 'react';
import { canMorning, inApp, notifyState } from '../native.js';

const CHOICES = [0, 10, 30, 60, 180, 1440];
const ahead = (m) => (m === 1440 ? '하루 전' : m >= 60 && m % 60 === 0 ? `${m / 60}시간 전` : `${m}분 전`);
const RELEASES_URL = 'https://github.com/archi142857/snu_second_brain_project/releases'; // 새 앱(tachyon.apk)을 받는 곳(EtlSheet와 같게)

export default function RemindRow({ value, onChange, task = false, allDay = false, noDue = false }) {
  const what = task ? '마감' : '시작';
  const on = value != null;
  // 폰이 알림을 막아 두었으면 켜도 울리지 않으니 말한다(내 설정과 같은 글). 앱은 막힌 폰에 다시 묻지 않는다(native.js)
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    if (on && !noDue && canMorning()) notifyState().then((d) => setDenied(d === 'denied'), () => null);
  }, [on, noDue]);
  if (noDue) return <p className="hint popup-move">알림은 마감을 정하면 켤 수 있어요.</p>;
  return (
    <div className="hint popup-move remind-row">
      <label className="remind-on">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? (task ? 60 : 30) : null)} />
        <span>알림</span>
      </label>
      {on && (
        <select className="input remind-when" aria-label="언제 알릴까요" value={value} onChange={(e) => onChange(Number(e.target.value))}>
          {/* AI 앱 · 서버가 넣은 고르기 칸 밖 값(15분 등)도 한 줄로 — 없으면 첫 줄 '시각에'로 잘못 보였음 */}
          {(CHOICES.includes(value) ? CHOICES : [...CHOICES, value].sort((a, b) => a - b)).map((m) => (
            <option key={m} value={m}>
              {m ? `${what} ${ahead(m)}` : `${what} 시각에`}
            </option>
          ))}
        </select>
      )}
      {on && allDay && <small>{task ? '날짜만 있는 마감은 그날 아침 9시 기준이에요.' : '종일 일정은 그날 아침 9시 기준이에요.'}</small>}
      {on && !canMorning() && (
        <small>
          {inApp() ? (
            <>
              지금 앱을 지우고 새 앱(
              <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
                Releases
              </a>
              의 tachyon.apk)을 깔면 알림이 와요.
            </>
          ) : (
            '알림은 Tachyon 앱이 깔린 폰에서 와요. 폰에서 앱을 한 번 열면 알림이 잡혀요.'
          )}
        </small>
      )}
      {on && denied && <small>알림 권한이 꺼져 있어요. 폰 설정 → 앱 → Tachyon → 알림에서 켜 주세요.</small>}
    </div>
  );
}
