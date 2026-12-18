// MBTI 認證 helpers：scrypt 密碼＋DB 會話 cookie＋per-IP 鎖定/註冊節流＋真實客戶端 IP
// 克隆塔羅牌/qr-portal 模式（scrypt N=16384 r=8 p=1、8 敗鎖 15 分、註冊 5/時/IP）
// 會話存 DB→刪除帐号/改密可即時吊銷；cookie 僅 https 回源時加 Secure
'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const { db } = require('./db.cjs');
const scrypt = promisify(crypto.scrypt);

const COOKIE = 'mbti_sid';
const SESSION_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;
const REG_MAX = 5;
const REG_WINDOW = 3600 * 1000;
const fails = new Map();   // ip → {n, until}
const regHits = new Map(); // ip → [ts]

async function hashPassword(pw){
  const salt = crypto.randomBytes(16);
  const dk = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$16384$8$1$' + salt.toString('hex') + '$' + dk.toString('hex');
}
async function verifyPassword(pw, stored){
  try {
    const [alg, N, r, p, saltHex, dkHex] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const dk = await scrypt(pw, Buffer.from(saltHex, 'hex'), 64, { N: +N, r: +r, p: +p });
    const want = Buffer.from(dkHex, 'hex');
    return dk.length === want.length && crypto.timingSafeEqual(dk, want);
  } catch (e) { return false; }
}
function parseCookies(req){
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')){
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  }
  return out;
}
// 僅綁 127.0.0.1、外網唯一入口為 CF 隧道→cf-connecting-ip 可信
function clientIp(req){
  const cf = req.headers['cf-connecting-ip'];
  if (cf) return String(cf).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
function locked(ip){
  const f = fails.get(ip);
  if (!f) return false;
  if (f.until && Date.now() < f.until) return true;
  if (f.until) fails.delete(ip);
  return false;
}
function noteFail(ip){
  const now = Date.now();
  const f = fails.get(ip) || { n: 0, until: 0 };
  if (f.until && now > f.until){ f.n = 0; f.until = 0; }
  f.n++;
  if (f.n >= MAX_FAILS) f.until = now + LOCK_MS;
  fails.set(ip, f);
}
function clearFails(ip){ fails.delete(ip); }
function regLimited(ip){
  const a = (regHits.get(ip) || []).filter(ts => Date.now() - ts < REG_WINDOW);
  regHits.set(ip, a);
  return a.length >= REG_MAX;
}
function noteReg(ip){
  const a = regHits.get(ip) || [];
  a.push(Date.now());
  regHits.set(ip, a);
}
function sessionOf(req){
  const tok = parseCookies(req)[COOKIE];
  if (!tok || !/^[0-9a-f]{64}$/.test(tok)) return null;
  const row = db.prepare(
    'SELECT u.id, u.username, u.status, s.expires_at, s.last_seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  ).get(tok);
  if (!row || row.expires_at <= Date.now() || row.status !== 'active') return null;
  // last_seen 熱路徑節流——僅 stale>60s 才 UPDATE
  const now = Date.now();
  if (now - row.last_seen > 60000) db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(now, tok);
  return { id: row.id, username: row.username };
}
function requireUser(req, res, sendJson){
  const u = sessionOf(req);
  if (!u) sendJson(res, 401, { error: 'unauthorized' });
  return u;
}
function createSession(userId, res, https, req){
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const ip = req ? clientIp(req) : '';
  const ua = req ? String(req.headers['user-agent'] || '').slice(0, 200) : '';
  db.prepare('INSERT INTO sessions(token, user_id, created_at, expires_at, ip, ua, last_seen) VALUES(?,?,?,?,?,?,?)')
    .run(token, userId, now, now + SESSION_MS, ip, ua, now);
  res.setHeader('Set-Cookie', COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800' + (https ? '; Secure' : ''));
  return token;
}
function destroySession(req, res){
  const tok = parseCookies(req)[COOKIE];
  if (tok) db.prepare('DELETE FROM sessions WHERE token = ?').run(tok);
  res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
// 每小時清過期會話＋節流殘留（unref 不擋進程退出）
setInterval(() => {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  for (const [ip, f] of fails) if (f.until && now > f.until + LOCK_MS) fails.delete(ip);
  for (const [ip, a] of regHits){
    const keep = a.filter(ts => now - ts < REG_WINDOW);
    if (keep.length) regHits.set(ip, keep); else regHits.delete(ip);
  }
}, 3600 * 1000).unref();

module.exports = {
  COOKIE, SESSION_MS,
  hashPassword, verifyPassword, parseCookies, clientIp,
  locked, noteFail, clearFails, regLimited, noteReg,
  sessionOf, requireUser, createSession, destroySession
};