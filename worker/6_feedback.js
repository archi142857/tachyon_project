// 6. 의견·오류 → GitHub 이슈 (담당: 서버 세션)
//
// 피드백 고리의 입구(계획 '피드백 고리'). 어느 화면에서든 의견을 보내면 GitHub 이슈가 되고,
// 화면 오류(window.onerror)·서버 오류도 같은 창구로 쌓인다. 같은 오류는 이슈 하나만 만든다.
//
//   POST /api/feedback        (로그인) { kind: 'bug'|'pain'|'idea', text, screen }
//                             → { ok, issue, url }  kind: 버그 / 불편 / 추가. 화면 이름·시각·기기는 자동으로 붙는다
//   POST /api/feedback/error  (로그인 없어도 됨) { message, stack, screen }  화면 오류 자동 보고
//                             → { ok, issue, duplicate, capped? }  capped: true = 오늘 새 오류 이슈 한도를 넘겨(D1로 기록을 못 보거나 못 남길 때는 이 Worker의 한도) 이슈를 만들지 않음
//   reportServerError(env, err, { request, where })  worker/index.js가 서버 오류 때 부른다
//
// 이슈는 저장소가 공개되면 누구나 본다. 그래서 이메일·전화번호·긴 숫자(학번 등)·주소(URL)는 지우고 올리고,
// 보낸 사람은 '사용자 #번호'로만 적는다(화면에도 '개인 정보는 쓰지 마세요'가 붙어 있다). @멘션 · #번호 참조는 풀리지 않게 끊는다.
// 의견 글은 log 표(action 'feedback', detail에 지운 글)에도 남긴다 — GitHub 연결 전이나 실패해도 잃지 않게.
//
// 필요한 것: 비밀값 GITHUB_TOKEN(이 저장소 Issues 쓰기만 되는 fine-grained 토큰), [vars] GITHUB_REPO
// 한도: 한 사람 의견 하루 20개, 새 오류 이슈는 전체 하루 30개(로그인 없는 화면 오류는 그날 앞 10개 안에서만),
//   로그인 없는 화면 오류 보고는 보내는 곳(IP)마다 1분에 10개.

import { json, fail, readJson } from './lib/http.js';
import { kstIso, kstDate, DAY_MS } from './lib/time.js';
import { logStatement, packDetail } from './lib/log.js';

const KINDS = { bug: '버그', pain: '불편', idea: '추가' };
const FEEDBACK_PER_DAY = 20;
const ERROR_ISSUES_PER_DAY = 30;
const ANON_ISSUES_PER_DAY = 10; // 로그인 없는 화면 오류는 그날 새 오류가 이만큼 되기 전까지만 이슈로(누구나 보내서, 남이 하루 자리를 다 채우지 않게)
const ERRORS_PER_MINUTE = 10; // 로그인 없는 화면 오류 보고: 보내는 곳(IP)마다 1분에

export async function handle(request, env, ctx, user) {
  const { pathname } = new URL(request.url);
  if (pathname !== '/api/feedback' && pathname !== '/api/feedback/error') return fail(404, '없는 주소예요');
  if (request.method !== 'POST') return json({ ok: false, error: '그 방법으로는 안 받아요' }, 405, { allow: 'POST' });
  if (pathname === '/api/feedback') return sendFeedback(request, env, user);
  return clientError(request, env, user);
}

// ── 의견 버튼 ────────────────────────────────────────────────────

async function sendFeedback(request, env, user) {
  if (!user) return fail(401, '로그인이 필요해요');
  const body = await readJson(request);
  const kind = body && body.kind;
  // hasOwn: 'constructor' · '__proto__' 같은 객체 기본 이름은 종류가 아니다
  if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) return fail(400, "kind는 'bug'(버그)·'pain'(불편)·'idea'(추가) 가운데 하나예요");
  // 글이 아니면 '[object Object]'로 올리지 않게. 거르기 전에 잘라 긴 글에도 빨리 끝나게
  const text = typeof body.text === 'string' ? scrub(body.text.slice(0, 1000)).slice(0, 500) : '';
  if (!text) return fail(400, '한 줄이라도 적어 주세요');
  const screen = scrub(typeof body.screen === 'string' ? body.screen.slice(0, 200) : '').slice(0, 60) || '?';
  const [place, tag] = splitScreen(screen); // 이슈에는 화면 이름은 화면 줄, 기기 꼬리표는 기기 줄로(오류 이슈와 같게). log에는 받은 그대로

  // 기록을 먼저, 한도 검사와 한 문장으로 쓴다: 동시에 보낸 요청도 한도를 넘지 못하고,
  // 이슈를 만든 뒤 기록이 실패해 '실패'로 보이고 다시 보내 같은 이슈가 또 생기는 일이 없게
  const saved = await env.DB.prepare(
    `INSERT INTO log (user_id, action, detail, at) SELECT ?1, 'feedback', ?2, ?3
      WHERE (SELECT count(*) FROM log WHERE action = 'feedback' AND at >= ?4 AND user_id = ?1) < ?5 RETURNING id`,
  )
    .bind(user.id, packDetail({ kind, screen, issue: null, text }), kstIso(), `${kstDate()}T00:00:00+09:00`, FEEDBACK_PER_DAY)
    .first();
  if (!saved) return fail(429, `의견은 하루 ${FEEDBACK_PER_DAY}개까지 보낼 수 있어요. 내일 다시 보내 주세요`);

  const label = KINDS[kind];
  const issue = await createIssue(env, {
    title: `[${label}] ${firstLine(text).slice(0, 60)}`,
    body: [text, '', '---', `- 종류: ${label}`, `- 화면: ${place}`, `- 시각: ${kstIso()}`, `- 기기: ${[device(request), ...tag].join(' · ')}`, `- 보낸 사람: 사용자 #${user.id}`, '', FOOTER].join('\n'),
    labels: ['의견', label],
  });
  if (issue) {
    try {
      await env.DB.prepare('UPDATE log SET detail = ? WHERE id = ?').bind(packDetail({ kind, screen, issue: issue.number, text }), saved.id).run();
    } catch (err) {
      console.error('의견: 이슈 번호 기록 실패', err && err.message); // 의견은 이미 log와 이슈에 있다
    }
  }
  return json({ ok: true, issue: issue ? issue.number : null, url: issue ? issue.html_url : null });
}

const FOOTER = '(Tachyon ‘의견 보내기’로 만든 이슈. 이메일, 전화번호, 긴 숫자, 주소는 지우고 올림)';

// ── 오류 자동 보고 ───────────────────────────────────────────────

async function clientError(request, env, user) {
  if (!user && tooOften(request)) return fail(429, '오류 보고가 너무 잦아요. 잠시 후 다시 보내 주세요');
  const body = await readJson(request, 4 * 1024); // 화면은 message 300 · stack 2000자까지 보낸다(web/src/main.jsx)
  if (!body || typeof body.message !== 'string' || !body.message.trim()) return fail(400, 'message가 필요해요');
  const host = new URL(request.url).host;
  // 화면 이름 뒤 기기 꼬리표('dashboard · Android · 앱 · 412×915', splitScreen)는 기기 줄로.
  // 같은 오류 열쇠(어디서 + 메시지)가 창 크기 · 기기마다 달라져 이슈가 따로 생기지 않게
  const [name, tail] = splitScreen(scrub(typeof body.screen === 'string' ? body.screen : ''));
  const result = await reportError(env, {
    where: `화면 ${name}`,
    message: body.message,
    stack: typeof body.stack === 'string' ? body.stack : '',
    device: [device(request), ...tail].join(' · ').slice(0, 120),
    userId: user ? user.id : null,
    cap: user ? ERROR_ISSUES_PER_DAY : ANON_ISSUES_PER_DAY,
    host,
  });
  return json({ ok: true, ...result });
}

// 로그인 없는 보고는 보내는 곳(IP)마다 1분에 ERRORS_PER_MINUTE개: 누구나 보낼 수 있어서, 한 곳이 D1 읽기 · 이슈 한도를 다 쓰지 않게.
// 로그인한 보고는 세지 않는다(학교 Wi-Fi처럼 여러 사람이 IP 하나를 함께 쓴다).
// ponytail: Worker isolate마다 따로 센다(대략). 정확히 막으려면 Cloudflare rate limiting binding
const recent = new Map(); // IP → { minute, n }
function tooOften(request) {
  const ip = request.headers.get('cf-connecting-ip'); // Cloudflare가 늘 붙인다(시험에는 없음)
  if (!ip) return false;
  const minute = Math.floor(Date.now() / 60000);
  const last = recent.get(ip);
  const n = last && last.minute === minute ? last.n + 1 : 1;
  if (recent.size >= 1000) recent.clear(); // 기억이 끝없이 늘지 않게
  recent.set(ip, { minute, n });
  return n > ERRORS_PER_MINUTE;
}

/** worker/index.js가 서버 오류 때 부른다(ctx.waitUntil 안에서). 실패해도 던지지 않는다. */
export async function reportServerError(env, err, { request, where } = {}) {
  try {
    const path = request ? hidePath(new URL(request.url).pathname) : '';
    return await reportError(env, {
      where: where || `서버 ${request ? `${request.method} ${path}` : '?'}`,
      message: `${(err && err.name) || 'Error'}: ${(err && err.message) || String(err)}`,
      stack: (err && err.stack) || '',
      device: 'Cloudflare Worker',
      userId: null,
    });
  } catch (e) {
    console.error('오류 보고 실패', e && e.message);
    return { issue: null };
  }
}

/** 같은 오류(어디서 + 메시지 모양)는 이슈 하나만. 이미 보고했으면 duplicate. 완료로 닫은 이슈의 오류가 다시 나면 새 이슈. */
// D1이 안 될 때(11-12 무료 하루 읽기 한도처럼) log로 같은 오류를 못 찾는다 → 이 Worker 안 기억과 GitHub의 열린 이슈로 거른다.
// 쓰기만 막힌 날(하루 쓰기 한도)에도 log에 못 남긴 오류는 이 기억으로 거른다.
const seenHere = new Map(); // 같은 오류 열쇠 → 이슈 번호(D1로 못 찾거나 못 남긴 것)
const HERE_MAX = 5; // D1로 기록을 못 보거나 못 남길 때 이 Worker가 기억으로 다루는 오류 종류 수 한도(GitHub에서 찾기 · 만들기를 이만큼만)
let unlogged = 0; // 오늘 log에 못 남긴 새 오류 수: 쓰기만 막힌 날은 log가 늘지 않아 하루 한도 대신 이것으로 막는다
let hereDay = 0; // seenHere · unlogged를 채운 날(UTC = D1 하루 한도가 풀리는 날). 날이 바뀌면 비운다
const making = new Map(); // 같은 오류 열쇠 → 만드는 중인 이슈 번호(Promise): 동시에 난 같은 오류가 이슈를 둘 만들지 않게
const openHere = new Map(); // 같은 오류 열쇠 → 이슈가 열려 있는 것을 본 날(한국 날짜): GitHub에 하루 한 번만 묻는다

async function reportError(env, { where: rawWhere, message, stack, device: dev, userId, host = null, cap = ERROR_ISSUES_PER_DAY }) {
  // 거르기 전에 잘라 둔다(긴 글에도 빨리 끝나게). where도 거른다(앞으로 다른 곳이 넘기는 글도)
  const where = scrub(String(rawWhere).slice(0, 240), host).slice(0, 120);
  const msg = scrub(String(message).slice(0, 600), host).slice(0, 300);
  const fp = await fingerprint(`${where}\n${msg.replace(/\d+/g, '#')}`);
  const day = Math.floor(Date.now() / DAY_MS);
  if (day !== hereDay) {
    seenHere.clear();
    unlogged = 0;
    hereDay = day;
  }
  if (seenHere.has(fp)) return { issue: seenHere.get(fp), duplicate: true };
  let dbOk = true;
  try {
    // 이슈가 있는 줄을 먼저 본다. GitHub 연결 전에 난 오류(이슈 없음)는 연결된 뒤 처음 다시 날 때 이슈를 만든다.
    // detail은 JSON.stringify 글이라 LIKE로 찾는다(json_extract는 다른 기능이 남긴 JSON 아닌 줄에서 멈출 수 있어서).
    // 30일 안의 줄만 본다(log_action_at 색인이 그 기간만 읽게). 더 오래된 오류는 새 이슈가 하나 더 생길 뿐이다
    const seen = await env.DB.prepare(
      `SELECT detail, at FROM log WHERE action = 'error_report' AND at >= ? AND detail LIKE ?
        ORDER BY detail LIKE '%"issue":null%', id DESC LIMIT 1`,
    )
      .bind(kstIso(Date.now() - 30 * DAY_MS), `%"fp":"${fp}"%`)
      .first();
    const seenIssue = seen ? issueOf(seen.detail) : null;
    // 오늘 GitHub이 못 만든 오류(failed)는 다시 부르지 않는다: 되풀이가 하루 한도를 채워 다른 새 오류를 막지 않게
    const failedToday = seen && seen.detail.includes('"failed":true') && seen.at >= `${kstDate()}T00:00:00+09:00`;
    if (seen && seenIssue === null && (!githubReady(env) || failedToday)) return { issue: null, duplicate: true };
    if (seenIssue !== null && (await stillOpen(env, fp, seenIssue))) return { issue: seenIssue, duplicate: true };
    if (unlogged >= HERE_MAX || (await countToday(env, 'error_report')) >= cap) return { issue: null, duplicate: false, capped: true };
  } catch (err) {
    dbOk = false;
    console.error('오류 보고: D1로 같은 오류 찾기 실패', err && err.message);
    if (seenHere.has(fp)) return { issue: seenHere.get(fp), duplicate: true };
    if (!githubReady(env) || seenHere.size >= HERE_MAX) return { issue: null, duplicate: false, capped: true };
    const open = await findOpenIssue(env, fp);
    seenHere.set(fp, open);
    if (open !== null) return { issue: open, duplicate: true };
  }

  const lines = scrub(String(stack).slice(0, 4000), host).split('\n');
  // stack 첫 줄이 메시지면 뺀다: V8은 첫 줄이 '이름: 메시지'(Chrome 화면 오류 메시지는 앞에 'Uncaught ', 긴 메시지는 300자에서 잘림)
  const bare = msg.replace(/^Uncaught /, '').trim();
  if (bare && lines[0].trim().startsWith(bare)) lines.shift();
  const code = [msg, ...lines.slice(0, 12)].join('\n');
  if (making.has(fp)) return { issue: await making.get(fp), duplicate: true }; // 같은 Worker에서 같은 오류 이슈를 만드는 중
  const job = createIssue(env, {
    title: `[오류] ${where}: ${firstLine(msg).slice(0, 70)}`,
    code,
    body: [
      `- 어디서: ${where}`,
      `- 처음 난 시각: ${kstIso()}`,
      `- 기기: ${dev}`,
      `- 사용자: ${userId ? `#${userId}` : dev === 'Cloudflare Worker' ? '모름(서버 오류)' : '로그인 전'}`,
      `- 같은 오류 열쇠: ${fp}`,
      '',
      '(Tachyon 오류 자동 보고. 같은 오류로는 이슈를 다시 만들지 않음. 완료로 닫은 뒤 다시 나면 새 이슈)',
    ].join('\n'),
    labels: ['오류', '자동'],
  }).then((issue) => (issue ? issue.number : null));
  making.set(fp, job);
  const number = await job;
  if (!dbOk) {
    seenHere.set(fp, number);
    making.delete(fp);
    return { issue: number, duplicate: false };
  }
  try {
    // 사람 번호 없이 남긴다: 계정 지우기가 그 사람 log를 지워도 '같은 오류 → 이슈'를 잊지 않게(보낸 사람은 이슈 본문에 있다)
    // failed = GitHub이 못 만듦(토큰 기한 등): 그날은 같은 오류로 다시 부르지 않는다
    const failed = number === null && githubReady(env);
    await logStatement(env, null, 'error_report', failed ? { fp, where, issue: null, failed } : { fp, where, issue: number }).run();
  } catch (err) {
    seenHere.set(fp, number);
    unlogged += 1;
    console.error('오류 보고: log 기록 실패', err && err.message);
  }
  making.delete(fp);
  return { issue: number, duplicate: false };
}

// ── GitHub ───────────────────────────────────────────────────────

function githubReady(env) {
  return Boolean(env.GITHUB_TOKEN && env.GITHUB_REPO);
}

function issueOf(detail) {
  try {
    const n = JSON.parse(detail).issue;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

const githubHeaders = (env) => ({
  authorization: `Bearer ${env.GITHUB_TOKEN}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  'content-type': 'application/json',
  'user-agent': 'Tachyon-feedback',
});
const GITHUB_WAIT_MS = 8000; // GitHub이 답하지 않아도 의견 보내기가 '보내는 중'에 묶이지 않게

/** 만든 이슈가 아직 열려 있는지. 완료로 닫혔으면 false(되돌아온 버그 → 새 이슈). 같은 오류는 하루 한 번만 묻고, 못 물으면 열린 것으로 친다 */
async function stillOpen(env, fp, number) {
  const today = kstDate();
  if (!githubReady(env) || openHere.get(fp) === today) return true;
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues/${number}`, { headers: githubHeaders(env), signal: AbortSignal.timeout(GITHUB_WAIT_MS) });
    const it = res.ok ? await res.json() : null;
    if (it && it.state === 'closed' && it.state_reason === 'completed') return false;
  } catch {
    // 못 물으면 열린 것으로 친다(이슈를 더 만들지 않는 쪽)
  }
  if (openHere.size >= 1000) openHere.clear(); // 기억이 끝없이 늘지 않게
  openHere.set(fp, today);
  return true;
}

/** 열린 이슈(최근 30개) 가운데 본문에 이 '같은 오류 열쇠'가 있는 것의 번호, 없거나 못 보면 null */
async function findOpenIssue(env, fp) {
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues?state=open&per_page=30`, { headers: githubHeaders(env), signal: AbortSignal.timeout(GITHUB_WAIT_MS) });
    if (!res.ok) return null;
    const list = await res.json();
    // 열쇠 줄은 마지막 것만 본다: 그 앞(울타리 안 stack · 어디서 · 기기 줄)은 보낸 사람이 쓴 글이라 가짜 열쇠 줄이 들 수 있다
    const keyLine = (body) => body.slice(body.lastIndexOf('- 같은 오류 열쇠: ')).split('\n')[0].trim();
    const hit = Array.isArray(list) ? list.find((it) => typeof it.body === 'string' && keyLine(it.body) === `- 같은 오류 열쇠: ${fp}`) : null;
    return hit ? hit.number : null;
  } catch {
    return null;
  }
}

/** 이슈를 만든다. 토큰이 없거나 실패하면 null(의견은 log에 남아 있음). 라벨이 없으면 GitHub이 만든다. code = 본문 맨 위 코드 울타리에 넣을 글(오류 메시지 · stack) */
export async function createIssue(env, { title, code, body, labels }) {
  if (!githubReady(env)) return null;
  const post = (payload) =>
    fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: githubHeaders(env),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(GITHUB_WAIT_MS),
    });
  // 글이 GitHub 기능으로 풀리지 않게: @멘션(아무에게나 알림)과 #번호 · 남의저장소#번호 참조(그 이슈에 '언급' 기록)는
  // @ · # 뒤에 보이지 않는 글자(U+200B)를 넣어 끊는다. 로그인 없는 오류 보고도 여기로 와서 한 곳에서 막는다
  const quiet = (text) => text.replace(/([@#])(?=[\w-])/g, '$1\u200b');
  // 울타리 안은 끊지 않는다: GitHub은 코드 안의 @ · #을 풀지 않고, 끊으면 '@capacitor/core' 같은 글을 복사할 때 보이지 않는 글자가 섞인다
  const fence = code && '`'.repeat(Math.max(3, ...(code.match(/`+/g) || []).map((run) => run.length + 1))); // 글 속 ```가 울타리를 닫지 못하게 더 길게
  const issue = { title: quiet(title), body: code ? [fence, code, fence, '', quiet(body)].join('\n') : quiet(body) };
  try {
    let res = await post({ ...issue, labels });
    if (res.status === 422) res = await post(issue); // 라벨 문제면 라벨 없이 한 번 더
    if (!res.ok) {
      console.error('GitHub 이슈 만들기 실패', res.status);
      return null;
    }
    const data = await res.json();
    return { number: data.number, html_url: data.html_url };
  } catch (err) {
    console.error('GitHub 연결 실패', err && err.message);
    return null;
  }
}

// ── 도우미 ───────────────────────────────────────────────────────

/**
 * 공개될 글에서 개인 정보로 보이는 것을 지운다: 이메일, 주소(URL), 전화번호, 학번·긴 숫자, 토큰 모양 글자.
 * keepHost(이 앱의 주소)의 URL은 경로만 남긴다(오류가 난 파일·줄을 알아야 해서). 묻는 글(?…)은 버린다.
 */
export function scrub(value, keepHost = null) {
  if (value == null) return '';
  return String(value)
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g, '[이메일]') // 길이 상한: 긴 글에서 시작 자리마다 다시 훑지 않게
    .replace(/(webcals?|https?):\/\/[^\s)"'<>]+/gi, (url) => {
      try {
        const u = new URL(url.replace(/^webcals?:/i, 'https:'));
        return keepHost && u.host === keepHost ? hidePath(u.pathname) : `[주소 ${siteOf(u.hostname)}]`;
      } catch {
        return '[주소]';
      }
    })
    // www.example.com/… 처럼 scheme 없는 주소. 'Node.js/React'처럼 파일 확장자 뒤 /는 주소가 아니다(.md · .py는 나라 도메인이라 지운다)
    .replace(/\b(?:[\w-]{1,63}\.){1,8}(?!(?:js|jsx|ts|tsx|css|json)\/)[a-z]{2,24}\/[^\s)"'<>]*/gi, (url) => `[주소 ${siteOf(url.split('/')[0])}]`)
    .replace(/\bwww\.(?:[\w-]{1,63}\.){0,7}[a-z]{2,24}\b/gi, (host) => `[주소 ${siteOf(host)}]`) // 경로 없는 www. 주소(GitHub이 링크로 바꾼다)
    .replace(/(?:\+82[-\s.]?|\b0)1[016-9][-\s.]?\d{3,4}[-\s.]?\d{4}\b/g, '[전화]')
    .replace(/(?:\+82[-\s.]?|\b0)\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}\b/g, '[전화]') // 02-123-4567 같은 집·사무실 번호
    .replace(/\b\d{4}[-\s]\d{5}\b(?!\s*원)/g, '[번호]') // 학번 모양 2026-12345 · 2026 12345(금액 '1000 25000원'은 빼고)
    .replace(/[\w-]{20,}/g, (word, at, all) => {
      const file = /^\.(?:js|css)\b/.test(all.slice(at + word.length, at + word.length + 5)); // Vite가 나눈 화면 파일 이름('FeedbackSheet-B1x2Y3zQ.js')은 남긴다
      return !file && count(word, /\d/g) >= 3 && count(word, /[a-z]/gi) >= 3 ? '[토큰]' : word;
    })
    // 끊어 쓴 긴 번호(카드 · 계좌 · 주민등록번호 꼴). 날짜(2026.11.24)는 빼고 센다 — 날짜 둘('2026.11.24 - 2026.11.28') · 날짜 시각은 남는다
    .replace(/\+?\d[\d .-]{8,}\d/g, (m) => (count(m.replace(DATE, ''), /\d/g) >= 11 ? '[번호]' : m))
    .replace(/\d{8,}/g, '[번호]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim();
}

const count = (text, re) => (text.match(re) || []).length;
const DATE = /(?<!\d)(?:19|20)\d\d[.-](?:0?[1-9]|1[0-2])[.-](?:0?[1-9]|[12]\d|3[01])(?!\d)/g; // 2026.11.24 · 2026-11-24(앞뒤에 숫자가 더 붙으면 날짜가 아님)

/** 주소에서 남길 이름: 등록 도메인만(맨 앞 이름은 사람 아이디일 수 있다 — hong.tistory.com → tistory.com, myetl.snu.ac.kr → snu.ac.kr) */
function siteOf(host) {
  const names = host.toLowerCase().split('.');
  if (/^\d+$/.test(names.at(-1))) return 'IP'; // 192.168.0.1 같은 주소는 숫자를 남기지 않는다
  const keep = names.length > 2 && /^[a-z]{2}$/.test(names.at(-1)) && names.at(-2).length <= 3 ? 3 : 2; // ac.kr · co.uk · com.au 같은 2단 끝은 셋
  return names.slice(-keep).join('.');
}

/** 이 앱 경로 속 비밀 조각을 가린다: 구독 주소 서명(…ics), 16자 넘는 조각(초대 코드 등 — /api 길 이름은 모두 더 짧다)은 '…', 숫자 번호는 :id */
function hidePath(path) {
  return path
    .replace(/\/[^/]+\.ics\b/, '/….ics')
    .replace(/\/[\w-]{16,}(?![\w.-])/g, '/…')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

function firstLine(text) {
  return String(text).split('\n')[0].trim();
}

/**
 * 화면이 보낸 screen → [화면 이름, 기기 꼬리표 조각들]. 화면은 이름('대시보드 · 오늘', 오류는 'dashboard') 뒤에
 * 기기 꼬리표 세 조각('Android · 앱 · 412×915', web/src/api.js deviceLabel)을 붙여 보낸다 → 끝 세 조각만 꼬리표.
 * 줄바꿈 · 탭은 한 칸으로: 둘 다 이슈 본문의 코드 울타리 밖 줄에 들어가서, 로그인 없는 오류 보고도 제목 · 가짜 '- 사용자:' 줄을 끼우지 못하게
 */
function splitScreen(text) {
  const parts = text.replace(/\s+/g, ' ').split(' · ');
  const tail = parts.length > 3 ? parts.splice(-3) : [];
  return [parts.join(' · ').slice(0, 60) || '?', tail];
}

const OS_NAMES = [
  [/iPhone|iPad/, 'iOS'], // 화면이 붙이는 기기 꼬리표(web/src/api.js deviceLabel)와 같은 이름
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X/, 'Mac'],
  [/Windows/, 'Windows'],
  [/Linux/, 'Linux'],
];
const BROWSERS = [
  // 카카오톡 · 네이버 앱 안 브라우저(인앱)와 웨일은 UA에 Chrome이 들어 먼저 본다(인앱은 구글 로그인이 막히는 곳이라 따로 가려 적는다)
  [/KAKAOTALK\/?\s?(\d+)/i, '카카오톡'],
  [/NAVER\(inapp;[^)]*?(\d+)\.\d+/, '네이버 앱'],
  [/Whale\/(\d+)/, '웨일'],
  [/SamsungBrowser\/(\d+)/, '삼성 인터넷'],
  [/Edg\/(\d+)/, 'Edge'],
  [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
  [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
  [/Version\/(\d+)[\d.]* .*Safari/, 'Safari'],
];

/** User-Agent → 'Android · Chrome 131' 같은 짧은 이름 */
export function device(request) {
  const ua = (request && request.headers.get('user-agent')) || '';
  const os = (OS_NAMES.find(([re]) => re.test(ua)) || [null, '?'])[1];
  let browser = '?';
  for (const [re, name] of BROWSERS) {
    const m = re.exec(ua);
    if (m) {
      browser = `${name} ${m[1]}`;
      break;
    }
  }
  return `${os} · ${browser}`;
}

async function countToday(env, action) {
  const row = await env.DB.prepare('SELECT count(*) AS n FROM log WHERE action = ? AND at >= ?').bind(action, `${kstDate()}T00:00:00+09:00`).first();
  return row ? row.n : 0;
}

async function fingerprint(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
