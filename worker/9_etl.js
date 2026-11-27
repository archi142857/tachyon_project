// 9. eTL API (11-10 사람 지시 "eTL은 알아서 해봐"로 컨셉 세션이 만듦. 약속은 다른 번호 파일과 같다 — worker/index.js 머리말)
//
// 학생이 eTL(myetl.snu.ac.kr = Canvas)에서 직접 만든 '개인 액세스 토큰'으로 이번 학기 강의의 과제·공지·강의자료·과목 일정을 가져온다. 연결은 선택.
//
//   GET    /api/etl           연결 상태 { ok, connected, last_ok_at, last_error, dead, counts: {notice, file} }. 토큰은 돌려주지 않는다.
//   PUT    /api/etl           {"token": "…"} → 모양을 먼저 보고(비밀번호처럼 짧거나 띄어쓰기가 있으면 eTL에 보내지도 않음),
//                             eTL /users/self가 200일 때만 잠가 저장하고 바로 한 번 받는다. eTL 캘린더 주소가 없으면
//                             /users/self/profile의 calendar.ics로 같이 넣는다(응답 calendar: { ok, saved, count } | null, 11-20). 다시 연결은 1분에 한 번(그 안이면 429).
//   DELETE /api/etl           연결 끊기: 토큰, 공지·강의자료 목록, eTL API로 넣은 수업 시간표 · 과목 일정(ext_id api-…)을 지운다(살아 있는 eTL ICS 주소가 없으면 과제도).
//                             공지에서 찾아 넣은 시험·휴강 일정(source 'notice')은 사용자 일정처럼 남긴다.
//   POST   /api/etl/collect   지금 다시 받기(1분 안에 받았으면 건너뜀, recent: true)
//   GET    /api/etl/items     공지·강의자료 목록(새 것 먼저) { notices: [...], files: [...] }
//   GET    /api/etl/files/:id 강의자료 한 개(etl_items.id) 파일 그대로 — 서버에 남기지 않음(11-19, 과목 폴더로 저장하기)
//   POST   /api/etl/ttwizard  TT Wizard 시간표 링크 { link, save? } → 살펴보기(save면 오늘(개강 전이면 개강일)부터 그 학기 끝까지 넣기. 끝난 학기는 400)
//                             한 주 수업 칸은 60개까지(넘으면 400), 넣기는 1분에 한 번(그 안이면 429)
//   GET    /api/etl/ttwizard  앞으로 2주의 Tachyon 수업 → TT Wizard 링크
//   Cron   */10 * * * *       오래 안 받은 사람부터 USERS_PER_RUN명까지, 한 번에 eTL·AI 요청 ETL_REQUESTS_PER_RUN(기본 40)개 안에서(무료 요금제 한 번 50개)
//
// 넣는 곳(표는 schema.sql: etl, etl_items, tasks, events, log)
// - 과제 → tasks(source 'etl', ext_id 'event-assignment-<id>' = eTL 캘린더 피드(ICS)의 UID라 ICS와 한 줄로 합쳐진다). 제출했으면(eTL에서 낼 것이 없는 과제는 마감이 지나면) done = 1(되돌리지 않음).
//   eTL ICS 주소도 연결돼 있으면 이름·마감은 ICS가 맡고 여기서는 done만, 없으면 이름(ICS와 같은 '과제 이름 [과목 코드]')·마감도 맞추고 eTL에서 사라진 과제(안 끝낸 것)는 뺀다. 마감 없는 과제도 넣는다(due NULL).
// - 공지 → etl_items(kind notice: 과목·제목·eTL 주소·올린 시각). 공지 글은 저장하지 않는다. 새 공지에 시험·휴강·보강 낱말이 있으면
//   AI(worker/prompts/etl_notice.js)가 날짜를 찾고, 찾은 것은 events(source 'notice' — 사용자가 고치거나 지울 수 있다. 한 번만 넣고 다시 덮지 않는다).
// - 강의자료 → etl_items(kind file: 과목·파일 이름·eTL 화면 주소(로그인해야 열림)·올린 시각). 내려받기 주소(검증값 붙음)는 어디에도 남기지 않고, 복사하지 않는다(11-10 정함).
//   목록은 이번 학기 과목 것만 둔다: 지난 학기 · 수강 취소한 과목 줄과, 자료를 끝까지 받은 과목에서 eTL이 지우거나 숨긴 자료는 뺀다.
// - 과목 일정(교수가 eTL 달력에 넣은 것) → events(source 'etl', ext_id 'api-calendar-<id>'). ICS 수집이 지우지 않게 2_collect_ics.js는 'api-'로 시작하는 줄을 건너뛴다.
// - 수업 시간표(AI 없이, 팀원 11-10 확인): 과목의 강의계획서 칸(syllabus_body) iframe 주소의 sbjtCd(교과목번호)·ltNo(분반)로
//   수강편람(data/offerings/<학기>.json, TT Wizard 자료 — 학사 과정만)에서 요일·시각·건물·호실을 찾아 오늘(개강 전이면 개강일)부터 그 학기 종강까지 매주 일정으로
//   (source 'etl', ext_id 'api-class-…', 이름 = 과목 이름, 장소 = '39동 409호'). 시간표 사진으로 넣은 수업이 있으면 겹치지 않게 넣지 않는다.
//
// - 새 소식(11-27, worker/17_news.js): 받기를 마칠 때마다 과제(마감 · 제출 · 성적 · 안 냄) · 공지 · 자료를 지난 모습과 견줘 새 소식을 R2에 적는다(실패해도 받기는 그대로).
//   연결 끊기는 그 소식도 지운다.
//
// 지키는 것
// - 토큰은 APP_SECRET으로 잠가 etl.token에만. 응답·로그·오류 문장·이슈에 토큰·내려받기 주소·공지 글을 넣지 않는다.
// - 토큰은 https://myetl.snu.ac.kr 에만 보낸다(eTL이 준 '다음 쪽' 주소도 그 주소일 때만 따라간다).
// - 강의 목록(/courses)이 401이면 토큰이 틀렸거나 지워진 것: 두 번 이어지면 Cron이 멈추고 화면에 '다시 연결해 주세요'.
//   과목마다의 401·403·404(파일 탭을 닫은 과목 등)·5xx는 그 과목만 건너뛴다.
// - 토큰을 붙인 요청은 다른 주소로 넘겨도(3xx) 따라가지 않는다(오류로 본다).
// - 학기는 eTL term 이름으로 고른다(term 날짜는 비어 있음): 3~8월 'YYYY년 1학기', 9~2월 'YYYY년 2학기'(1·2월은 앞해), 계절학기도. etl.term이 있으면 그것만.

import { askJson } from './llm.js';
import { SCHEMA, SYSTEM, mightHaveDates, noticeText, userMessage } from './prompts/etl_notice.js';
import { seal, unseal } from './lib/secret.js';
import { fail, json, readJson } from './lib/http.js';
import { DAY_MS, KST_MS, kstDate, kstIso, kstMidnight, pastFrom } from './lib/time.js';
import { logStatement } from './lib/log.js';
import { expandWeekly, semesterEnd } from './5_timetable_photo.js';
import { addFeed } from './2_collect_ics.js';
import { clean } from './lib/ics.js';
import { KO_DAYS, PROBLEM, codeOf, hm, linkClasses, linkOf, placeOf, readCode, toLinkItems, weeklyRows } from './ttwizard.js';
import { assignmentSnap, forgetNews, pushNews, recordEtl } from './17_news.js';

export const ORIGIN = 'https://myetl.snu.ac.kr';
const API = `${ORIGIN}/api/v1`;
const DEAD_AFTER = 2;
const ICS_DEAD_AFTER = 2; // eTL ICS 주소가 멈췄다고 보는 실패 수(2_collect_ics.js DEAD_AFTER와 같게)
const STALE_MS = 55 * 60 * 1000; // 한 사람은 한 시간에 한 번쯤
const MANUAL_GAP_MS = 60 * 1000;
const MANUAL_BUDGET = 45; // 연결 · 지금 받기 한 번에 쓰는 eTL·AI 요청 수(무료 요금제 한 번 50개 안)
const FETCH_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 60000; // 강의자료 내려받기: eTL이 첫 답(머리글)을 줄 때까지만
const PAST_DAYS = 30; // 공지·과목 일정을 보는 기간: 이번 학기 개강(지난 30일이 더 이르면 그때, lib/time.js pastFrom) ~ 앞으로 6개월.
// 11-28: 지난 30일만 보아서 연결 30일 넘게 전(9월 · 10월 초)에 올라온 기말 · 휴강 공지가 일정이 되지 않았다
const FUTURE_DAYS = 183;
const AI_PER_USER = 3; // 한 번에 AI로 읽는 새 공지 수(나머지는 다음 차례)
const FILES_PER_COURSE = 30;
const NEED_PER_USER = 20; // 한 사람을 시작하려면 남아 있어야 하는 요청 수(강의 6개쯤)
const USERS_PER_RUN = 4; // 한 사람에 DB 질의 약 9~10번 → 무료 요금제 한 번 50개 안(12_gcal.js · 4_night.js처럼)

// 학기마다 수강편람 하나(TT Wizard 자료, data/README.md). 새 학기 편람이 data/offerings/에 생기면 줄을 더한다.
// 처음 쓸 때만 읽는다(350KB JSON — 상태 조회 같은 요청에는 읽지 않게).
const OFFERINGS = {
  '2026년 2학기': () => import('../data/offerings/2026-2.json', { with: { type: 'json' } }),
};
// TT Wizard 시간표 링크의 학기 이름('2026-2') → 같은 편람(11-11 컨셉, worker/ttwizard.js)
const OFFERINGS_BY_SEM = {
  '2026-2': OFFERINGS['2026년 2학기'],
};

const MSG = {
  auth: 'eTL이 이 토큰을 받지 않아요. 토큰을 삭제했거나 만료됐을 수 있어요. eTL에서 새 토큰을 만들어 다시 연결해 주세요',
  down: 'eTL에서 정보를 불러오지 못했어요. 잠시 뒤 다시 해 볼게요',
  bug: 'Tachyon 서버 문제로 eTL 정보를 불러오지 못했어요. 잠시 뒤 다시 해 볼게요',
  file: 'eTL에서 파일을 내려받지 못했어요. 잠시 후 다시 시도해 주세요',
  notReady: 'eTL 연결은 준비 중이에요',
};

// ── 길 나누기 ────────────────────────────────────────────────────

export async function handle(request, env, ctx, user) {
  if (!user) return fail(401, '로그인이 필요해요');
  const { pathname } = new URL(request.url);
  const method = request.method;
  try {
    // 'return await' — await 없이 돌려주면 그 안의 '표 없음'이 아래 catch(503)를 지나친다
    if (pathname === '/api/etl' && method === 'GET') return json({ ok: true, ...(await status(env, user.id)) });
    if (pathname === '/api/etl' && method === 'PUT') return await connect(request, env, user.id);
    if (pathname === '/api/etl' && method === 'DELETE') return await disconnect(env, user.id);
    if (pathname === '/api/etl/collect' && method === 'POST') {
      const result = await collectUser(env, user.id, { minGapMs: MANUAL_GAP_MS });
      // 방금 받아 건너뛰었으면 '아무것도 안 씀' — index.js가 구글 캘린더 보내기를 건너뛴다
      return json({ ok: true, result, ...(await status(env, user.id)) }, 200, result.recent ? { 'x-tachyon-wrote': '0' } : {});
    }
    if (pathname === '/api/etl/items' && method === 'GET') return json({ ok: true, ...(await listItems(env, user.id)) });
    const file = pathname.match(/^\/api\/etl\/files\/(\d+)$/);
    if (file && method === 'GET') return await download(env, user.id, Number(file[1]));
    // TT Wizard 시간표 링크(11-11 사람 "TT Wizard랑 연동", 컨셉): POST = 살펴보기(save면 넣기), GET = Tachyon 수업 → TT Wizard 링크
    if (pathname === '/api/etl/ttwizard' && method === 'POST') return await ttwizardImport(request, env, user.id);
    if (pathname === '/api/etl/ttwizard' && method === 'GET') return await ttwizardExport(env, user.id);
    if (['/api/etl', '/api/etl/collect', '/api/etl/items', '/api/etl/ttwizard'].includes(pathname)) return fail(405, '그 방법으로는 안 받아요');
    return fail(404, '없는 주소예요');
  } catch (err) {
    if (missingTable(err)) return fail(503, MSG.notReady); // 원격 D1에 표가 아직 없을 때(schema.sql 반영 전)
    throw err;
  }
}

export async function scheduled(event, env, ctx) {
  try {
    const summary = await collectDue(env);
    console.log('eTL 수집(Cron)', JSON.stringify(summary));
  } catch (err) {
    if (missingTable(err)) return console.log('eTL 수집(Cron): 표가 아직 없어 건너뜀');
    throw err;
  }
}

const missingTable = (err) => /no such table: etl/i.test(String(err && err.message));

// ── 토큰 ─────────────────────────────────────────────────────────

/**
 * 붙여 넣은 글이 eTL 액세스 토큰 모양인지. 비밀번호를 잘못 넣는 일이 있어(팀원 11-10) 모양이 아니면 eTL에 보내지도 않는다.
 * eTL 토큰은 '숫자~영문·숫자 64자' 모양의 긴 글이다. 앞뒤 공백·'Bearer '는 떼어 준다.
 */
export function checkToken(raw) {
  const t = String(raw ?? '')
    .trim()
    .replace(/^Bearer\s+/i, '');
  if (!t) return { error: 'eTL에서 만든 토큰을 붙여 넣어 주세요' };
  if (t.length < 40 || !/^[A-Za-z0-9~._-]+$/.test(t) || t.length > 300) {
    return { error: "eTL 비밀번호가 아니라 eTL → 계정 → 설정 → ‘승인된 통합’의 ‘+ 새 액세스 토큰’으로 만든 긴 글을 붙여 넣어 주세요" };
  }
  return { token: t };
}

async function connect(request, env, userId) {
  const body = await readJson(request);
  const checked = checkToken(body && body.token);
  if (checked.error) return fail(400, checked.error);
  // 다시 연결은 1분에 한 번 — 누를 때마다 eTL 확인 · 받기 · AI 요청이 나가지 않게
  const recent = await env.DB.prepare("SELECT 1 FROM log WHERE action = 'etl_connect' AND at > ? AND user_id = ?").bind(kstIso(Date.now() - MANUAL_GAP_MS), userId).first();
  if (recent) return fail(429, '방금 연결했어요. 잠시 후 다시 시도해 주세요');
  const budget = { left: MANUAL_BUDGET }; // 확인 · 캘린더 주소 · 받기를 합쳐 한 번의 요청 한도 안에서
  const get = canvas(checked.token, budget);
  try {
    await get('/users/self');
  } catch (err) {
    if (err instanceof EtlError && err.auth) return fail(400, 'eTL이 이 토큰을 받지 않아요. 토큰 전체를 다시 복사해 붙여 넣어 주세요');
    return fail(502, 'eTL에서 토큰을 확인하지 못했어요. 잠시 후 다시 시도해 주세요');
  }
  const sealed = await seal(env, checked.token);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO etl (user_id, token, dead_count, last_error) VALUES (?, ?, 0, NULL)
       ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, dead_count = 0, last_error = NULL, last_try_at = NULL`,
    ).bind(userId, sealed),
    logStatement(env, userId, 'etl_connect'),
  ]);
  const calendar = await linkCalendar(env, userId, get, budget);
  const result = await collectUser(env, userId, { force: true, budget });
  return json({ ok: true, result, calendar, ...(await status(env, userId)) });
}

// 11-20 사람 "달력 연동 · eTL 토큰 원터치": 토큰이 있으면 eTL 캘린더 피드 주소는 eTL이 알려 준다(/users/self/profile의 calendar.ics,
// 본인 프로필에만 옴) → 주소를 따로 복사하지 않아도 eTL 달력이 같이 연결된다. 이미 넣은 eTL 주소는 그대로 둔다(멈춘 주소는 이것으로 바꾼다).
// 못 하면(주소 없음 · 받기 실패) 토큰 연결은 그대로 두고 null. 주소는 응답에 넣지 않는다(아는 사람 누구나 보는 비밀값).
async function linkCalendar(env, userId, get, budget) {
  try {
    if (await env.DB.prepare("SELECT 1 FROM feeds WHERE user_id = ? AND kind = 'etl' AND dead_count < ?").bind(userId, ICS_DEAD_AFTER).first()) return null;
    const ics = (await get('/users/self/profile')).data?.calendar?.ics;
    if (!ics) return null;
    budget.left -= 1; // ICS 받기도 요청 하나
    const r = await addFeed(env, userId, 'etl', ics, Date.now());
    return { ok: r.ok, saved: r.saved, count: r.count ?? null };
  } catch (err) {
    console.error('eTL: 캘린더 주소 넣기 실패', err && err.message);
    return null;
  }
}

async function disconnect(env, userId) {
  const ics = await env.DB.prepare("SELECT 1 FROM feeds WHERE user_id = ? AND kind = 'etl' AND dead_count < ?").bind(userId, ICS_DEAD_AFTER).first();
  const list = [
    env.DB.prepare('DELETE FROM etl WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM etl_items WHERE user_id = ?').bind(userId),
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'api-%'").bind(userId),
    logStatement(env, userId, 'etl_disconnect'),
  ];
  // 살아 있는 eTL ICS 주소가 없으면 과제를 맡는 곳이 없어 같이 지운다(있으면 ICS가 계속 맡는다)
  if (!ics) list.push(env.DB.prepare("DELETE FROM tasks WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'event-assignment-%'").bind(userId));
  await env.DB.batch(list);
  // 새 소식 · 지난 모습 · 알림 설정(R2, 17_news.js)도. 못 지워도 끊기는 끝난 것으로(다시 연결하면 지난 모습부터 다시 견줌)
  await forgetNews(env, userId).catch((err) => console.error('eTL 새 소식 지우기 실패', err && err.message));
  return json({ ok: true, connected: false });
}

export async function status(env, userId) {
  const row = await env.DB.prepare('SELECT last_ok_at, last_error, dead_count FROM etl WHERE user_id = ?').bind(userId).first();
  if (!row) return { connected: false };
  const { results } = await env.DB.prepare('SELECT kind, count(*) AS n FROM etl_items WHERE user_id = ? GROUP BY kind').bind(userId).all();
  const counts = Object.fromEntries(results.map((r) => [r.kind, r.n]));
  return {
    connected: true,
    last_ok_at: row.last_ok_at,
    last_error: row.last_error,
    dead: row.dead_count >= DEAD_AFTER,
    counts: { notice: counts.notice || 0, file: counts.file || 0 },
  };
}

export async function listItems(env, userId) {
  const pick = async (kind) =>
    (
      await env.DB.prepare('SELECT id, course, title, url, posted_at, tag FROM etl_items WHERE user_id = ? AND kind = ? ORDER BY posted_at DESC, id DESC LIMIT 100')
        .bind(userId, kind)
        .all()
    ).results;
  return { notices: await pick('notice'), files: await pick('file') };
}

/**
 * 강의자료 한 개를 eTL에서 받아 그대로 흘려보낸다(11-19 사람 "받은 자료들을 데스크탑 혹은 폰에 잘 정리해서 저장").
 * 서버에 남기지 않는다(11-10 '앱 서버에 복사하지 않음' 그대로). 과목 폴더로 나누는 건 화면(web/src/saveFiles.js)·폰 앱 몫.
 * eTL 파일 정보의 url(검증값이 붙은 내려받기 주소)에는 토큰을 보내지 않는다 — 저장소로 넘겨질 때 토큰이 따라가지 않게.
 */
async function download(env, userId, id) {
  const item = await env.DB.prepare("SELECT title, ext_id FROM etl_items WHERE id = ? AND user_id = ? AND kind = 'file'").bind(id, userId).first();
  if (!item) return fail(404, '목록에 없는 강의자료예요. 목록을 새로 고친 뒤 다시 시도해 주세요');
  const row = await env.DB.prepare('SELECT token FROM etl WHERE user_id = ?').bind(userId).first();
  if (!row) return fail(400, 'eTL을 먼저 연결해 주세요');
  const token = await unseal(env, row.token).catch(() => null); // 못 열면(잠금 열쇠가 바뀜 등) 받기와 같게 '다시 연결'
  if (!token) return fail(400, MSG.auth);
  let meta;
  try {
    meta = (await canvas(token, { left: 1 })(`/files/${item.ext_id.replace(/^file-/, '')}`)).data;
  } catch (err) {
    if (!(err instanceof EtlError)) throw err;
    if (err.auth) return fail(400, MSG.auth);
    if ([403, 404].includes(err.status)) return fail(502, 'eTL이 이 자료를 주지 않아요. 교수님이 내렸거나 잠갔을 수 있어요. eTL에서 직접 열어 주세요');
    return fail(502, MSG.file); // eTL 점검 · 한도(5xx · 429) · 닿지 못함
  }
  if (!meta?.url || meta.locked_for_user) return fail(403, 'eTL이 이 자료의 내려받기를 막았어요(잠김). eTL에서 직접 열어 주세요');
  // 제한은 첫 답(머리글)까지만 — 본문을 흘려보내는 동안 걸면 큰 파일 · 느린 회선은 받다가 끊긴다
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT_MS);
  const res = await fetch(meta.url, { signal: ac.signal }).catch(() => null);
  clearTimeout(timer);
  if (!res?.ok) return fail(502, MSG.file);
  const name = String(meta.display_name || item.title);
  return new Response(res.body, {
    headers: {
      'content-type': res.headers.get('content-type') || meta['content-type'] || 'application/octet-stream',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'private, no-store',
    },
  });
}

// ── eTL(Canvas) 부르기 ───────────────────────────────────────────

export class EtlError extends Error {
  constructor(message, { status = 0, auth = false, budget = false } = {}) {
    super(message);
    this.name = 'EtlError';
    this.status = status;
    this.auth = auth; // 401
    this.budget = budget; // 이번 차례 요청 한도를 다 씀
  }
}

/** budget = { left: n } — 이번 차례에 쓸 수 있는 외부 요청 수(AI 호출과 함께 센다) */
export function canvas(token, budget, doFetch = (...a) => fetch(...a)) {
  return async function get(pathOrUrl, params = null) {
    const url = pathOrUrl.startsWith('https://') ? pathOrUrl : `${API}${pathOrUrl}${params ? `?${query(params)}` : ''}`;
    if (!url.startsWith(`${ORIGIN}/`)) throw new EtlError('eTL 밖 주소에는 토큰을 보내지 않는다');
    if (budget.left <= 0) throw new EtlError('이번 차례 요청 한도', { budget: true });
    budget.left -= 1;
    let res;
    try {
      res = await doFetch(url, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json+canvas-string-ids' },
        redirect: 'manual', // 다른 주소로 넘기면(3xx) 따라가지 않고 아래 !res.ok로 — 토큰은 eTL에만
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      throw new EtlError('eTL에 닿지 못함');
    }
    if (res.status === 401) throw new EtlError('eTL 401', { status: 401, auth: true });
    if (!res.ok) throw new EtlError(`eTL ${res.status}`, { status: res.status });
    let data;
    try {
      data = await res.json();
    } catch {
      throw new EtlError('eTL 답이 JSON이 아님', { status: res.status });
    }
    return { data, next: nextLink(res.headers.get('link')) };
  };
}

/** {a: 1, 'b[]': ['x', 'y']} → a=1&b[]=x&b[]=y */
export function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const one of Array.isArray(v) ? v : [v]) q.append(k, String(one));
  return q.toString().replace(/%5B%5D=/g, '[]=');
}

/** Link 머리글에서 rel="next" 주소. eTL 주소가 아니면 null(토큰을 다른 곳에 보내지 않게) */
export function nextLink(header) {
  if (!header) return null;
  for (const part of header.split(',')) {
    const m = /<([^>]+)>\s*;\s*rel="?next"?/.exec(part);
    if (m && m[1].startsWith(`${ORIGIN}/`)) return m[1];
  }
  return null;
}

export async function getAll(get, path, params, maxPages = 3) {
  const out = [];
  let page = await get(path, params);
  for (let i = 0; ; i++) {
    if (Array.isArray(page.data)) out.push(...page.data);
    if (!page.next || i + 1 >= maxPages) break;
    page = await get(page.next);
  }
  out.complete = !page.next; // maxPages에서 멈췄으면 false(뒤쪽이 남음) — 사라진 것 지우기를 건너뛰는 데 쓴다
  return out;
}

/**
 * 과목마다 부르는 것: 권한 없음·없는 탭(401·403·404)과 eTL 서버 오류(5xx)는 그 과목만 건너뛴다 → null(빠진 과목이 있음).
 * 시간 초과 · 429는 eTL 전체가 느리거나 막힌 때라 지금처럼 전체 실패(과목마다 15초씩 기다리지 않게). 다음 쪽은 maxPages쪽까지 따라간다(getAll).
 */
async function perCourse(get, path, params, maxPages) {
  try {
    return await getAll(get, path, params, maxPages);
  } catch (err) {
    if (err instanceof EtlError && ([401, 403, 404].includes(err.status) || err.status >= 500)) return null;
    throw err;
  }
}

// ── 학기 ─────────────────────────────────────────────────────────

/** 이 날 보는 eTL term 이름들: 정규학기 + 걸쳐 있는 계절학기 */
export function termNames(now = Date.now()) {
  const d = new Date(now + KST_MS);
  const y = d.getUTCFullYear();
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const out = [md >= 301 && md < 901 ? `${y}년 1학기` : md >= 901 ? `${y}년 2학기` : `${y - 1}년 2학기`];
  if (md >= 620 && md < 901) out.push(`${y}년 여름학기`);
  if (md >= 1215) out.push(`${y}년 겨울학기`);
  if (md < 301) out.push(`${y - 1}년 겨울학기`);
  return out;
}

// ── 시각 ─────────────────────────────────────────────────────────

/** eTL 마감(UTC) → tasks.due. 분까지(23:59 마감도 '…T23:59:00+09:00' — ICS와 같은 모양). 없거나 틀리면 null */
export function toDue(dueAt) {
  return minuteOf(dueAt);
}

const kstMinute = (ms) => `${kstIso(ms).slice(0, 16)}:00+09:00`;
/** eTL 시각 글(UTC) → '…+09:00'(분까지). 없거나 틀리면 null */
const minuteOf = (text) => (Number.isFinite(Date.parse(text || '')) ? kstMinute(Date.parse(text)) : null);
const nextDate = (date) => kstDate(Date.parse(`${date}T00:00:00+09:00`) + DAY_MS);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 공지에서 찾은 칸 → 일정 시작·끝. 날짜를 모르면 null, 시각을 모르면 하루 종일 */
export function noticeWhen({ date, time, end_time: endTime }) {
  const ms = Date.parse(`${date}T00:00:00+09:00`);
  // 되돌려 맞춰 본다: V8은 '2026-02-30'을 3/2로 넘겨 읽는다. 시각은 00:00~23:59만
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(ms) || kstDate(ms) !== date) return null;
  if (!HHMM.test(time || '')) return { start: date, end: nextDate(date) };
  const start = `${date}T${time}:00+09:00`;
  const end = HHMM.test(endTime || '') && endTime > time ? `${date}T${endTime}:00+09:00` : null;
  return { start, end };
}

// ── 모으기 ───────────────────────────────────────────────────────

const done = (a) => {
  const s = a.submission || {};
  return s.excused || ['submitted', 'graded', 'pending_review'].includes(s.workflow_state) || !!s.submitted_at ? 1 : 0;
};
// eTL 안에서 낼 것이 없는 과제(시험 · 출석 점수 칸, 종이 제출, 채점 안 함)는 제출 기록이 생기지 않는다 → 마감이 지나면 끝낸 것으로(ICS만 쓸 때와 같게)
const noSubmit = (a) => Array.isArray(a.submission_types) && a.submission_types.length > 0 && a.submission_types.every((t) => ['none', 'on_paper', 'not_graded'].includes(t));

/** 오래 안 받은 사람부터 요청 한도 안에서(Cron). Tachyon 쪽 오류는 다음 사람을 받은 뒤 첫 것을 던진다(index.js가 보고) */
export async function collectDue(env, now = Date.now(), doFetch) {
  const budget = { left: Number(env.ETL_REQUESTS_PER_RUN) || 40 };
  const before = kstIso(now - STALE_MS);
  const { results } = await env.DB.prepare(
    'SELECT user_id FROM etl WHERE dead_count < ? AND (last_try_at IS NULL OR last_try_at < ?) ORDER BY last_try_at LIMIT ?',
  )
    .bind(DEAD_AFTER, before, USERS_PER_RUN)
    .all();
  const summary = { users: 0, ok: 0, failed: 0, left: 0 };
  let bug = null;
  for (const { user_id: userId } of results) {
    if (budget.left < NEED_PER_USER) break;
    summary.users += 1;
    try {
      // 차지하기도 STALE_MS로 — 겹친 Cron이 같은 사람을 두 번 받지 않게
      const r = await collectUser(env, userId, { minGapMs: STALE_MS, now, budget, doFetch });
      if (r.ok) summary.ok += 1;
      else if (!r.budget) summary.failed += 1;
    } catch (err) {
      console.error('eTL 수집 오류', err && err.message);
      if (!bug) bug = err;
      summary.failed += 1;
    }
  }
  summary.left = budget.left;
  if (bug) throw bug;
  return summary;
}

/**
 * 한 사람의 eTL을 받아 넣는다. 돌려주는 것: { ok, courses, tasks, notices, files, calendar, classes, ai } 또는 { ok: false, error }
 * (요청 한도가 모자라면 budget: true도). minGapMs 안에 받았으면 { ok: true, recent: true }. Tachyon 쪽 오류(코드 · D1)는 던진다.
 */
export async function collectUser(env, userId, { force = false, minGapMs = 0, now = Date.now(), budget = { left: MANUAL_BUDGET }, doFetch } = {}) {
  const row = await env.DB.prepare('SELECT * FROM etl WHERE user_id = ?').bind(userId).first();
  if (!row) return { ok: false, error: 'eTL이 연결되지 않았어요' };
  // 간격 보기와 적기를 한 문장으로 — 동시에 온 지금 받기 둘이 함께 지나가지 않게
  const claim = await env.DB.prepare('UPDATE etl SET last_try_at = ?1 WHERE user_id = ?2 AND (?3 OR last_try_at IS NULL OR last_try_at <= ?4)')
    .bind(kstIso(now), userId, force || !minGapMs ? 1 : 0, kstIso(now - minGapMs))
    .run();
  if (!claim.meta.changes) return { ok: true, recent: true };

  let token;
  try {
    token = await unseal(env, row.token);
  } catch {
    await saveFailure(env, userId, MSG.auth, { dead: true, now });
    return { ok: false, error: MSG.auth };
  }
  const get = canvas(token, budget, doFetch);
  const terms = row.term ? [row.term] : termNames(now);
  const from = new Date(pastFrom(now, PAST_DAYS)).toISOString();
  const to = new Date(kstMidnight(now) + FUTURE_DAYS * DAY_MS).toISOString();

  try {
    const all = await getAll(get, '/courses', { enrollment_state: 'active', 'include[]': ['term', 'syllabus_body'], per_page: 100 });
    const courses = all
      .filter((c) => c && c.id && c.name && c.term && terms.includes(c.term.name))
      .map((c) => ({ id: String(c.id), name: courseName(c.name), code: c.course_code || c.name, term: c.term.name, ...sugangKey(c) }));
    const nameOf = new Map(courses.map((c) => [`course_${c.id}`, c.name]));
    const contexts = courses.map((c) => `course_${c.id}`);
    // 꼭 받을 것(과목마다 과제 + 10과목씩 공지 · 과목 일정)이 한도에 안 들면 더 부르지 않고 다음 차례 맨 앞으로(아래 catch)
    const batches = Math.ceil(contexts.length / 10);
    if (budget.left < courses.length + 2 * batches) throw new EtlError('이번 차례 요청 한도', { budget: true });

    const assignments = [];
    const snapA = []; // 새 소식(17_news.js)이 견줄 과제 모습: 마감 · 제출 · 성적 · 안 냄
    let allTasks = true; // 모든 과목의 과제를 다 받았나(빠진 과목 · 다음 쪽이 남음이 없음) — 사라진 과제 빼기에 쓴다
    for (const c of courses) {
      const list = await perCourse(get, `/courses/${c.id}/assignments`, { 'include[]': 'submission', order_by: 'due_at', per_page: 100 });
      if (!list || !list.complete) allTasks = false;
      for (const a of list || []) {
        // 제목은 eTL ICS SUMMARY와 같은 '과제 이름 [과목 코드]'를 ICS 수집과 같게 다듬는다(ICS가 멈춰도 같은 줄 제목이 바뀌지 않게)
        if (!(a && a.id && a.name && a.published !== false)) continue;
        const one = { extId: `event-assignment-${a.id}`, title: clean(`${a.name} [${c.code}]`), due: toDue(a.due_at), done: done(a) || (noSubmit(a) && Date.parse(a.due_at || '') < now) ? 1 : 0 };
        assignments.push(one);
        snapA.push(assignmentSnap(a, { ...one, course: c.name }));
      }
    }

    const notices = [];
    const noticeBody = new Map();
    const askNotices = (codes) => perCourse(get, '/announcements', { 'context_codes[]': codes, start_date: from, end_date: new Date(now + DAY_MS).toISOString(), per_page: 100 }); // 학기 내내 → 한 쪽 100개
    for (let i = 0; i < contexts.length; i += 10) {
      const codes = contexts.slice(i, i + 10);
      let part = await askNotices(codes);
      if (!part && codes.length > 1) {
        // 묶음은 공지를 막은 과목 하나만 있어도 통째로 거절된다 → 그때만 하나씩 다시(뒤에 쓸 공지 · 과목 일정 몫은 남긴다)
        part = [];
        for (const code of codes) if (budget.left > 2 * batches) part.push(...((await askNotices([code])) || []));
      }
      for (const n of part || []) {
        if (!n || !n.id || !nameOf.has(n.context_code)) continue;
        const extId = `notice-${n.id}`;
        notices.push({ kind: 'notice', course: nameOf.get(n.context_code), title: String(n.title || '(제목 없음)').trim(), url: safeUrl(n.html_url), posted: minuteOf(n.posted_at), extId });
        noticeBody.set(extId, n.message || '');
      }
    }

    const files = [];
    const filesDone = []; // 자료 목록을 끝까지 받은 과목 — 거기서 eTL이 지우거나 숨긴 자료는 목록에서도 뺀다
    for (const c of courses) {
      // ponytail: 한도가 빠듯하면 뒤쪽 과목 자료는 이번에 건너뛴다(있던 목록은 그대로, 한도가 넉넉한 지금 받기에서 받음). 과목 순서를 돌리면 고르게 받는다
      if (budget.left <= batches + AI_PER_USER) break;
      const list = await perCourse(get, `/courses/${c.id}/files`, { sort: 'created_at', order: 'desc', per_page: FILES_PER_COURSE }, 1);
      if (list && list.complete) filesDone.push(c.name);
      for (const f of list || []) {
        if (!f || !f.id || f.hidden_for_user || f.locked_for_user) continue;
        files.push({ kind: 'file', course: c.name, title: String(f.display_name || f.filename || '파일').trim(), url: `${ORIGIN}/courses/${c.id}/files/${f.id}`, posted: minuteOf(f.created_at || f.updated_at), extId: `file-${f.id}` });
      }
    }

    const calendar = [];
    let calendarOk = true;
    for (let i = 0; i < contexts.length; i += 10) {
      try {
        const part = await getAll(get, '/calendar_events', { type: 'event', 'context_codes[]': contexts.slice(i, i + 10), start_date: from, end_date: to, per_page: 100 });
        if (!part.complete) calendarOk = false; // 뒤쪽 쪽을 못 받았으면 '사라진 일정' 지우기를 건너뛴다
        for (const e of part) {
          const start = Date.parse(e.start_at || '');
          if (!e.id || !e.title || !Number.isFinite(start)) continue;
          const end = Date.parse(e.end_at || '');
          const allDay = !!e.all_day;
          const startText = allDay ? kstDate(start) : kstMinute(start);
          calendar.push({
            id: String(e.id),
            extId: `api-calendar-${e.id}`,
            title: String(e.title).trim(),
            start: startText,
            end: allDay ? nextDate(startText) : Number.isFinite(end) && end > start ? kstMinute(end) : null,
            place: e.location_name ? String(e.location_name).trim() : null,
          });
        }
      } catch (err) {
        if (err instanceof EtlError && err.budget) throw err;
        calendarOk = false; // 과목 일정은 덤: 못 받아도(401 포함 — 토큰은 /courses에서 이미 확인) 나머지는 넣는다
      }
    }

    const ics = await env.DB.prepare("SELECT 1 FROM feeds WHERE user_id = ? AND kind = 'etl' AND dead_count < ?").bind(userId, ICS_DEAD_AFTER).first();
    // eTL ICS에 이미 있는 과목 일정('event-calendar-event-<id>')은 두 번 넣지 않는다(있던 'api-' 줄은 아래 지우기에서 빠진다)
    const { results: icsCal } = await env.DB.prepare("SELECT ext_id FROM events WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'event-calendar-event-%'")
      .bind(userId)
      .all();
    const inIcs = new Set(icsCal.map((r) => r.ext_id.slice('event-calendar-event-'.length)));
    const calendarNew = calendar.filter((e) => !inIcs.has(e.id));

    // 수업 시간표: 시간표 사진으로 넣은 수업이 오늘 뒤로 있으면 건너뛴다(같은 수업이 두 번 보이지 않게)
    const today = kstDate(now);
    const photo = await env.DB.prepare("SELECT 1 FROM events WHERE user_id = ? AND source = 'timetable' AND start >= ? LIMIT 1").bind(userId, today).first();
    const timetable = photo ? null : await classEvents(courses, today, semesterEnd(today));
    // 넣기 셋은 연결이 그대로일 때만(EXISTS … token): 받는 사이 연결을 끊었거나 다시 연결했으면 끊은 사람 자료를 되살리지 않는다
    const statements = [
      // 과제: ICS와 같은 ext_id. ICS가 있으면 done만 올리고, 없으면 이름·마감도 맞춘다
      env.DB.prepare(
        `INSERT INTO tasks (user_id, title, due, done, source, ext_id)
         SELECT ?1, j.value ->> 'title', j.value ->> 'due', j.value ->> 'done', 'etl', j.value ->> 'extId' FROM json_each(?2) AS j
         WHERE EXISTS (SELECT 1 FROM etl WHERE user_id = ?1 AND token = ?4)
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET
           done = MAX(tasks.done, excluded.done),
           title = CASE WHEN ?3 THEN excluded.title ELSE tasks.title END,
           due = CASE WHEN ?3 THEN excluded.due ELSE tasks.due END
         WHERE tasks.done < excluded.done OR (?3 AND (tasks.title IS NOT excluded.title OR tasks.due IS NOT excluded.due))`,
      ).bind(userId, JSON.stringify(assignments), ics ? 0 : 1, row.token),
      env.DB.prepare(
        `INSERT INTO etl_items (user_id, kind, course, title, url, posted_at, ext_id)
         SELECT ?1, j.value ->> 'kind', j.value ->> 'course', j.value ->> 'title', j.value ->> 'url', j.value ->> 'posted', j.value ->> 'extId' FROM json_each(?2) AS j
         WHERE EXISTS (SELECT 1 FROM etl WHERE user_id = ?1 AND token = ?3)
         ON CONFLICT (user_id, ext_id) DO UPDATE SET course = excluded.course, title = excluded.title, url = excluded.url, posted_at = excluded.posted_at
         WHERE etl_items.course IS NOT excluded.course OR etl_items.title IS NOT excluded.title OR etl_items.url IS NOT excluded.url OR etl_items.posted_at IS NOT excluded.posted_at`,
      ).bind(userId, JSON.stringify([...notices, ...files]), row.token),
      env.DB.prepare(
        `INSERT INTO events (user_id, title, start, "end", place, source, ext_id)
         SELECT ?1, j.value ->> 'title', j.value ->> 'start', j.value ->> 'end', j.value ->> 'place', 'etl', j.value ->> 'extId' FROM json_each(?2) AS j
         WHERE EXISTS (SELECT 1 FROM etl WHERE user_id = ?1 AND token = ?3)
         ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, start = excluded.start, "end" = excluded."end", place = excluded.place
         WHERE events.title IS NOT excluded.title OR events.start IS NOT excluded.start OR events."end" IS NOT excluded."end" OR events.place IS NOT excluded.place`,
      ).bind(userId, JSON.stringify(timetable ? [...calendarNew, ...timetable.events] : calendarNew), row.token),
    ];
    if (courses.length && all.complete) {
      // 목록은 이번 학기 과목 것만: 지난 학기 · 수강 취소한 과목 줄과, 자료를 끝까지 받은 과목에서 eTL이 지우거나 숨긴 자료는 뺀다(이번 학기 공지는 남긴다)
      statements.push(
        env.DB.prepare(
          `DELETE FROM etl_items WHERE user_id = ?1 AND (course NOT IN (SELECT value FROM json_each(?2))
             OR (kind = 'file' AND course IN (SELECT value FROM json_each(?3)) AND ext_id NOT IN (SELECT value FROM json_each(?4))))`,
        ).bind(userId, JSON.stringify(courses.map((c) => c.name)), JSON.stringify(filesDone), JSON.stringify(files.map((f) => f.extId))),
      );
    }
    if (!ics && allTasks && assignments.length) {
      // ICS가 없으면 과제는 여기서만 맞춘다: eTL에서 사라진 과제(수강 취소 · 지워짐) 중 안 끝낸 것은 뺀다(끝낸 것은 기록으로 남김)
      statements.push(
        env.DB.prepare(
          `DELETE FROM tasks WHERE user_id = ?1 AND source = 'etl' AND done = 0 AND ext_id LIKE 'event-assignment-%'
             AND ext_id NOT IN (SELECT value FROM json_each(?2))`,
        ).bind(userId, JSON.stringify(assignments.map((a) => a.extId))),
      );
    }
    if (timetable) {
      statements.push(
        env.DB.prepare(
          `DELETE FROM events WHERE user_id = ?1 AND source = 'etl' AND ext_id LIKE 'api-class-%' AND start >= ?2
             AND ext_id NOT IN (SELECT value FROM json_each(?3))`,
        ).bind(userId, today, JSON.stringify(timetable.events.map((e) => e.extId))),
      );
    }
    if (calendarOk) {
      statements.push(
        env.DB.prepare(
          `DELETE FROM events WHERE user_id = ?1 AND source = 'etl' AND ext_id LIKE 'api-calendar-%' AND start >= ?2 AND start < ?3
             AND ext_id NOT IN (SELECT value FROM json_each(?4))`,
        ).bind(userId, kstDate(Date.parse(from)), kstDate(Date.parse(to)), JSON.stringify(calendarNew.map((e) => e.extId))),
      );
    }
    const saved = await env.DB.batch(statements);
    const changes = saved.reduce((n, r) => n + (r.meta?.changes || 0), 0);

    const ai = await readNotices(env, userId, { noticeBody, budget, now, doFetch, token: row.token });
    // 새 소식: 지난 모습과 견줘 R2에(17_news.js). 실패해도 받기는 그대로 — 다음 받기가 다시 견준다
    // 켠 종류가 있으면 그 사람 브라우저에 깨우기(웹 푸시, 요청 한도 안에서)
    let news = 0;
    try {
      const made = await recordEtl(env, userId, { assignments: snapA, items: [...notices, ...files] }, now);
      news = made.length;
      if (news) await pushNews(env, userId, made, { budget, now, doFetch });
    } catch (err) {
      console.error('eTL 새 소식 적기 실패', err && err.message);
    }
    const counts = {
      courses: courses.length,
      tasks: assignments.length,
      notices: notices.length,
      files: files.length,
      calendar: calendarNew.length,
      classes: timetable ? timetable.matched : 0, // 수강편람에서 찾은 과목 수(못 찾은 과목은 대학원 과목 등)
      ai,
      news,
    };
    // 기록(etl_sync)은 바뀐 것이 있을 때만 — ICS 수집과 같게, 하루 쓰기 한도를 아낀다
    await env.DB.batch([
      env.DB.prepare('UPDATE etl SET last_ok_at = ?, last_error = NULL, dead_count = 0 WHERE user_id = ? AND token = ?').bind(kstIso(now), userId, row.token),
      ...(changes || ai || news ? [logStatement(env, userId, 'etl_sync', counts)] : []),
    ]);
    return { ok: true, ...counts };
  } catch (err) {
    if (err instanceof EtlError && err.budget) {
      // 아무것도 넣지 않았으니 시도 시각을 되돌려 다음 차례 맨 앞에 선다(Cron은 오래된 순)
      await env.DB.prepare('UPDATE etl SET last_try_at = ? WHERE user_id = ?').bind(row.last_try_at, userId).run();
      return { ok: false, budget: true, error: '요청 한도가 모자라 다음 차례에 불러와요' };
    }
    if (err instanceof EtlError && err.auth) {
      await saveFailure(env, userId, MSG.auth, { dead: true, now, status: 401 });
      return { ok: false, error: MSG.auth };
    }
    if (!(err instanceof EtlError)) {
      // 코드 · D1 오류는 eTL 탓이 아니다 → 그렇게 적고 위로 던져 오류 보고(index.js)에 닿게. 적기도 D1이라 실패할 수 있다
      await saveFailure(env, userId, MSG.bug, { now }).catch(() => null);
      throw err;
    }
    await saveFailure(env, userId, MSG.down, { now, status: err.status });
    return { ok: false, error: MSG.down };
  }
}

/**
 * eTL 과목 → 수강편람 열쇠 { sbjtCd, ltNo }. 강의계획서 칸(syllabus_body)의 iframe 주소에 'sbjtCd=…&ltNo=…'가 있다(팀원 11-10).
 * 없으면 분반만 과목 코드 '2026-2 과목명 (001)'에서.
 */
export function sugangKey(course) {
  const body = String(course.syllabus_body || '');
  const code = /sbjtCd=([A-Za-z0-9.]+)/.exec(body);
  const no = /ltNo=(\d{1,3})/.exec(body) || /\((\d{3})\)\s*$/.exec(String(course.course_code || course.name || ''));
  return { sbjtCd: code ? code[1] : null, ltNo: no ? no[1].padStart(3, '0') : null };
}

/** TT Wizard roomLabel: '39동 409호', 호실이 글자면 '301동 강당', 건물만 알면 '301동', 모르면 null(TT Wizard 넣기와 한 벌) */
export const roomLabel = placeOf;

/** 학기 이름('2026년 2학기' · TT Wizard '2026-2') → { start: 개강, end: 종강(semesterEnd와 같은 값) }. 계절학기 등은 null */
function termRange(term) {
  const m = /^(\d{4})(?:년 |-)([12])(?:학기)?$/.exec(term || '');
  if (!m) return null;
  const start = m[2] === '1' ? `${m[1]}-03-02` : `${m[1]}-09-01`;
  return { start, end: semesterEnd(start) };
}

/** TT Wizard 학기 '2026-2' → '2026년 2학기'(S · W는 여름 · 겨울학기 — 화면 · eTL term 이름과 같은 말) */
const semName = (sem) => sem.replace(/^(\d{4})-([12SW])$/, (_, y, s) => `${y}년 ${{ S: '여름', W: '겨울' }[s] || s}학기`);

/**
 * 과목들 → 수강편람에서 찾은 매주 수업 → from~until 가운데 그 학기 안의 날마다 일정.
 * 편람이 있는 학기 과목이 없거나 학기가 끝났으면 빈 목록(앞으로의 'api-class-' 줄을 치우게).
 * 돌려주는 것: { events: [{ extId, title, start, end, place }], matched: 찾은 과목 수 }
 */
export async function classEvents(courses, from, until, offerings = OFFERINGS) {
  const term = courses.map((c) => c.term).find((t) => offerings[t]);
  const range = term && termRange(term);
  if (!range) return { events: [], matched: 0 };
  if (from < range.start) from = range.start;
  if (until > range.end) until = range.end;
  const book = (await offerings[term]()).default;
  const byId = new Map(book.courses.map((c) => [c[0], c]));
  const byName = new Map();
  for (const c of book.courses) byName.set(c[1], byName.has(c[1]) ? null : c); // 같은 이름 과목이 둘이면 이름으로는 안 찾는다
  const weekly = [];
  let matched = 0;
  for (const c of courses) {
    if (c.term !== term || !c.ltNo) continue;
    const entry = c.sbjtCd ? byId.get(c.sbjtCd) : byName.get(c.name); // 번호를 알면 번호로만(편람에 없는 대학원 과목이 같은 이름 학부 과목으로 잡히지 않게)
    const section = entry && entry[5].find((sec) => sec[0] === c.ltNo);
    if (!section) continue;
    matched += 1;
    for (const [day, start, end, building, room] of section[2]) {
      if (!(day >= 0 && day <= 6) || !(end > start)) continue;
      weekly.push({ courseId: c.id, title: c.name, day, start, end, place: roomLabel(building, room) });
    }
  }
  const events = [];
  for (let d = from; d <= until; d = nextDate(d)) {
    const wd = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = 월
    for (const w of weekly) {
      if (w.day !== wd) continue;
      events.push({
        extId: `api-class-${w.courseId}-${d}-${hm(w.start).replace(':', '')}`,
        title: w.title,
        start: `${d}T${hm(w.start)}:00+09:00`,
        end: `${d}T${hm(w.end)}:00+09:00`,
        place: w.place,
      });
    }
  }
  return { events, matched };
}

/** eTL 과목 이름 '2026-2 생명과학 (001)' → '생명과학'(앞의 학기·뒤의 분반을 뗀다, 팀원 11-10) */
export const courseName = (name) =>
  String(name || '')
    .trim()
    .replace(/^\d{4}-[12SW]\s+/, '')
    .replace(/\s*\(\d{3}\)$/, '') || String(name || '').trim();

const safeUrl = (u) => (typeof u === 'string' && u.startsWith(`${ORIGIN}/`) && !/[?&]verifier=/.test(u) ? u : null);

async function saveFailure(env, userId, message, { dead = false, now = Date.now(), status = 0 } = {}) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE etl SET last_error = ?, dead_count = ${dead ? 'dead_count + 1' : 'dead_count'} WHERE user_id = ?`).bind(message, userId),
    logStatement(env, userId, 'etl_fail', { status, dead }),
  ]);
}

// ── 공지 → 시험·휴강·보강 ────────────────────────────────────────

/**
 * 아직 안 읽은 공지(tag NULL)를 읽는다. 낱말이 없으면 AI 없이 'none'. 있으면 AI가 날짜를 찾고 일정(source 'notice')을 넣는다.
 * 한 번에 AI_PER_USER개까지, AI가 실패하면 tag를 그대로 둬 다음 차례에 다시(답이 잘림처럼 다시 물어도 같을 실패는 'none'). 돌려주는 것: AI로 읽은 공지 수
 */
async function readNotices(env, userId, { noticeBody, budget, now, doFetch, token }) {
  const { results } = await env.DB.prepare(
    "SELECT id, course, title, posted_at, ext_id FROM etl_items WHERE user_id = ? AND kind = 'notice' AND tag IS NULL ORDER BY posted_at DESC LIMIT 20",
  )
    .bind(userId)
    .all();
  const writes = [];
  const since = kstIso(pastFrom(now, PAST_DAYS)); // 공지를 받는 기간의 시작(collectUser from과 같은 때)
  let asked = 0;
  for (const n of results) {
    // 이번 차례에 글을 못 받은 공지(그 과목 공지를 못 받음 · 한도)는 읽지 않은 채 다음 차례에 — 받는 기간이 지난 것만 아래에서 'none'
    if (!noticeBody.has(n.ext_id) && n.posted_at && n.posted_at >= since) continue;
    const text = noticeText(noticeBody.get(n.ext_id));
    if (!noticeBody.has(n.ext_id) || !mightHaveDates(n.title, text)) {
      writes.push(env.DB.prepare("UPDATE etl_items SET tag = 'none' WHERE id = ?").bind(n.id));
      continue;
    }
    if (asked >= AI_PER_USER || budget.left < 1 || !(env.ANTHROPIC_API_KEY || env.ANTHROPIC_API_KEY_2)) continue;
    asked += 1;
    let r;
    try {
      r = await askJson(env, {
        model: 'fast',
        system: SYSTEM,
        content: userMessage({ course: n.course, title: n.title, postedLabel: postedLabel(n.posted_at || kstIso(now)), text }),
        schema: SCHEMA,
        maxTokens: 1200, // 항목 하나에 답 160토큰쯤 — 일정이 여러 개인 공지도 잘리지 않게
        timeoutMs: FETCH_TIMEOUT_MS,
        // 보낼 때마다 한도에서 뺀다 — askJson은 칸 바꿔 다시 · 다른 키로 다시까지 한 번에 4번까지 보낸다
        fetch: (...a) => {
          if (budget.left <= 0) throw new EtlError('이번 차례 요청 한도', { budget: true });
          budget.left -= 1;
          return (doFetch ?? fetch)(...a);
        },
      });
    } catch (err) {
      console.error('eTL 공지 AI 실패', err && err.message);
      // 답은 왔는데 못 쓴 것(답 잘림 · 답 칸 없음 — llm.js가 다시 시도하지 않는 것)은 다시 물어도 같아 'none'. 429 · 5xx · 시간 초과는 다음 차례에 다시
      if (err?.status === 200 && !err.retryable) writes.push(env.DB.prepare("UPDATE etl_items SET tag = 'none' WHERE id = ?").bind(n.id));
      writes.push(logStatement(env, userId, 'llm_fail', { use: 'etl_notice', error: String(err?.message ?? err).slice(0, 160) })); // 관리 화면이 use마다 센다
      continue;
    }
    writes.push(logStatement(env, userId, 'llm', { use: 'etl_notice', model: r.model, ms: r.ms, in: r.usage.input, out: r.usage.output, blocks: r.blocks?.join(',') })); // llm.js usageDetail과 같은 칸(AI 세션 11-10 제안)
    let items = r.data?.items;
    try {
      if (typeof items === 'string') items = JSON.parse(items); // 모델이 배열을 JSON 글로 줄 때가 있다
    } catch {
      items = null;
    }
    if (!Array.isArray(items)) items = []; // AI 답은 신뢰 경계 밖 — 배열이 아니면 없는 것으로
    const events = noticeEvents(n, items, now);
    const tag = tagOf(items);
    writes.push(env.DB.prepare('UPDATE etl_items SET tag = ? WHERE id = ?').bind(tag, n.id));
    // 같은 일을 알린 다른 공지(안내 + 다시 알림)가 이미 넣은 일정(이름 · 시작이 같음)은 두 번 넣지 않는다(2_collect_ics.js skipTwins와 같은 뜻)
    if (events.length) {
      writes.push(
        env.DB.prepare(
          `INSERT INTO events (user_id, title, start, "end", place, source, ext_id)
           SELECT ?1, j.value ->> 'title', j.value ->> 'start', j.value ->> 'end', j.value ->> 'place', 'notice', j.value ->> 'extId' FROM json_each(?2) AS j
           WHERE EXISTS (SELECT 1 FROM etl WHERE user_id = ?1 AND token = ?3)
             AND NOT EXISTS (SELECT 1 FROM events x WHERE x.user_id = ?1 AND x.title = j.value ->> 'title' AND x.start = j.value ->> 'start')
           ON CONFLICT (user_id, source, ext_id) DO NOTHING`,
        ).bind(userId, JSON.stringify(events), token),
      );
    }
  }
  if (writes.length) await env.DB.batch(writes);
  return asked;
}

/** '2026-04-01 (수)' */
function postedLabel(iso) {
  const ms = Date.parse(iso);
  const d = new Date(ms + KST_MS);
  return `${kstDate(ms)} (${'일월화수목금토'[d.getUTCDay()]})`;
}

const KIND_ORDER = ['exam', 'cancel', 'makeup'];
export const tagOf = (items) => KIND_ORDER.find((k) => items.some((it) => it && it.kind === k)) || 'none';

/** AI가 찾은 칸 → 일정. 제목은 '과목 + 공지에 쓴 말'(예: '생명과학 중간고사', '생명과학 휴강'). 날짜 모름·기간 밖은 뺀다 */
export function noticeEvents(notice, items, now = Date.now()) {
  const first = kstDate(pastFrom(now, PAST_DAYS));
  const last = kstDate(kstMidnight(now) + FUTURE_DAYS * DAY_MS);
  const out = [];
  items.forEach((it, i) => {
    if (!it || !KIND_ORDER.includes(it.kind)) return;
    const when = noticeWhen(it);
    if (!when || when.start.slice(0, 10) < first || when.start.slice(0, 10) >= last) return;
    const words = String(it.title || '').trim().slice(0, 60); // AI가 쓴 말은 60자까지
    const title = `${notice.course} ${words && words !== '?' ? words : it.kind === 'exam' ? '시험' : it.kind === 'cancel' ? '휴강' : '보강'}`;
    out.push({ extId: `${notice.ext_id}-${i}`, title, start: when.start, end: when.end, place: it.place && it.place !== '?' ? String(it.place).trim().slice(0, 60) : null });
  });
  return out;
}

// ── TT Wizard 시간표 링크(11-11 컨셉) ─────────────────────────────
// 넣기는 시간표 사진(5_timetable_photo.js saveClasses)과 같은 줄을 쓴다: source 'timetable', 오늘(개강 전이면 개강일)부터 그 학기 끝까지 매주,
// 그날부터의 시간표 일정을 새 목록으로 바꾼다(다시 넣은 시간표가 이긴다). 새 목록에 없는 줄만 지우고 있는 줄은 바뀐 칸만 고친다(saveClasses와 같게 —
// 안 바뀐 수업의 리마인드 · 중요 · 구글 짝이 남고, 넣기가 한 문장이라 일정이 많아도 질의 수가 늘지 않는다). eTL API로 넣었던 앞으로의 수업(api-class-)도 지운다 —
// 시간표가 생기면 eTL 동기화가 수업을 더 넣지 않아서, 남겨 두면 같은 수업이 두 번 보인다.
const TTW_MAX_SLOTS = 60; // 한 주 수업 칸(시간표 사진 MAX_CLASSES와 같게). 기간이 한 학기(16주 안)라 한 번에 960줄까지

async function ttwizardImport(request, env, userId, now = Date.now()) {
  const body = await readJson(request);
  const code = codeOf(body && body.link);
  if (!code) return fail(400, PROBLEM.broken);
  const read = await readCode(code);
  if (read.problem) return fail(400, PROBLEM[read.problem]);
  const { link } = read;
  const load = OFFERINGS_BY_SEM[link.sem];
  if (!load) return fail(400, `이 링크는 ${semName(link.sem)} 시간표라 넣을 수 없어요. ${Object.keys(OFFERINGS_BY_SEM).map(semName).join('·')} TT Wizard 시간표 링크로 다시 넣어 주세요`);
  const book = (await load()).default;
  const classes = linkClasses(link, book);
  const rows = weeklyRows(classes);
  if (!classes.length) return fail(400, PROBLEM.empty); // 수업은 있는데 시각을 하나도 모르면 살펴보기로 보여 준다(수업마다 '시각을 몰라요', 화면이 넣기를 막음)
  if (rows.length > TTW_MAX_SLOTS) return fail(400, `수업 시간은 한 주 ${TTW_MAX_SLOTS}칸까지 넣을 수 있어요. TT Wizard 시간표를 확인해 주세요`);
  // 그 학기 안만: 개강 전이면 개강일부터 종강까지. 학기가 끝났으면 넣지 않는다(12/15 뒤 2학기 링크 등)
  const range = termRange(link.sem);
  const today = kstDate(now);
  const from = range && range.start > today ? range.start : today;
  const until = range ? range.end : semesterEnd(from);
  if (until < from) return fail(400, '이 시간표의 학기는 이미 끝나 넣을 수 없어요. 새 학기 TT Wizard 시간표 링크로 다시 넣어 주세요');
  const existing = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND start >= ? AND (source = 'timetable' OR (source = 'etl' AND ext_id LIKE 'api-class-%'))",
  )
    .bind(userId, from)
    .first();
  const summary = classes.map((c) => ({ title: c.title, found: c.found, custom: c.custom, times: c.meetings.map(([d, s, e, b, r]) => ({ day: KO_DAYS[d], start: s, end: e, place: placeOf(b, r) })) })); // 장소 글은 넣을 때(weeklyRows)와 같게
  if (!(body && body.save)) {
    return json({ ok: true, sem: link.sem, title: link.title, classes: summary, from, until, replaces: existing ? existing.n : 0 }, 200, { 'x-tachyon-wrote': '0' }); // 살펴보기는 쓰지 않는다(index.js 구글 캘린더 보내기 건너뜀)
  }
  if (!rows.length) return fail(400, PROBLEM.empty);
  // 넣기는 1분에 한 번(연결 PUT과 같게) — 되풀이해 넣어 하루 쓰기 한도를 다 쓰지 않게
  const recent = await env.DB.prepare("SELECT 1 FROM log WHERE action = 'ttwizard_import' AND at > ? AND user_id = ?").bind(kstIso(now - MANUAL_GAP_MS), userId).first();
  if (recent) return fail(429, '방금 넣었어요. 잠시 후 다시 시도해 주세요');
  const events = expandWeekly(rows, from, until);
  const list = JSON.stringify(events);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM events WHERE user_id = ?1 AND source = 'timetable' AND start >= ?2 AND ext_id NOT IN (SELECT j.value ->> 'ext_id' FROM json_each(?3) AS j)").bind(userId, from, list),
    env.DB.prepare("DELETE FROM events WHERE user_id = ? AND source = 'etl' AND ext_id LIKE 'api-class-%' AND start >= ?").bind(userId, from),
    env.DB.prepare(
      `INSERT INTO events (user_id, title, start, "end", place, source, ext_id)
       SELECT ?1, j.value ->> 'title', j.value ->> 'start', j.value ->> 'end', j.value ->> 'place', 'timetable', j.value ->> 'ext_id' FROM json_each(?2) AS j WHERE true
       ON CONFLICT (user_id, source, ext_id) DO UPDATE SET title = excluded.title, start = excluded.start, "end" = excluded."end", place = excluded.place
       WHERE events.title IS NOT excluded.title OR events.start IS NOT excluded.start OR events."end" IS NOT excluded."end" OR events.place IS NOT excluded.place`,
    ).bind(userId, list),
    logStatement(env, userId, 'ttwizard_import', { classes: classes.length, events: events.length, missing: classes.filter((c) => !c.meetings.length).length }),
  ]);
  // classes = 넣은 수업(시각을 아는 것) — 살펴보기에서 본 '수업 N개'와 같은 수
  return json({ ok: true, saved: events.length, classes: classes.filter((c) => c.meetings.length).length, from, until });
}

// 앞으로 2주의 매주 수업(시간표·eTL 수업) → TT Wizard 링크. 편람에서 이름·시각이 다 맞으면 강좌로, 아니면 직접 넣은 일정으로
async function ttwizardExport(env, userId, now = Date.now()) {
  const from = kstDate(now);
  const to = kstDate(now + 14 * DAY_MS);
  const { results } = await env.DB.prepare(
    `SELECT title, start, "end", place FROM events
      WHERE user_id = ? AND moved_to IS NULL AND start >= ? AND start < ? AND "end" IS NOT NULL
        AND (source = 'timetable' OR (source = 'etl' AND ext_id LIKE 'api-class-%'))
      ORDER BY start`,
  )
    .bind(userId, from, to)
    .all();
  const byTitle = new Map();
  for (const r of results) {
    const wd = (new Date(`${r.start.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
    const min = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
    const m = /^(\S+)동(?:\s+(.+?))?(?:호)?$/.exec(r.place || '');
    const slot = [wd, min(r.start), min(r.end) || 1440, m ? m[1] : '', m && m[2] ? m[2] : ''];
    const list = byTitle.get(r.title) || [];
    if (!list.some((x) => x[0] === slot[0] && x[1] === slot[1] && x[2] === slot[2])) list.push(slot);
    byTitle.set(r.title, list);
  }
  if (!byTitle.size) return fail(404, '앞으로 2주 안에 TT Wizard로 넘길 수업이 없어요. eTL을 연결하거나 TT Wizard 시간표 링크로 수업을 먼저 넣어 주세요');
  // 오늘이 든 학기의 편람으로(방학이면 가장 최근 학기) — 편람 줄을 더해도 먼저 적은 옛 학기로 내보내지 않게
  const sems = Object.keys(OFFERINGS_BY_SEM).sort();
  const inTerm = (s) => {
    const r = termRange(s);
    return r && r.start <= from && from <= r.end;
  };
  const sem = sems.find(inTerm) || sems.at(-1);
  const book = (await OFFERINGS_BY_SEM[sem]()).default;
  const items = toLinkItems(
    [...byTitle].map(([title, meetings]) => ({ title, meetings })),
    book,
  );
  return json({ ok: true, link: linkOf(sem, 'Tachyon에서', items), count: items.length, matched: items.filter(Array.isArray).length });
}
