const fs = require("fs");
const path = require("path");
const { getDb } = require("./db");
const { log } = require("./logger");

/**
 * 运行所有待执行的数据库迁移
 */
function runMigrations() {
  const db = getDb();

  // 确保 migrations 表存在
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `
  ).run();

  // 读取 migrations 目录
  const migrationsDir = path.join(__dirname, "..", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    log("info", "No migrations directory found, skipping migrations");
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied = db.prepare("SELECT name FROM migrations").all();
  const appliedSet = new Set(applied.map((m) => m.name));

  let count = 0;
  for (const file of files) {
    if (appliedSet.has(file)) continue;

    try {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
      db.exec(sql);
      db.prepare("INSERT INTO migrations (name) VALUES (?)").run(file);
      log("info", `Applied migration: ${file}`);
      count++;
    } catch (err) {
      log("error", `Migration ${file} failed: ${err.message}`);
      throw err;
    }
  }

  if (count > 0) {
    log("info", `Applied ${count} migration(s)`);
  } else {
    log("info", "Database is up to date");
  }
}

/**
 * 列出所有已应用的迁移
 */
function listMigrations() {
  const db = getDb();
  try {
    return db.prepare("SELECT * FROM migrations ORDER BY id").all();
  } catch (err) {
    return [];
  }
}

module.exports = { runMigrations, listMigrations };
