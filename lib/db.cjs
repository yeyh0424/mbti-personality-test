// MBTI 運行資料庫：node:sqlite（Node v24 免 flag；零 npm 依賴，克隆塔羅牌模式）
// 資料目錄 MBTI_DATA_DIR || <root>/runtime（備份走 backup-databases.py）
// 遷移以 PRAGMA user_version 前進：v1 帳號+會話；v2 雲端測驗紀錄（軟刪除）；v3 AI 快取+每日計數
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.MBTI_DATA_DIR || path.join(__dirname, '..', 'runtime');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'mbti.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

const MIGRATIONS = [
  // v1：users + sessions（DB 會話→刪除/改密即時吊銷；ip/ua/last_seen 供辨識）
  `CREATE TABLE users(
     id INTEGER PRIMARY KEY,
     username TEXT NOT NULL UNIQUE COLLATE NOCASE,
     pass_hash TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'active',
     created_at INTEGER NOT NULL,
     last_login_at INTEGER
   );
   CREATE TABLE sessions(
     token TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     ip TEXT NOT NULL DEFAULT '',
     ua TEXT NOT NULL DEFAULT '',
     last_seen INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX idx_sessions_user ON sessions(user_id);`,
  // v2：results（id 客戶端生成→跨裝置冪等 upsert；ans_json 答案快照；deleted=1 軟刪除）
  `CREATE TABLE results(
     id TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     ts INTEGER NOT NULL,
     bank TEXT NOT NULL,
     type TEXT NOT NULL,
     pcts_json TEXT NOT NULL,
     cons INTEGER,
     v INTEGER NOT NULL DEFAULT 2,
     ans_json TEXT NOT NULL,
     ai_text TEXT,
     deleted INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX idx_results_user_ts ON results(user_id, ts DESC);`,
  // v3：AI 快取持久化（>500 修剪最舊）+ 全站每日服務計數
  `CREATE TABLE ai_cache(k TEXT PRIMARY KEY, txt TEXT NOT NULL, ts INTEGER NOT NULL);
   CREATE TABLE ai_daily(day TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);`
];

const ver = db.prepare('PRAGMA user_version').get().user_version;
for (let i = ver; i < MIGRATIONS.length; i++){
  db.exec('BEGIN');
  try {
    db.exec(MIGRATIONS[i]);
    db.exec('PRAGMA user_version=' + (i + 1));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { db, DATA_DIR };