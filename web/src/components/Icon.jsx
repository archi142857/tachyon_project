// 선 아이콘(24 격자, 2px, 둥근 끝). 이모지는 쓰지 않는다.
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20', // 찾기(돋보기)
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  send: 'M12 19V5M6 11l6-6 6 6',
  clip: 'M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.2-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4L15 6.9', // 사진 · 파일 넣기(클립)
  inbox: 'M4 13h4l2 3h4l2-3h4M4 13l2.5-7h11l2.5 7v6H4z',
  float: 'M3 5h18v14H3zM12 12h6v4h-6z', // 작은 창(창 안 오른쪽 아래 작은 창)
  tune: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', // 고르기(밀대 둘)
};

export default function Icon({ name, size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
