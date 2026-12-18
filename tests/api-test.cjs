/* MBTI 第十七轮 · API 集成测试（真实 HTTP，临时 8818 独立实例 + 临时数据目录，自清理）
 * 用法: node mbti_api_test.cjs
 * 覆盖: health/静态页/CSP/注册登入会话/锁定与节流/云端纪录 upsert+配额+隔离+软删/改密吊销/注销级联/AI 管线（Ollama 在线时真跑，离线验 503）
 * 不触碰生产 8808 与生产 runtime/。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8818;
const BASE = 'http://127.0.0.1:' + PORT;
const SERVER = path.join(__dirname, '..', 'server.cjs');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mbti-api-test-'));

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function req(method, p, { body, cookie, ip, raw } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  if (ip) headers['cf-connecting-ip'] = ip;
  const r = await fetch(BASE + p, { method, headers, body: raw !== undefined ? raw : (body !== undefined ? JSON.stringify(body) : undefined), redirect: 'manual' });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j, headers: r.headers, text: j === null ? await r.text().catch(() => '') : '' };
}
const cookieOf = r => (r.headers.get('set-cookie') || '').split(';')[0];

const entry = (id, over = {}) => Object.assign({
  id, t: Date.now(), type: 'INFP-T', bank: 'full90',
  pcts: { EI: 10, SN: 20, TF: 30, JP: 40, AT: 25 }, cons: 88, v: 2,
  ans: { 0: 5, 1: 1, 2: 4 }
}, over);

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.status === 200) return true; } catch (e) {}
    await sleep(250);
  }
  return false;
}

(async () => {
  const child = spawn(process.execPath, [SERVER], {
    env: Object.assign({}, process.env, { MBTI_PORT: String(PORT), MBTI_DATA_DIR: DATA_DIR }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let srvLog = '';
  child.stdout.on('data', c => srvLog += c);
  child.stderr.on('data', c => srvLog += c);
  try {
    if (!(await waitReady())) throw new Error('server not ready\n' + srvLog);

    /* ---------- 1. health / 静态 / 安全头 ---------- */
    const h = await req('GET', '/api/health');
    ok('health ok+service+accounts', h.status === 200 && h.j.ok === true && h.j.service === 'mbti-site' && h.j.accounts === true);
    ok('health ai 为布尔', typeof h.j.ai === 'boolean');
    const page = await fetch(BASE + '/');
    const html = await page.text();
    ok('首页 200 含多题库', page.status === 200 && html.includes('选择题库'));
    ok('CSP connect-src 放行 self', (page.headers.get('content-security-policy') || '').includes("connect-src 'self'"));
    const m405 = await req('POST', '/');
    ok('静态路径 POST 405', m405.status === 405);
    const nf = await req('GET', '/api/nope');
    ok('未知 API 404', nf.status === 404);

    /* ---------- 2. 注册 / 登入 / 会话 ---------- */
    ok('非法用户名 400', (await req('POST', '/api/auth/register', { body: { username: 'x!', password: 'password123' }, ip: '10.1.0.1' })).status === 400);
    ok('短密码 400', (await req('POST', '/api/auth/register', { body: { username: 'alice', password: 'short' }, ip: '10.1.0.1' })).status === 400);
    const reg = await req('POST', '/api/auth/register', { body: { username: 'alice', password: 'password123' }, ip: '10.1.0.1' });
    const ck = cookieOf(reg);
    ok('注册 200+会话 cookie', reg.status === 200 && reg.j.user.username === 'alice' && /^mbti_sid=[0-9a-f]{64}$/.test(ck));
    ok('cookie HttpOnly+SameSite', (reg.headers.get('set-cookie') || '').includes('HttpOnly') && (reg.headers.get('set-cookie') || '').includes('SameSite=Lax'));
    ok('重复用户名 409 taken', (await req('POST', '/api/auth/register', { body: { username: 'ALICE', password: 'password123' }, ip: '10.1.0.2' })).j.error === 'taken');
    ok('me 带 cookie 200', (await req('GET', '/api/auth/me', { cookie: ck })).j.user.username === 'alice');
    ok('me 无 cookie 401', (await req('GET', '/api/auth/me')).status === 401);
    ok('错误密码 401 badcreds', (await req('POST', '/api/auth/login', { body: { username: 'alice', password: 'wrongpass1' }, ip: '10.1.0.3' })).j.error === 'badcreds');
    const login = await req('POST', '/api/auth/login', { body: { username: 'alice', password: 'password123' }, ip: '10.1.0.3' });
    ok('正确登入 200', login.status === 200 && /^mbti_sid=/.test(cookieOf(login)));
    /* 8 败锁 15 分（独立 IP，不影响主流程） */
    let lockedSeen = false;
    for (let i = 0; i < 9; i++) {
      const r = await req('POST', '/api/auth/login', { body: { username: 'alice', password: 'wrongpass1' }, ip: '10.1.0.9' });
      if (r.status === 423 && r.j.error === 'locked') { lockedSeen = true; break; }
    }
    ok('8 次失败后 IP 锁定 423', lockedSeen);
    /* 注册节流 5/时/IP */
    let limited = false;
    for (let i = 0; i < 6; i++) {
      const r = await req('POST', '/api/auth/register', { body: { username: 'flood' + i, password: 'password123' }, ip: '10.1.0.8' });
      if (r.status === 429 && r.j.error === 'ratelimit') { limited = true; break; }
    }
    ok('同 IP 注册 5 次后节流 429', limited);

    /* ---------- 3. 云端纪录 ---------- */
    ok('未登入拉纪录 401', (await req('GET', '/api/results')).status === 401);
    const e1 = entry('r_test_1');
    ok('上传纪录 200', (await req('POST', '/api/results', { body: e1, cookie: ck })).status === 200);
    const list = await req('GET', '/api/results', { cookie: ck });
    ok('拉取 wire 字段齐全', list.j.results.length === 1 && list.j.results[0].id === 'r_test_1' && list.j.results[0].ts === e1.t && list.j.results[0].pcts.EI === 10 && list.j.results[0].ans['0'] === 5 && list.j.results[0].aiText === null);
    ok('同 id upsert 更新 aiText', (await req('POST', '/api/results', { body: entry('r_test_1', { aiText: 'AI 解读文本' }), cookie: ck })).status === 200 &&
      (await req('GET', '/api/results', { cookie: ck })).j.results[0].aiText === 'AI 解读文本');
    ok('非法题库 400', (await req('POST', '/api/results', { body: entry('r_bad1', { bank: 'nope' }), cookie: ck })).status === 400);
    ok('非法类型 400', (await req('POST', '/api/results', { body: entry('r_bad2', { type: 'XXXX' }), cookie: ck })).status === 400);
    ok('百分比越界 400', (await req('POST', '/api/results', { body: entry('r_bad3', { pcts: { EI: 101, SN: 20, TF: 30, JP: 40, AT: 25 } }), cookie: ck })).status === 400);
    ok('四维度库带 AT 400', (await req('POST', '/api/results', { body: entry('r_bad4', { bank: 'quick28', type: 'INFP', pcts: { EI: 10, SN: 20, TF: 30, JP: 40, AT: 25 } }), cookie: ck })).status === 400);
    ok('答案越界 400', (await req('POST', '/api/results', { body: entry('r_bad5', { ans: { 0: 6 } }), cookie: ck })).status === 400);
    ok('四维度库合法 200', (await req('POST', '/api/results', { body: entry('r_q28', { bank: 'quick28', type: 'INFP', pcts: { EI: 10, SN: 20, TF: 30, JP: 40 } }), cookie: ck })).status === 200);
    /* 用户隔离 + id 冲突 */
    const regB = await req('POST', '/api/auth/register', { body: { username: 'bob', password: 'password123' }, ip: '10.1.0.4' });
    const ckB = cookieOf(regB);
    ok('他人纪录不可见', (await req('GET', '/api/results', { cookie: ckB })).j.results.length === 0);
    ok('跨用户同 id 409', (await req('POST', '/api/results', { body: e1, cookie: ckB })).j.error === 'id_conflict');
    ok('他人不可删 404', (await req('DELETE', '/api/results/r_test_1', { cookie: ckB })).status === 404);
    /* 软删除 */
    ok('软删除 200', (await req('DELETE', '/api/results/r_q28', { cookie: ck })).status === 200);
    ok('删后列表不含', !(await req('GET', '/api/results', { cookie: ck })).j.results.some(x => x.id === 'r_q28'));
    ok('重复删 404', (await req('DELETE', '/api/results/r_q28', { cookie: ck })).status === 404);
    /* 配额 200 */
    for (let i = 0; i < 199; i++) await req('POST', '/api/results', { body: entry('r_quota_' + i), cookie: ck });
    ok('第 201 条 409 quota_full', (await req('POST', '/api/results', { body: entry('r_quota_over'), cookie: ck })).j.error === 'quota_full');
    ok('已满仍可 upsert 既有 id', (await req('POST', '/api/results', { body: entry('r_quota_0', { cons: 50 }), cookie: ck })).status === 200);

    /* ---------- 4. 改密 / 注销 ---------- */
    ok('旧密码错误 400 oldpw', (await req('POST', '/api/auth/password', { body: { old: 'wrongpass1', pw: 'newpassword1' }, cookie: ck })).j.error === 'oldpw');
    ok('新密码太短 400', (await req('POST', '/api/auth/password', { body: { old: 'password123', pw: 'short' }, cookie: ck })).status === 400);
    const pw = await req('POST', '/api/auth/password', { body: { old: 'password123', pw: 'newpassword1' }, cookie: ck });
    const ck2 = cookieOf(pw);
    ok('改密 200+新会话', pw.status === 200 && /^mbti_sid=/.test(ck2));
    ok('旧会话即时吊销', (await req('GET', '/api/auth/me', { cookie: ck })).status === 401);
    ok('新会话可用', (await req('GET', '/api/auth/me', { cookie: ck2 })).status === 200);
    ok('新密码可登入', (await req('POST', '/api/auth/login', { body: { username: 'alice', password: 'newpassword1' }, ip: '10.1.0.5' })).status === 200);
    ok('旧密码失效', (await req('POST', '/api/auth/login', { body: { username: 'alice', password: 'password123' }, ip: '10.1.0.5' })).status === 401);
    /* 注销级联（用 bob） */
    await req('POST', '/api/results', { body: entry('r_bob_1'), cookie: ckB });
    ok('注销 200', (await req('DELETE', '/api/auth/account', { cookie: ckB })).status === 200);
    ok('注销后会话失效', (await req('GET', '/api/auth/me', { cookie: ckB })).status === 401);
    ok('注销后无法登入', (await req('POST', '/api/auth/login', { body: { username: 'bob', password: 'password123' }, ip: '10.1.0.6' })).status === 401);
    const regB2 = await req('POST', '/api/auth/register', { body: { username: 'bob', password: 'password123' }, ip: '10.1.0.6' });
    ok('同名重注册纪录已级联清空', regB2.status === 200 && (await req('GET', '/api/results', { cookie: cookieOf(regB2) })).j.results.length === 0);

    /* ---------- 5. 请求体防护 ---------- */
    ok('坏 JSON 400', (await req('POST', '/api/auth/login', { raw: '{broken', ip: '10.1.0.7' })).status === 400);
    const big = await fetch(BASE + '/api/results', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Cookie': ck2 }, body: JSON.stringify({ pad: 'x'.repeat(70 * 1024) }) }).catch(() => null);
    ok('超 64KB 413 或断连', big === null || big.status === 413);

    /* ---------- 6. AI 管线 ---------- */
    const st = await req('GET', '/api/ai-status');
    ok('ai-status 形状', st.status === 200 && typeof st.j.available === 'boolean' && typeof st.j.model === 'string');
    ok('AI 未登入 401', (await req('POST', '/api/ai', { body: { bank: 'full90', type: 'INFP-T', pcts: { EI: 10, SN: 20, TF: 30, JP: 40, AT: 25 }, cons: 88, lang: 'zh' } })).status === 401);
    ok('AI 非法 body 400', (await req('POST', '/api/ai', { body: { bank: 'nope' }, cookie: ck2 })).status === 400);
    ok('未知 job 404', (await req('GET', '/api/ai/job?id=deadbeef', { cookie: ck2 })).status === 404);
    const aiBody = { bank: 'full90', type: 'INFP-T', pcts: { EI: 12, SN: 22, TF: 32, JP: 42, AT: 28 }, cons: 90, lang: 'zh', hist: [] };
    if (st.j.available) {
      const a1 = await req('POST', '/api/ai', { body: aiBody, cookie: ck2 });
      ok('AI 发起 200+job', a1.status === 200 && typeof a1.j.job === 'string');
      ok('立即再发 429 冷却', (await req('POST', '/api/ai', { body: Object.assign({}, aiBody, { force: true }), cookie: ck2 })).status === 429);
      let job = null;
      for (let i = 0; i < 100; i++) {
        await sleep(1500);
        const p = await req('GET', '/api/ai/job?id=' + a1.j.job, { cookie: ck2 });
        job = p.j;
        if (job.status !== 'running') break;
      }
      ok('AI job 完成且文本非空', job && job.status === 'done' && job.text.length > 50);
      ok('他人不可读 job', (await req('GET', '/api/ai/job?id=' + a1.j.job, { cookie: cookieOf(regB2) })).status === 404);
      await sleep(15500); // 冷却自完成起算 15s
      const a2 = await req('POST', '/api/ai', { body: aiBody, cookie: ck2 });
      ok('同参数缓存命中 cached:true', a2.status === 200 && a2.j.cached === true && a2.j.text === job.text);
    } else {
      const a1 = await req('POST', '/api/ai', { body: aiBody, cookie: ck2 });
      ok('Ollama 离线 → 503 ollama_unavailable', a1.status === 503 && a1.j.error === 'ollama_unavailable');
      console.log('NOTE  Ollama 不在线，AI 真跑分支跳过（503 降级已验证）');
    }

    /* ---------- 7. 登出 ---------- */
    ok('登出 200', (await req('POST', '/api/auth/logout', { cookie: ck2 })).status === 200);
    ok('登出后会话失效', (await req('GET', '/api/auth/me', { cookie: ck2 })).status === 401);
  } catch (err) {
    fail++;
    console.error('SUITE ERROR', err);
  } finally {
    child.kill();
    await sleep(600);
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\n==== ' + pass + ' PASS / ' + fail + ' FAIL ====');
  process.exit(fail ? 1 : 0);
})();