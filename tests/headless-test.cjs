/* MBTI 人格测试 · 无头测试（node 直跑，vm + DOM 桩，仿 snake_test 模板）
 * 用法: node mbti_test.cjs
 * 覆盖: 引擎 36 断言（v2 平衡计分/平局惯例/效度/多题库派生）+ UI 交互/结果/主题/语言/历史/分享/持久化/自测模式/指导语/v1 迁移
 *       + 第十七轮：多题库选题 UI / 注册登入 / 个人中心 / AI 分析（fetch 桩模拟服务器）
 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const SRC = require('path').join(__dirname, '..', 'index.html');
const html = fs.readFileSync(SRC, 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

/* ---------- 环境工厂：DOM 桩 + 手动定时器 ---------- */
function makeEnv(opts = {}) {
  const store = opts.store || new Map();
  const handlers = { app: {}, doc: {} };
  const clicks = [];
  const clipboard = [];
  const timers = new Map(); let tid = 0;
  const appEl = {
    innerHTML: '', dataset: {},
    addEventListener(ev, fn) { handlers.app[ev] = fn; },
  };
  const toastEl = { textContent: '', classList: { add() {}, remove() {} } };
  const ctxStub = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 10 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const els = new Map();   /* 动态元素桩（autherr/pwerr/输入框），getElementById 惰性创建 */
  const documentStub = {
    title: '',
    documentElement: { dataset: {}, lang: '' },
    body: { appendChild() {}, removeChild() {} },
    getElementById(id) {
      if (id === 'app') return appEl;
      if (id === 'toast') return toastEl;
      if (!els.has(id)) els.set(id, { innerHTML: '', value: '' });
      return els.get(id);
    },
    addEventListener(ev, fn) { handlers.doc[ev] = fn; },
    createElement(tag) {
      if (tag === 'canvas') return { width: 0, height: 0, getContext: () => ctxStub, toDataURL: () => 'data:image/png;base64,TEST' };
      if (tag === 'a') return { download: '', href: '', click() { clicks.push(this); } };
      return { value: '', style: {}, select() {} };
    },
    execCommand: () => true,
  };
  const sandbox = {
    document: documentStub,
    location: { search: opts.search || '', protocol: opts.server ? 'http:' : 'file:' },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    navigator: { clipboard: { writeText: t => { clipboard.push(t); return Promise.resolve(); } } },
    confirm: () => opts.confirm !== false,
    URLSearchParams,
    console,
    setTimeout(fn) { const id = ++tid; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    module: { exports: {} },
    Blob: class { constructor(parts, opt) { this.parts = parts; this.type = opt && opt.type; blobs.push(this); } },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
  };
  const blobs = [];
  if (opts.fetch) {
    sandbox.fetch = async (path, init) => {
      const r = await opts.fetch(path, init || {});
      return { status: r.status, json: async () => r.body };
    };
  }
  sandbox.window = { scrollTo() {} };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  const api = sandbox.window.__mbti;
  return {
    sandbox, api, appEl, toastEl, handlers, clicks, clipboard, store, blobs,
    el: id => documentStub.getElementById(id),
    flush() { const fns = [...timers.values()]; timers.clear(); fns.forEach(f => f()); },
    settle: () => new Promise(r => setImmediate(r)),
    click(act, extra) { handlers.app.click({ target: { closest: () => ({ dataset: Object.assign({ act }, extra) }) } }); },
    key(k) { handlers.doc.keydown({ key: k, preventDefault() {}, target: { tagName: 'DIV' } }); },
    html: () => appEl.innerHTML,
  };
}
const fillExtreme = (api, hi) => { const a = {}; api.Q.forEach(q => a[q.id] = (q.dir === 1) === hi ? 5 : 1); return a; };
const fillAll = (api, v) => { const a = {}; api.Q.forEach(q => a[q.id] = v); return a; };
const fillBank = (api, ids, hi) => { const a = {}; ids.forEach(id => { const q = api.Q[id]; a[id] = (q.dir === 1) === hi ? 5 : 1; }); return a; };

/* ---------- 0. 静态检查 ---------- */
ok('HTML 完整闭合', html.includes('</html>'));
// 反馈 widget 是唯一豁免的外链脚本（snake 先例：开源副本去掉该行，本断言两边通用）
const htmlNoWidget = html.replace(/<script src="https:\/\/feedback\.zzurvanaes\.info\/widget\.js"[^>]*><\/script>\s*/, '');
ok('零外部脚本/样式依赖（反馈 widget 豁免）', !/src=["']http/.test(htmlNoWidget) && !/href=["']http[^"']*\.css/.test(htmlNoWidget));
ok('OG 元数据指向 mbti 子域', html.includes('og:url') && html.includes('mbti.zzurvanaes.info'));

/* ---------- 1. 引擎（Node 直调） ---------- */
{
  const m = { exports: {} };
  new Function('module', 'document', 'location', script)(m, undefined, undefined);
  const r = m.exports.selfTest();
  ok('引擎自测 36/36', r.fail === 0 && r.pass === 36);
}

/* ---------- 2. 首页 / 语言 / 主题 ---------- */
{
  const e = makeEnv();
  ok('初始首页渲染', e.html().includes('开始测试') && e.html().includes('90'));
  ok('首页标准指导语 5 条', e.html().includes('作答须知') && (e.html().match(/<li>/g) || []).length === 5);
  ok('首页含隐私与免责声明', e.html().includes('localStorage') && e.html().includes('非科学诊断'));
  e.click('lang');
  ok('切换英文', e.html().includes('Start Test') && e.sandbox.document.documentElement.lang === 'en');
  ok('英文标准指导语', e.html().includes('Before You Start') && e.html().includes('first instinct'));
  e.click('theme');
  ok('切换浅色主题', e.sandbox.document.documentElement.dataset.theme === 'light');
  e.click('theme'); e.click('lang');
  ok('切回深色中文', e.sandbox.document.documentElement.dataset.theme === 'dark' && e.html().includes('开始测试'));
}

/* ---------- 3. 答题交互 ---------- */
{
  const e = makeEnv();
  e.click('start');
  ok('开始进入答题页', e.api.S.screen === 'quiz' && e.html().includes('qcard'));
  ok('5 个量表按钮', (e.html().match(/data-act="answer"/g) || []).length === 5);
  ok('进度条初始 0%', e.html().includes('width:0%'));
  ok('第一题禁用上一题', e.html().includes('data-act="prev" disabled'));
  e.click('answer', { v: '5' });
  ok('点选作答写入答案', e.api.S.answers[e.api.ORDER[0]] === 5);
  e.flush();
  ok('作答后自动前进', e.api.S.idx === 1);
  e.key('3');
  ok('键盘 1-5 作答', e.api.S.answers[e.api.ORDER[1]] === 3);
  e.flush();
  ok('键盘作答后自动前进', e.api.S.idx === 2);
  e.key('ArrowLeft');
  ok('左箭头回退', e.api.S.idx === 1);
  e.key('ArrowRight');
  ok('右箭头前进', e.api.S.idx === 2);
  e.click('palette');
  ok('题号导航 90 格', (e.html().match(/data-act="jump"/g) || []).length === 90);
  ok('已答格标记 done', (e.html().match(/pd done/g) || []).length === 2);
  e.click('jump', { i: '40' });
  ok('题号跳转', e.api.S.idx === 40);
  e.key('Escape');
  ok('Esc 收起导航', e.api.S.palette === false);
  ok('localStorage 已暂存', JSON.parse(e.store.get('mbti90_v2')).answers[e.api.ORDER[0]] === 5);
  /* 续答 */
  e.api.S.screen = 'home'; e.api.save(); e.api.render();
  ok('首页显示继续作答', e.html().includes('继续作答') && e.html().includes('2/90'));
  e.click('resume');
  ok('续答跳到第一题未答', e.api.S.screen === 'quiz' && e.api.S.idx === 2);
  /* 未完成点查看结果 → 跳未答 */
  e.api.S.answers = {}; e.api.S.answers[e.api.ORDER[0]] = 3; e.api.S.idx = 89; e.api.save();
  e.api.finish();
  ok('未完成拦截并跳未答', e.api.S.screen === 'quiz' && e.api.S.idx === 1);
}

/* ---------- 4. 结果页 / 16 型数据 ---------- */
{
  const e = makeEnv();
  const T = e.api.TYPES;
  ok('16 型齐全', Object.keys(T).length === 16);
  ok('16 型双语详解完整', Object.values(T).every(t =>
    t.nick.length === 2 && t.trait.length === 2 &&
    t.str[0].length === 3 && t.str[1].length === 3 &&
    t.blind[0].length === 3 && t.blind[1].length === 3 &&
    t.career[0].length === 4 && t.career[1].length === 4 &&
    t.tip.length === 2 && t.nick.every(Boolean) && t.trait.every(Boolean)));
  e.click('start');
  e.api.S.answers = fillExtreme(e.api, false);   /* → INFP-T 全 0% */
  e.api.finish();
  ok('完成进入结果页', e.api.S.screen === 'result');
  ok('类型 INFP-T 展示', e.html().includes('INFP-T') && e.html().includes('调停者'));
  ok('五维度条齐全', (e.html().match(/class="dimrow"/g) || []).length === 5);
  ok('维度中文名正确（非单字 bug）', e.html().includes('内向') && e.html().includes('直觉') && e.html().includes('易虑'));
  ok('I 侧 100% 展示', e.html().includes('I 100%'));
  ok('结果页含优势/盲点/职业/建议', e.html().includes('优势') && e.html().includes('潜在盲点') && e.html().includes('适合的方向') && e.html().includes('相处建议'));
  ok('第五维解读展示', e.html().includes('Turbulent') || e.html().includes('易虑型'));
  ok('作答质量面板（一致性 100% HIGH）', e.html().includes('作答一致性') && e.html().includes('100%') && e.html().includes('HIGH'));
  ok('标题带类型', e.sandbox.document.title.includes('INFP-T'));
  ok('历史写入含答案快照', e.api.S.history.length === 1 && e.api.S.history[0].ans && e.api.S.history[0].type === 'INFP-T');
  ok('历史记录含一致性与题库版本', e.api.S.history[0].cons === 100 && e.api.S.history[0].v === 2);
  /* 临界提示 */
  e.api.S.answers = fillAll(e.api, 3);
  e.api.finish();
  ok('全中立平局 INFP-A（官方 I/N/F/P 惯例）', e.api.S.history[0].type === 'INFP-A');
  ok('临界倾向不明显提示', e.html().includes('倾向不明显'));
  ok('历史漂移对比出现', e.html().includes('较上次') && e.html().includes('+50'));
  /* 英文结果 */
  e.click('lang');
  ok('英文结果页', e.html().includes('Mediator') || e.html().includes('Executive'));
  ok('英文维度名', e.html().includes('Introverted') && e.html().includes('Assertive'));
  e.click('lang');
  /* 历史与重测 */
  e.click('retake');
  ok('重测清空答案保留历史', Object.keys(e.api.S.answers).length === 0 && e.api.S.history.length === 2 && e.api.S.screen === 'quiz');
  e.click('last');
  ok('查看上次结果还原快照', e.api.S.screen === 'result' && e.api.scoreAnswers(e.api.S.answers).complete);
  /* 历史上限 */
  for (let i = 0; i < 25; i++) { e.api.S.answers = fillAll(e.api, 3); e.api.finish(); }
  ok('历史上限 20 条', e.api.S.history.length === 20);
}

/* ---------- 5. 分享 ---------- */
{
  const e = makeEnv();
  e.click('start');
  e.api.S.answers = fillExtreme(e.api, true);   /* ESTJ-A */
  e.api.finish();
  const txt = e.api.shareText();
  ok('分享文案含类型与五维', txt.includes('ESTJ-A') && txt.includes('E 外向 100%') && txt.includes('mbti.zzurvanaes.info'));
  ok('分享文案含作答一致性', txt.includes('作答一致性：100%'));
  e.click('copy');
  ok('复制走 clipboard', e.clipboard.length === 1 && e.clipboard[0].includes('ESTJ-A'));
  e.click('card');
  ok('分享卡下载触发', e.clicks.length === 1 && e.clicks[0].download === 'mbti-ESTJ-A.png' && e.clicks[0].href.startsWith('data:image/png'));
  e.click('lang');
  const txtEn = e.api.shareText();
  ok('英文分享文案', txtEn.includes('My type: ESTJ-A') && txtEn.includes('Extraverted') && txtEn.includes('Response consistency: 100%'));
}

/* ---------- 6. 持久化重载 / URL 参数 / 自测模式 ---------- */
{
  const e = makeEnv();
  e.click('start');
  e.api.S.answers = fillAll(e.api, 4);
  e.api.finish();
  const e2 = makeEnv({ store: e.store });
  ok('重载恢复结果页', e2.api.S.screen === 'result' && e2.html().includes(e.api.S.history[0].type));
  ok('重载恢复主题语言', e2.api.S.lang === 'zh' && e2.api.S.theme === 'dark');
  const e3 = makeEnv({ search: '?lang=en&theme=light' });
  ok('URL 参数覆盖语言主题', e3.api.S.lang === 'en' && e3.sandbox.document.documentElement.dataset.theme === 'light');
  const e4 = makeEnv({ search: '?selftest=1' });
  ok('selftest 模式 36/36 PASS', e4.html().includes('SELFTEST 36/36') && e4.sandbox.document.title.includes('PASS'));
  /* 损坏存档容错 */
  const bad = new Map([['mbti90_v2', '{broken json']]);
  const e5 = makeEnv({ store: bad });
  ok('损坏存档回退首页', e5.api.S.screen === 'home');
}

/* ---------- 7. v2 标准化：平衡计分 / facet / 效度 / 平局 / v1 迁移 ---------- */
{
  const e = makeEnv();
  const A = e.api;
  ok('每维 9 正 9 反平衡计分', [0, 1, 2, 3, 4].every(d => {
    const qs = A.Q.filter(q => q.d === d);
    return qs.filter(q => q.dir === 1).length === 9 && qs.filter(q => q.dir === -1).length === 9;
  }));
  ok('每维 6 facet × 3 题', [0, 1, 2, 3, 4].every(d => {
    const fs = {}; A.Q.filter(q => q.d === d).forEach(q => fs[q.f] = (fs[q.f] || 0) + 1);
    const ks = Object.keys(fs);
    return ks.length === 6 && ks.every(k => fs[k] === 3);
  }));
  ok('一致性配对 30 对同维反向', A.CONSIST_PAIRS.length === 30 && A.CONSIST_PAIRS.every(p => A.Q[p[0]].d === A.Q[p[1]].d && A.Q[p[0]].dir === -A.Q[p[1]].dir));
  ok('平局惯例 INFP-A（引擎直调）', A.scoreAnswers(fillAll(A, 3)).type === 'INFP-A');
  ok('空作答一致性 null 不误报', A.validity({}).cons === null && A.validity({}).straight === false);
  const contra = fillAll(A, 3); A.CONSIST_PAIRS.forEach(p => { contra[p[0]] = 5; contra[p[1]] = 5; });
  ok('配对全矛盾 → 一致性 0% low', A.validity(contra).cons === 0 && A.validity(contra).level === 'low');
  e.click('start');
  e.api.S.answers = fillAll(A, 5);
  e.api.finish();
  ok('惯性作答警示展示', e.html().includes('惯性作答') && e.html().includes('LOW'));
  ok('v2 存档键写入', e.store.has('mbti90_v2') && !e.store.has('mbti90_v1'));
  const legacy = new Map([['mbti90_v1', JSON.stringify({ history: [{ type: 'INTJ-A' }], answers: {} })]]);
  const e2 = makeEnv({ store: legacy });
  ok('旧 v1 提示升级且不导入', e2.html().includes('题库已升级') && e2.api.S.history.length === 0);
  ok('旧 v1 数据保留不删', legacy.has('mbti90_v1'));
}

/* ---------- 8. 第十七轮：多题库选题 UI（游客模式） ---------- */
{
  const e = makeEnv();
  ok('首页 4 张题库卡', (e.html().match(/data-act="bank"/g) || []).length === 4 && e.html().includes('选择题库'));
  ok('默认 90 完整选中', e.api.S.bank === 'full90' && e.html().includes('90 题完整 ✓'));
  ok('游客徽章且无帐号入口', e.html().includes('游客模式') && !e.html().includes('data-act="account"'));
  e.click('bank', { id: 'quick28' });
  ok('切换快测 28 题序', e.api.S.bank === 'quick28' && e.api.ORDER.length === 28);
  e.click('start');
  e.click('palette');
  ok('快测题号导航 28 格', (e.html().match(/data-act="jump"/g) || []).length === 28);
  e.click('palette');
  e.api.S.answers = fillBank(e.api, e.api.bankItems('quick28'), false);
  e.api.finish();
  ok('快测四字母类型（无 A/T）', e.api.S.history[0].type === 'INFP' && e.api.S.history[0].bank === 'quick28');
  ok('结果页 4 维度条 + 四维度标题', (e.html().match(/class="dimrow"/g) || []).length === 4 && e.html().includes('四维度倾向'));
  ok('无第五维身份区块', !e.html().includes('-A / -T 解读') && !e.html().includes('第五维 · 身份倾向'));
  e.api.setBank('classic48');
  ok('48 经典题序', e.api.ORDER.length === 48);
  e.api.S.answers = fillBank(e.api, e.api.bankItems('classic48'), false);
  e.api.finish();
  ok('48 结果四字母 INFP', e.api.S.history[0].type === 'INFP' && e.api.S.history[0].bank === 'classic48');
  e.api.setBank('std60');
  e.api.S.answers = fillBank(e.api, e.api.bankItems('std60'), false);
  e.api.finish();
  ok('60 标准五字母 INFP-T', e.api.S.history[0].type === 'INFP-T' && e.api.S.history[0].bank === 'std60');
  ok('历史行带题库徽章', e.html().includes('28 题快测') && e.html().includes('48 题经典'));
  ok('跨题库不做漂移对比', !e.html().includes('较上次'));
  ok('分享文案带题库名', e.api.shareText().includes('60 题标准') && e.api.shareText().includes('INFP-T'));
  e.api.setBank('full90');
  e.click('last');
  ok('查看上次结果还原其题库', e.api.S.bank === 'std60' && e.api.ORDER.length === 60 && e.api.S.screen === 'result');
  const eU = makeEnv({ search: '?bank=std60' });
  ok('URL bank 参数', eU.api.S.bank === 'std60' && eU.api.ORDER.length === 60);
  const eR = makeEnv({ store: e.store });
  ok('重载恢复题库选择', eR.api.S.bank === 'std60');
  const eC = makeEnv();
  eC.click('start'); eC.click('answer', { v: '4' }); eC.flush();
  eC.api.setBank('quick28');
  ok('切换题库清空作答', Object.keys(eC.api.S.answers).length === 0 && eC.api.S.idx === 0);
  eC.api.S.answers = fillBank(eC.api, eC.api.bankItems('quick28'), true);
  eC.api.finish();
  eC.click('card');
  ok('快测分享卡四字母文件名', eC.clicks.length === 1 && /^mbti-[EISNTFJP]{4}\.png$/.test(eC.clicks[0].download));
  const eB = makeEnv({ confirm: false });
  eB.click('start'); eB.click('answer', { v: '5' }); eB.flush();
  eB.click('bank', { id: 'quick28' });
  ok('有进度切库须确认（拒绝则保留）', eB.api.S.bank === 'full90' && Object.keys(eB.api.S.answers).length === 1);
}

/* ---------- 9. 第十七轮：服务器模式（fetch 桩）probe/注册登入/个人中心/AI ---------- */
function mockServer(opts = {}) {
  const state = { users: new Map(), session: null, results: [], aiMode: opts.aiMode || 'job', jobPolls: 0, calls: [] };
  const json = (status, body) => ({ status, body });
  const wire = e => ({ id: e.id, ts: e.t, type: e.type, pcts: e.pcts, cons: e.cons, v: e.v, bank: e.bank, ans: e.ans, aiText: e.aiText || null });
  state.fetch = async (path, init) => {
    const method = init.method || 'GET';
    state.calls.push({ path, method });
    const body = init.body ? JSON.parse(init.body) : null;
    if (path === '/api/health') return json(200, { ok: true, accounts: true, ai: true });
    if (path === '/api/auth/me') return state.session ? json(200, { user: { username: state.session } }) : json(401, { error: 'unauthorized' });
    if (path === '/api/auth/register' && method === 'POST') {
      if (state.users.has(body.username)) return json(409, { error: 'taken' });
      state.users.set(body.username, body.password); state.session = body.username;
      return json(200, { user: { username: body.username } });
    }
    if (path === '/api/auth/login' && method === 'POST') {
      if (state.users.get(body.username) !== body.password) return json(401, { error: 'badcreds' });
      state.session = body.username; return json(200, { user: { username: body.username } });
    }
    if (path === '/api/auth/logout') { state.session = null; return json(200, { ok: true }); }
    if (path === '/api/auth/password' && method === 'POST') {
      if (!state.session) return json(401, { error: 'unauthorized' });
      if (state.users.get(state.session) !== body.old) return json(400, { error: 'oldpw' });
      state.users.set(state.session, body.pw); return json(200, { ok: true });
    }
    if (path === '/api/auth/account' && method === 'DELETE') {
      if (!state.session) return json(401, { error: 'unauthorized' });
      state.users.delete(state.session);
      state.results = state.results.filter(r => r.user !== state.session);
      state.session = null; return json(200, { ok: true });
    }
    if (path === '/api/results' && method === 'GET') {
      if (!state.session) return json(401, { error: 'unauthorized' });
      return json(200, { results: state.results.filter(r => r.user === state.session).map(r => wire(r.entry)) });
    }
    if (path === '/api/results' && method === 'POST') {
      if (!state.session) return json(401, { error: 'unauthorized' });
      const mine = state.results.filter(r => r.user === state.session);
      const ex = mine.find(r => r.entry.id === body.id);
      if (ex) ex.entry = body;
      else {
        if (mine.length >= 200) return json(409, { error: 'quota_full' });
        state.results.push({ user: state.session, entry: body });
      }
      return json(200, { ok: true });
    }
    if (path.startsWith('/api/results/') && method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/results/'.length));
      state.results = state.results.filter(r => !(r.user === state.session && r.entry.id === id));
      return json(200, { ok: true });
    }
    if (path === '/api/ai' && method === 'POST') {
      state.lastAiBody = body;
      if (state.aiMode === 'cooldown') return json(429, { error: 'cooldown', retryAfter: 12 });
      if (state.aiMode === 'down') return json(503, { error: 'ollama_unavailable' });
      if (state.aiMode === 'cached') return json(200, { cached: true, text: '缓存解读文本' });
      state.jobPolls = 0; return json(200, { job: 'j1' });
    }
    if (path.startsWith('/api/ai/job')) {
      state.jobPolls++;
      if (state.jobPolls === 1) return json(200, { status: 'running', text: '分析中…' });
      return json(200, { status: 'done', text: 'AI 完整解读：你是……' });
    }
    return json(404, { error: 'notfound' });
  };
  return state;
}

(async () => {
  const srv = mockServer();
  const e = makeEnv({ server: true, fetch: srv.fetch });
  await e.settle();
  ok('probe 点亮帐号/AI 能力', e.api.SERVER.accounts === true && e.api.SERVER.ai === true);
  ok('顶栏出现登入入口', e.html().includes('data-act="account"'));
  const g = makeEnv();
  await g.settle();
  ok('游客/file:// 永不触网', g.api.SERVER.accounts === false && !g.html().includes('data-act="account"'));
  /* 本地校验（不发请求） */
  let r = await e.api.authSubmit('register', 'x!', 'longenough1', 'longenough1');
  ok('非法用户名本地拦截', r.ok === false && r.err === 'err_username');
  r = await e.api.authSubmit('register', 'alice', 'short', 'short');
  ok('短密码本地拦截', r.err === 'err_password');
  r = await e.api.authSubmit('register', 'alice', 'password123', 'password124');
  ok('确认密码不一致本地拦截', r.err === 'err_confirm');
  /* 游客记录 → 注册合并上云 */
  e.click('start');
  e.api.S.answers = fillExtreme(e.api, true);
  e.api.finish();
  const guestId = e.api.S.history[0].id;
  r = await e.api.authSubmit('register', 'alice', 'password123', 'password123');
  ok('注册成功进入个人中心', r.ok === true && e.api.S.user === 'alice' && e.api.S.screen === 'me');
  ok('游客记录合并上云（幂等 id）', r.merged === 1 && srv.results.length === 1 && srv.results[0].entry.id === guestId);
  ok('个人中心统计与记录行', e.html().includes('个人中心') && e.html().includes('累计测验') && e.html().includes('data-act="meView"'));
  /* 重载自动恢复登入 */
  const e2 = makeEnv({ server: true, fetch: srv.fetch });
  await e2.settle();
  ok('重载自动恢复登入与云端记录', e2.api.S.user === 'alice' && e2.api.S.history.length === 1 && e2.api.S.history[0].id === guestId);
  r = await e.api.authSubmit('register', 'alice', 'password123', 'password123');
  ok('重复用户名 err_taken', r.ok === false && r.err === 'err_taken');
  r = await e.api.authSubmit('login', 'alice', 'wrongpass1');
  ok('错误密码 err_badcreds', r.err === 'err_badcreds');
  /* 个人中心查看/返回 */
  e.click('meView', { id: guestId });
  ok('个人中心查看还原结果', e.api.S.screen === 'result' && e.api.S.bank === 'full90');
  /* AI：job 轮询打字机 → done 落库上云 */
  e.click('ai');
  await e.settle();
  ok('AI 发起并 running', e.api.S.ai && e.api.S.ai.status === 'running' && e.html().includes('AI 正在分析'));
  e.flush(); await e.settle();
  ok('轮询部分文本打字机', e.api.S.ai.text === '分析中…' && e.html().includes('cursor'));
  e.flush(); await e.settle();
  ok('AI done 并写入历史', e.api.S.ai.status === 'done' && e.api.S.history[0].aiText && e.api.S.history[0].aiText.includes('AI 完整解读'));
  ok('AI 文本推送云端', srv.results[0].entry.aiText && srv.results[0].entry.aiText.includes('AI 完整解读'));
  srv.aiMode = 'cooldown'; e.click('ai'); await e.settle();
  ok('AI 冷却 429 提示', e.api.S.ai === null && e.toastEl.textContent.includes('12 秒'));
  srv.aiMode = 'down'; e.click('ai'); await e.settle();
  ok('AI 不可用提示', e.toastEl.textContent.includes('暂不可用'));
  srv.aiMode = 'cached'; e.click('ai'); await e.settle();
  ok('AI 缓存命中即时返回', e.api.S.ai.status === 'done' && e.api.S.ai.text === '缓存解读文本' && e.toastEl.textContent.includes('缓存'));
  srv.aiMode = 'job'; e.click('aiRegen'); await e.settle();
  ok('重新生成带 force 跳过缓存', srv.lastAiBody && srv.lastAiBody.force === true);
  e.flush(); await e.settle(); e.flush(); await e.settle();
  ok('force 重新生成完成', e.api.S.ai.status === 'done' && e.api.S.ai.text.includes('AI 完整解读'));
  /* 改密 / 导出 / 删记录 / 登出 */
  e.click('account');
  e.el('pwOld').value = 'wrongpass1'; e.el('pwNew').value = 'newpassword1';
  e.click('pwChange'); await e.settle();
  ok('旧密码错误提示', e.el('pwerr').innerHTML.includes('当前密码错误'));
  e.el('pwOld').value = 'password123';
  e.click('pwChange'); await e.settle();
  ok('修改密码成功', e.toastEl.textContent.includes('密码已修改') && srv.users.get('alice') === 'newpassword1');
  e.click('meExport');
  ok('导出 JSON 下载', e.clicks.some(c => c.download === 'mbti-results.json') && e.blobs.length === 1 && JSON.parse(e.blobs[0].parts[0]).results.length === 1);
  e.click('meDel', { id: guestId }); await e.settle();
  ok('删除记录同步云端', e.api.S.history.length === 0 && srv.results.length === 0);
  e.click('logout'); await e.settle();
  ok('登出清空本机镜像', e.api.S.user === null && e.api.S.history.length === 0 && e.api.S.screen === 'home' && srv.session === null);
  r = await e.api.authSubmit('login', 'alice', 'newpassword1');
  ok('重新登入成功', r.ok === true && e.api.S.user === 'alice');
  /* 游客 AI 提示 + 登入页表单流 + 注销 */
  const srv3 = mockServer();
  const e3 = makeEnv({ server: true, fetch: srv3.fetch });
  await e3.settle();
  e3.click('start');
  e3.api.S.answers = fillExtreme(e3.api, true);
  e3.api.finish();
  ok('AI 面板游客登入提示', e3.html().includes('登入后可解锁') && e3.html().includes('data-act="goAuth"'));
  e3.click('goAuth');
  ok('goAuth 跳登入页', e3.api.S.screen === 'auth' && e3.html().includes('登入 / 注册'));
  e3.click('authTab', { tab: 'register' });
  ok('注册 tab 切换出确认框', e3.api.S.authTab === 'register' && e3.html().includes('id="ap2"'));
  e3.el('au').value = 'bob'; e3.el('ap').value = 'password123'; e3.el('ap2').value = 'password123';
  e3.click('authSubmit'); await e3.settle();
  ok('表单注册登入流', e3.api.S.user === 'bob' && e3.api.S.screen === 'me');
  e3.click('meDelete'); await e3.settle();
  ok('注销帐号清空云端', e3.api.S.user === null && srv3.users.size === 0 && e3.api.S.screen === 'home');

  console.log('\n==== ' + pass + ' PASS / ' + fail + ' FAIL ====');
  process.exit(fail ? 1 : 0);
})().catch(err => { console.error('SUITE ERROR', err); process.exit(1); });