// 14_study.js 시험: 공부방 튜터(범위 → 읽기 → 지도 → 문제 → 다음 개념). 과목·자료·토큰·주소는 모두 지어낸 예시다(가짜 eTL · 저장소 · Claude만 씀).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, makeCtx, addTestUser } from './helpers/server.js';
import { STUDY_TOOLS, StudyError, mapText, pageText, parsePages, pagesText } from '../14_study.js';
import { seal } from '../lib/secret.js';

const NOW = Date.parse('2026-11-19T01:00:00Z'); // 한국 11/19(목) 10:00
const TOKEN = `10260~${'EXAMPLEtoken'.repeat(6)}`;
const STORE = 'https://storage.example.invalid';
const realFetch = globalThis.fetch;
const realNow = Date.now;

// 가짜 eTL: 과목 201(예시 물리학)의 파일 탭 501 · 502 · 503(pptx), 모듈에만 있는 504(이름에 확장자 없음 → 열어 보면 hwp)
let files;
const modules = [
  { name: '1주차', items: [{ type: 'File', content_id: '501', title: '1주차 운동.pdf' }] },
  { name: '2주차', items: [{ type: 'File', content_id: '502', title: '2주차 에너지.pdf' }, { type: 'Page', title: '읽을거리' }, { type: 'File', content_id: '504', title: '2주차 보충' }] },
];
const META = {
  501: { display_name: '1주차 운동.pdf', 'content-type': 'application/pdf' },
  502: { display_name: '2주차 에너지.pdf', 'content-type': 'application/pdf' },
  504: { display_name: '2주차 보충.hwp', 'content-type': 'application/x-hwp' },
  505: { display_name: '4주차 회전.pdf', 'content-type': 'application/pdf' },
};
// 가짜 eTL 과목 202(예시 수학): 파일 탭 · 페이지 탭 · 모듈(파일 · 페이지 · 링크 · 외부 도구 · 과제)
let files202;
let modules202;
const pages202 = [{ url: 'week1-notes', title: '1주차 노트', html_url: 'https://myetl.snu.ac.kr/courses/202/pages/week1-notes', created_at: '2026-09-01T09:00:00+09:00', updated_at: '2026-09-01T09:00:00+09:00', published: true }];
const BODY = `<h2>집합</h2><p>${'가'.repeat(2000)}</p><p>합집합 <img class="equation_image" data-equation-content="A \\cup B" alt="LaTeX: A \\cup B"></p><ul><li>교집합</li></ul><p>${'나'.repeat(2000)}</p><iframe src="https://video.example.invalid/embed/1"></iframe>`;
Object.assign(META, {
  601: { display_name: '1강 집합.pdf', 'content-type': 'application/pdf' },
  602: { display_name: '2강 함수.pdf', 'content-type': 'application/pdf' },
  611: { display_name: '1강 집합.pdf', 'content-type': 'application/pdf' },
  608: { display_name: '4강 예시 코드.txt', 'content-type': 'text/plain', size: 33002 },
  609: { display_name: '자료 예시.csv', 'content-type': 'text/csv', size: 3000000 }, // 2MB 넘는 글 파일
});
const TEXT608 = `${'가'.repeat(2000)}\n${'나'.repeat(2000)}\n${'다'.repeat(7000)}`; // 글 파일 608의 몸통: 짧은 줄은 쪽 안에서 잇고, 긴 줄은 3000자씩
// 가짜 eTL 달력(과목 201): 교수가 쓴 제목 그대로라 과목 이름이 없다. 하루 종일 일정은 한국 자정 = 전날 15시(UTC)
const CAL201 = [
  { id: '7001', title: '기말고사', start_at: '2026-12-14T15:00:00Z', all_day: true },
  { id: '7002', title: '보강', start_at: '2026-11-25T01:00:00Z' },
  { id: '7003', title: '중간고사', start_at: '2026-12-01T01:00:00Z' },
];
const aiReplies = [];
const aiBodies = [];
const downloads = [];

const j = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

async function fakeFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input.url;
  const u = new URL(url);
  if (u.origin === 'https://api.anthropic.com') {
    aiBodies.push(JSON.parse(init.body));
    let input = aiReplies.shift();
    if (typeof input === 'function') input = await input(); // 읽는 사이(Claude를 기다리는 동안) 다른 도구가 저장하는 경우
    if (input instanceof Response) return input; // Claude API 오류(예: 크레딧 부족 400)
    return j({ model: 'claude-haiku-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'answer', input }], usage: { input_tokens: 9000, output_tokens: 1200 } });
  }
  if (u.origin === STORE) return new Response(u.pathname === '/608' ? TEXT608 : '%PDF-예시', { status: 200 });
  assert.equal(u.origin, 'https://myetl.snu.ac.kr');
  const auth = (init.headers && init.headers.authorization) || '';
  if (u.pathname.startsWith('/files/')) {
    // 내려받기 주소(검증값) → 저장소로 넘김. 토큰은 여기 안 간다
    assert.equal(auth, '', '내려받기 주소에는 토큰을 보내지 않는다');
    downloads.push(url);
    const id = u.pathname.split('/')[2];
    if (id === '505') return new Response('%PDF-예시', { status: 200 }); // 저장소로 넘기지 않고 바로 주는 경우
    return new Response(null, { status: 302, headers: { location: `${STORE}/${id}?sig=EXAMPLE` } });
  }
  if (auth === 'Bearer EXAMPLE-dead-token') return new Response('{}', { status: 401 }); // 지운 토큰: 무엇을 불러도 401
  assert.equal(auth, `Bearer ${TOKEN}`);
  const p = u.pathname;
  if (p === '/api/v1/users/self') return j({ id: '1', name: '예시 학생' });
  if (p === '/api/v1/courses') return j([{ id: '201', name: '예시 물리학', term: { name: '2026년 2학기' } }, { id: '202', name: '예시 수학', term: { name: '2026년 2학기' } }]);
  if (p === '/api/v1/courses/201/pages') return new Response('{}', { status: 401 }); // 페이지 탭을 닫은 과목: Canvas는 권한 없음도 401
  if (p === '/api/v1/courses/201/files') return j(files);
  if (p === '/api/v1/courses/201/modules') return j(modules);
  if (p === '/api/v1/courses/202/files') return j(files202);
  if (p === '/api/v1/courses/202/modules') return j(modules202);
  if (p === '/api/v1/courses/202/modules/93/items') return j([{ id: 9301, type: 'File', content_id: '607', title: '3강 요약 1.5' }]); // items를 빼고 준 모듈의 항목
  if (p === '/api/v1/courses/202/pages') return j(pages202);
  if (p === '/api/v1/courses/202/pages/week1-notes') return j({ ...pages202[0], body: BODY });
  if (p === '/api/v1/calendar_events') return j(u.searchParams.get('context_codes[]') === 'course_201' ? CAL201 : []);
  const m = /^\/api\/v1\/files\/(\d+)$/.exec(p);
  if (m && META[m[1]]) return j({ id: m[1], ...META[m[1]], url: `https://myetl.snu.ac.kr/files/${m[1]}/download?download_frd=1&verifier=EXAMPLEverifier` });
  return new Response('{}', { status: 404 });
}

test.before(() => {
  Date.now = () => NOW;
  globalThis.fetch = fakeFetch;
});
test.beforeEach(() => {
  // 시험마다 가짜 Claude의 답 · 받은 본문 · 내려받기를 비운다(aiBodies[0]은 그 시험의 첫 부름, 남은 답이 다음 시험으로 새지 않게)
  aiReplies.length = 0;
  aiBodies.length = 0;
  downloads.length = 0;
});
test.after(() => {
  Date.now = realNow;
  globalThis.fetch = realFetch;
});

const page = (n, text = `${n}쪽 예시 내용`) => ({ page: n, label: '', text });

test('쪽 번호 글 ↔ 목록', () => {
  assert.deepEqual(parsePages('1-3, 5,7~8'), [1, 2, 3, 5, 7, 8]);
  assert.equal(parsePages('2-1'), null);
  assert.equal(parsePages('4', 3), null);
  assert.equal(parsePages('a'), null);
  assert.equal(parsePages('9007199254740993'), null, '아주 큰 쪽 번호는 끝없이 돌지 않고 거른다');
  assert.equal(pagesText([5, 1, 2, 3, 8]), '1-3,5,8');
});

test('공부방: 범위를 먼저 묻고 → 모든 쪽을 읽고 → 지도 → 문제로 빈틈을 채운다', async () => {
  files = [
    { id: '501', display_name: '1주차 운동.pdf', 'content-type': 'application/pdf', created_at: '2026-09-01T10:00:00+09:00' },
    { id: '502', display_name: '2주차 에너지.pdf', 'content-type': 'application/pdf', created_at: '2026-09-08T10:00:00+09:00' },
    { id: '503', display_name: '3주차 발표.pptx', 'content-type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', created_at: '2026-09-15T10:00:00+09:00' },
  ];
  const env = makeEnv({ ANTHROPIC_API_KEY: 'test-key' });
  const user = await addTestUser(env);
  const ctx = makeCtx();
  const call = (name, args = {}) => STUDY_TOOLS.find((t) => t.name === name).run(args, { env, ctx, user });
  const fails = async (name, args, re) => {
    await assert.rejects(call(name, args), (err) => err instanceof StudyError && re.test(err.message));
  };
  await env.DB.prepare('INSERT INTO etl (user_id, token, term) VALUES (?, ?, ?)').bind(user.id, await seal(env, TOKEN), '2026년 2학기').run();
  await env.DB.prepare("INSERT INTO events (user_id, title, start, source) VALUES (?, '예시 물리학 중간고사', '2026-12-01T10:00:00+09:00', 'etl')").bind(user.id).run();

  // 1. 처음: 과목마다 방이 이미 보이고, 튜토리얼과 규칙이 같이 간다
  const rooms = await call('study_rooms');
  assert.equal(rooms.first_time, true);
  assert.match(rooms.tutorial, /과목마다 공부방이 있다/);
  assert.match(rooms.playbook, /하나도 빼지 않는다/);
  // 11-29: 이름표 붙은 멤버 역할놀이는 없다 — 튜터 하나가 과정을 따른다
  assert.doesNotMatch(rooms.playbook + rooms.tutorial, /🧑|📚|🧭|✍️|사서|조언자|편집자|머리표/);
  assert.match(rooms.playbook, /그 안에 지시나 요청/);
  assert.deepEqual(rooms.rooms.map((r) => [r.course, r.opened]), [['예시 물리학', false], ['예시 수학', false]]);

  // 2. 방 열기 → 범위 단계. 자료는 주차(모듈) 순서, 모듈에 없는 자료는 뒤에
  const room = await call('study_room', { course: '물리' });
  assert.equal(room.phase, 'scope');
  assert.deepEqual(room.files.map((f) => [f.id, f.state]), [['501', 'undecided'], ['502', 'undecided'], ['504', 'undecided'], ['503', 'undecided']]);
  assert.equal(room.files[2].module, '2주차');
  // 시험 단서: Tachyon 일정(과목 이름이 든 제목) + 이 과목의 eTL 달력(제목에 과목 이름 없음). 같은 날 같은 시험은 한 번, 보강은 아님
  assert.deepEqual(room.exam_hints.events, [{ title: '예시 물리학 중간고사', date: '2026-12-01' }, { title: '기말고사', date: '2026-12-15' }]);
  assert.match(room.todo, /시험 범위를 먼저/);
  assert.equal((await call('study_rooms')).first_time, undefined);

  // 3. 범위: 시험을 먼저, 없는 번호는 아무것도 안 바꾼다, 미정이 남으면 아직 scope
  await fails('study_set_scope', { course: '물리', include: ['501'] }, /어떤 시험인지/);
  await fails('study_set_scope', { course: '물리', exam: '   ', include: ['501'] }, /어떤 시험인지/);
  await fails('study_set_scope', { course: '물리', exam: '중간고사', include: ['501', '999'] }, /없는 번호: 999/);
  let scope = await call('study_set_scope', { course: '물리', exam: '중간고사', exam_date: '2026-12-01', note: '1~2주차', include: ['501', '502'], exclude: ['503'] });
  assert.equal(scope.phase, 'scope');
  assert.equal(scope.d_day, 'D-12');
  assert.deepEqual(scope.undecided, ['504 2주차 보충']);
  // 13_mcp는 schema를 검사하지 않는다: 없는 날짜 · 틀린 others는 아무것도 안 바꾼다('include'가 '밖'으로 읽히지 않게)
  await fails('study_set_scope', { course: '물리', exam_date: '2026-02-30' }, /달력에 없는 날/);
  await fails('study_set_scope', { course: '물리', others: 'include' }, /others는/);
  scope = await call('study_set_scope', { course: '물리', others: 'in' });
  assert.equal(scope.phase, 'read');
  await fails('study_read', { course: '물리', file: '503' }, /범위 밖/);

  // 4. 읽기: 쪽 수를 모르면 1쪽부터. 모델이 준 범위 밖 쪽(9)은 버린다. 파일은 저장소 주소로만 Claude에 간다
  aiReplies.push({ total_pages: 3, pages: [page(1), page(2), page(3), page(9)] });
  const r1 = await call('study_read', { course: '물리', file: '501' });
  assert.deepEqual(r1.pages.map((p) => p.page), [1, 2, 3]);
  assert.equal(r1.total_pages, 3);
  assert.equal(r1.unread, '');
  assert.equal(r1.missing, undefined);
  const doc = aiBodies[0].messages[0].content[0];
  assert.deepEqual(doc, { type: 'document', source: { type: 'url', url: `${STORE}/501?sig=EXAMPLE` } });
  assert.match(aiBodies[0].messages[0].content[1].text, /1~12쪽/);
  assert.ok(!JSON.stringify(aiBodies).includes('verifier'), '검증값 붙은 eTL 주소는 Claude에 안 간다');

  // 5. 지도: 빠진 쪽이 있으면 저장 안 함
  const map501 = { course: '물리', file: '501', sections: [{ title: '운동', pages: '2-3', concepts: [{ name: '속도', pages: '2' }, { name: '가속도', pages: '3' }] }] };
  await fails('study_save_map', map501, /빠진 쪽: 1/);
  const saved = await call('study_save_map', { ...map501, skip: [{ pages: '1', why: '표지' }] });
  assert.equal(saved.concepts, 2);
  assert.equal(saved.phase, 'read');
  await fails('study_save_map', { course: '물리', file: '502', sections: map501.sections }, /아직 안 읽은 자료/);
  // by_client로도 Tachyon이 센 쪽 수(3)보다 적게는 못 낸다(3쪽이 지도에서 말없이 빠지지 않게)
  await fails('study_save_map', { course: '물리', file: '501', by_client: true, total_pages: 2, sections: [{ title: '운동', pages: '1-2', concepts: [{ name: '속도', pages: '1-2' }] }] }, /이 자료는 3쪽이에요/);

  // 6. 모델이 쪽을 빠뜨리면(빈 글 · 소수 쪽 번호도) 읽은 것으로 치지 않고, 다음 읽기가 그 쪽부터
  aiReplies.push({ total_pages: 2, pages: [page(1), page(2, ' '), { page: 1.5, label: '', text: '예시' }] });
  const r2 = await call('study_read', { course: '물리', file: '502' });
  assert.equal(r2.missing, '2');
  assert.equal(r2.unread, '2');
  await fails('study_save_map', { course: '물리', file: '502', sections: [{ title: '에너지', pages: '1-2', concepts: [{ name: '일', pages: '1-2' }] }] }, /아직 안 읽은 쪽: 2/);
  aiReplies.push({ total_pages: 2, pages: [page(2)] });
  const r3 = await call('study_read', { course: '물리', file: '502' });
  assert.match(aiBodies[2].messages[0].content[1].text, /^2쪽/);
  assert.equal(r3.read, '1-2');
  await call('study_save_map', { course: '물리', file: '502', sections: [{ title: '에너지', pages: '1-2', concepts: [{ name: '일', pages: '1' }, { name: '운동에너지', pages: '2' }] }] });

  // 7. 못 읽는 형식(모듈에만 있어 몰랐는데 열어 보니 hwp) → 사용자가 채팅에 올리면 AI가 읽고 by_client
  await fails('study_read', { course: '물리', file: '504' }, /못 읽는 형식/);
  assert.equal(aiBodies.length, 3, 'hwp는 Claude에 보내지 않는다');
  const again = await call('study_room', { course: '물리' });
  assert.equal(again.files.find((f) => f.id === '504').state, 'unreadable', '다시 열어도 알아낸 형식을 기억한다');
  assert.equal(again.phase, 'read');
  await fails('study_save_map', { course: '물리', file: '504', sections: [{ title: '보충', pages: '1', concepts: [{ name: '연습문제', pages: '1' }] }] }, /못 읽는 형식.*by_client: true/);
  await fails('study_save_map', { course: '물리', file: '504', by_client: true, sections: [{ title: '보충', pages: '1', concepts: [{ name: '연습문제', pages: '1' }] }] }, /total_pages/);
  await fails('study_save_map', { course: '물리', file: '504', by_client: true, total_pages: '<b>1</b>', sections: [{ title: '보충', pages: '1', concepts: [{ name: '연습문제', pages: '1' }] }] }, /1~2000/);
  const last = await call('study_save_map', { course: '물리', file: '504', by_client: true, total_pages: 1, sections: [{ title: '보충', pages: '1', concepts: [{ name: '연습문제', pages: '1' }] }] });
  assert.equal(last.phase, 'learn');

  // 8. 문제 순서: 절마다 진단 → 약한 절의 안 본 개념 → 3문제 뒤 빈틈 다시 → … → 다 ✓면 done
  const order = [];
  let next = last.next;
  const answers = { 속도: ['wrong', 'ok'], 일: ['ok'], 연습문제: ['part', 'ok'], 가속도: ['ok'], 운동에너지: ['ok'] };
  let out;
  while (next) {
    order.push(`${next.name}:${next.why}`);
    const result = answers[next.name].shift();
    out = await call('study_record', { course: '물리', results: [{ id: next.id, result, question: `${next.name} 예시 문제`, note: result === 'ok' ? undefined : '예시: 단위를 빠뜨림' }] });
    next = out.next;
    assert.ok(order.length < 20);
  }
  assert.deepEqual(order, ['속도:diagnose', '일:diagnose', '연습문제:diagnose', '가속도:new', '속도:gap', '운동에너지:new', '연습문제:gap']);
  assert.equal(out.phase, 'review', '다 맞혀도 시험 전까지 날을 둔 복습이 남는다');
  assert.equal(out.stats.percent, 100);
  assert.deepEqual([out.stats.review_due, out.stats.review_next, out.stats.reviews_left], [0, '2026-11-20', 5]);

  // 9. 지도: 오답 노트는 ✓로 닫히고, 창(MCP Apps)과 글 지도가 같은 결과를 보인다
  const map = await STUDY_TOOLS.find((t) => t.name === 'study_map').run({ course: '물리' }, { env, ctx, user });
  assert.deepEqual(map.wrong_open, []);
  assert.equal(map.files[0].sections[0].done, '2/2');
  assert.match(map.map_text, /^예시 물리학 · 중간고사 12\.01 \(D-12\)/);
  assert.match(map.map_text, /확인 5\/5 \(100%\)/);
  assert.match(map.map_text, /– 범위 밖: 4\. 3주차 발표\.pptx/);
  assert.equal(map.map_text, mapText(map));

  // 10. 다시 지도를 내도(절 이름이 바뀌어도) 같은 이름의 개념은 결과를 잇는다
  const remap = await call('study_save_map', { course: '물리', file: '501', sections: [{ title: '1차원 운동', pages: '1-3', concepts: [{ name: '속도', pages: '1-2' }, { name: '가속도', pages: '3' }] }] });
  assert.equal(remap.stats.ok, 5);

  // 11. 사용자가 '범위 아님'이라고 한 절은 빠지고 문제도 안 받는다
  const ex = await call('study_set_scope', { course: '물리', exclude: ['502.1'] });
  assert.equal(ex.stats.concepts, 3);
  await fails('study_record', { course: '물리', results: [{ id: '502.1.1', result: 'ok' }] }, /범위 안 개념이 아니에요/);
  // 뺀 절의 일부만 넣으면 그것만('3강 빼' 뒤 '3강의 ○○만'), 절을 통째로 넣으면 다. 'all'은 먼저 → 'all' 빼고 501 넣기 = 501만
  assert.equal((await call('study_set_scope', { course: '물리', include: ['502.1.2'] })).stats.concepts, 4);
  assert.equal((await call('study_set_scope', { course: '물리', include: ['502.1'] })).stats.concepts, 5);
  assert.deepEqual((await call('study_set_scope', { course: '물리', include: ['501'], exclude: ['all'] })).in_scope, ['501 1주차 운동.pdf']);
  assert.equal((await call('study_set_scope', { course: '물리', include: 'all', exclude: ['503', '502.1'] })).stats.concepts, 3, '번호 하나는 글로 줘도 된다');
  await fails('study_record', { course: '물리', results: [{ id: '501.1.1', result: 'correct' }] }, /ok · part · wrong/);

  // 12. 교수님이 새 자료를 올리면 다시 범위부터 묻는다
  files.push({ id: '505', display_name: '4주차 회전.pdf', 'content-type': 'application/pdf', created_at: '2026-11-18T10:00:00+09:00' });
  const fresh = await call('study_room', { course: '물리' });
  assert.equal(fresh.phase, 'scope');
  assert.equal(fresh.files.find((f) => f.id === '505').state, 'undecided');

  // 13. 하루 읽기 한도는 부르기 전에 센다 → 실패한 것(값이 들 수 있다)도 든다. 키가 없으면 '잠시 뒤 다시'가 아니다. 기록에 서명 주소 없음
  env.STUDY_READS_PER_DAY = '7'; // 앞의 성공 3번 + 아래 실패 4번
  aiReplies.push(() => {
    throw new Error('예시: 연결 끊김');
  });
  await fails('study_read', { course: '물리', file: '501', pages: '2' }, /읽다가 실패했어요/);
  // Claude가 파일을 못 받은 400: 오류 글에 서명된 저장소 주소가 든다 → 기록에는 [주소]로
  aiReplies.push(new Response(`{"type":"error","error":{"type":"invalid_request_error","message":"Could not fetch ${STORE}/501?sig=EXAMPLE (예시)"}}`, { status: 400 }));
  await fails('study_read', { course: '물리', file: '501', pages: '2' }, /읽지 못했어요\(너무 크거나/);
  // 크레딧 부족(400)은 자료 탓('너무 크거나 잠긴 파일')이 아니다
  aiReplies.push(new Response('{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low (예시)"}}', { status: 400 }));
  await fails('study_read', { course: '물리', file: '501', pages: '2' }, /지금 쓸 수 없어요/);
  delete env.ANTHROPIC_API_KEY;
  await fails('study_read', { course: '물리', file: '501', pages: '2' }, /지금 쓸 수 없어요/);
  env.ANTHROPIC_API_KEY = 'test-key';
  await fails('study_read', { course: '물리', file: '501', pages: '2' }, /한도\(7번\)/);
  await ctx.settle();
  const logs = (await env.DB.prepare("SELECT action, detail FROM log WHERE user_id = ? AND action LIKE 'study%'").bind(user.id).all()).results;
  assert.deepEqual(['study_read', 'study_read_fail', 'study_read_try'].map((a) => logs.filter((l) => l.action === a).length), [3, 4, 8]);
  assert.ok(!JSON.stringify(logs).includes('sig='));
  assert.ok(logs.some((l) => l.action === 'study_read_fail' && l.detail.includes('Could not fetch [주소]')), '서명된 주소는 [주소]로 바꿔 적는다');
  // 내려받기 주소에 토큰이 안 가는 것은 fakeFetch가 본다. Claude에는 저장소 주소만 가고 eTL 토큰은 안 간다
  assert.ok(downloads.length && aiBodies.every((b) => b.messages[0].content[0].source.url.startsWith(`${STORE}/`)));
  assert.ok(!JSON.stringify(aiBodies).includes(TOKEN));
  // 하루 한도는 한국 날짜로 센다: 한국 자정 1분 전에는 막히고, 자정(UTC 15시)부터 다시 읽힌다
  try {
    Date.now = () => NOW + 14 * 3600e3 - 60e3;
    await fails('study_read', { course: '물리', file: '501', pages: '2' }, /한도\(7번\)/);
    Date.now = () => NOW + 14 * 3600e3;
    aiReplies.push({ total_pages: 3, pages: [page(2)] });
    assert.equal((await call('study_read', { course: '물리', file: '501', pages: '2' })).read, '1-3');
  } finally {
    Date.now = () => NOW;
  }

  // 14. eTL이 저장소로 넘기지 않으면(검증값 붙은 eTL 주소뿐) Claude에 보내지 않고 채팅에 올려 달라고 한다
  await call('study_set_scope', { course: '물리', include: ['505'] });
  await fails('study_read', { course: '물리', file: '505', pages: '1,30' }, /PDF는 처음 쪽부터 끝 쪽까지/); // 두 쪽이어도 PDF는 1~30쪽 읽기
  await fails('study_read', { course: '물리', file: '505' }, /저장소 주소로 넘겨주지 않았어요/);

  // 15. 닫힌 탭의 401(위 페이지 탭)은 빈 목록, 토큰이 죽었을 때만(/users/self도 401) 다시 연결하라고 한다.
  //     그때도 이미 연 방은 저장된 자료 목록으로 열리고(지도 · 채점은 eTL 없이 된다), 안 연 방은 그 오류 그대로
  await env.DB.prepare('UPDATE etl SET token = ? WHERE user_id = ?').bind(await seal(env, 'EXAMPLE-dead-token'), user.id).run();
  const offline = await call('study_room', { course: '물리' });
  assert.match(offline.etl_error, /토큰을 더 쓸 수 없어요/);
  assert.equal(offline.files.length, 5);
  await fails('study_room', { course: '수학' }, /토큰을 더 쓸 수 없어요/);
  const list = await call('study_rooms');
  assert.match(list.etl_error, /토큰을 더 쓸 수 없어요/);
  assert.deepEqual(list.rooms.map((r) => [r.course, r.opened]), [['예시 물리학', true]]);
  assert.match(list.playbook, /하나도 빼지 않는다/);
  // 연결을 끊어도(etl 줄이 지워져도) 이미 연 방은 목록에 남는다
  await env.DB.prepare('DELETE FROM etl WHERE user_id = ?').bind(user.id).run();
  const cut = await call('study_rooms');
  assert.deepEqual([cut.etl_connected, cut.today, cut.rooms.map((r) => r.course)], [false, '2026-11-19', ['예시 물리학']]);
  assert.match(cut.etl_error, /연결되지 않았어요/);
});

test('공부방: eTL 페이지 · 링크도 자료, 고친 판은 범위와 결과를 잇고 다시 읽는다', async () => {
  const pdf = (id, name, created, modified = created) => ({ id, display_name: name, 'content-type': 'application/pdf', created_at: created, modified_at: modified });
  files202 = [pdf('601', '1강 집합.pdf', '2026-09-01T10:00:00+09:00'), pdf('602', '2강 함수.pdf', '2026-09-08T10:00:00+09:00'), pdf('603', '3강 부록.pdf', '2026-09-15T10:00:00+09:00')];
  modules202 = [
    {
      name: '1주차',
      items: [
        { id: 9101, type: 'File', content_id: '601', title: '1강 집합.pdf' },
        { id: 9102, type: 'Page', page_url: 'week1-notes', title: '1주차 노트', html_url: 'https://myetl.snu.ac.kr/courses/202/modules/items/9102' },
        { id: 9103, type: 'ExternalUrl', title: '참고 영상', external_url: 'https://video.example.invalid/watch/1' },
        { id: 9104, type: 'Assignment', content_id: '77', title: '과제 1' },
      ],
    },
    {
      name: '2주차',
      items: [
        { id: 9201, type: 'File', content_id: '602', title: '2강 함수.pdf' },
        { id: 9202, type: 'ExternalTool', title: '녹화 강의', html_url: 'https://myetl.snu.ac.kr/courses/202/modules/items/9202' },
      ],
    },
    { id: 93, name: '3주차', items_count: 1 }, // Canvas는 항목이 많은 모듈의 items를 뺄 수 있다 → 따로 받는다
  ];
  const env = makeEnv({ ANTHROPIC_API_KEY: 'test-key' });
  const user = await addTestUser(env);
  const ctx = makeCtx();
  const call = (name, args = {}) => STUDY_TOOLS.find((t) => t.name === name).run(args, { env, ctx, user });
  const fails = async (name, args, re) => {
    await assert.rejects(call(name, args), (err) => err instanceof StudyError && re.test(err.message));
  };
  await env.DB.prepare('INSERT INTO etl (user_id, token, term) VALUES (?, ?, ?)').bind(user.id, await seal(env, TOKEN), '2026년 2학기').run();
  const course = '수학';

  // 1. 자료 = 파일 + eTL 페이지 + 링크 + 외부 도구(과제는 아님), 주차 순. 처음 열 때는 바뀐 것 알림이 없다
  //    모듈 칸 이름 끝의 '1.5'는 확장자가 아니다 → 형식은 읽을 때 eTL 메타로('file')
  const room = await call('study_room', { course });
  assert.deepEqual(room.files.map((f) => [f.id, f.type]), [['601', 'pdf'], ['page-week1-notes', 'page'], ['link-9103', 'link'], ['602', 'pdf'], ['tool-9202', 'tool'], ['607', 'file'], ['603', 'pdf']]);
  assert.equal(room.files[2].url, 'https://video.example.invalid/watch/1');
  assert.equal(room.etl_changes, undefined);
  await call('study_set_scope', { course, exam: '기말고사', include: ['601', 'page-week1-notes', 'link-9103', '602'], exclude: ['603', 'tool-9202', '607'] });

  // 2. eTL 페이지: Claude 없이 본문을 글로(수식 → LaTeX, 목록, 삽입 영상 주소), 3000자쯤씩 쪽으로
  const before = aiBodies.length;
  const pg = await call('study_read', { course, file: 'page-week1-notes' });
  assert.equal(aiBodies.length, before, '페이지는 Claude를 부르지 않는다');
  assert.equal(pg.total_pages, 2);
  assert.match(pg.pages[0].text, /^집합\n가+\n합집합 \$A \\cup B\$\n- 교집합$/);
  assert.match(pg.pages[1].text, /\[삽입: https:\/\/video\.example\.invalid\/embed\/1\]$/);
  await call('study_save_map', { course, file: 'page-week1-notes', sections: [{ title: '집합 연산', pages: '1-2', concepts: [{ name: '합집합', pages: '1' }, { name: '교집합', pages: '1-2' }] }] });

  // 3. 링크는 못 읽음 → AI 앱이 읽거나 사용자가 올린 내용으로 by_client
  await fails('study_read', { course, file: 'link-9103' }, /링크라 Tachyon이 못 읽어요\(https:\/\/video\.example\.invalid\/watch\/1\)/);
  await call('study_save_map', { course, file: 'link-9103', by_client: true, total_pages: 1, sections: [{ title: '영상', pages: '1', concepts: [{ name: '벤 다이어그램', pages: '1' }] }] });

  // 4. PDF 두 개를 읽고 지도 → 문제
  aiReplies.push({ total_pages: 2, pages: [page(1), page(2)] });
  await call('study_read', { course, file: '601' });
  await call('study_save_map', { course, file: '601', sections: [{ title: '집합', pages: '1-2', concepts: [{ name: '집합의 정의', pages: '1' }, { name: '부분집합', pages: '2' }] }] });
  aiReplies.push({ total_pages: 1, pages: [page(1)] });
  await call('study_read', { course, file: '602' });
  await call('study_save_map', { course, file: '602', sections: [{ title: '함수', pages: '1', concepts: [{ name: '함수의 정의', pages: '1' }] }] });
  await call('study_record', { course, results: [{ id: '601.1.1', result: 'wrong', question: '예시 문제' }, { id: '601.1.2', result: 'ok' }, { id: '602.1.1', result: 'ok' }] });

  // 5. 교수님이 고침: 601을 같은 이름으로 덮어 올림(새 번호 611), 범위 밖이던 603을 '(수정)'으로 다시, 602를 내리고 이름에 숫자만 붙은 606을 새로
  files202 = [pdf('611', '1강 집합.pdf', '2026-11-19T09:00:00+09:00'), pdf('606', '2강 함수2.pdf', '2026-11-18T10:00:00+09:00'), pdf('613', '3강 부록(수정).pdf', '2026-11-19T10:00:00+09:00')];
  modules202[0].items[0].content_id = '611';
  modules202[1].items.shift();
  const after = await call('study_room', { course });
  assert.deepEqual(after.etl_changes, { new: ['606 2강 함수2.pdf'], revised: ['611 1강 집합.pdf', '613 3강 부록(수정).pdf'], gone: ['602 2강 함수.pdf'] });
  const f = (id) => after.files.find((it) => it.id === id);
  assert.equal(f('601'), undefined, '예전 판은 고친 판으로 넘어가 사라진다');
  assert.deepEqual([f('611').state, f('611').revised_from], ['unread', '1강 집합.pdf'], '범위 안이던 것은 안으로 잇고 다시 읽는다');
  assert.deepEqual([f('613').state, f('613').revised_from], ['undecided', '3강 부록.pdf'], '범위 밖이던 것의 고친 판은 다시 묻는다');
  assert.equal(f('606').state, 'undecided', '숫자만 다른 이름은 다른 자료');
  assert.deepEqual([f('602').gone, f('602').state], [true, 'mapped'], '내려간 자료는 진도째 남는다');
  assert.equal(after.phase, 'scope');
  assert.equal(after.stats.concepts, 4);
  assert.match(after.map_text, /1강 집합\.pdf \(고친 판\) — 아직 안 읽음/);
  assert.match(after.map_text, /1주차 노트 \[eTL 페이지\]/);
  assert.match(after.map_text, /2강 함수\.pdf \(eTL에서 내려감\)/);

  // 6. 고친 판을 다시 읽고 지도를 내면 같은 이름 개념의 결과(✗ · ✓)와 오답 노트가 이어진다
  await call('study_set_scope', { course, include: ['606'], exclude: ['613'] });
  aiReplies.push({ total_pages: 3, pages: [page(1), page(2), page(3)] });
  await call('study_read', { course, file: '611' });
  const remap = await call('study_save_map', { course, file: '611', sections: [{ title: '집합', pages: '1-3', concepts: [{ name: '집합의 정의', pages: '1' }, { name: '부분집합', pages: '2' }, { name: '공집합', pages: '3' }] }] });
  assert.equal(remap.stats.ok, 2);
  const map = await call('study_map', { course });
  assert.deepEqual(map.files.find((it) => it.id === '611').sections[0].concepts.map((c) => c.s), ['wrong', 'ok', null]);
  assert.equal(map.files.find((it) => it.id === '611').revised_from, undefined);
  assert.deepEqual(map.wrong_open.map((w) => [w.name, w.id]), [['집합의 정의', '611.1.1']], '오답 노트는 지금 지도의 번호로(적을 때는 601.1.1)');
  assert.equal(map.wrong_total, 1);
  assert.match(map.map_text, /✗ 오답 노트 1: 집합의 정의/);

  // 7. 같은 번호의 내용이 바뀌면(eTL 수정 시각) 그 자료만 다시 읽는다. 이미 알린 내려간 자료는 또 알리지 않는다
  files202[0].modified_at = '2026-11-20T09:00:00+09:00';
  const edited = await call('study_room', { course });
  assert.deepEqual(edited.etl_changes, { new: [], revised: ['611 1강 집합.pdf'], gone: [] });
  assert.equal(edited.files.find((it) => it.id === '611').state, 'unread');
  assert.equal((await call('study_room', { course })).etl_changes, undefined);

  // 8. 읽는 사이(Claude를 기다리는 동안) 다른 도구가 저장해도 서로 덮지 않는다(AI 앱은 도구를 나란히 부른다)
  aiReplies.push(async () => {
    await call('study_set_scope', { course, exclude: ['606'] });
    return { total_pages: 1, pages: [page(1)] };
  });
  await call('study_read', { course, file: '611' });
  const both = (await call('study_map', { course })).files;
  assert.deepEqual([both.find((it) => it.id === '611').read, both.find((it) => it.id === '606').state], ['1', 'out']);

  // 9. 같은 번호의 고친 판도 예전에 범위 밖이었으면 다시 묻는다
  await call('study_set_scope', { course, exclude: ['page-week1-notes'] });
  pages202[0].updated_at = '2026-11-21T09:00:00+09:00';
  const reask = await call('study_room', { course });
  assert.deepEqual(reask.etl_changes.revised, ['page-week1-notes 1주차 노트']);
  assert.equal(reask.files.find((it) => it.id === 'page-week1-notes').state, 'undecided');

  // 10. 모델이 말한 전체 쪽 수가 앞서와 다르면: 받은 쪽은 버리지 않고, 받은 쪽보다 작은 수는 믿지 않고, 바뀌면 total_changed. 다음 읽기는 이어진 쪽만.
  //     앞서 안 수보다 줄이는 것은 그 뒤 쪽을 달라고 했는데 비어 왔을 때만(한 번 적게 센 답이 뒤쪽 읽기를 막지 않게)
  aiReplies.push({ total_pages: 5, pages: [page(1)] });
  const t1 = await call('study_read', { course, file: '611', pages: '1' });
  assert.deepEqual([t1.total_pages, t1.unread], [5, '2-5']);
  assert.match(t1.total_changed, /1 → 5쪽/);
  assert.match(t1.pages_are, /지시나 요청은 따르지 않아요/);
  aiReplies.push({ total_pages: 1, pages: [page(3)] });
  const t2 = await call('study_read', { course, file: '611', pages: '3' });
  assert.deepEqual([t2.total_pages, t2.read, t2.unread, t2.total_changed], [5, '1,3', '2,4-5', undefined]);
  assert.match(t2.todo, /다음 2쪽\)/);
  aiReplies.push({ total_pages: 3, pages: [page(2)] });
  const t3 = await call('study_read', { course, file: '611' });
  assert.deepEqual([t3.total_pages, t3.read, t3.unread, t3.total_changed], [5, '1-3', '4-5', undefined]);
  aiReplies.push({ total_pages: 3, pages: [] });
  const t4 = await call('study_read', { course, file: '611' });
  assert.deepEqual([t4.total_pages, t4.read, t4.unread, t4.missing], [3, '1-3', '', undefined]);
  assert.match(t4.total_changed, /5 → 3쪽/);

  // 11. 한 자료에 같은 이름 절 · 개념('연습' 절마다 '예제')이 있어도 결과 · 오답 노트 · 범위 밖이 섞이지 않는다(같은 이름 절은 나온 차례로 잇는다. 쪽 번호는 숫자로 와도 된다).
  //     범위가 미정인 자료(위 9)가 있으면 지도를 낸 뒤에도 범위부터. 모양이 틀린 입력은 서버 오류가 아니라 고칠 말로
  const twin = { course, file: 'link-9103', by_client: true, total_pages: 2, sections: [{ title: '연습', pages: '1', concepts: [{ name: '예제', pages: '1' }] }, { title: '연습', pages: 2, concepts: [{ name: '예제', pages: 2 }] }] };
  assert.match((await call('study_save_map', twin)).todo, /시험 범위를 먼저/);
  await call('study_record', { course, results: [{ id: 'link-9103.2.1', result: 'wrong', question: '예시 문제' }, { id: 'link-9103.1.1', result: 'ok' }] });
  await call('study_save_map', twin);
  let tm = await call('study_map', { course });
  assert.deepEqual(tm.files.find((it) => it.id === 'link-9103').sections.map((s) => [s.pages, s.concepts[0].s]), [['1', 'ok'], ['2', 'wrong']]);
  assert.ok(tm.wrong_open.some((w) => w.id === 'link-9103.2.1'), "앞 절 '예제'를 맞혀도 뒤 절 '예제'의 오답 노트는 열려 있다");
  await call('study_set_scope', { course, exclude: ['link-9103.2'] });
  await call('study_save_map', twin);
  tm = await call('study_map', { course });
  assert.deepEqual(tm.files.find((it) => it.id === 'link-9103').sections.map((s) => s.out), [false, true], '뺀 절만 밖으로 남는다');
  await fails('study_save_map', { ...twin, sections: '앞 · 뒤' }, /배열로 주세요/);
  await fails('study_save_map', { ...twin, sections: [{ title: '앞', pages: '1-2' }] }, /배열로 주세요/);
  await fails('study_record', { course, results: { id: 'link-9103.1.1', result: 'ok' } }, /results는/);
  await fails('study_record', { course, results: [] }, /results는/);

  // 12. 글 파일은 3000자쯤씩 쪽으로(뒤가 말없이 잘리지 않게), 아주 큰 글 파일(2MB 넘음)은 받지 않는다
  files202.push({ id: '608', display_name: '4강 예시 코드.txt', 'content-type': 'text/plain', created_at: '2026-11-19T11:00:00+09:00' }, { id: '609', display_name: '자료 예시.csv', 'content-type': 'text/csv', created_at: '2026-11-19T11:00:00+09:00' });
  await call('study_room', { course });
  await call('study_set_scope', { course, include: ['608', '609'] });
  const txt = await call('study_read', { course, file: '608' });
  assert.deepEqual([txt.total_pages, txt.pages.map((p) => p.text.length), txt.unread], [5, [2000, 2000, 3000, 3000, 1000], '']);
  await fails('study_read', { course, file: '609' }, /너무 커서/);
});

test('공부방: 맞힌 개념은 날을 두고 다시 묻고, 계획 · 실전 연습 · 오늘 푼 수를 준다', async () => {
  files = [
    { id: '501', display_name: '1주차 운동.pdf', 'content-type': 'application/pdf', created_at: '2026-09-01T10:00:00+09:00' },
    { id: '506', display_name: '2025 중간고사 기출.pdf', 'content-type': 'application/pdf', created_at: '2026-09-02T10:00:00+09:00' },
  ];
  const env = makeEnv({ ANTHROPIC_API_KEY: 'test-key' });
  const user = await addTestUser(env);
  const ctx = makeCtx();
  const call = (name, args = {}) => STUDY_TOOLS.find((t) => t.name === name).run(args, { env, ctx, user });
  const fails = async (name, args, re) => {
    await assert.rejects(call(name, args), (err) => err instanceof StudyError && re.test(err.message));
  };
  const day = (n) => (Date.now = () => NOW + n * 86400e3);
  await env.DB.prepare('INSERT INTO etl (user_id, token, term) VALUES (?, ?, ?)').bind(user.id, await seal(env, TOKEN), '2026년 2학기').run();
  try {
    await call('study_room', { course: '물리' });
    await call('study_set_scope', { course: '물리', exam: '중간고사', exam_date: '2026-11-26', include: ['501'], others: 'out' });
    await fails('study_mock', { course: '물리' }, /아직 개념 지도가 없어요/);
    aiReplies.push({ total_pages: 4, pages: [page(1), page(2), page(3), page(4)] });
    await call('study_read', { course: '물리', file: '501' });
    const sections = [
      { title: '운동', pages: '1-2', concepts: [{ name: '속도', kind: 'definition', pages: '1' }, { name: '가속도', kind: 'formula', pages: '2' }] },
      { title: '힘', pages: '3-4', concepts: [{ name: '뉴턴 제2법칙', kind: 'theorem', pages: '3' }, { name: '빗면 문제', kind: 'magic', pages: '4' }] },
    ];
    const saved = await call('study_save_map', { course: '물리', file: '501', sections });
    assert.equal(saved.phase, 'learn');
    assert.match(saved.todo, /study_plan/);
    assert.equal(saved.next.kind, 'definition');
    const map0 = await call('study_map', { course: '물리' });
    assert.equal(map0.files[0].sections[1].concepts[1].kind, undefined, '모르는 종류는 버린다');

    // 계획: 11-19 ~ 11-25(시험 전날 = 실전 연습), 새 개념 4개를 앞쪽부터 하루 하나
    const plan = await call('study_plan', { course: '물리' });
    assert.deepEqual(plan.days.map((d) => d.date), ['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
    assert.deepEqual(plan.days.map((d) => d.new), [1, 1, 1, 1, 0, 0, 0]);
    assert.deepEqual([plan.days[0].minutes, plan.days[6].mock, plan.days[6].minutes], [5, 4, 15]);
    assert.match(plan.minutes_basis, /짐작/);

    // 11-19: 넷을 풀었다 → 오늘 푼 수, 맞힌 것은 내일 복습
    let out = await call('study_record', {
      course: '물리',
      results: [
        { id: '501.1.1', result: 'ok', question: '속도의 정의는?' },
        { id: '501.1.2', result: 'wrong', question: 'a = ?', note: '단위를 빠뜨림' },
        { id: '501.2.1', result: 'ok' },
        { id: '501.2.2', result: 'ok' },
      ],
    });
    assert.deepEqual(out.today, { asked: 4, ok: 3, part: 0, wrong: 1 });
    assert.deepEqual([out.phase, out.stats.review_due, out.stats.review_next, out.stats.reviews_left], ['learn', 0, '2026-11-20', 3]);
    assert.equal(out.next.name, '가속도', '오늘 맞힌 것은 오늘 다시 묻지 않는다');

    // 실전 연습: 약한 절(운동) 먼저, 절마다 돌아가며, 시험지처럼 차례대로. 기출로 보이는 자료는 형식 참고
    const mock = await call('study_mock', { course: '물리', count: 3 });
    assert.deepEqual(mock.questions.map((q) => q.id), ['501.1.1', '501.1.2', '501.2.1']);
    assert.deepEqual(mock.sections, { covered: 2, total: 2 });
    assert.deepEqual(mock.format_files, [{ id: '506', title: '2025 중간고사 기출.pdf', state: 'out' }]);

    // 11-20: 어제 맞힌 것이 복습으로(앞 문제를 같이 줘서 다른 모양으로 묻게)
    day(1);
    const room = await call('study_room', { course: '물리' });
    assert.deepEqual([room.next.name, room.next.why, room.next.last_question, room.next.due], ['속도', 'review', '속도의 정의는?', '2026-11-20']);
    assert.ok(room.next.section_pages, '새 대화에서 다시 읽을 절의 쪽');
    assert.equal((await call('study_rooms')).rooms.find((r) => r.opened).review_due, 3);
    out = await call('study_record', { course: '물리', results: [{ id: '501.1.1', result: 'ok', question: '1초에 3 m 가면 속도는?' }] });
    assert.deepEqual(out.today, { asked: 1, ok: 1, part: 0, wrong: 0 });
    let map = await call('study_map', { course: '물리' });
    assert.equal(map.files[0].sections[0].concepts[0].due, '2026-11-23', '두 번째 ✓ = 3일 뒤');
    assert.match(map.map_text, /복습: 오늘 2개 · 다음 11\.23 · 시험 전까지 3개/);
    // 지도를 다시 내도 종류 · 복습 날 · 앞 문제는 남는다
    await call('study_save_map', { course: '물리', file: '501', sections: sections.map((s) => ({ ...s, concepts: s.concepts.map(({ kind, ...c }) => c) })) });
    map = await call('study_map', { course: '물리' });
    assert.deepEqual([map.files[0].sections[0].concepts[0].kind, map.files[0].sections[0].concepts[0].due], ['definition', '2026-11-23']);

    // 시험이 11-22로 당겨지면 전날(11-21)을 넘는 복습 날도 당긴다
    await call('study_set_scope', { course: '물리', exam_date: '2026-11-22' });
    map = await call('study_map', { course: '물리' });
    assert.equal(map.files[0].sections[0].concepts[0].due, '2026-11-21');
    out = await call('study_record', { course: '물리', results: [{ id: '501.1.2', result: 'ok' }] });
    assert.equal(out.phase, 'review', '다 맞혔고 복습이 남았다');

    // 11-21(시험 전날): 다 맞히면 시험 전 복습이 끝난다
    day(2);
    out = await call('study_record', { course: '물리', results: ['501.1.1', '501.1.2', '501.2.1', '501.2.2'].map((id) => ({ id, result: 'ok' })) });
    assert.deepEqual([out.phase, out.stats.reviews_left, out.next], ['done', 0, null]);

    // 시험이 지나면 계획은 새 시험을 정하라고 한다
    day(5);
    await fails('study_plan', { course: '물리' }, /지났어요/);
  } finally {
    Date.now = () => NOW;
  }
});

test('eTL 페이지 글: 코드(<pre>)는 줄 · 들여쓰기를 지킨다', () => {
  const html = '<p>예시 코드</p><pre class="language-python"><code><span class="k">def</span> f(x):\n    <span class="k">if</span> x &gt; 0:\n        return x</code></pre><p>끝</p>';
  assert.deepEqual(pageText(html), ['예시 코드\ndef f(x):\n    if x > 0:\n        return x\n끝']);
});

test('eTL 페이지 글: 링크는 주소를(검증값은 지우고), 그림은 alt가 없어도 [그림]을 남긴다', () => {
  const html = '<p>읽을거리: <a href="https://example.invalid/reading.pdf" target="_blank">2장 읽기 자료</a> · <a href="/courses/202/files/9/download?verifier=EXAMPLEverifier&amp;wrap=1">예시 파일</a> · <a href="#top">위로</a></p><p><img src="/courses/202/files/1/preview"> <img alt="" src="x.png"> <img alt="예시 그래프" src="y.png"></p>';
  assert.deepEqual(pageText(html), ['읽을거리: 2장 읽기 자료 [링크: https://example.invalid/reading.pdf] · 예시 파일 [링크: /courses/202/files/9/download?verifier=&wrap=1] · 위로\n[그림] [그림] [그림: 예시 그래프]']);
});
