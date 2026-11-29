// AI 에이전트 연결(11-19 사람 "타키온이 정리해둔 항목들을 클로드, gpt, gemini가 읽고 답변"): 주소 하나를 AI 앱에 넣으면
// 그 앱이 Tachyon 허락 화면을 띄우고, 허락하면 일정·빈 시간·할 일·eTL·브리핑·메모를 읽고 일정·할 일을 넣는다(worker/13_mcp.js).
// 원터치(11-20 사람 "이것도 원터치로" · "명령을 바로 붙여넣는 화면으로 연결해줘야지"): 앱마다 단추 하나로 '넣는 화면'까지 간다(11-20 각 공식 문서 확인).
//   Claude = 주소를 미리 채운 '사용자 지정 커넥터 추가' 창(claude.com/docs/connectors/building/directory-vs-custom).
//     Claude 계정으로 로그인한 Claude Code에도 이 커넥터가 저절로 들어간다(code.claude.com/docs/en/mcp 'Use MCP servers from claude.ai')
//   Claude Code = 명령이 채워진 Claude Code를 연다: 터미널 claude-cli://open?q= (code.claude.com/docs/en/deep-links) · VS Code 탭 vscode://anthropic.claude-code/open?prompt=
//     채운 글 = 명령을 실행해 달라는 부탁(+ 명령) → Enter 한 번에 추가 + 로그인(claude mcp login). '!'(셸 모드)는 미리 채우면 모드가 안 바뀌어서(11-20 이 노트북에서 열어 봄) 말로 부탁한다
//   ChatGPT = chatgpt.com/plugins(+ → Add custom MCP server, developers.openai.com/plugins/deploy/connect-chatgpt) · Gemini = gemini.google.com/devmode
//     (+ Create new → MCP Server URL, developers.google.com/connected-apps/mcp/dev-mode/usage) — 둘 다 주소를 채우는 링크가 없어 주소를 복사해 두고 그 화면을 연다.
//   Gemini CLI는 2026-05 Antigravity CLI로 넘어가며 명령이 바뀌어 뺐다(웹 Gemini로).
// 연결된 앱은 여기서 끊는다(끊으면 그 앱의 토큰이 바로 안 먹는다).
import { useEffect, useState } from 'react';
import { getAiLinks, unlinkAi } from '../api.js';
import { inApp } from '../native.js';
import { shortDate } from '../time.js';
import Drawer from './Drawer.jsx';
import Sheet from './Sheet.jsx';

export const claudeLink = (mcp) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Tachyon&connectorUrl=${encodeURIComponent(mcp)}`;
export const claudeCodeCommand = (mcp) => `claude mcp add --transport http --scope user tachyon ${mcp} && claude mcp login tachyon`;
export const claudeCodePrompt = (mcp) => `Tachyon(내 일정과 할 일 앱)을 MCP 서버로 연결해 줘. 이 명령을 실행하고, 브라우저에 Tachyon 허락 창이 뜨면 내가 허락할 때까지 기다려 줘:\n${claudeCodeCommand(mcp)}`;
export const claudeCodeLinks = (mcp) => {
  const q = encodeURIComponent(claudeCodePrompt(mcp));
  return { terminal: `claude-cli://open?q=${q}`, vscode: `vscode://anthropic.claude-code/open?prompt=${q}` };
};
const CHATGPT = 'https://chatgpt.com/plugins';
const GEMINI = 'https://gemini.google.com/devmode';

export default function AiSheet({ onClose }) {
  const [st, setSt] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
  const [sure, setSure] = useState(null); // '한 번 더 누르면 끊어요'를 보이는 연결 id
  const fine = window.matchMedia?.('(pointer: fine)')?.matches; // 마우스로 쓰는 컴퓨터(길게 누르기가 없다)
  const pc = !inApp() && fine; // Claude Code(터미널 · VS Code) 링크는 컴퓨터에서만 열린다
  const off = !st || st.ready === false || !!st.example; // 못 받았거나 · 서버 준비 전 · 예시면 연결 단추를 막는다

  const load = () =>
    getAiLinks()
      .then((r) => {
        setSt(r);
        setNote((n) => (n?.at === 'top' ? null : n)); // 다시 불러오기에 성공하면 위 실패 글을 지운다
      })
      .catch((err) => setNote({ at: 'top', text: err.message || 'AI 앱 연결 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요', bad: true }));
  useEffect(() => {
    load();
  }, []);

  // at = 알림을 띄울 줄(top · code · chatgpt · gemini · url · links), bad = 실패 글
  async function copy(text, at, done) {
    try {
      await navigator.clipboard.writeText(text);
      setNote({ at, text: done });
    } catch {
      setNote({ at, text: `복사하지 못했어요. ${fine ? '아래 글을 눌러 고른 뒤 Ctrl+C(맥은 ⌘+C)로' : '길게 눌러'} 복사해 주세요:`, code: text, bad: true });
    }
  }
  const said = (at) =>
    note?.at === at &&
    (note.bad ? (
      // 실패 글은 빨간 '!'로 바로 읽어 준다. 서랍 안(한 줄 격자)에서도 한 줄 전체를 쓴다
      <p className="error" role="alert" style={{ gridColumn: '1 / -1' }}>
        <span>
          {note.text}
          {note.code && <code style={{ display: 'block', userSelect: 'all', overflowWrap: 'anywhere' }}>{note.code}</code>}
        </span>
      </p>
    ) : (
      <p className="hint" role="status" style={{ color: 'var(--accent-text)' }}>
        {note.text}
      </p>
    ));

  async function unlink(link) {
    setBusy(link.id);
    try {
      await unlinkAi(link.id);
      setNote({ at: 'links', text: `${link.client} 연결을 끊었어요` });
      // 목록을 다시 받지 않고 끊은 줄만 뺀다 — 다시 받기가 실패해도 '끊었어요'가 덮이거나 끊은 앱이 남지 않게
      setSt((s) => ({ ...s, links: s.links.filter((l) => l.id !== link.id) }));
    } catch (err) {
      setNote({ at: 'links', text: err.message || `${link.client} 연결을 끊지 못했어요. 잠시 후 다시 시도해 주세요`, bad: true });
    } finally {
      setBusy(null);
      setSure(null);
    }
  }

  return (
    <Sheet title="AI 앱 연결" onClose={onClose}>
      <div className="form-grid">
        <p className="hint" style={{ fontSize: 15, lineHeight: '22px', color: 'var(--text)' }}>
          Claude, ChatGPT, Gemini 같은 AI 앱이 내 일정, 빈 시간, 할 일, eTL 공지와 강의자료, 오늘 브리핑, 메모를 읽고 일정과 할 일을 넣을 수 있어요. 과목마다 공부방(AI 앱이 강의자료로 문제를 내는 대화)을 열면 시험 범위의 강의자료로 문제를 내요. 예: “이번 주에 2시간 비는 때를 찾아서 스터디 넣어 줘”, “공부방 열어 줘”
        </p>
        {said('top')}
        {!st && note?.at === 'top' && (
          <button type="button" className="btn-text" style={{ justifySelf: 'start' }} onClick={load}>
            다시 불러오기
          </button>
        )}
        {st?.ready === false && <p className="hint">AI 앱 연결은 아직 준비 중이에요</p>}
        {st?.example && <p className="hint">예시에서는 AI 앱을 연결하지 않아요. 로그인한 뒤 연결해 주세요.</p>}
        {said('links')}
        {st?.links?.length > 0 && (
          <>
            <p className="hint" role="heading" aria-level={3} style={{ color: 'var(--text)', fontWeight: 700, marginTop: 8 }}>연결된 앱</p>
            {/* 메뉴 줄(.menu-list) 모양이 끊기 단추에 걸리지 않게 그냥 줄로 */}
            <div style={{ display: 'grid' }}>
              {st.links.map((link) => (
                <div key={link.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {link.client}
                    <span className="hint" style={{ display: 'block' }}>
                      {link.host} · {shortDate(link.created_at)} 연결{link.used_at && link.used_at !== link.created_at ? ` · ${shortDate(link.used_at)}에 마지막 접속` : ''}
                    </span>
                  </span>
                  {/* 끊으면 그 앱에서 처음부터 다시 이어야 해서 eTL · 구글 끊기처럼 두 번 누른다. 끊는 동안은 모든 끊기를 막는다 */}
                  <button
                    type="button"
                    className="btn-text danger"
                    disabled={busy !== null}
                    aria-label={sure === link.id ? undefined : `${link.client} 연결 끊기`}
                    onClick={() => (sure === link.id ? unlink(link) : setSure(link.id))}
                  >
                    {sure === link.id ? '한 번 더 누르면 끊어요' : '끊기'}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        {/* 11-27 간소화(사람 "서랍장처럼"): 앱마다 서랍 하나 — 한 번에 하나만 열려 창이 짧다. 처음엔 Claude만 열어 둔다 */}
        <div className="drawers ai-drawers">
          <Drawer title="Claude" group="ai" open>
            <a className="btn" href={off ? undefined : claudeLink(st.mcp)} target="_blank" rel="noopener noreferrer" aria-disabled={off}>
              Claude에 연결
            </a>
            <p className="hint">주소가 채워진 커넥터 추가 창이 열려요. ‘추가’와 ‘연결’을 누르고 Tachyon에서 ‘허락’을 누르면 돼요. 한 번 연결하면 데스크톱 앱, 폰 앱, Claude Code(Claude 계정으로 로그인)에서도 쓸 수 있어요. 무료 요금제는 커넥터를 1개까지 쓸 수 있고, Team과 Enterprise는 관리자가 추가해요.</p>
          </Drawer>
          <Drawer title="Claude Code" group="ai">
            <span className="ai-btns">
              {pc && (
                <>
                  <a className="btn-line" href={off ? undefined : claudeCodeLinks(st.mcp).terminal} aria-disabled={off}>
                    터미널에서
                  </a>
                  <a className="btn-line" href={off ? undefined : claudeCodeLinks(st.mcp).vscode} aria-disabled={off}>
                    VS Code에서
                  </a>
                </>
              )}
              <button type="button" className="btn-line" disabled={off} onClick={() => copy(claudeCodeCommand(st.mcp), 'code', '명령을 복사했어요. 터미널에 붙여 넣어 주세요')}>
                명령만 복사
              </button>
            </span>
            <p className="hint">
              {pc
                ? '부탁이 채워진 Claude Code가 열려요. Enter를 한 번 누르면 연결하고 Tachyon ‘허락’ 창이 떠요. 터미널에서 처음 쓰면 폴더를 믿을지 묻는 질문에 Yes를 골라요. Claude 계정으로 로그인해 쓰면 ‘Claude에 연결’만 해도 돼요. 창이 안 열리면 Claude Code에 아무 말이나 한 번 보낸 뒤 다시 눌러 주세요.'
                : 'Claude Code는 컴퓨터에서 이 창을 열어 연결해요. Claude 계정으로 로그인해 쓰면 ‘Claude에 연결’만 해도 돼요.'}
            </p>
            {said('code')}
          </Drawer>
          <Drawer title="ChatGPT" group="ai">
            <a className="btn-line" href={off ? undefined : CHATGPT} target="_blank" rel="noopener noreferrer" aria-disabled={off} onClick={() => st && copy(st.mcp, 'chatgpt', '주소를 복사했어요. 열린 화면에서 + → Add custom MCP server → 붙여 넣기')}>
              주소 복사하고 열기
            </a>
            <p className="hint">주소를 복사하고 ChatGPT 플러그인 화면을 열어요. + → Add custom MCP server를 누르고 Connection 칸에 붙여 넣은 뒤, 인증은 OAuth를 고르고 Tachyon에서 ‘허락’을 눌러요. ChatGPT는 주소를 채워 주는 링크가 없어요. 학교 ChatGPT Edu는 관리자 설정에 따라 막혀 있을 수 있어요.</p>
            {said('chatgpt')}
          </Drawer>
          <Drawer title="Gemini" group="ai">
            <a className="btn-line" href={off ? undefined : GEMINI} target="_blank" rel="noopener noreferrer" aria-disabled={off} onClick={() => st && copy(st.mcp, 'gemini', '주소를 복사했어요. 열린 화면에서 + Create new → MCP Server URL에 붙여 넣기')}>
              주소 복사하고 열기
            </a>
            <p className="hint">주소를 복사하고 Gemini 개발자 모드를 열어요. + Create new → MCP Server URL 칸에 붙여 넣고 Tachyon에서 ‘허락’을 눌러요. Gemini도 주소를 채워 주는 링크가 없어요.</p>
            {said('gemini')}
          </Drawer>
          <Drawer title="다른 앱" group="ai">
            <div className="field">
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span id="ai-url-name">다른 앱은 이 주소를 넣어요{st?.example ? ' (예시)' : ''}</span>
                <button type="button" className="btn-text" disabled={off} onClick={() => copy(st.mcp, 'url', '주소를 복사했어요')}>
                  주소 복사
                </button>
              </span>
              <input className="input" readOnly aria-labelledby="ai-url-name" value={st?.mcp || ''} onFocus={(e) => e.target.select()} />
            </div>
            {said('url')}
          </Drawer>
        </div>
        <p className="hint">연결하면 Tachyon 허락 화면이 떠요. 허락하면 AI 앱이 부를 때마다 필요한 내용이 그 앱의 대화로 가요. AI 앱은 일정과 할 일을 넣기만 하고, 고치거나 삭제하지는 못해요. 공부방의 시험 범위, 개념 지도, 문제 결과는 그 AI 앱이 적어요.</p>
      </div>
    </Sheet>
  );
}
