const fs = require("fs");
const path = require("path");
const { log } = require("./logger");

const DATA_DIR = path.join(__dirname, "..", "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");
const SNAPSHOT_DIR = path.join(DATA_DIR, "snapshots");
const MAX_SNAPSHOTS = 10;
const MAX_ACTIVITIES = 500;
const FLUSH_DELAY = 1000;

// 环境变量控制双写模式
const SQLITE_DUAL_WRITE = process.env.SQLITE_DUAL_WRITE === "true";
const SQLITE_PRIMARY_READ = process.env.SQLITE_PRIMARY_READ === "true";

let cache = null;
let dirty = false;
let flushTimer = null;
let db = null;
let dbModule = null;

// 初始化 SQLite（如果启用）
function ensureDb() {
  if (!db && (SQLITE_DUAL_WRITE || SQLITE_PRIMARY_READ)) {
    try {
      if (!dbModule) dbModule = require("./db"); // 延迟加载
      db = dbModule.init();
      log("info", `SQLite initialized (dual_write=${SQLITE_DUAL_WRITE}, primary_read=${SQLITE_PRIMARY_READ})`);
    } catch (err) {
      log("error", `SQLite init failed: ${err.message}`);
    }
  }
  return db;
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ========== SQLite 同步函数 ==========

/**
 * 将 workspace 数据同步到 SQLite
 */
function syncToDatabase(workspace) {
  const database = ensureDb();
  if (!database) return;

  try {
    dbModule.transaction(() => {
      // 1. 同步 workspace_meta
      const metaStmt = database.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)");
      metaStmt.run("workspaceCode", workspace.workspaceCode);
      metaStmt.run("clinicName", workspace.meta?.clinicName || "");
      metaStmt.run("branchName", workspace.meta?.branchName || "");
      metaStmt.run("servicePhone", workspace.meta?.servicePhone || "");
      metaStmt.run("address", workspace.meta?.address || "");
      metaStmt.run("lastSavedAt", workspace.meta?.lastSavedAt || "");
      metaStmt.run("ai_enabled", workspace.ai?.enabled ? "1" : "0");
      metaStmt.run("ai_baseUrl", workspace.ai?.baseUrl || "");
      metaStmt.run("ai_model", workspace.ai?.model || "");
      metaStmt.run("ai_apiKey", workspace.ai?.apiKey || "");
      metaStmt.run("ai_temperature", String(workspace.ai?.temperature || 0.4));
      metaStmt.run("ai_lastCheckedAt", workspace.ai?.lastCheckedAt || "");
      metaStmt.run("permissions", JSON.stringify(workspace.permissions || {}));

      // 2. 同步 users
      const userStmt = database.prepare(`
        INSERT OR REPLACE INTO users (id, account, password, name, title, role)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const user of workspace.users || []) {
        userStmt.run(user.id, user.account, user.password, user.name, user.title || "", user.role);
      }

      // 3. 同步 customers
      const customerStmt = database.prepare(`
        INSERT OR REPLACE INTO customers (
          id, name, gender, age, phone, source, stage, status, risk_level,
          issue, goal, package_value, expected_renewal_value, last_visit,
          adherence, intent_score, operations_owner_id, therapist_id,
          tags, summary, member_message, team_plan, ai, followups
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of workspace.customers || []) {
        customerStmt.run(
          c.id,
          c.name,
          c.gender || "",
          c.age || null,
          c.phone || "",
          c.source || "",
          c.stage,
          c.status,
          c.riskLevel || null,
          c.issue || "",
          c.goal || "",
          c.packageValue || null,
          c.expectedRenewalValue || null,
          c.lastVisit || "",
          c.adherence || "",
          c.intentScore || null,
          c.operationsOwnerId || "",
          c.therapistId || "",
          JSON.stringify(c.tags || []),
          c.summary || "",
          c.memberMessage || "",
          c.teamPlan || "",
          JSON.stringify(c.ai || {}),
          JSON.stringify(c.followups || [])
        );
      }

      // 4. 同步 tasks
      const taskStmt = database.prepare(`
        INSERT OR REPLACE INTO tasks (
          id, customer_id, title, type, due_date, priority, status,
          assigned_role, assigned_user_id, note, completed_at, next_step, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const t of workspace.tasks || []) {
        taskStmt.run(
          t.id,
          t.customerId || "",
          t.title,
          t.type || "",
          t.dueDate || "",
          t.priority || "",
          t.status,
          t.assignedRole || "",
          t.assignedUserId || "",
          t.note || "",
          t.completedAt || "",
          t.nextStep || "",
          t.reason || ""
        );
      }

      // 5. 同步 activities
      const activityStmt = database.prepare(`
        INSERT OR REPLACE INTO activities (id, date, type, customer_id, actor, content)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const a of workspace.activities || []) {
        activityStmt.run(a.id, a.date, a.type, a.customerId || "", a.actor || "", a.content || "");
      }
    });
  } catch (err) {
    log("error", `SQLite sync failed: ${err.message}`);
  }
}

// ========== 原有函数 ==========

function writeSync(data) {
  ensureDir(DATA_DIR);
  const json = JSON.stringify(data, null, 2);
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, json, "utf-8");
  fs.renameSync(tmp, DATA_FILE);
}

function load() {
  ensureDir(DATA_DIR);
  if (!fs.existsSync(DATA_FILE)) {
    const seed = require("../seed")();
    writeSync(seed);
    cache = seed;
    return cache;
  }
  try {
    cache = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  } catch (err) {
    log("error", `Failed to read workspace.json: ${err.message}`);
    cache = require("../seed")();
    writeSync(cache);
  }
  return cache;
}

function get() {
  if (!cache) load();
  return cache;
}

function set(next) {
  cache = next;
  dirty = true;

  // 双写到 SQLite（如果启用）
  if (SQLITE_DUAL_WRITE) {
    try {
      syncToDatabase(next);
    } catch (err) {
      log("error", `SQLite dual-write failed: ${err.message}`);
      // 继续写 JSON，确保数据不丢失
    }
  }

  scheduleFlush();
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_DELAY);
}

function flush() {
  if (!dirty || !cache) return;
  dirty = false;
  const json = JSON.stringify(cache, null, 2);
  const tmp = DATA_FILE + ".tmp";
  try {
    ensureDir(DATA_DIR);
    fs.writeFileSync(tmp, json, "utf-8");
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    log("error", `Failed to write workspace.json: ${err.message}`);
    dirty = true;
  }
}

function flushSync() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  flush();
}

function snapshot() {
  ensureDir(SNAPSHOT_DIR);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(SNAPSHOT_DIR, `workspace-${ts}.json`);
  try {
    fs.writeFileSync(file, JSON.stringify(get(), null, 2), "utf-8");
  } catch (err) {
    log("warn", `Snapshot failed: ${err.message}`);
    return null;
  }
  pruneSnapshots();
  return file;
}

function pruneSnapshots() {
  try {
    const files = fs
      .readdirSync(SNAPSHOT_DIR)
      .filter((f) => f.startsWith("workspace-") && f.endsWith(".json"))
      .sort();
    while (files.length > MAX_SNAPSHOTS) {
      const oldest = files.shift();
      fs.unlinkSync(path.join(SNAPSHOT_DIR, oldest));
    }
  } catch {
    /* ignore */
  }
}

function listSnapshots() {
  ensureDir(SNAPSHOT_DIR);
  try {
    return fs
      .readdirSync(SNAPSHOT_DIR)
      .filter((f) => f.startsWith("workspace-") && f.endsWith(".json"))
      .sort()
      .reverse()
      .map((f) => ({ id: f.replace(".json", ""), file: f }));
  } catch {
    return [];
  }
}

function restoreSnapshot(id) {
  const file = path.join(SNAPSHOT_DIR, id + ".json");
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf-8"));
    set(data);
    flushSync();
    return data;
  } catch {
    return null;
  }
}

function trimActivities() {
  if (!cache || !Array.isArray(cache.activities)) return;
  if (cache.activities.length <= MAX_ACTIVITIES) return;
  const overflow = cache.activities.splice(MAX_ACTIVITIES);
  const ts = new Date().toISOString().slice(0, 10);
  const archiveFile = path.join(DATA_DIR, `activities-archive-${ts}.json`);
  try {
    let existing = [];
    if (fs.existsSync(archiveFile)) {
      existing = JSON.parse(fs.readFileSync(archiveFile, "utf-8"));
    }
    fs.writeFileSync(archiveFile, JSON.stringify([...existing, ...overflow], null, 2), "utf-8");
  } catch (err) {
    log("warn", `Activity archive failed: ${err.message}`);
  }
}

module.exports = { load, get, set, flush: flushSync, snapshot, listSnapshots, restoreSnapshot, trimActivities };
