const fs = require("fs");
const path = require("path");
const { log } = require("./logger");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");
const SNAPSHOT_DIR = path.join(DATA_DIR, "snapshots");
const MAX_SNAPSHOTS = 10;
const MAX_ACTIVITIES = 500;
const FLUSH_DELAY = 1000;

// SQLite is the primary backend store. JSON is kept as a local mirror for
// import/export compatibility and snapshots. The old flags remain only for
// explicit legacy test/dev scenarios.
const SQLITE_DUAL_WRITE = process.env.SQLITE_DUAL_WRITE !== "false";
const SQLITE_PRIMARY_READ = process.env.SQLITE_PRIMARY_READ !== "false";

let cache = null;
let dirty = false;
let flushTimer = null;
let db = null;
let dbModule = null;

// 初始化 SQLite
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

function hasWorkspaceData(workspace) {
  return Boolean(
    workspace &&
    (workspace.workspaceCode ||
      (workspace.users || []).length ||
      (workspace.customers || []).length ||
      (workspace.tasks || []).length ||
      (workspace.activities || []).length)
  );
}

function readJsonWorkspace() {
  if (!fs.existsSync(DATA_FILE)) return null;
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
}

function seedWorkspace() {
  return require("../seed")();
}

function nullableRef(value) {
  return value || null;
}

function pruneMissingRows(database, table, ids) {
  const keptIds = (ids || []).filter(Boolean);
  if (keptIds.length === 0) {
    database.prepare(`DELETE FROM ${table}`).run();
    return;
  }

  const placeholders = keptIds.map(() => "?").join(", ");
  database.prepare(`DELETE FROM ${table} WHERE id NOT IN (${placeholders})`).run(...keptIds);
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
      pruneMissingRows(
        database,
        "activities",
        (workspace.activities || []).map((item) => item.id)
      );
      pruneMissingRows(
        database,
        "tasks",
        (workspace.tasks || []).map((item) => item.id)
      );
      pruneMissingRows(
        database,
        "customers",
        (workspace.customers || []).map((item) => item.id)
      );
      pruneMissingRows(
        database,
        "users",
        (workspace.users || []).map((item) => item.id)
      );

      // 1. 同步 workspace_meta
      const metaStmt = database.prepare(`
        INSERT INTO workspace_meta (key, value, updated_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `);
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
      metaStmt.run("onboarding", JSON.stringify(workspace.onboarding || {}));

      // 2. 同步 users
      const userStmt = database.prepare(`
        INSERT INTO users (id, account, password, name, title, role, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          account = excluded.account,
          password = excluded.password,
          name = excluded.name,
          title = excluded.title,
          role = excluded.role,
          deleted_at = NULL
      `);
      for (const user of workspace.users || []) {
        userStmt.run(user.id, user.account, user.password, user.name, user.title || "", user.role);
      }

      // 3. 同步 customers
      const customerStmt = database.prepare(`
        INSERT INTO customers (
          id, name, gender, age, phone, source, stage, status, risk_level,
          issue, assessment, goal, contraindications, next_followup_date, next_treatment_date,
          package_value, expected_renewal_value, renewal_intent, risk_reason, last_visit,
          adherence, intent_score, operations_owner_id, therapist_id,
          tags, summary, member_message, team_plan, ai, followups, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          gender = excluded.gender,
          age = excluded.age,
          phone = excluded.phone,
          source = excluded.source,
          stage = excluded.stage,
          status = excluded.status,
          risk_level = excluded.risk_level,
          issue = excluded.issue,
          assessment = excluded.assessment,
          goal = excluded.goal,
          contraindications = excluded.contraindications,
          next_followup_date = excluded.next_followup_date,
          next_treatment_date = excluded.next_treatment_date,
          package_value = excluded.package_value,
          expected_renewal_value = excluded.expected_renewal_value,
          renewal_intent = excluded.renewal_intent,
          risk_reason = excluded.risk_reason,
          last_visit = excluded.last_visit,
          adherence = excluded.adherence,
          intent_score = excluded.intent_score,
          operations_owner_id = excluded.operations_owner_id,
          therapist_id = excluded.therapist_id,
          tags = excluded.tags,
          summary = excluded.summary,
          member_message = excluded.member_message,
          team_plan = excluded.team_plan,
          ai = excluded.ai,
          followups = excluded.followups,
          deleted_at = NULL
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
          c.assessment || "",
          c.goal || "",
          c.contraindications || "",
          c.nextFollowupDate || "",
          c.nextTreatmentDate || "",
          c.packageValue || null,
          c.expectedRenewalValue || null,
          c.renewalIntent || "",
          c.riskReason || "",
          c.lastVisit || "",
          c.adherence || "",
          c.intentScore || null,
          nullableRef(c.operationsOwnerId),
          nullableRef(c.therapistId),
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
        INSERT INTO tasks (
          id, customer_id, title, type, due_date, priority, status,
          assigned_role, assigned_user_id, note, completed_at, next_step, reason, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          customer_id = excluded.customer_id,
          title = excluded.title,
          type = excluded.type,
          due_date = excluded.due_date,
          priority = excluded.priority,
          status = excluded.status,
          assigned_role = excluded.assigned_role,
          assigned_user_id = excluded.assigned_user_id,
          note = excluded.note,
          completed_at = excluded.completed_at,
          next_step = excluded.next_step,
          reason = excluded.reason,
          deleted_at = NULL
      `);
      for (const t of workspace.tasks || []) {
        taskStmt.run(
          t.id,
          nullableRef(t.customerId),
          t.title,
          t.type || "",
          t.dueDate || "",
          t.priority || "",
          t.status,
          t.assignedRole || "",
          nullableRef(t.assignedUserId),
          t.note || "",
          t.completedAt || "",
          t.nextStep || "",
          t.reason || ""
        );
      }

      // 5. 同步 activities
      const activityStmt = database.prepare(`
        INSERT INTO activities (id, date, type, customer_id, actor, content, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET
          date = excluded.date,
          type = excluded.type,
          customer_id = excluded.customer_id,
          actor = excluded.actor,
          content = excluded.content,
          deleted_at = NULL
      `);
      for (const a of workspace.activities || []) {
        activityStmt.run(a.id, a.date, a.type, nullableRef(a.customerId), a.actor || "", a.content || "");
      }
    });
  } catch (err) {
    log("error", `SQLite sync failed: ${err.message}`);
  }
}

/**
 * 从 SQLite 读取并重建 workspace 对象
 */
function loadFromDatabase() {
  const database = ensureDb();
  if (!database) {
    throw new Error("SQLite not initialized");
  }

  try {
    const workspace = {};

    // 1. 读取 workspace_meta
    const metaRows = database.prepare("SELECT key, value FROM workspace_meta").all();
    const metaMap = {};
    for (const row of metaRows) {
      metaMap[row.key] = row.value;
    }

    workspace.workspaceCode = metaMap.workspaceCode || "";
    workspace.meta = {
      clinicName: metaMap.clinicName || "",
      branchName: metaMap.branchName || "",
      servicePhone: metaMap.servicePhone || "",
      address: metaMap.address || "",
      lastSavedAt: metaMap.lastSavedAt || "",
    };
    workspace.ai = {
      enabled: metaMap.ai_enabled === "1",
      baseUrl: metaMap.ai_baseUrl || "",
      model: metaMap.ai_model || "",
      apiKey: metaMap.ai_apiKey || "",
      temperature: parseFloat(metaMap.ai_temperature || "0.4"),
      lastCheckedAt: metaMap.ai_lastCheckedAt || "",
    };
    workspace.permissions = metaMap.permissions ? JSON.parse(metaMap.permissions) : {};
    workspace.onboarding = metaMap.onboarding
      ? JSON.parse(metaMap.onboarding)
      : {
          permissionsReviewedAt: "",
          permissionsChangedAt: "",
          completedAt: "",
          updatedAt: "",
        };

    // 2. 读取 users
    workspace.users = database.prepare("SELECT * FROM users WHERE deleted_at IS NULL ORDER BY created_at").all();

    // 3. 读取 customers（反序列化 JSON 列）
    const customerRows = database.prepare("SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY created_at").all();
    workspace.customers = customerRows.map((c) => ({
      id: c.id,
      name: c.name,
      gender: c.gender || "",
      age: c.age || null,
      phone: c.phone || "",
      source: c.source || "",
      stage: c.stage,
      status: c.status,
      riskLevel: c.risk_level || null,
      issue: c.issue || "",
      assessment: c.assessment || "",
      goal: c.goal || "",
      contraindications: c.contraindications || "",
      nextFollowupDate: c.next_followup_date || "",
      nextTreatmentDate: c.next_treatment_date || "",
      packageValue: c.package_value || null,
      expectedRenewalValue: c.expected_renewal_value || null,
      renewalIntent: c.renewal_intent || "",
      riskReason: c.risk_reason || "",
      lastVisit: c.last_visit || "",
      adherence: c.adherence || "",
      intentScore: c.intent_score || null,
      operationsOwnerId: c.operations_owner_id || "",
      therapistId: c.therapist_id || "",
      tags: c.tags ? JSON.parse(c.tags) : [],
      summary: c.summary || "",
      memberMessage: c.member_message || "",
      teamPlan: c.team_plan || "",
      ai: c.ai ? JSON.parse(c.ai) : {},
      followups: c.followups ? JSON.parse(c.followups) : [],
    }));

    // 4. 读取 tasks
    const taskRows = database.prepare("SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY created_at").all();
    workspace.tasks = taskRows.map((t) => ({
      id: t.id,
      customerId: t.customer_id || "",
      title: t.title,
      type: t.type || "",
      dueDate: t.due_date || "",
      priority: t.priority || "",
      status: t.status,
      assignedRole: t.assigned_role || "",
      assignedUserId: t.assigned_user_id || "",
      note: t.note || "",
      completedAt: t.completed_at || "",
      nextStep: t.next_step || "",
      reason: t.reason || "",
    }));

    // 5. 读取 activities
    const activityRows = database.prepare("SELECT * FROM activities WHERE deleted_at IS NULL ORDER BY date DESC").all();
    workspace.activities = activityRows.map((a) => ({
      id: a.id,
      date: a.date,
      type: a.type,
      customerId: a.customer_id || "",
      actor: a.actor || "",
      content: a.content || "",
    }));

    log(
      "info",
      `Loaded workspace from SQLite: ${workspace.customers.length} customers, ${workspace.tasks.length} tasks`
    );
    return workspace;
  } catch (err) {
    log("error", `Failed to load from SQLite: ${err.message}`);
    throw err;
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

  // SQLite 优先：如果库里已有数据，直接作为事实来源，并刷新 JSON 镜像。
  if (SQLITE_PRIMARY_READ || SQLITE_DUAL_WRITE) {
    try {
      const fromDb = loadFromDatabase();
      if (hasWorkspaceData(fromDb)) {
        cache = fromDb;
        writeSync(cache);
        return cache;
      }
    } catch (err) {
      log("error", `Failed to load from SQLite, falling back to JSON: ${err.message}`);
    }
  }

  // SQLite 为空时，优先迁移既有 JSON；没有 JSON 时开发环境自动 seed。
  try {
    const fromJson = readJsonWorkspace();
    if (fromJson) {
      cache = fromJson;
      syncToDatabase(cache);
      writeSync(cache);
      return cache;
    }

    if (process.env.NODE_ENV !== "production") {
      log("info", "Workspace storage is empty, seeding initial data (development mode)");
      cache = seedWorkspace();
      syncToDatabase(cache);
      writeSync(cache);
      return cache;
    }

    log("error", "Workspace storage is empty in production mode. Please run init-admin.js first.");
    throw new Error("workspace storage is empty. Run init-admin.js to initialize.");
  } catch (err) {
    if (process.env.NODE_ENV === "production") throw err;
    log("error", `Failed to load JSON workspace, using seed data: ${err.message}`);
    cache = seedWorkspace();
    syncToDatabase(cache);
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

  try {
    syncToDatabase(next);
  } catch (err) {
    log("error", `SQLite write failed: ${err.message}`);
    // 继续写 JSON，确保数据不丢失
  }

  scheduleFlush();
}

function replaceFromDatabase() {
  cache = loadFromDatabase();
  dirty = true;
  scheduleFlush();
  return cache;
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

module.exports = {
  load,
  get,
  set,
  flush: flushSync,
  snapshot,
  listSnapshots,
  restoreSnapshot,
  trimActivities,
  loadFromDatabase,
  replaceFromDatabase,
  syncToDatabase,
};
