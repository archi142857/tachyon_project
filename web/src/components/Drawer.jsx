// 서랍(사람 11-27 "트리 형태로 서랍장처럼 만들 수 있는 구조는 그렇게 바꿔"): 머리를 누르면 열리고 닫히는 묶음.
// <details> · <summary>라 키보드(Enter · Space)와 화면 읽기(펼침 · 접힘)가 따로 손대지 않아도 된다.
// group = 같은 이름끼리는 하나만 열린다(<details name>, 안 되는 옛 브라우저는 여럿 열림 — 그래도 쓸 수 있다).
// note = 머리 오른쪽 작은 상태(예: '끊김' · '연결됨'), bad면 빨갛게. open = 처음에 열어 둘지(끊긴 연결이 있을 때 등).
// onOpened = 열렸을 때(메뉴가 마지막으로 연 서랍을 기억한다)
export default function Drawer({ title, sub, note, bad = false, open = false, group, className = '', onOpened, children }) {
  return (
    <details className={className ? `drawer ${className}` : 'drawer'} name={group} open={open || undefined} onToggle={onOpened && ((e) => e.currentTarget.open && onOpened())}>
      <summary>
        <span className="drawer-title">
          {title}
          {sub && <span className="inbox-sub">{sub}</span>}
        </span>
        {note && <span className={bad ? 'menu-state bad' : 'menu-state'}>{note}</span>}
      </summary>
      <div className="drawer-body">{children}</div>
    </details>
  );
}
