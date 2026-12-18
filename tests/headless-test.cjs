/* MBTI 人格测试 · 无头测试（node 直跑，vm + DOM 桩，仿 snake_test 模板）
 * 用法: node tests/headless-test.cjs
 * 覆盖: 引擎 22 断言（v2 平衡计分/平局惯例/效度）+ UI 交互/结果/主题/语言/历史/分享/持久化/自测模式/指导语/v1 迁移
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = path.join(__dirname, '..', 'index.html');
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
  const documentStub = {
    title: '',
    documentElement: { dataset: {}, lang: '' },
    body: { appendChild() {}, removeChild() {} },
    getElementById(id) { return id === 'app' ? appEl : id === 'toast' ? toastEl : null; },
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
    location: { search: opts.search || '' },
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
  };
  sandbox.window = { scrollTo() {} };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  const api = sandbox.window.__mbti;
  return {
    sandbox, api, appEl, toastEl, handlers, clicks, clipboard, store,
    flush() { const fns = [...timers.values()]; timers.clear(); fns.forEach(f => f()); },
    click(act, extra) { handlers.app.click({ target: { closest: () => ({ dataset: Object.assign({ act }, extra) }) } }); },
    key(k) { handlers.doc.keydown({ key: k, preventDefault() {}, target: { tagName: 'DIV' } }); },
    html: () => appEl.innerHTML,
  };
}
const fillExtreme = (api, hi) => { const a = {}; api.Q.forEach(q => a[q.id] = (q.dir === 1) === hi ? 5 : 1); return a; };
const fillAll = (api, v) => { const a = {}; api.Q.forEach(q => a[q.id] = v); return a; };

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
  ok('引擎自测 22/22', r.fail === 0 && r.pass === 22);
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
  ok('selftest 模式 22/22 PASS', e4.html().includes('SELFTEST 22/22') && e4.sandbox.document.title.includes('PASS'));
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

console.log('\n==== ' + pass + ' PASS / ' + fail + ' FAIL ====');
process.exit(fail ? 1 : 0);