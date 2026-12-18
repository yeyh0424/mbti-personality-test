// MBTI 人格測試 — mbti.zzurvanaes.info
// 單文件網頁（多題庫 28/48/60/90 · 中英雙語），Node 原生實作，無外部 npm 依賴。
// 每請求直讀站內 index.html（MBTI_SOURCE 可覆寫指向開發原件）——
// 頁面迭代即時生效免重啟；原件缺失或讀到半截文件時回退站內快照 index.html。
// ETag 協商快取 + gzip + 安全頭 + http→308 強制 HTTPS（與 snake/about/qr 同模式）。
// 第十七輪：+帳號（scrypt+DB 會話，lib/auth.cjs）+雲端測驗紀錄（lib/db.cjs，node:sqlite）
//          +AI 深度解讀（本地 Ollama qwen3:8b，job 輪詢+持久快取+冷卻+每日上限，克隆塔羅牌管線）。
// 游客/file:// 完全可用：客戶端 probe /api/health 失敗即降級，帳號/AI 入口不出現。
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { db } = require('./lib/db.cjs');
const auth = require('./lib/auth.cjs');

const ROOT = __dirname;
const PORT = Number(process.env.MBTI_PORT || 8808);
const PUBLIC_ORIGIN = process.env.MBTI_PUBLIC_ORIGIN || 'https://mbti.zzurvanaes.info';
const SOURCE = process.env.MBTI_SOURCE || path.join(ROOT, 'index.html');
const SNAPSHOT = path.join(ROOT, 'index.html');

const OLLAMA_URL = process.env.MBTI_OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.MBTI_OLLAMA_MODEL || 'qwen3:8b';
const AI_COOLDOWN_MS = 15000;
const AI_TIMEOUT_MS = 150000;
const AI_TEXT_MAX = 8000;
const AI_DAILY_CAP = 300;
const RESULT_QUOTA = 200;
const BODY_MAX = 64 * 1024;
const JOB_TTL_MS = 10 * 60 * 1000;

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline' https://static.cloudflareinsights.com https://feedback.zzurvanaes.info; style-src 'unsafe-inline' https://feedback.zzurvanaes.info; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com https://feedback.zzurvanaes.info; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#070c1a"/><text x="60" y="86" text-anchor="middle" font-size="72">🧭</text></svg>';

// 頁面快取：來源路徑+mtime+size 變更才重讀重壓，etag 供 304
// Last-Modified 供 CDN/瀏覽器再驗證（Cloudflare 會剝離動態回應的 ETag，IMS 可穿透）
let cache = { key: '', raw: null, gz: null, etag: '', lastMod: '', mtimeSec: 0 };
function readPageFile(file) {
  const st = fs.statSync(file);
  const raw = fs.readFileSync(file);
  // 半截文件防護：正在寫入的原件缺 </html> 時視為不可用
  if (!raw.includes('</html>')) throw new Error('partial file: ' + file);
  return { st, raw };
}
function loadPage() {
  let file = SOURCE, st, raw;
  try { ({ st, raw } = readPageFile(file)); }
  catch (e) { file = SNAPSHOT; ({ st, raw } = readPageFile(file)); }
  const key = file + ':' + st.mtimeMs + ':' + st.size;
  if (cache.key !== key) {
    cache = {
      key,
      raw,
      gz: zlib.gzipSync(raw, { level: 9 }),
      etag: '"' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 16) + '"',
      lastMod: new Date(Math.floor(st.mtimeMs / 1000) * 1000).toUTCString(),
      mtimeSec: Math.floor(st.mtimeMs / 1000)
    };
  }
  return cache;
}

function isHttps(req) { return (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'; }

/* ================= API 基礎 ================= */
function sendJson(res, status, obj, base) {
  if (res.writableEnded) return;
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, base || SECURITY));
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > BODY_MAX) { req.destroy(); return reject(Object.assign(new Error('body too large'), { code: 'toobig' })); }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(Object.assign(e, { code: 'badjson' })); }
    });
    req.on('error', e => reject(Object.assign(e, { code: 'badbody' })));
  });
}
const validUsername = s => typeof s === 'string' && /^[A-Za-z0-9_-]{3,20}$/.test(s);
const validPassword = s => typeof s === 'string' && s.length >= 8 && s.length <= 72;

/* ================= 雲端測驗紀錄 ================= */
const BANK_IDS = ['quick28', 'classic48', 'std60', 'full90'];
const DIM_KEYS = {
  quick28: ['EI', 'SN', 'TF', 'JP'], classic48: ['EI', 'SN', 'TF', 'JP'],
  std60: ['EI', 'SN', 'TF', 'JP', 'AT'], full90: ['EI', 'SN', 'TF', 'JP', 'AT']
};
function validResult(e) {
  if (!e || typeof e !== 'object') return 'bad_result';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(e.id || ''))) return 'bad_id';
  if (!Number.isFinite(e.t)) return 'bad_ts';
  if (!BANK_IDS.includes(e.bank)) return 'bad_bank';
  if (!/^[EISNTFJP]{4}(-[AT])?$/.test(String(e.type || ''))) return 'bad_type';
  const keys = DIM_KEYS[e.bank];
  if (!e.pcts || typeof e.pcts !== 'object' || Object.keys(e.pcts).length !== keys.length ||
      !keys.every(k => Number.isFinite(e.pcts[k]) && e.pcts[k] >= 0 && e.pcts[k] <= 100)) return 'bad_pcts';
  if (!(e.cons === null || (Number.isFinite(e.cons) && e.cons >= 0 && e.cons <= 100))) return 'bad_cons';
  if (!e.ans || typeof e.ans !== 'object' || Object.keys(e.ans).length > 90 ||
      !Object.entries(e.ans).every(([k, v]) => /^\d{1,2}$/.test(k) && +k < 90 && Number.isInteger(v) && v >= 1 && v <= 5)) return 'bad_ans';
  if (e.aiText != null && (typeof e.aiText !== 'string' || e.aiText.length > AI_TEXT_MAX)) return 'bad_ai';
  return null;
}
const wireResult = r => ({
  id: r.id, ts: r.ts, type: r.type, bank: r.bank, cons: r.cons, v: r.v,
  pcts: JSON.parse(r.pcts_json), ans: JSON.parse(r.ans_json), aiText: r.ai_text || null
});

/* ================= AI（本地 Ollama；克隆塔羅牌管線：probe/流式/job/快取/冷卻） ================= */
const aiJobs = new Map();      // jobId → {userId, status, text, error, ts}
const aiCooldown = new Map();  // userId → ts（自完成起算）
const aiCache = new Map();     // 記憶體 FIFO 200，miss 回源 DB
let aiBusy = false;
let tagsProbe = { ts: 0, available: false };
function pruneJobs() {
  const now = Date.now();
  for (const [id, j] of aiJobs) if (now - j.ts > JOB_TTL_MS) aiJobs.delete(id);
}
function ollamaRequest(method, apiPath, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(OLLAMA_URL);
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request({
      hostname: u.hostname, port: u.port || 11434, path: apiPath, method,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
      timeout: timeoutMs
    }, res => {
      let data = '';
      res.on('data', c => { data += c; if (data.length > 4 * 1024 * 1024) req.destroy(); });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, json: JSON.parse(data) }); }
        catch (e) { reject(Object.assign(new Error('bad_ollama_response'), { code: 'ollama_error' })); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(Object.assign(new Error('ollama_timeout'), { code: 'timeout' })); });
    req.on('error', e => reject(Object.assign(e, { code: 'ollama_unavailable' })));
    if (payload) req.write(payload);
    req.end();
  });
}
async function ollamaAvailable() {
  const now = Date.now();
  if (now - tagsProbe.ts < 30000) return tagsProbe.available;
  let available = false;
  try {
    const r = await ollamaRequest('GET', '/api/tags', null, 2500);
    available = r.status === 200 && Array.isArray(r.json.models) &&
      r.json.models.some(m => m.name === OLLAMA_MODEL || m.name === OLLAMA_MODEL + ':latest' || m.name.startsWith(OLLAMA_MODEL + ':'));
  } catch (e) { available = false; }
  tagsProbe = { ts: now, available };
  return available;
}
// NDJSON 流式生成（打字機）；錯誤映射 timeout/ollama_unavailable/ollama_error
function ollamaChatStream(system, user, numPredict, onDelta) {
  return new Promise((resolve, reject) => {
    const u = new URL(OLLAMA_URL);
    const payload = Buffer.from(JSON.stringify({
      model: OLLAMA_MODEL,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      stream: true,
      think: false,
      options: { temperature: 0.7, num_predict: numPredict }
    }));
    let settled = false;
    const req = http.request({
      hostname: u.hostname, port: u.port || 11434, path: '/api/chat', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
      timeout: AI_TIMEOUT_MS
    }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(Object.assign(new Error('ollama_bad_status'), { code: 'ollama_error' })); }
      let buf = '', text = '';
      const fail = e => { if (!settled) { settled = true; req.destroy(); reject(e); } };
      const done = () => { if (!settled) { settled = true; resolve(text.trim()); } };
      res.on('data', c => {
        buf += c;
        if (buf.length > 8 * 1024 * 1024) return fail(Object.assign(new Error('bad_ollama_response'), { code: 'ollama_error' }));
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          let j;
          try { j = JSON.parse(line); } catch (e) { return fail(Object.assign(new Error('bad_ollama_response'), { code: 'ollama_error' })); }
          if (j.error) return fail(Object.assign(new Error('ollama_bad_status'), { code: 'ollama_error' }));
          if (j.message && typeof j.message.content === 'string') { text += j.message.content; try { onDelta(text); } catch (e) {} }
          if (j.done) return done();
        }
      });
      res.on('end', () => { text.trim() ? done() : fail(Object.assign(new Error('bad_ollama_response'), { code: 'ollama_error' })); });
      res.on('error', e => fail(Object.assign(e, { code: 'ollama_unavailable' })));
    });
    req.on('timeout', () => { req.destroy(); if (!settled) { settled = true; reject(Object.assign(new Error('ollama_timeout'), { code: 'timeout' })); } });
    req.on('error', e => { if (!settled) { settled = true; reject(Object.assign(e, { code: 'ollama_unavailable' })); } });
    req.write(payload);
    req.end();
  });
}
const dayKey = () => new Date().toLocaleDateString('sv-SE');
function noteAiServed() {
  db.prepare('INSERT INTO ai_daily(day, n) VALUES(?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1').run(dayKey());
}
function aiPrompt(b) {
  const zh = b.lang === 'zh';
  const dims = Object.entries(b.pcts).map(([k, v]) => k + ' ' + v + '%').join(', ');
  const hist = Array.isArray(b.hist) && b.hist.length
    ? '\n' + (zh ? '近几次同题库百分比（旧→新）：' : 'Recent same-bank percentages (old to new): ') +
      b.hist.map(h => Object.entries(h).map(([k, v]) => k + v + '%').join('/')).join(' ; ')
    : '';
  const system = zh
    ? '你是一位严谨而友善的人格心理学解说员，基于 MBTI 类型学做自我探索解读（非临床诊断）。用简体中文输出 400–600 字，分四段：①类型画像 ②维度细节（引用给出的百分比；接近 50% 要说明倾向不明显）③作答质量与历史漂移（如提供一致性/历史才谈，否则略过）④成长建议。不要虚构未提供的信息，不要使用医疗诊断措辞，不要用 Markdown 标题符号。'
    : 'You are a careful, friendly personality-psychology explainer using MBTI typology for self-reflection (not a clinical diagnosis). Reply in English, 250-400 words, four paragraphs: (1) type portrait (2) dimension details citing the given percentages (near 50% means slight preference) (3) response quality and drift only if consistency/history provided (4) growth tips. Do not invent facts, avoid medical-diagnosis wording, no Markdown headings.';
  const user = zh
    ? `类型：${b.type}（题库 ${b.bank}）\n维度百分比（正向字母侧）：${dims}\n作答一致性：${b.cons == null ? '未知' : b.cons + '%'}${hist}`
    : `Type: ${b.type} (bank ${b.bank})\nDimension percentages (first-letter side): ${dims}\nResponse consistency: ${b.cons == null ? 'unknown' : b.cons + '%'}${hist}`;
  return { system, user };
}
function validAiBody(b) {
  if (!b || typeof b !== 'object') return false;
  if (!BANK_IDS.includes(b.bank)) return false;
  if (!/^[EISNTFJP]{4}(-[AT])?$/.test(String(b.type || ''))) return false;
  const keys = DIM_KEYS[b.bank];
  if (!b.pcts || typeof b.pcts !== 'object' || Object.keys(b.pcts).length !== keys.length ||
      !keys.every(k => Number.isFinite(b.pcts[k]) && b.pcts[k] >= 0 && b.pcts[k] <= 100)) return false;
  if (!(b.cons === null || (Number.isFinite(b.cons) && b.cons >= 0 && b.cons <= 100))) return false;
  if (b.lang !== 'zh' && b.lang !== 'en') return false;
  if (b.hist != null && (!Array.isArray(b.hist) || b.hist.length > 3 ||
      !b.hist.every(h => h && typeof h === 'object' && Object.keys(h).length <= 5 &&
        Object.values(h).every(v => Number.isFinite(v) && v >= 0 && v <= 100)))) return false;
  return true;
}

/* ================= API 路由 ================= */
async function handleApi(req, res, url, base) {
  const p = url.pathname, m = req.method;
  const J = (status, obj) => sendJson(res, status, obj, base);

  if (p === '/api/health' && (m === 'GET' || m === 'HEAD')) {
    let src = 'snapshot';
    try { readPageFile(SOURCE); src = 'live'; } catch (e) {}
    return J(200, { ok: true, service: 'mbti-site', source: src, accounts: true, ai: await ollamaAvailable() });
  }
  if (p === '/api/ai-status' && m === 'GET') {
    return J(200, { available: await ollamaAvailable(), model: OLLAMA_MODEL });
  }

  if (p === '/api/auth/register' && m === 'POST') {
    const b = await readBody(req);
    if (!validUsername(b.username)) return J(400, { error: 'username' });
    if (!validPassword(b.password)) return J(400, { error: 'password' });
    const ip = auth.clientIp(req);
    if (auth.locked(ip)) return J(423, { error: 'locked' });
    if (auth.regLimited(ip)) return J(429, { error: 'ratelimit' });
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(b.username);
    if (exists) return J(409, { error: 'taken' });
    const hash = await auth.hashPassword(b.password);
    const now = Date.now();
    const r = db.prepare('INSERT INTO users(username, pass_hash, created_at, last_login_at) VALUES(?,?,?,?)')
      .run(b.username, hash, now, now);
    auth.noteReg(ip);
    auth.createSession(Number(r.lastInsertRowid), res, isHttps(req), req);
    return J(200, { user: { username: b.username } });
  }

  if (p === '/api/auth/login' && m === 'POST') {
    const b = await readBody(req);
    const ip = auth.clientIp(req);
    if (auth.locked(ip)) return J(423, { error: 'locked' });
    const row = validUsername(b.username) ? db.prepare('SELECT id, username, pass_hash, status FROM users WHERE username = ?').get(b.username) : null;
    const ok = row && row.status === 'active' && typeof b.password === 'string' && await auth.verifyPassword(b.password, row.pass_hash);
    if (!ok) {
      auth.noteFail(ip);
      setTimeout(() => J(401, { error: 'badcreds' }), 400); // 失敗延遲減緩爆破
      return;
    }
    auth.clearFails(ip);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), row.id);
    auth.createSession(row.id, res, isHttps(req), req);
    return J(200, { user: { username: row.username } });
  }

  if (p === '/api/auth/logout' && m === 'POST') {
    auth.destroySession(req, res);
    return J(200, { ok: true });
  }

  if (p === '/api/auth/me' && m === 'GET') {
    const u = auth.sessionOf(req);
    return u ? J(200, { user: { username: u.username } }) : J(401, { error: 'unauthorized' });
  }

  if (p === '/api/auth/password' && m === 'POST') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const b = await readBody(req);
    if (!validPassword(b.pw)) return J(400, { error: 'password' });
    const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(u.id);
    if (!(typeof b.old === 'string' && await auth.verifyPassword(b.old, row.pass_hash))) return J(400, { error: 'oldpw' });
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(await auth.hashPassword(b.pw), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); // 其他裝置即時登出
    auth.createSession(u.id, res, isHttps(req), req);
    return J(200, { ok: true });
  }

  if (p === '/api/auth/account' && m === 'DELETE') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id); // CASCADE 會話+紀錄
    auth.destroySession(req, res);
    return J(200, { ok: true });
  }

  if (p === '/api/results' && m === 'GET') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const rows = db.prepare('SELECT * FROM results WHERE user_id = ? AND deleted = 0 ORDER BY ts DESC LIMIT ?').all(u.id, RESULT_QUOTA);
    return J(200, { results: rows.map(wireResult) });
  }

  if (p === '/api/results' && m === 'POST') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const b = await readBody(req);
    const err = validResult(b);
    if (err) return J(400, { error: err });
    const ex = db.prepare('SELECT user_id FROM results WHERE id = ?').get(b.id);
    if (ex && ex.user_id !== u.id) return J(409, { error: 'id_conflict' });
    if (!ex) {
      const n = db.prepare('SELECT COUNT(*) AS n FROM results WHERE user_id = ? AND deleted = 0').get(u.id).n;
      if (n >= RESULT_QUOTA) return J(409, { error: 'quota_full' });
    }
    db.prepare(`INSERT INTO results(id, user_id, ts, bank, type, pcts_json, cons, v, ans_json, ai_text, deleted)
                VALUES(?,?,?,?,?,?,?,?,?,?,0)
                ON CONFLICT(id) DO UPDATE SET ts=excluded.ts, bank=excluded.bank, type=excluded.type,
                  pcts_json=excluded.pcts_json, cons=excluded.cons, v=excluded.v, ans_json=excluded.ans_json,
                  ai_text=excluded.ai_text, deleted=0`)
      .run(b.id, u.id, Math.round(b.t), b.bank, b.type, JSON.stringify(b.pcts), b.cons, Number.isInteger(b.v) ? b.v : 2, JSON.stringify(b.ans), b.aiText || null);
    return J(200, { ok: true });
  }

  if (p.startsWith('/api/results/') && m === 'DELETE') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const id = decodeURIComponent(p.slice('/api/results/'.length));
    const r = db.prepare('UPDATE results SET deleted = 1 WHERE id = ? AND user_id = ? AND deleted = 0').run(id, u.id);
    return r.changes ? J(200, { ok: true }) : J(404, { error: 'notfound' });
  }

  if (p === '/api/ai' && m === 'POST') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const b = await readBody(req);
    if (!validAiBody(b)) return J(400, { error: 'bad_request' });
    const now = Date.now();
    const last = aiCooldown.get(u.id) || 0;
    if (now - last < AI_COOLDOWN_MS) return J(429, { error: 'cooldown', retryAfter: Math.ceil((AI_COOLDOWN_MS - (now - last)) / 1000) });
    if (aiBusy) return J(429, { error: 'busy', retryAfter: 10 });
    const day = db.prepare('SELECT n FROM ai_daily WHERE day = ?').get(dayKey());
    if (day && day.n >= AI_DAILY_CAP) return J(429, { error: 'daily_cap' });
    const cacheKey = crypto.createHash('sha256').update(JSON.stringify({ v: 2, bank: b.bank, type: b.type, pcts: b.pcts, cons: b.cons, lang: b.lang })).digest('hex');
    let hit = aiCache.get(cacheKey);
    if (!hit && !b.force) {
      const row = db.prepare('SELECT txt, ts FROM ai_cache WHERE k = ?').get(cacheKey);
      if (row) {
        hit = { text: row.txt, ts: row.ts };
        if (aiCache.size >= 200) aiCache.delete(aiCache.keys().next().value);
        aiCache.set(cacheKey, hit);
      }
    }
    if (hit && !b.force) {
      aiCooldown.set(u.id, now);
      noteAiServed();
      return J(200, { text: hit.text, model: OLLAMA_MODEL, cached: true });
    }
    if (!(await ollamaAvailable())) return J(503, { error: 'ollama_unavailable' });
    // job 輪詢：生成動輒 >100s，同步等待會被 Cloudflare proxy 以 524 切斷
    aiBusy = true;
    pruneJobs();
    const jobId = crypto.randomBytes(8).toString('hex');
    const job = { userId: u.id, status: 'running', text: '', ts: Date.now() };
    aiJobs.set(jobId, job);
    const { system, user } = aiPrompt(b);
    ollamaChatStream(system, user, 900, t => { job.text = t.slice(0, AI_TEXT_MAX); })
      .then(text => {
        text = text.slice(0, AI_TEXT_MAX);
        if (aiCache.size >= 200) aiCache.delete(aiCache.keys().next().value);
        aiCache.set(cacheKey, { text, ts: Date.now() });
        db.prepare('INSERT OR REPLACE INTO ai_cache(k, txt, ts) VALUES(?,?,?)').run(cacheKey, text, Date.now());
        db.prepare('DELETE FROM ai_cache WHERE k NOT IN (SELECT k FROM ai_cache ORDER BY ts DESC LIMIT 500)').run();
        job.status = 'done'; job.text = text;
        noteAiServed();
      })
      .catch(e => { job.status = 'error'; job.error = e.code === 'timeout' ? 'ollama_timeout' : 'ollama_unavailable'; })
      .finally(() => { aiBusy = false; aiCooldown.set(u.id, Date.now()); job.ts = Date.now(); });
    return J(200, { job: jobId, pollAfterMs: 1200 });
  }

  if (p === '/api/ai/job' && m === 'GET') {
    const u = auth.requireUser(req, res, sendJson); if (!u) return;
    const job = aiJobs.get(url.searchParams.get('id') || '');
    if (!job || job.userId !== u.id) return J(404, { error: 'notfound' });
    return J(200, { status: job.status, text: job.text || '', error: job.error || null });
  }

  return J(404, { error: 'notfound' });
}

/* ================= HTTP 主入口 ================= */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  // 公網 http → 強制 HTTPS（與其他站一致）；本機直查不帶此頭，不受影響
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (proto === 'http') {
    res.writeHead(308, Object.assign({ Location: PUBLIC_ORIGIN + url.pathname + url.search, 'Cache-Control': 'no-store' }, SECURITY));
    return res.end();
  }
  const hsts = isHttps(req) ? { 'Strict-Transport-Security': 'max-age=31536000' } : {};
  const base = Object.assign({}, SECURITY, hsts);

  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url, base).catch(e => {
      const status = e.code === 'toobig' ? 413 : (e.code === 'badjson' || e.code === 'badbody') ? 400 : 500;
      const err = e.code === 'toobig' ? 'toobig' : (e.code === 'badjson' || e.code === 'badbody') ? 'badjson' : 'server';
      if (status === 500) console.error('api error', url.pathname, e);
      sendJson(res, status, { error: err }, base);
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, Object.assign({ Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, base));
    return res.end('405 Method Not Allowed');
  }

  if (url.pathname === '/favicon.svg') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }, base));
    return res.end(req.method === 'HEAD' ? undefined : FAVICON_SVG);
  }
  if (url.pathname === '/favicon.ico') { res.writeHead(204, base); return res.end(); }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    let page;
    try { page = loadPage(); }
    catch (e) {
      res.writeHead(503, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, base));
      return res.end('page unavailable');
    }
    const ims = req.headers['if-modified-since'];
    const imsHit = ims && Math.floor(new Date(ims).getTime() / 1000) >= page.mtimeSec;
    if (req.headers['if-none-match'] === page.etag || imsHit) {
      res.writeHead(304, Object.assign({ ETag: page.etag, 'Last-Modified': page.lastMod, 'Cache-Control': 'no-cache' }, base));
      return res.end();
    }
    const acceptGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = acceptGzip ? page.gz : page.raw;
    res.writeHead(200, Object.assign({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      ETag: page.etag,
      'Last-Modified': page.lastMod,
      'Content-Length': body.length
    }, acceptGzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : { Vary: 'Accept-Encoding' }, base));
    return res.end(req.method === 'HEAD' ? undefined : body);
  }

  res.writeHead(404, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, base));
  res.end(req.method === 'HEAD' ? undefined : '<!doctype html><meta charset="utf-8"><title>404</title><p>404 · <a href="/">回首頁</a></p>');
});

process.on('uncaughtException', e => console.error('uncaught', e));
server.listen(PORT, '127.0.0.1', () => console.log(`mbti-site listening on 127.0.0.1:${PORT} → ${PUBLIC_ORIGIN}`));