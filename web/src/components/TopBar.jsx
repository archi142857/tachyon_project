// 위 막대(첫 설정 화면): 로고 · 예시 표시. 대시보드 머리 줄은 Dashboard.jsx가 따로 그린다
import Logo from './Logo.jsx';

export default function TopBar({ example }) {
  return (
    <header className="topbar">
      <h1 className="wordmark">
        <Logo height={24} />
      </h1>
      {example && <span className="tag">예시 자료</span>}
    </header>
  );
}
