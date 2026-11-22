// 하루 동선 지도 — TT Wizard(웹 app.js의 요일 동선 지도, 안드로이드 위젯 DayMapBitmap)를 작게 옮긴 것.
// 그날 수업(장소가 캠퍼스 건물인 일정)을 시간 순서로 번호 핀, 그 사이를 걷는 길(TT Wizard route_paths.json)로 잇는다.
// 바탕 지도는 그리지 않는다(TT Wizard 바탕은 수치지형도에서 만든 층이 있어 가져오지 않음 — campus/README.md). 대신 캠퍼스 건물을 옅은 점으로.
import { buildingLabel, parseBuilding } from './campus.js';
import ROUTES_URL from './campus/route_paths.json?url';
import { isAllDay } from './layout.js';
import { kst } from './time.js';

let loading = null;
/** 길 모양 표를 처음 쓸 때 한 번만 받는다(따로 떨어진 파일, 압축 130KB). 못 받았으면 잊어서 지도를 다시 열 때 다시 받는다.
 *  import()가 아니라 fetch로 받는다 — import()가 못 받으면 vite:preloadError로 앱이 새로 열려(main.jsx) 일정 창에 쓰던 글이 사라진다 */
export function loadRoutes() {
  loading ||= fetch(ROUTES_URL)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

/** Google polyline(소수 5자리) → [[lat, lon], ...] (TT Wizard engine.js decodePolyline) */
export function decodePolyline(text) {
  const out = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < text.length) {
    const vals = [];
    for (let k = 0; k < 2; k++) {
      let shift = 0;
      let result = 0;
      let b;
      do {
        b = text.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      vals.push(result & 1 ? ~(result >> 1) : result >> 1);
    }
    lat += vals[0];
    lon += vals[1];
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}

/** a → b 길 좌표. 가는 방향 길을 먼저 찾고, 없으면 거꾸로 찾아 뒤집는다(TT Wizard engine.js routeLine). 둘 다 없으면 null */
export function routeLine(routes, a, b) {
  if (!routes || !routes.paths) return null;
  const p = routes.paths[`${a}|${b}`];
  if (p) return decodePolyline(p);
  const q = routes.paths[`${b}|${a}`];
  return q ? decodePolyline(q).reverse() : null;
}

const dayKey = (iso) => {
  const p = kst(iso);
  return `${p.y}-${p.m}-${p.d}`;
};

/**
 * 그날 들르는 캠퍼스 건물을 시간 순서로 → [{ building, label: '2·3', titles: [...], cut }].
 * 장소를 모르거나 캠퍼스 밖인 일정은 뺀다. 같은 건물이 이어지면 핀 하나에 번호를 모은다(TT Wizard '2·3').
 * 캠퍼스 밖 일정을 사이에 두면 다음 핀이 cut — 앞 핀에서 걸어오지 않았다(campus.js dayLegs처럼 거기서 끊는다). 장소 없는 일정은 그 자리.
 */
export function dayStops(events, campus, dayOfIso) {
  const key = dayKey(dayOfIso);
  const list = events
    .filter((ev) => ev && ev.start && !isAllDay(ev) && !ev.all_day && dayKey(ev.start) === key)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .map((ev) => ({ ev, building: parseBuilding(ev.place, campus) }));
  const stops = [];
  let n = 0;
  let cut = false;
  for (const x of list) {
    if (!x.building) {
      if (String(x.ev.place || '').trim()) cut = true;
      continue;
    }
    n += 1;
    const last = stops[stops.length - 1];
    if (last && last.building === x.building) {
      last.numbers.push(n);
      last.titles.push(x.ev.title);
    } else stops.push({ building: x.building, numbers: [n], titles: [x.ev.title], cut });
    cut = false;
  }
  return stops.map((s) => ({ building: s.building, label: s.numbers.join('·'), titles: s.titles, cut: s.cut }));
}

/** 그날 걷는 분 합(이어지는 핀 사이, TT Wizard 표). 모르는 쌍 · 끊긴 사이(cut)는 뺀다 */
export function dayWalk(stops, campus) {
  let sum = 0;
  for (let i = 1; i < stops.length; i++) if (!stops[i].cut) sum += campus.minutes(stops[i - 1].building, stops[i].building) || 0;
  return Math.round(sum);
}

/** 위도·경도 → 메르카토르(0~1) */
export function world(lat, lon) {
  const phi = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2];
}

const MAX_SCALE = 256 * 2 ** 18; // 핀이 한 곳뿐이어도 이보다 크게 당기지 않는다(TT Wizard 지도 최대 배율 근처)

/** 점들(메르카토르)이 w×h 캔버스에 pad만큼 비우고 들어오게 → { S, ox, oy } (화면 x = u·S − ox) */
export function fit(points, w, h, pad = 28) {
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  for (const [u, v] of points) {
    x0 = Math.min(x0, u);
    x1 = Math.max(x1, u);
    y0 = Math.min(y0, v);
    y1 = Math.max(y1, v);
  }
  const du = Math.max(x1 - x0, 1e-9);
  const dv = Math.max(y1 - y0, 1e-9);
  const S = Math.min((w - 2 * pad) / du, (h - 2 * pad) / dv, MAX_SCALE);
  return { S, ox: ((x0 + x1) / 2) * S - w / 2, oy: ((y0 + y1) / 2) * S - h / 2 };
}

/**
 * 캔버스에 그린다. colors = { bg, dot, halo, line, pin, pinText, label, font }(CSS 변수 · 글꼴에서 읽어 넘김)
 * 순서: 바탕색 → 캠퍼스 건물 점 → 길(흰 테두리 + 선) → 핀(번호)
 */
export function drawDayMap(ctx, { w, h, stops, campus, routes, allPoints, colors, ratio = 1 }) {
  const pts = stops.map((s) => campus.point(s.building)).filter(Boolean);
  const legs = [];
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].cut) continue; // 사이에 캠퍼스 밖 일정 — 걸어오지 않았으니 잇지 않는다
    const line = routeLine(routes, stops[i - 1].building, stops[i].building);
    const a = campus.point(stops[i - 1].building);
    const b = campus.point(stops[i].building);
    legs.push(line || (a && b ? [[a.lat, a.lon], [b.lat, b.lon]] : []));
  }
  const fitPts = [...pts.map((p) => world(p.lat, p.lon)), ...legs.flat().map(([la, lo]) => world(la, lo))];
  if (!fitPts.length) return;
  const { S, ox, oy } = fit(fitPts, w, h);
  const xy = (lat, lon) => {
    const [u, v] = world(lat, lon);
    return [u * S - ox, v * S - oy];
  };
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = colors.dot;
  for (const [lat, lon] of allPoints) {
    const [x, y] = xy(lat, lon);
    if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [width, color] of [
    [7, colors.halo],
    [3.5, colors.line],
  ]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const line of legs) {
      if (line.length < 2) continue;
      ctx.beginPath();
      line.forEach(([lat, lon], i) => {
        const [x, y] = xy(lat, lon);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 12px ${colors.font || 'sans-serif'}`;
  // 같은 건물에 다시 가면(500동 → 43-1동 → 500동) 핀 하나에 번호를 모은다('1·3'). 따로 그리면 뒤 핀이 앞 핀을 가린다
  const pins = new Map();
  for (const s of stops) pins.set(s.building, pins.has(s.building) ? `${pins.get(s.building)}·${s.label}` : s.label);
  pins.forEach((label, building) => {
    const p = campus.point(building);
    if (!p) return;
    const [x, y] = xy(p.lat, p.lon);
    const r = Math.max(11, ctx.measureText(label).width / 2 + 6);
    ctx.beginPath();
    ctx.arc(x, y, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = colors.halo;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = colors.pin;
    ctx.fill();
    ctx.fillStyle = colors.pinText;
    ctx.fillText(label, x, y + 0.5);
    ctx.fillStyle = colors.label;
    ctx.font = `500 11px ${colors.font || 'sans-serif'}`;
    ctx.fillText(buildingLabel(building), x, y + r + 9);
    ctx.font = `700 12px ${colors.font || 'sans-serif'}`;
  });
}

/** 화면 읽기용 한 줄: '오늘 동선: 1 500동 → 2 43-1동 → 3 301동, 걷기 24분' */
export function routeSummary(stops, campus) {
  return `${stops.map((s) => `${s.label} ${buildingLabel(s.building)}`).join(' → ')}, 걷기 ${dayWalk(stops, campus)}분`;
}
