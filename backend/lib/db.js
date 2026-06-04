const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const { log } = require("./logger");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, "workspace.db");
const SCHEMA_FILE = path.join(__dirname, "schema.sql");

let db = null;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/**
 * 初始化 SQLite 连接并执行 schema
 * @returns {Database} better-sqlite3 实例
 */
function init() {
  if (db) return db;

  ensureDir(DATA_DIR);
  const isNew = !fs.existsSync(DB_FILE);

  db = new Database(DB_FILE);

  // WAL 模式：写入不阻塞读取，性能优化
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");

  if (isNew) {
    log("info", "Initializing new SQLite database");
  }

  // 执行 DDL
  executeDDL(db);

  return db;
}

/**
 * 执行 schema.sql
 */
function executeDDL(database) {
  if (!fs.existsSync(SCHEMA_FILE)) {
    throw new Error(`Schema file not found: ${SCHEMA_FILE}`);
  }
  const sql = fs.readFileSync(SCHEMA_FILE, "utf-8");
  database.exec(sql);
}

/**
 * 事务封装
 * @param {Function} fn - 事务内执行的函数
 * @returns {*} fn 的返回值
 */
function transaction(fn) {
  if (!db) throw new Error("Database not initialized");
  const txn = db.transaction(fn);
  return txn();
}

/**
 * 获取数据库实例（仅供内部使用）
 */
function getDb() {
  if (!db) init();
  return db;
}

/**
 * 关闭数据库连接
 */
function close() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = {
  init,
  getDb,
  transaction,
  close,
};
