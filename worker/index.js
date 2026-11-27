// Tachyon Project 서버 입구. wrangler.toml run_worker_first의 주소(/api/* · /mcp · /oauth/* · /.well-known/*)만 여기로 온다(나머지는 web/ 화면 파일).
// 기능은 번호 붙은 파일(1_login.js, 2_collect_ics.js …)에 두고 여기서는 주소만 나눈다.
//
//   /api/health      → 여기서 바로 (DB 표 수, 아직 안 넣은 비밀값 이름, Claude 키 수, D1 한도 · 오류 첫 줄)
//   /api/login*      → 1_login.js            구글 로그인·내 정보·로그아웃
//   /api/feeds*      → 2_collect_ics.js      캘린더(ICS) 주소·수집
//   /api/memo*       → 3_memo_popup.js       메모 → 즉시 팝업
//   /api/briefing*   → 4_night.js            밤 정리·아침 브리핑
//   /api/timetable*  → 5_timetable_photo.js  시간표 사진
//   /api/feedback*   → 6_feedback.js         의견·오류 → GitHub 이슈
//   /api/tasks*, /api/events*, /api/reminders → 7_items.js   할 일·일정 읽기·고치기·리마인드
//   /api/calendar*   → 8_calendar_feed.js    폰 달력에서 구독하는 Tachyon ICS
//   /api/etl*        → 9_etl.js              eTL API(학생 개인 토큰, 선택): 과제·공지·강의자료·과목 일정
//   /api/together*   → 10_together.js        친구·그룹·모임 시간표(표가 원격 D1에 생기기 전에는 503 '준비 중')
//   /api/admin*      → 11_admin.js           개발자 보기: 사용자 활동 합계(ADMIN_EMAILS에 든 사람만, 아니면 404)
//   /api/gcal*       → 12_gcal.js            구글 캘린더 실시간 양방향 연동(노션 캘린더는 구글 캘린더를 보여 줌). 쓰기 요청 뒤에도 부른다(아래)
//   /mcp, /oauth/*, /.well-known/*, /api/ai* → 13_mcp.js   AI 앱(Claude·ChatGPT·Gemini) 연결: 원격 MCP 서버 + 그 로그인(OAuth)
//   /api/activities  → 15_activities.js      활동 모아보기: 서울대 공개 게시판(SNU 캘린더 · 일반공지) → AI 카드(로그인 없이 읽힘, R2 한 파일)
//   /api/chat*       → 16_chat.js            메신저에서 일정 찾기(안드로이드 앱이 모은 메시지 글 → 일정·할 일 후보, 저장 안 함)
//   /api/news*       → 17_news.js            eTL 새 소식 · 제출 확인(9_etl.js가 받을 때 적은 소식 읽기, 알림 종류)
//
// 번호 파일 약속: `export async function handle(request, env, ctx, user)`
//   user = 로그인한 사람의 users 행(로그인 안 했으면 null). Cron이 필요하면 `export async function scheduled(event, env, ctx)`.
// 새 번호 파일은 아래 ROUTES(주소)와 IMPORTERS(번호)에 한 줄씩 더해야 연결된다. 목록에 있는데 파일이 아직 없으면 그 주소는 501.

import { getUser } from "./lib/auth.js";
import { json, fail } from "./lib/http.js";
import { warmUp } from "./lib/ics.js";
import { dbProblem, recentLimit, DB_PROBLEM_REPLY } from "./lib/dberror.js";
import { reportLater } from "./lib/log.js";
import { kstIso } from "./lib/time.js";

// 캘린더(ICS) 해석 코드는 Worker가 시작할 때(전역 실행 = 요청 CPU 한도 밖, 시작 한도 1초 안) 한 번 돌려 둔다.
// 번호 파일은 처음 부를 때 초기화되므로, 그대로 두면 처음 받는 캘린더가 무료 요금제 한도(CPU 10ms)를 넘는다
// (11-09 workerd 측정, 지어낸 72KB 구글 캘린더: 처음 해석 10~16ms → 데워 두면 4~6ms).
warmUp();

export const ROUTES = [
  ["/api/login", "1_login"],
  ["/api/feeds", "2_collect_ics"],
  ["/api/memo", "3_memo_popup"],
  ["/api/briefing", "4_night"],
  ["/api/timetable", "5_timetable_photo"],
  ["/api/feedback", "6_feedback"],
  ["/api/tasks", "7_items"],
  ["/api/events", "7_items"],
  ["/api/reminders", "7_items"],
  ["/api/calendar", "8_calendar_feed"],
  ["/api/etl", "9_etl"],
  ["/api/together", "10_together"],
  ["/api/admin", "11_admin"],
  ["/api/gcal", "12_gcal"],
  ["/mcp", "13_mcp"],
  ["/oauth", "13_mcp"],
  ["/.well-known", "13_mcp"],
  ["/api/ai", "13_mcp"],
  ["/api/activities", "15_activities"],
  ["/api/chat", "16_chat"],
  ["/api/news", "17_news"],
];

// wrangler.toml의 crons가 모두 여기 있어야 한다 (UTC, 없는 Cron은 건너뛴다)
export const CRONS = {
  "*/15 * * * *": "2_collect_ics", // 15분마다 ICS 수집
  "30,40,50 16-20 * * *": "4_night", // 한국 01:30~05:50에 15번 밤 정리(한 번에 4명 → 하루 60명, 4_night.js NIGHT_USERS_PER_RUN)
  "*/10 * * * *": "9_etl", // eTL API 수집(오래 안 받은 사람부터, 요청 한도 안에서)
  "*/30 * * * *": "12_gcal", // 구글 캘린더: 알림 채널 새로 열기 · 놓친 알림 메우기 · 하루 한 번 전체 받기
};

// 쓰기 요청이 끝나면 바뀐 일정을 구글 캘린더에 바로 보낸다(연동한 사람만, 안 한 사람은 DB 읽기 한 번). 일정을 안 건드리는 곳은 뺀다(주소로 더 가르는 것은 아래 changesEvents)
const NO_GCAL_AFTER = new Set(["1_login", "4_night", "6_feedback", "10_together", "11_admin", "12_gcal", "13_mcp", "15_activities", "16_chat", "17_news"]);
// 읽기 요청. 이 밖은 쓰기라 Origin을 보고, 끝나면 구글 캘린더에 보낸다
const READS = new Set(["GET", "HEAD", "OPTIONS"]);
// 다른 곳(AI 앱의 서버·브라우저)에서 바로 부르는 주소. 쿠키가 아니라 토큰으로 사람을 알아서 다른 사이트에서 와도 된다(13_mcp.js)
const CROSS_SITE_OK = new Set(["/mcp", "/oauth/token", "/oauth/register"]);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/health") {
        // 아직 안 넣은 비밀값 이름(값은 안 보임). APP_SECRET은 16자보다 짧아도 넣지 않은 것으로 본다(lib/secret.js가 받지 않음). 설정이 끝나면 빈 배열.
        const missing = ["APP_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ANTHROPIC_API_KEY", "GITHUB_TOKEN"].filter(
          (k) => !env[k] || (k === "APP_SECRET" && String(env[k]).length < 16),
        );
        // 들어 있는 Claude 키 개수(0~2, 값은 안 보임) — 둘째 키(ANTHROPIC_API_KEY_2, 팀원끼리 API 나눠 쓰기)를 넣었는지 밖에서 보려고(11-17)
        const ai_keys = [env.ANTHROPIC_API_KEY, env.ANTHROPIC_API_KEY_2].filter(Boolean).length;
        try {
          const row = await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").first();
          // 읽기 하나가 지나가도 이 Worker가 방금 한도 오류(읽기·쓰기)를 봤으면 같이 알린다(lib/dberror.js)
          const seen = recentLimit();
          if (seen) return Response.json({ ok: false, tables: row.n, problem: "limit", seen: kstIso(seen), missing, ai_keys }, { status: 503 });
          return Response.json({ ok: true, tables: row.n, missing, ai_keys });
        } catch (err) {
          // D1이 답하지 않을 때 그 까닭(무료 한도·바쁨 등)을 밖에서 바로 보게 오류 글 첫 줄만. 개인 정보는 없는 글이다.
          console.error("health: D1 실패", err && err.message);
          return Response.json({ ok: false, db: dbError(err), problem: dbProblem(err), missing, ai_keys }, { status: 503 });
        }
      }

      // 안드로이드 앱 링크(11-28): 이 주소의 /j/… 링크를 폰이 앱으로 열게 하는 확인 파일. 지문은 wrangler.toml ANDROID_CERT_SHA256(서명 열쇠 · 플레이 서명 열쇠, 쉼표로)
      if (url.pathname === "/.well-known/assetlinks.json") return Response.json(assetLinks(env));
      // 초대 링크(11-28): 앱이 있으면 폰이 앱으로 열고(위 확인 파일), 없으면 웹 화면 /?join=… 으로
      const join = /^\/j\/([A-Za-z0-9_-]{4,64})\/?$/.exec(url.pathname);
      if (join) return Response.redirect(`${url.origin}/?join=${join[1]}`, 302);
      // 앱 받기 한 주소(11-28): Releases '앱-시험판'의 최신 APK로. 화면 · 안내 글은 이 주소만 쓴다
      if (url.pathname === "/app") return Response.redirect(`https://github.com/${env.GITHUB_REPO || "archi142857/tachyon_project"}/releases/download/${encodeURIComponent("앱-시험판")}/tachyon.apk`, 302);

      const name = routeFor(url.pathname);
      if (!name) return fail(404, "없는 주소예요");
      if (!READS.has(request.method) && !sameOrigin(request) && !CROSS_SITE_OK.has(url.pathname)) {
        return fail(403, "다른 사이트에서 온 요청은 받지 않아요. Tachyon 화면에서 다시 시도해 주세요");
      }
      const mod = await loadModule(name);
      if (!mod || typeof mod.handle !== "function") return fail(501, "아직 준비 중인 기능이에요. 나중에 다시 시도해 주세요");

      let user = null;
      let authProblem = null; // 로그인 확인이 D1 사정(무료 하루 한도·잠깐 바쁨)으로 안 됐으면 'limit' · 'busy'
      try {
        user = await getUser(request, env);
      } catch (err) {
        console.error("로그인 확인 실패", err && err.message);
        authProblem = dbProblem(err);
        if (authProblem) reportLater(env, ctx, err, { where: "서버 D1" });
      }
      const res = await mod.handle(request, env, ctx, user);
      // 그때 번호 파일이 '로그인이 필요해요'(401)로 답하면 화면이 로그인이 풀린 줄 안다 → 503과 안내 글로(로그인 없이 되는 주소는 그대로).
      // 개발자 보기(11_admin)는 로그인 안 한 사람을 404로 숨겨서 그 404도(개발자가 '없는 주소'로 보지 않게)
      const lostLogin = res instanceof Response && (res.status === 401 || (name === "11_admin" && res.status === 404));
      if (authProblem && lostLogin) return errorReply(request, 503, DB_PROBLEM_REPLY[authProblem]);
      if (user && res instanceof Response && res.ok && !READS.has(request.method) && changesEvents(name, url.pathname, res)) {
        ctx.waitUntil(loadModule("12_gcal").then((m) => m && m.afterWrite(env, user.id)).catch((err) => console.error("구글 캘린더 보내기 실패", err && err.message)));
      }
      // 번호 파일이 맞는 길을 못 찾고 아무것도 안 돌려주면(빠뜨린 return) 런타임 오류 대신 404
      return res instanceof Response ? res : fail(404, "없는 주소예요");
    } catch (err) {
      // 구독 주소의 서명(…ics)은 로그에 남기지 않는다(6_feedback.js 오류 보고와 같게)
      console.error("서버 오류", request.method, url.pathname.replace(/\/[^/]+\.ics$/, "/….ics"), err && err.stack);
      // D1 쪽 사정(무료 하루 한도·잠깐 바쁨)이면 주소와 상관없이 이슈 하나로 모으고, 화면에는 503과 안내 글
      const problem = dbProblem(err);
      reportLater(env, ctx, err, problem ? { where: "서버 D1" } : { request });
      if (problem) return errorReply(request, 503, DB_PROBLEM_REPLY[problem]);
      return errorReply(request, 500, { error: "서버에서 오류가 났어요. 잠시 후 다시 시도해 주세요" });
    }
  },

  async scheduled(event, env, ctx) {
    const name = CRONS[event.cron];
    try {
      // 불러오기도 try 안에서: 번호 파일의 import가 깨져도 오류 보고가 간다
      const mod = name && (await loadModule(name));
      if (!mod || typeof mod.scheduled !== "function") {
        console.log(`Cron ${event.cron}: ${name || "모르는 Cron"} — 처리할 파일이 아직 없어 건너뜀`);
        return;
      }
      await mod.scheduled(event, env, ctx);
    } catch (err) {
      console.error("Cron 오류", event.cron, err && err.stack);
      // D1 쪽 사정이면 fetch처럼 '서버 D1' 이슈 하나로 모은다(Cron마다 따로 이슈가 생기지 않게)
      reportLater(env, ctx, err, { where: dbProblem(err) ? "서버 D1" : `cron ${event.cron}` });
      throw err;
    }
  },
};

export function assetLinks(env) {
  const prints = String(env.ANDROID_CERT_SHA256 || "").split(",").map((x) => x.trim()).filter(Boolean);
  return [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.tachyonproject.app", sha256_cert_fingerprints: prints } }];
}

export function routeFor(pathname) {
  for (const [prefix, name] of ROUTES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return name;
  }
  return null;
}

/** 이 쓰기 요청이 구글 캘린더에 보낼 일정을 바꿨을 수 있나. 아니면 보내기(연동 확인 · 일정 읽기)를 건너뛴다 */
function changesEvents(name, pathname, res) {
  if (NO_GCAL_AFTER.has(name)) return false;
  if (pathname.startsWith("/api/tasks") || pathname === "/api/feeds/device") return false; // 할 일 · 폰 캘린더 일정(구글에 안 보내는 출처, 12_gcal.js SKIP)
  if (name === "3_memo_popup") return pathname.endsWith("/save"); // 메모 쓰기 · 취소 · 지우기는 memos만 바꾼다
  return res.headers.get("x-tachyon-wrote") !== "0"; // 번호 파일이 '아무것도 안 씀'이라고 단 답(살펴보기 · 방금 받아 건너뜀)
}

// 번호마다 따로 적는 이유: 빌드 도구(esbuild)가 `./3_*.js` 모양의 파일만 찾아 묶게 해서,
// 아직 없는 파일이 있어도 빌드가 깨지지 않고 worker/test/의 시험 파일도 섞이지 않게 한다.
// 14는 없다: 14_study.js는 주소 없이 13_mcp.js가 바로 import하는 부품이다.
const IMPORTERS = {
  1: (rest) => import(`./1_${rest}.js`),
  2: (rest) => import(`./2_${rest}.js`),
  3: (rest) => import(`./3_${rest}.js`),
  4: (rest) => import(`./4_${rest}.js`),
  5: (rest) => import(`./5_${rest}.js`),
  6: (rest) => import(`./6_${rest}.js`),
  7: (rest) => import(`./7_${rest}.js`),
  8: (rest) => import(`./8_${rest}.js`),
  9: (rest) => import(`./9_${rest}.js`),
  10: (rest) => import(`./10_${rest}.js`),
  11: (rest) => import(`./11_${rest}.js`),
  12: (rest) => import(`./12_${rest}.js`),
  13: (rest) => import(`./13_${rest}.js`),
  15: (rest) => import(`./15_${rest}.js`),
  16: (rest) => import(`./16_${rest}.js`),
  17: (rest) => import(`./17_${rest}.js`),
};

/** 번호 파일(예: "3_memo_popup")을 불러온다. 아직 없으면 null. */
export async function loadModule(name) {
  const [, num, rest] = /^(\d+)_(.+)$/.exec(name) || [];
  if (!IMPORTERS[num]) return null;
  try {
    return await IMPORTERS[num](rest);
  } catch (err) {
    if (moduleMissing(err, name)) return null;
    throw err;
  }
}

/** 불러오기 오류가 '그 번호 파일이 아직 없음'인가 */
export function moduleMissing(err, name) {
  const text = String((err && err.message) || err);
  const missing = (err && err.code === "ERR_MODULE_NOT_FOUND") || /not found|No such module|Cannot find module/i.test(text);
  // Node 글은 '… imported from <부른 파일>'까지 담는다 → 못 찾은 쪽만 본다(있는 번호 파일이 없는 lib을 부르면 501로 숨기지 않고 던진다)
  return missing && text.split(" imported from ")[0].includes(name);
}

/** D1 오류 글의 첫 줄(160자). 긴 숫자는 지운다. */
export function dbError(err) {
  const text = String((err && err.message) || err || "").split("\n")[0];
  return text.replace(/\d{6,}/g, "#").slice(0, 160);
}

/** 쓰기 요청(POST·PUT·DELETE)이 같은 사이트 화면에서 왔는지. Origin 머리글이 없으면(앱 밖 도구·앱) 통과. */
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

/** 입구가 내는 503 · 500 { ok: false, error, code? }. 주소창으로 연 흐름(구글 캘린더 연결 · AI 앱 허락 등)이면 JSON 글자 대신 짧은 안내 화면 */
function errorReply(request, status, reply) {
  // AI 앱이 다른 곳에서 부르는 주소(13_mcp.js)는 오류에도 CORS 머리글을 붙인다 — 없으면 브라우저에서 도는 AI 앱이 안내 글을 못 읽는다
  const { pathname } = new URL(request.url);
  const cors = CROSS_SITE_OK.has(pathname) || pathname.startsWith("/.well-known/") ? { "access-control-allow-origin": "*" } : {};
  if (request.headers.get("sec-fetch-mode") !== "navigate") return json({ ok: false, ...reply }, status, cors);
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tachyon</title><p>${reply.error}</p><p><a href="/">Tachyon 처음 화면으로</a></p></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
