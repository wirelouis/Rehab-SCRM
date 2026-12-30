const http = require("http");
const bcrypt = require("bcryptjs");
const { log } = require("./lib/logger");
const { createRouter, sendJson, readJson, bearerToken, cookieToken } = require("./lib/router");
const store = require("./lib/store");
const customerRepo = require("./lib/repositories/customerRepo");
const taskRepo = require("./lib/repositories/taskRepo");
const userRepo = require("./lib/repositories/userRepo");
const auth = require("./lib/auth");
const {
  validateLogin,
  validateSync,
  validateCustomerPatch,
  validateCustomerCreate,
  validateTaskPatch,
  validateTaskCreate,
  validateMetaPatch,
  validateAiPatch,
  validateOnboardingPatch,
  validateUserCreate,
  validatePasswordChange,
} = require("./lib/validators");
const audit = require("./lib/audit");
const enc = require("./lib/crypto");
const aiProxy = require("./lib/ai");
const opsStatus = require("./lib/opsStatus");
const { sanitizeUser, sanitizeWorkspace } = require("./lib/sanitize");

const PORT = Number(process.env.PORT || 3030);
const HOST = process.env.HOST || "127.0.0.1";

const router = createRouter();

function isSecureRequest(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  return proto === "https";
}

function authCookie(value, req, maxAge = auth.SESSION_TTL_SECONDS) {
  const secure = isSecureRequest(req) ? "; Secure" : "";
  return `token=${value}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Strict${secure}`;
}

function encryptionKeyMissing(ctx, err) {
  if (err && err.code === "encryption_key_missing") {
    sendJson(ctx.res, 500, { error: "encryption_key_missing", message: err.message }, ctx.req);
    return true;
  }
  return false;
}

function summary() {
  const { getDb } = require("./lib/db");
  const db = getDb();

  const metaRow = db.prepare("SELECT value FROM workspace_meta WHERE key = 'workspaceCode'").get();
  const workspaceCode = metaRow ? metaRow.value : "";

  const customerCount = db.prepare("SELECT COUNT(*) as count FROM customers WHERE deleted_at IS NULL").get().count;
  const taskCount = db.prepare("SELECT COUNT(*) as count FROM tasks WHERE deleted_at IS NULL").get().count;
  const activityCount = db.prepare("SELECT COUNT(*) as count FROM activities WHERE deleted_at IS NULL").get().count;
  const userCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE deleted_at IS NULL").get().count;

  const lastSavedRow = db.prepare("SELECT value FROM workspace_meta WHERE key = 'lastSavedAt'").get();
  const lastSavedAt = lastSavedRow ? lastSavedRow.value : "";

  return {
    workspaceCode,
    customerCount,
    taskCount,
    activityCount,
    userCount,
    lastSavedAt,
  };
}

function refreshWorkspaceMirror() {
  try {
    const workspace = store.replaceFromDatabase();
    store.flush();
    return workspace;
  } catch (err) {
    log("warn", `Failed to refresh workspace mirror from SQLite: ${err.message}`);
    return store.get();
  }
}

function requireAuth(ctx) {
  const token = cookieToken(ctx.req) || bearerToken(ctx.req);
  const session = auth.getSession(token);
  if (!session) {
    sendJson(ctx.res, 401, { error: "unauthorized", message: "未登录或会话已过期" }, ctx.req);
    return null;
  }
  return session;
}

function recordAuditSafe(entry) {
  try {
    audit.record(entry);
  } catch (err) {
    log("warn", `Unable to write audit event: ${err.message}`);
  }
}

// 获取 workspace permissions 配置
function getPermissions() {
  const { getDb } = require("./lib/db");
  const db = getDb();
  const row = db.prepare("SELECT value FROM workspace_meta WHERE key = 'permissions'").get();
  if (!row || !row.value) return {};
  try {
    const permissions = JSON.parse(row.value);
    return permissions && typeof permissions === "object" && !Array.isArray(permissions) ? permissions : {};
  } catch (err) {
    log("warn", `Permissions matrix JSON is invalid; treating as empty permissions: ${err.message}`);
    return {};
  }
}

// 获取 workspaceCode
function getWorkspaceCode() {
  const { getDb } = require("./lib/db");
  const db = getDb();
  const row = db.prepare("SELECT value FROM workspace_meta WHERE key = 'workspaceCode'").get();
  return row ? row.value : "";
}

function getWorkspaceMeta() {
  const { getDb } = require("./lib/db");
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT key, value FROM workspace_meta WHERE key IN ('clinicName', 'branchName', 'servicePhone', 'address', 'lastSavedAt')"
    )
    .all();
  const meta = { clinicName: "", branchName: "", servicePhone: "", address: "", lastSavedAt: "" };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(meta, row.key)) meta[row.key] = row.value || "";
  }
  return meta;
}

const EMPTY_ONBOARDING = {
  permissionsReviewedAt: "",
  permissionsChangedAt: "",
  completedAt: "",
  updatedAt: "",
};

function nowIso() {
  return new Date().toISOString();
}

function getOnboarding() {
  const { getDb } = require("./lib/db");
  const db = getDb();
  const row = db.prepare("SELECT value FROM workspace_meta WHERE key = 'onboarding'").get();
  if (!row || !row.value) return { ...EMPTY_ONBOARDING };
  try {
    return { ...EMPTY_ONBOARDING, ...JSON.parse(row.value) };
  } catch {
    return { ...EMPTY_ONBOARDING };
  }
}

function saveOnboarding(next) {
  const onboarding = { ...EMPTY_ONBOARDING, ...next };
  const { getDb } = require("./lib/db");
  getDb()
    .prepare("INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))")
    .run("onboarding", JSON.stringify(onboarding));
  refreshWorkspaceMirror();
  return onboarding;
}

function patchOnboarding(patch) {
  const timestamp = nowIso();
  return saveOnboarding({ ...getOnboarding(), ...patch, updatedAt: timestamp });
}

function invalidatePermissionReview() {
  const timestamp = nowIso();
  return saveOnboarding({
    ...getOnboarding(),
    permissionsReviewedAt: "",
    permissionsChangedAt: timestamp,
    completedAt: "",
    updatedAt: timestamp,
  });
}

function requirePermission(ctx, session, permId) {
  const user = userRepo.findById(session.userId);
  if (!user) {
    sendJson(ctx.res, 401, { error: "unauthorized", message: "用户不存在" }, ctx.req);
    return false;
  }
  if (user.role === "owner") return true;
  const permissions = getPermissions();
  const allowed = (permissions[user.role] || []).includes(permId);
  if (!allowed) {
    sendJson(ctx.res, 403, { error: "forbidden", message: `缺少权限：${permId}` }, ctx.req);
    return false;
  }
  return true;
}

function requireOwner(ctx, session, message = "仅 owner 可用") {
  const user = userRepo.findById(session.userId);
  if (!user) {
    sendJson(ctx.res, 401, { error: "unauthorized", message: "用户不存在" }, ctx.req);
    return false;
  }
  if (user.role !== "owner") {
    sendJson(ctx.res, 403, { error: "forbidden", message }, ctx.req);
    return false;
  }
  return true;
}

// 检查用户是否有权限（不发送响应）
function hasPermission(userId, permId) {
  const user = userRepo.findById(userId);
  if (!user) return false;
  if (user.role === "owner") return true;
  const permissions = getPermissions();
  return (permissions[user.role] || []).includes(permId);
}

function hasAnyPermission(userId, permIds) {
  return permIds.some((permId) => hasPermission(userId, permId));
}

function canListCustomers(session, user) {
  if (!user) return false;
  if (user.role === "owner") return true;
  return hasAnyPermission(session.userId, ["customers.view_all", "customer_pool.manage", "customer_detail.view"]);
}

function canReadCustomer(session, user, customer) {
  if (!user) return false;
  if (user.role === "owner") return true;
  if (!hasAnyPermission(session.userId, ["customers.view_all", "customer_pool.manage", "customer_detail.view"])) {
    return false;
  }
  if (user.role === "therapist") return customer.therapistId === session.userId;
  if (hasAnyPermission(session.userId, ["customers.view_all", "customer_pool.manage"])) return true;
  return customer.operationsOwnerId === session.userId || customer.therapistId === session.userId;
}

function scopeCustomerFilters(filters, session, user) {
  if (!user || user.role === "owner") return filters;
  if (user.role === "therapist") {
    return { ...filters, therapistId: session.userId };
  }
  if (!hasAnyPermission(session.userId, ["customers.view_all", "customer_pool.manage"])) {
    return { ...filters, operationsOwnerId: session.userId };
  }
  return filters;
}

function canListTasks(session, user) {
  if (!user) return false;
  if (user.role === "owner") return true;
  return hasAnyPermission(session.userId, ["tasks.view_all", "tasks.execute"]);
}

function scopeTaskFilters(filters, session, user) {
  if (!user || user.role === "owner") return filters;
  if (user.role === "therapist") return { ...filters, assignedUserId: session.userId };
  return filters;
}

const CUSTOMER_PATCH_LABELS = {
  name: "姓名",
  phone: "电话",
  stage: "阶段",
  status: "状态",
  riskLevel: "风险等级",
  issue: "主诉/主要问题",
  assessment: "初步评估",
  goal: "康复目标",
  contraindications: "禁忌/注意事项",
  nextFollowupDate: "下次跟进日期",
  nextTreatmentDate: "下次复诊/治疗日期",
  operationsOwnerId: "负责运营",
  therapistId: "负责治疗师",
  renewalIntent: "续费意向",
  riskReason: "风险原因",
};

function describeCustomerPatch(body) {
  return Object.keys(body)
    .map((key) => CUSTOMER_PATCH_LABELS[key] || key)
    .join("、");
}

function canPatchCustomer(session, user, customer, patch) {
  if (!user) return false;
  if (user.role === "owner" || hasPermission(session.userId, "customer_pool.manage")) return true;
  if (user.role !== "therapist" || customer.therapistId !== session.userId) return false;

  const therapistFields = new Set([
    "assessment",
    "goal",
    "contraindications",
    "nextTreatmentDate",
    "lastVisit",
    "adherence",
    "summary",
  ]);
  const keys = Object.keys(patch);
  if (!keys.every((key) => therapistFields.has(key))) return false;
  return (
    hasPermission(session.userId, "therapy.schedule") ||
    hasPermission(session.userId, "rehab.feedback") ||
    hasPermission(session.userId, "plan.manage")
  );
}

function validateCustomerUserRefs(body) {
  if (body.operationsOwnerId) {
    const owner = userRepo.findById(body.operationsOwnerId);
    if (!owner) return "负责运营不存在，请重新选择";
    if (!["owner", "operations"].includes(owner.role)) return "负责运营必须是老板/管理员或运营人员";
  }
  if (body.therapistId) {
    const therapist = userRepo.findById(body.therapistId);
    if (!therapist) return "负责治疗师不存在，请重新选择";
    if (therapist.role !== "therapist") return "负责治疗师必须是康复治疗师";
  }
  return null;
}

function validateTaskRefs(body) {
  if (body.customerId && !customerRepo.findById(body.customerId)) return "关联客户不存在，请重新选择";
  if (body.assignedUserId && !userRepo.findById(body.assignedUserId)) return "具体负责人不存在，请重新选择";
  return null;
}

function today() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(dateString, amount) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function actorName(userId) {
  const user = userRepo.findById(userId);
  return user?.name || user?.account || "系统";
}

function recordActivity({ type, customerId = "", actor = "系统", content, date = today() }) {
  const { getDb } = require("./lib/db");
  getDb()
    .prepare("INSERT INTO activities (id, date, type, customer_id, actor, content) VALUES (?, ?, ?, ?, ?, ?)")
    .run(
      "activity-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
      date,
      type,
      customerId,
      actor,
      content || type
    );
}

const STAGE_OPTIONS = ["初诊建档", "适应期", "改善期", "巩固期", "续费沟通"];
const STAGE_RATES = {
  初诊建档: 18,
  适应期: 36,
  改善期: 58,
  巩固期: 78,
  续费沟通: 92,
};
const RENEWAL_FOCUS_INTENTS = ["有意向", "高意向", "观望中"];

function customerScopeWhere(session, user) {
  const scoped = scopeCustomerFilters({}, session, user);
  const conditions = ["deleted_at IS NULL"];
  const params = [];
  if (scoped.therapistId) {
    conditions.push("therapist_id = ?");
    params.push(scoped.therapistId);
  }
  if (scoped.operationsOwnerId) {
    conditions.push("operations_owner_id = ?");
    params.push(scoped.operationsOwnerId);
  }
  return { where: conditions.join(" AND "), params, filters: scoped };
}

function taskScopeWhere(session, user) {
  const scoped = scopeTaskFilters({}, session, user);
  const conditions = ["deleted_at IS NULL"];
  const params = [];
  if (scoped.assignedUserId) {
    conditions.push("assigned_user_id = ?");
    params.push(scoped.assignedUserId);
  }
  return { where: conditions.join(" AND "), params, filters: scoped };
}

function emptyTrend(days = 30) {
  const start = addDays(today(), -(days - 1));
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(start, index);
    return { date, label: date.slice(5), value: 0 };
  });
}

function uniqueById(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

function emptyCustomerOverview() {
  return {
    total: 0,
    highRiskCount: 0,
    renewalCount: 0,
    interestedCount: 0,
    unassessedCount: 0,
    focusCount: 0,
    followupDueCount: 0,
    treatmentDueCount: 0,
    staleFollowupCount: 0,
    metrics: { count: 0, avgIntent: 0, highRiskPct: 0, avgStage: 0 },
    stageDistribution: Object.fromEntries(STAGE_OPTIONS.map((stage) => [stage, 0])),
    recentTrend: emptyTrend(),
    focus: {
      highRisk: [],
      renewal: [],
      followupDue: [],
      treatmentDue: [],
      staleFollowup: [],
      operations: [],
      therapistTreatments: [],
    },
  };
}

function customerOverview(session, user) {
  if (!canListCustomers(session, user)) return emptyCustomerOverview();

  const { getDb } = require("./lib/db");
  const db = getDb();
  const todayStr = today();
  const tomorrow = addDays(todayStr, 1);
  const staleBefore = addDays(todayStr, -14);
  const { where, params, filters } = customerScopeWhere(session, user);
  const row = db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN risk_level >= 4 THEN 1 ELSE 0 END), 0) AS highRiskCount,
        COALESCE(SUM(CASE WHEN status = '待续费' OR renewal_intent IN ('有意向', '高意向', '观望中') THEN 1 ELSE 0 END), 0) AS renewalCount,
        COUNT(CASE WHEN renewal_intent IN ('有意向','高意向') THEN 1 END) AS interestedCount,
        COUNT(CASE WHEN COALESCE(renewal_intent,'') IN ('','未评估') THEN 1 END) AS unassessedCount,
        COALESCE(SUM(CASE WHEN risk_level >= 4 OR status = '待续费' OR renewal_intent IN ('有意向', '高意向', '观望中') OR (next_followup_date IS NOT NULL AND next_followup_date != '' AND next_followup_date <= ?) OR (last_visit IS NOT NULL AND last_visit != '' AND last_visit <= ?) THEN 1 ELSE 0 END), 0) AS focusCount,
        COALESCE(SUM(CASE WHEN next_followup_date IS NOT NULL AND next_followup_date != '' AND next_followup_date <= ? THEN 1 ELSE 0 END), 0) AS followupDueCount,
        COALESCE(SUM(CASE WHEN next_treatment_date IS NOT NULL AND next_treatment_date != '' AND next_treatment_date <= ? THEN 1 ELSE 0 END), 0) AS treatmentDueCount,
        COALESCE(SUM(CASE WHEN last_visit IS NOT NULL AND last_visit != '' AND last_visit <= ? THEN 1 ELSE 0 END), 0) AS staleFollowupCount,
        COALESCE(AVG(COALESCE(intent_score, 0)), 0) AS avgIntent
      FROM customers
      WHERE ${where}`
    )
    .get(tomorrow, staleBefore, tomorrow, tomorrow, staleBefore, ...params);

  const stageDistribution = Object.fromEntries(STAGE_OPTIONS.map((stage) => [stage, 0]));
  const stageRows = db
    .prepare(`SELECT stage, COUNT(*) AS count FROM customers WHERE ${where} GROUP BY stage`)
    .all(...params);
  for (const stageRow of stageRows) {
    stageDistribution[stageRow.stage] = stageRow.count;
  }

  const total = Number(row.total || 0);
  const highRiskCount = Number(row.highRiskCount || 0);
  const avgStage = total
    ? Math.round(
        Object.entries(stageDistribution).reduce((sum, [stage, count]) => sum + (STAGE_RATES[stage] || 24) * count, 0) /
          total
      )
    : 0;

  const trend = emptyTrend();
  const trendIndex = new Map(trend.map((bucket, index) => [bucket.date, index]));
  const trendRows = db
    .prepare(
      `SELECT last_visit AS date, COUNT(*) AS count
      FROM customers
      WHERE ${where} AND last_visit IS NOT NULL AND last_visit != '' AND last_visit BETWEEN ? AND ?
      GROUP BY last_visit`
    )
    .all(...params, trend[0].date, todayStr);
  for (const trendRow of trendRows) {
    const index = trendIndex.get(trendRow.date);
    if (index !== undefined) trend[index].value = trendRow.count;
  }

  const highRisk = customerRepo.findPage({ ...filters, riskLevel: 4 }, 1, 6).items;
  const renewal = customerRepo.findPage(
    { ...filters, statusOrRenewalIntents: { status: "待续费", renewalIntents: RENEWAL_FOCUS_INTENTS } },
    1,
    6
  ).items;
  const followupDue = customerRepo.findPage({ ...filters, nextFollowupOnOrBefore: tomorrow }, 1, 6).items;
  const treatmentDue = customerRepo.findPage({ ...filters, nextTreatmentOnOrBefore: tomorrow }, 1, 6).items;
  const staleFollowup = customerRepo.findPage({ ...filters, lastVisitOnOrBefore: staleBefore }, 1, 6).items;
  const therapistTreatments = customerRepo.findPage({ ...filters, nextTreatmentOnOrAfter: todayStr }, 1, 6).items;

  return {
    total,
    highRiskCount,
    renewalCount: Number(row.renewalCount || 0),
    interestedCount: row.interestedCount,
    unassessedCount: row.unassessedCount,
    focusCount: Number(row.focusCount || 0),
    followupDueCount: Number(row.followupDueCount || 0),
    treatmentDueCount: Number(row.treatmentDueCount || 0),
    staleFollowupCount: Number(row.staleFollowupCount || 0),
    metrics: {
      count: total,
      avgIntent: total ? Math.round(Number(row.avgIntent || 0)) : 0,
      highRiskPct: total ? Math.round((highRiskCount / total) * 100) : 0,
      avgStage,
    },
    stageDistribution,
    recentTrend: trend,
    focus: {
      highRisk,
      renewal,
      followupDue,
      treatmentDue,
      staleFollowup,
      operations: uniqueById([...followupDue, ...staleFollowup, ...renewal, ...highRisk]).slice(0, 6),
      therapistTreatments,
    },
  };
}

function emptyTaskOverview() {
  return {
    openCount: 0,
    doneCount: 0,
    todayOpenCount: 0,
    weekOpenCount: 0,
    overdueOpenCount: 0,
    today: [],
    overdue: [],
    upcoming: [],
    completionByUser: [],
  };
}

function taskOverview(session, user) {
  if (!canListTasks(session, user)) return emptyTaskOverview();

  const { getDb } = require("./lib/db");
  const db = getDb();
  const todayStr = today();
  const weekEnd = addDays(todayStr, 6);
  const tomorrow = addDays(todayStr, 1);
  const { where, params, filters } = taskScopeWhere(session, user);
  const row = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0) AS openCount,
        COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) AS doneCount,
        COALESCE(SUM(CASE WHEN status = 'open' AND due_date = ? THEN 1 ELSE 0 END), 0) AS todayOpenCount,
        COALESCE(SUM(CASE WHEN status = 'open' AND due_date >= ? AND due_date <= ? THEN 1 ELSE 0 END), 0) AS weekOpenCount,
        COALESCE(SUM(CASE WHEN status = 'open' AND due_date < ? THEN 1 ELSE 0 END), 0) AS overdueOpenCount
      FROM tasks
      WHERE ${where}`
    )
    .get(todayStr, todayStr, weekEnd, todayStr, ...params);

  const completionRows = db
    .prepare(
      `SELECT users.id AS userId, users.name AS name,
        COALESCE(SUM(CASE WHEN tasks.status = 'done' THEN 1 ELSE 0 END), 0) AS done,
        COUNT(tasks.id) AS total
      FROM tasks
      INNER JOIN users ON users.id = tasks.assigned_user_id AND users.deleted_at IS NULL
      WHERE tasks.deleted_at IS NULL ${filters.assignedUserId ? "AND tasks.assigned_user_id = ?" : ""}
      GROUP BY users.id, users.name
      HAVING COUNT(tasks.id) > 0`
    )
    .all(...(filters.assignedUserId ? [filters.assignedUserId] : []))
    .map((item) => ({
      userId: item.userId,
      name: item.name,
      done: Number(item.done || 0),
      total: Number(item.total || 0),
      rate: item.total ? Math.round((Number(item.done || 0) / Number(item.total || 0)) * 100) : 0,
    }))
    .sort((left, right) => right.rate - left.rate);

  return {
    openCount: Number(row.openCount || 0),
    doneCount: Number(row.doneCount || 0),
    todayOpenCount: Number(row.todayOpenCount || 0),
    weekOpenCount: Number(row.weekOpenCount || 0),
    overdueOpenCount: Number(row.overdueOpenCount || 0),
    today: taskRepo.findPage({ ...filters, status: "open", dueDate: todayStr }, 1, 6).items,
    overdue: taskRepo.findPage({ ...filters, status: "open", dueBefore: todayStr }, 1, 6).items,
    upcoming: taskRepo.findPage({ ...filters, status: "open", dueDateFrom: tomorrow }, 1, 6).items,
    completionByUser: completionRows,
  };
}

// ─── Health ───
function livePayload() {
  return {
    ok: true,
    service: "rehab-scrm-backend",
    timestamp: new Date().toISOString(),
  };
}

function validEncryptionKey() {
  return /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY || "");
}

function readiness() {
  const checks = {
    database: false,
    initialized: false,
    encryptionKey: process.env.NODE_ENV !== "production" || validEncryptionKey(),
  };
  try {
    const { getDb } = require("./lib/db");
    const db = getDb();
    db.prepare("SELECT 1").get();
    checks.database = true;
    const users = db.prepare("SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL").get();
    checks.initialized = Number(users.count || 0) > 0;
  } catch {
    checks.database = false;
  }
  const ok = Object.values(checks).every(Boolean);
  return { ok, service: "rehab-scrm-backend", checks, timestamp: new Date().toISOString() };
}

router.add("GET", "/live", (ctx) => {
  sendJson(ctx.res, 200, livePayload(), ctx.req);
});

router.add("GET", "/ready", (ctx) => {
  const payload = readiness();
  sendJson(ctx.res, payload.ok ? 200 : 503, payload, ctx.req);
});

router.add("GET", "/health", (ctx) => {
  sendJson(ctx.res, 200, livePayload(), ctx.req);
});

// ─── Auth ───
router.add("POST", "/auth/login", async (ctx) => {
  const body = await readJson(ctx.req);
  const err = validateLogin(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  if (!auth.checkRateLimit(ctx.ip)) {
    recordAuditSafe({
      userId: "anonymous",
      action: "login.fail",
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "fail",
      detail: "rate_limited",
    });
    return sendJson(ctx.res, 429, { error: "rate_limited", message: "登录尝试过于频繁，请稍后再试" }, ctx.req);
  }

  const workspaceCode = getWorkspaceCode();
  if (body.workspaceCode && body.workspaceCode !== workspaceCode) {
    recordAuditSafe({
      userId: "anonymous",
      action: "login.fail",
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "fail",
      detail: "workspace_not_found",
    });
    return sendJson(ctx.res, 404, { error: "workspace_not_found", message: "门店编码不匹配" }, ctx.req);
  }

  const user = userRepo.findByAccount(body.account);
  if (!user) {
    recordAuditSafe({
      userId: "anonymous",
      action: "login.fail",
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "fail",
      detail: "invalid_credentials",
    });
    return sendJson(ctx.res, 401, { error: "invalid_credentials", message: "账号或密码错误" }, ctx.req);
  }

  const valid = await auth.verifyPassword(body.password, user.password);
  if (!valid) {
    recordAuditSafe({
      userId: "anonymous",
      action: "login.fail",
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "fail",
      detail: "invalid_credentials",
    });
    return sendJson(ctx.res, 401, { error: "invalid_credentials", message: "账号或密码错误" }, ctx.req);
  }

  const rememberDevice = body.rememberDevice === true;
  const token = auth.createSession(user.id, workspaceCode, { rememberDevice });

  ctx.res.setHeader("Set-Cookie", authCookie(token, ctx.req, auth.sessionMaxAgeSeconds({ rememberDevice })));

  audit.record({
    userId: user.id,
    action: "login",
    target: user.account,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
    result: "success",
  });

  sendJson(ctx.res, 200, { user: sanitizeUser(user), summary: summary() }, ctx.req);
});

router.add("GET", "/auth/session", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const user = userRepo.findById(session.userId);
  if (!user) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  sendJson(
    ctx.res,
    200,
    { ok: true, userId: session.userId, user: sanitizeUser(user), summary: summary(), createdAt: session.createdAt },
    ctx.req
  );
});

router.add("POST", "/auth/logout", (ctx) => {
  const token = cookieToken(ctx.req) || bearerToken(ctx.req);
  auth.deleteSession(token);
  // Clear cookie
  ctx.res.setHeader("Set-Cookie", authCookie("", ctx.req, 0));
  sendJson(ctx.res, 200, { ok: true }, ctx.req);
});

router.add("POST", "/auth/verify-password", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const body = await readJson(ctx.req);
  const user = userRepo.findById(session.userId);
  if (!user) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  const valid = await auth.verifyPassword(String(body.password || ""), user.password);
  sendJson(ctx.res, 200, { ok: valid }, ctx.req);
});

// ─── Workspace (full sync, LEGACY - use granular APIs instead) ───
router.add("GET", "/workspace", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requireOwner(ctx, session, "旧版全量工作区导出仅 owner 可用。请使用细粒度接口完成日常操作。")) return;
  const ws = refreshWorkspaceMirror();
  ctx.res.setHeader("X-Deprecated", "true");
  ctx.res.setHeader("X-Deprecated-Message", "Use granular APIs: GET /customers, GET /tasks, etc.");
  sendJson(ctx.res, 200, { workspace: sanitizeWorkspace(ws), summary: summary() }, ctx.req);
});

router.add("GET", "/workspace/meta", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  sendJson(ctx.res, 200, { meta: getWorkspaceMeta(), workspaceCode: getWorkspaceCode() }, ctx.req);
});

router.add("GET", "/workspace/ai", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const ai = getAiConfig();
  if (ai.apiKey) ai.apiKey = enc.mask(ai.apiKey);
  sendJson(ctx.res, 200, { ai }, ctx.req);
});

router.add("GET", "/workspace/permissions", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  sendJson(ctx.res, 200, { permissions: getPermissions() }, ctx.req);
});

router.add("GET", "/workspace/onboarding", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  sendJson(ctx.res, 200, { onboarding: getOnboarding() }, ctx.req);
});

// Keep display names independent of the current customer and user management pages.
function workspaceDirectory(session, user) {
  const db = require("./lib/db").getDb();
  const { where, params } = customerScopeWhere(session, user);
  const customers = canListCustomers(session, user)
    ? db.prepare(`SELECT id,name FROM customers WHERE ${where} ORDER BY created_at DESC,id`).all(...params)
    : [];
  const members =
    canListCustomers(session, user) || canListTasks(session, user) || hasPermission(user.id, "analytics.view")
      ? db.prepare("SELECT id,name,title,role FROM users WHERE deleted_at IS NULL ORDER BY name,id").all()
      : [];
  return { customers, members };
}

router.add("GET", "/workspace/overview", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  sendJson(
    ctx.res,
    200,
    {
      directory: workspaceDirectory(session, currentUser),
      customers: customerOverview(session, currentUser),
      tasks: taskOverview(session, currentUser),
    },
    ctx.req
  );
});

router.add("POST", "/workspace/sync", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  // LEGACY: workspace/sync can overwrite the full workspace, so keep it owner-only.
  if (
    !requireOwner(
      ctx,
      session,
      "workspace/sync 已废弃，仅 owner 可用。请使用细粒度接口：POST /customers, POST /tasks 等"
    )
  )
    return;

  if (!requirePermission(ctx, session, "sync.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateSync(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  store.snapshot();
  const current = store.get();
  const incoming = body.workspace;

  // Preserve existing passwords for users that come back from the frontend
  // without one (the frontend never receives raw passwords via sanitizeWorkspace).
  const existingByAccount = new Map();
  const existingById = new Map();
  for (const u of current.users || []) {
    if (u.id) existingById.set(u.id, u);
    if (u.account) existingByAccount.set(u.account, u);
  }
  const mergedUsers = Array.isArray(incoming.users)
    ? incoming.users.map((u) => {
        if (u.password) return u;
        const prev = existingById.get(u.id) || existingByAccount.get(u.account);
        return prev && prev.password ? { ...u, password: prev.password } : u;
      })
    : current.users;

  const next = {
    workspaceCode: current.workspaceCode,
    meta: incoming.meta || current.meta,
    ai: incoming.ai || current.ai,
    permissions: incoming.permissions || current.permissions,
    onboarding: incoming.onboarding || current.onboarding || getOnboarding(),
    users: mergedUsers,
    customers: Array.isArray(incoming.customers) ? incoming.customers : current.customers,
    tasks: Array.isArray(incoming.tasks) ? incoming.tasks : current.tasks,
    activities: Array.isArray(incoming.activities) ? incoming.activities : current.activities,
  };
  await auth.ensureHashedPasswords(next.users);
  // Preserve existing AI apiKey when frontend sends back a masked one (never accept "*****" as a real key).
  if (next.ai && next.ai.apiKey && /^\*+/.test(next.ai.apiKey)) {
    next.ai.apiKey = current.ai?.apiKey || "";
  } else if (next.ai && next.ai.apiKey && !enc.isEncrypted(next.ai.apiKey)) {
    try {
      next.ai.apiKey = enc.encrypt(next.ai.apiKey);
    } catch (err) {
      if (encryptionKeyMissing(ctx, err)) return;
      throw err;
    }
  }
  store.set(next);
  store.trimActivities();
  store.set(store.get());
  const syncedWorkspace = refreshWorkspaceMirror();
  audit.record({
    userId: session.userId,
    action: "workspace.sync",
    target: current.workspaceCode,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(
    ctx.res,
    200,
    {
      ok: true,
      workspace: sanitizeWorkspace(syncedWorkspace),
      summary: summary(),
      syncedAt: new Date().toISOString(),
    },
    ctx.req
  );
});

// ─── Snapshots ───
router.add("GET", "/workspace/snapshots", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "sync.manage")) return;
  sendJson(ctx.res, 200, { snapshots: store.listSnapshots() }, ctx.req);
});

router.add("POST", "/workspace/restore/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requireOwner(ctx, session, "旧版快照恢复会覆盖工作区，仅 owner 可用。")) return;
  const data = store.restoreSnapshot(ctx.params.id);
  if (!data) return sendJson(ctx.res, 404, { error: "not_found", message: "快照不存在" }, ctx.req);
  const restoredWorkspace = refreshWorkspaceMirror();
  audit.record({
    userId: session.userId,
    action: "workspace.restore",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, workspace: sanitizeWorkspace(restoredWorkspace), summary: summary() }, ctx.req);
});

// ─── User Management ───
router.add("GET", "/users", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "users.manage")) return;

  const q = ctx.url.searchParams;
  const page = userRepo.findPage(
    {
      role: q.get("role") || "",
      search: q.get("search") || "",
    },
    q.get("page"),
    q.get("pageSize")
  );
  sendJson(ctx.res, 200, { ...page, items: page.items.map(sanitizeUser) }, ctx.req);
});

router.add("POST", "/users", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "users.manage")) return;

  const body = await readJson(ctx.req);
  const err = validateUserCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "invalid_input", message: err }, ctx.req);

  // 检查账号是否已存在
  if (userRepo.findByAccount(body.account)) {
    return sendJson(ctx.res, 400, { error: "account_exists", message: "账号已存在" }, ctx.req);
  }

  // 创建用户
  const newUser = userRepo.create({
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    account: body.account,
    password: bcrypt.hashSync(body.password, 10),
    name: body.name,
    title: body.title || "",
    role: body.role,
  });
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "user.create",
    target: newUser.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 201, { ok: true, user: sanitizeUser(newUser) }, ctx.req);
});

router.add("DELETE", "/users/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "users.manage")) return;

  const userId = ctx.params.id;

  // 不能删除自己
  if (userId === session.userId) {
    return sendJson(ctx.res, 400, { error: "cannot_delete_self", message: "不能删除自己" }, ctx.req);
  }

  const user = userRepo.findById(userId);
  if (!user) {
    return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  }

  userRepo.softDelete(userId);
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "user.delete",
    target: userId,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, deleted: sanitizeUser(user) }, ctx.req);
});

router.add("POST", "/users/:id/change-password", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const targetUserId = ctx.params.id;
  const body = await readJson(ctx.req);
  const err = validatePasswordChange(body);
  if (err) return sendJson(ctx.res, 400, { error: "invalid_input", message: err }, ctx.req);

  const targetUser = userRepo.findById(targetUserId);
  if (!targetUser) {
    return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  }

  // 权限检查：只能改自己的密码，或者有 users.manage 权限
  const canManageUsers = hasPermission(session.userId, "users.manage");
  if (targetUserId !== session.userId && !canManageUsers) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权修改他人密码" }, ctx.req);
  }

  // 如果用户改自己的密码，必须提供并验证当前密码
  if (targetUserId === session.userId) {
    if (!body.currentPassword) {
      return sendJson(ctx.res, 400, { error: "invalid_input", message: "修改自己的密码时必须提供当前密码" }, ctx.req);
    }
    const valid = await auth.verifyPassword(body.currentPassword, targetUser.password);
    if (!valid) {
      return sendJson(ctx.res, 401, { error: "invalid_password", message: "当前密码错误" }, ctx.req);
    }
  }

  // 修改密码
  userRepo.update(targetUserId, { password: bcrypt.hashSync(body.newPassword, 10) });
  refreshWorkspaceMirror();

  // 撤销该用户的所有旧 session，强制重新登录
  const revokedCount = auth.revokeUserSessions(targetUserId);

  audit.record({
    userId: session.userId,
    action: "user.change_password",
    target: targetUserId,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
    detail: `revoked ${revokedCount} sessions`,
  });

  sendJson(ctx.res, 200, { ok: true, revokedSessions: revokedCount }, ctx.req);
});

// ─── Paginated endpoints ───
function paginate(list, page, pageSize) {
  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const start = (p - 1) * ps;
  return { items: list.slice(start, start + ps), total: list.length, page: p, pageSize: ps };
}

router.add("GET", "/customers", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  if (!canListCustomers(session, currentUser)) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权查看客户列表" }, ctx.req);
  }

  const q = ctx.url.searchParams;
  let filters = {
    search: q.get("search") || "",
    stage: q.get("stage") || "",
    status: q.get("status") || "",
    therapistId: q.get("therapistId") || "",
    operationsOwnerId: q.get("operationsOwnerId") || "",
    renewalIntent: q.get("renewalIntent") || "",
    riskLevel: q.get("riskLevel") ? Number(q.get("riskLevel")) : undefined,
  };

  filters = scopeCustomerFilters(filters, session, currentUser);
  sendJson(ctx.res, 200, customerRepo.findPage(filters, q.get("page"), q.get("pageSize")), ctx.req);
});

router.add("POST", "/customers", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "customer_pool.manage")) return;

  const body = await readJson(ctx.req);
  const err = validateCustomerCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const refErr = validateCustomerUserRefs(body);
  if (refErr) return sendJson(ctx.res, 400, { error: "bad_request", message: refErr }, ctx.req);

  const newCustomer = customerRepo.create({
    id: "cust-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    ...body,
    tags: body.tags || [],
    followups: body.followups || [],
  });
  recordActivity({
    type: "新建客户",
    customerId: newCustomer.id,
    actor: actorName(session.userId),
    content: `新建客户：${newCustomer.name}`,
  });
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "customer.create",
    target: newCustomer.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 201, { ok: true, customer: newCustomer }, ctx.req);
});

router.add("GET", "/customers/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const customer = customerRepo.findById(ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  if (!canReadCustomer(session, currentUser, customer)) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权访问此客户" }, ctx.req);
  }

  sendJson(ctx.res, 200, { customer }, ctx.req);
});

router.add("POST", "/customers/:id/followups", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const customer = customerRepo.findById(ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  // 数据级权限：therapist 只能为自己负责的客户添加随访
  const currentUser = userRepo.findById(session.userId);
  if (currentUser && currentUser.role === "therapist" && customer.therapistId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权操作此客户" }, ctx.req);
  }

  const body = await readJson(ctx.req);
  if (!body.date || typeof body.date !== "string") {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "date 必填" }, ctx.req);
  }
  const summary = String(body.summary || body.content || "").trim();
  if (!summary || summary.length > 4000) {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "summary 必填且长度不超过 4000" }, ctx.req);
  }

  const followup = {
    id: "followup-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    date: body.date,
    type: typeof body.type === "string" && body.type.trim() ? body.type.trim().slice(0, 128) : "跟进记录",
    summary,
    progress: typeof body.progress === "string" ? body.progress.slice(0, 4000) : "",
    attention: typeof body.attention === "string" ? body.attention.slice(0, 4000) : "",
    feeling: typeof body.feeling === "string" ? body.feeling.slice(0, 4000) : "",
    plan: typeof body.plan === "string" ? body.plan.slice(0, 4000) : "",
    createdBy: session.userId,
    createdAt: new Date().toISOString(),
  };

  const followups = [followup, ...(customer.followups || [])];
  const updated = customerRepo.update(ctx.params.id, {
    followups,
    lastVisit: customer.lastVisit > body.date ? customer.lastVisit : body.date,
  });
  recordActivity({
    type: followup.type,
    customerId: ctx.params.id,
    actor: actorName(session.userId),
    content: followup.summary,
    date: followup.date,
  });
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "customer.followup.add",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 201, { ok: true, customer: updated, followup }, ctx.req);
});

router.add("GET", "/tasks/counts", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  if (!canListTasks(session, currentUser)) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权查看任务列表" }, ctx.req);
  }

  const q = ctx.url.searchParams;
  const baseFilters = scopeTaskFilters(
    {
      search: q.get("search") || "",
      customerId: q.get("customerId") || "",
      type: q.get("type") || "",
      assignedRole: q.get("assignedRole") || "",
      assignedUserId: q.get("assignedUserId") || "",
      priority: q.get("priority") || "",
    },
    session,
    currentUser
  );
  const todayStr = today();
  const count = (filters) => taskRepo.findPage({ ...baseFilters, ...filters }, 1, 1).total;

  sendJson(
    ctx.res,
    200,
    {
      today: count({ status: "open", dueDate: todayStr }),
      week: count({ status: "open", dueDateFrom: todayStr, dueDateTo: addDays(todayStr, 6) }),
      overdue: count({ status: "open", dueBefore: todayStr }),
      all: count({ status: "open" }),
      done: count({ status: "done" }),
    },
    ctx.req
  );
});

router.add("GET", "/tasks", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  if (!canListTasks(session, currentUser)) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权查看任务列表" }, ctx.req);
  }

  const q = ctx.url.searchParams;
  const filter = q.get("filter");
  let filters = {
    search: q.get("search") || "",
    status: q.get("status") || (filter === "open" || filter === "done" ? filter : ""),
    customerId: q.get("customerId") || "",
    type: q.get("type") || "",
    assignedRole: q.get("assignedRole") || "",
    assignedUserId: q.get("assignedUserId") || "",
    priority: q.get("priority") || "",
  };

  const todayStr = today();
  if (filter === "today") {
    filters.status = "open";
    filters.dueDate = todayStr;
  } else if (filter === "week") {
    filters.status = "open";
    filters.dueDateFrom = todayStr;
    filters.dueDateTo = addDays(todayStr, 6);
  } else if (filter === "overdue") {
    filters.status = "open";
    filters.dueBefore = todayStr;
  } else if (filter === "done") {
    filters.status = "done";
  } else if (filter === "open") {
    filters.status = "open";
  }

  filters = scopeTaskFilters(filters, session, currentUser);
  sendJson(ctx.res, 200, taskRepo.findPage(filters, q.get("page"), q.get("pageSize"), q.get("focus")), ctx.req);
});

router.add("POST", "/tasks", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;

  const body = await readJson(ctx.req);
  const err = validateTaskCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const refErr = validateTaskRefs(body);
  if (refErr) return sendJson(ctx.res, 400, { error: "bad_request", message: refErr }, ctx.req);

  const newTask = taskRepo.create({
    id: "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    status: "open",
    completedAt: "",
    ...body,
  });
  recordActivity({
    type: "新建任务",
    customerId: newTask.customerId,
    actor: actorName(session.userId),
    content: `新建任务：${newTask.title}`,
  });
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "task.create",
    target: newTask.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 201, { ok: true, task: newTask }, ctx.req);
});

router.add("POST", "/tasks/:id/complete", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;

  const task = taskRepo.findById(ctx.params.id);
  if (!task) return sendJson(ctx.res, 404, { error: "not_found", message: "任务不存在" }, ctx.req);

  // 数据级权限：therapist 只能完成分配给自己的任务
  const currentUser = userRepo.findById(session.userId);
  if (currentUser && currentUser.role === "therapist" && task.assignedUserId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权操作此任务" }, ctx.req);
  }

  const body = await readJson(ctx.req);
  const updated = taskRepo.update(ctx.params.id, {
    status: "done",
    completedAt: new Date().toISOString(),
    note: body.note ? String(body.note).slice(0, 4000) : task.note,
  });
  recordActivity({
    type: "任务完成",
    customerId: task.customerId,
    actor: actorName(session.userId),
    content: `完成任务：${task.title}`,
  });
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "task.complete",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 200, { ok: true, task: updated }, ctx.req);
});

router.add("GET", "/activities", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const currentUser = userRepo.findById(session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);

  const { getDb } = require("./lib/db");
  const db = getDb();
  let list = db.prepare("SELECT * FROM activities WHERE deleted_at IS NULL ORDER BY date DESC").all();

  // 数据级权限：therapist 只能看自己负责客户的活动
  if (currentUser.role === "therapist") {
    const myCustomerIds = customerRepo
      .findAll()
      .filter((c) => c.therapistId === session.userId)
      .map((c) => c.id);
    const myCustomerIdSet = new Set(myCustomerIds);
    list = list.filter((a) => !a.customer_id || myCustomerIdSet.has(a.customer_id));
  }

  // 映射字段名: actor -> userId, date -> timestamp
  list = list.map((a) => ({
    id: a.id,
    type: a.type,
    customerId: a.customer_id,
    actor: a.actor,
    date: a.date,
    content: a.content,
  }));

  sendJson(
    ctx.res,
    200,
    paginate(list, ctx.url.searchParams.get("page"), ctx.url.searchParams.get("pageSize")),
    ctx.req
  );
});

// ─── Operations status ───
router.add("GET", "/ops/status", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ops.view")) return;

  const user = userRepo.findById(session.userId);
  const includeAudit = user?.role === "owner";
  const payload = opsStatus.buildOpsStatus({ includeAudit });
  try {
    audit.record({
      userId: session.userId,
      action: "ops.status.read",
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: payload.ok ? "success" : "warning",
    });
  } catch (err) {
    log("warn", `Unable to write ops status audit event: ${err.message}`);
    payload.ok = false;
    payload.recommendations.unshift({
      severity: "warning",
      message: "无法写入运维状态审计记录，请检查 data/workspace/audit.log 权限。",
    });
    if (includeAudit && payload.audit) {
      payload.audit = { ...payload.audit, ok: false };
    }
  }
  sendJson(ctx.res, 200, payload, ctx.req);
});

// ─── PATCH endpoints ───
router.add("PATCH", "/customers/:id", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const body = await readJson(ctx.req);
  const err = validateCustomerPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const refErr = validateCustomerUserRefs(body);
  if (refErr) return sendJson(ctx.res, 400, { error: "bad_request", message: refErr }, ctx.req);

  const customer = customerRepo.findById(ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  // 数据级权限：therapist 只能修改自己负责的客户
  const currentUser = userRepo.findById(session.userId);
  if (!canPatchCustomer(session, currentUser, customer, body)) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权修改此客户" }, ctx.req);
  }

  // A changed qualitative assessment invalidates any previously imported numeric score.
  const patch =
    body.renewalIntent !== undefined && body.renewalIntent !== customer.renewalIntent && body.intentScore === undefined
      ? { ...body, intentScore: null }
      : body;
  const updated = customerRepo.update(ctx.params.id, patch);
  recordActivity({
    type: "客户资料更新",
    customerId: ctx.params.id,
    actor: actorName(session.userId),
    content: `更新了：${describeCustomerPatch(body)}`,
  });
  refreshWorkspaceMirror();
  audit.record({
    userId: session.userId,
    action: "customer.patch",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, customer: updated }, ctx.req);
});

router.add("PATCH", "/tasks/:id", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;
  const body = await readJson(ctx.req);
  const err = validateTaskPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const refErr = validateTaskRefs(body);
  if (refErr) return sendJson(ctx.res, 400, { error: "bad_request", message: refErr }, ctx.req);

  const task = taskRepo.findById(ctx.params.id);
  if (!task) return sendJson(ctx.res, 404, { error: "not_found", message: "任务不存在" }, ctx.req);

  // 数据级权限：therapist 只能修改分配给自己的任务
  const currentUser = userRepo.findById(session.userId);
  if (currentUser && currentUser.role === "therapist" && task.assignedUserId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权修改此任务" }, ctx.req);
  }

  const updated = taskRepo.update(ctx.params.id, body);
  refreshWorkspaceMirror();
  audit.record({
    userId: session.userId,
    action: "task.patch",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, task: updated }, ctx.req);
});

router.add("DELETE", "/customers/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "customer_pool.manage")) return;

  const customer = customerRepo.findById(ctx.params.id);
  if (!customer) {
    return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);
  }

  // 数据级权限：therapist 只能删除自己负责的客户
  const currentUser = userRepo.findById(session.userId);
  if (currentUser && currentUser.role === "therapist" && customer.therapistId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权删除此客户" }, ctx.req);
  }

  customerRepo.softDelete(ctx.params.id);
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "customer.delete",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, deleted: customer }, ctx.req);
});

router.add("DELETE", "/tasks/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;

  const task = taskRepo.findById(ctx.params.id);
  if (!task) {
    return sendJson(ctx.res, 404, { error: "not_found", message: "任务不存在" }, ctx.req);
  }

  // 数据级权限：therapist 只能删除分配给自己的任务
  const currentUser = userRepo.findById(session.userId);
  if (currentUser && currentUser.role === "therapist" && task.assignedUserId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权删除此任务" }, ctx.req);
  }

  taskRepo.softDelete(ctx.params.id);
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "task.delete",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, deleted: task }, ctx.req);
});

router.add("PATCH", "/workspace/meta", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "sync.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateMetaPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  const { getDb } = require("./lib/db");
  const updateStmt = getDb().prepare(
    "INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))"
  );

  // 更新每个 meta 字段
  for (const [key, value] of Object.entries(body)) {
    updateStmt.run(key, String(value));
  }
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "workspace.meta.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, meta: body }, ctx.req);
});

router.add("PATCH", "/workspace/ai", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ai.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateAiPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  const { getDb } = require("./lib/db");
  const updateStmt = getDb().prepare(
    "INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))"
  );

  // 加密 API Key
  if (body.apiKey && !enc.isEncrypted(body.apiKey)) {
    try {
      body.apiKey = enc.encrypt(body.apiKey);
    } catch (err) {
      if (encryptionKeyMissing(ctx, err)) return;
      throw err;
    }
  }

  // 更新每个 AI 配置字段
  if (body.enabled !== undefined) updateStmt.run("ai_enabled", body.enabled ? "1" : "0");
  if (body.provider !== undefined) updateStmt.run("ai_provider", body.provider);
  if (body.baseUrl !== undefined) updateStmt.run("ai_baseUrl", body.baseUrl);
  if (body.model !== undefined) updateStmt.run("ai_model", body.model);
  if (body.apiKey !== undefined) updateStmt.run("ai_apiKey", body.apiKey);
  if (body.temperature !== undefined) updateStmt.run("ai_temperature", String(body.temperature));
  if (body.lastCheckedAt !== undefined) updateStmt.run("ai_lastCheckedAt", body.lastCheckedAt);
  refreshWorkspaceMirror();

  audit.record({
    userId: session.userId,
    action: "workspace.ai.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  // 返回时屏蔽 API Key
  const responseBody = { ...body };
  if (responseBody.apiKey) {
    responseBody.apiKey = enc.mask(responseBody.apiKey);
  }
  sendJson(ctx.res, 200, { ok: true, ai: responseBody }, ctx.req);
});

router.add("PATCH", "/workspace/permissions", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "permissions.manage")) return;
  const body = await readJson(ctx.req);
  const permissions = body && body.permissions ? body.permissions : body;
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "permissions 必须是对象" }, ctx.req);
  }
  for (const [role, list] of Object.entries(permissions)) {
    if (!["owner", "operations", "therapist"].includes(role) || !Array.isArray(list)) {
      return sendJson(ctx.res, 400, { error: "bad_request", message: "permissions 格式错误" }, ctx.req);
    }
    if (!list.every((item) => typeof item === "string")) {
      return sendJson(ctx.res, 400, { error: "bad_request", message: "permissions 只能包含字符串" }, ctx.req);
    }
  }

  const { getDb } = require("./lib/db");
  getDb()
    .prepare("INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))")
    .run("permissions", JSON.stringify(permissions));
  const onboarding = invalidatePermissionReview();

  audit.record({
    userId: session.userId,
    action: "workspace.permissions.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, permissions, onboarding }, ctx.req);
});

router.add("PATCH", "/workspace/onboarding", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "permissions.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateOnboardingPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  const onboarding = patchOnboarding(body);

  audit.record({
    userId: session.userId,
    action: "workspace.onboarding.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, onboarding }, ctx.req);
});

// ─── AI proxy (key stays server-side) ───
function getAiConfig() {
  const { getDb } = require("./lib/db");
  const db = getDb();
  const stmt = db.prepare("SELECT key, value FROM workspace_meta WHERE key LIKE 'ai_%'");
  const rows = stmt.all();
  const config = {};
  for (const row of rows) {
    const key = row.key.replace("ai_", "");
    config[key] = row.value;
  }
  // 转换类型
  if (config.enabled !== undefined) config.enabled = config.enabled === "true" || config.enabled === "1";
  if (config.temperature !== undefined) config.temperature = parseFloat(config.temperature);
  return config;
}

async function callAi(ctx, mode, customer) {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ai.generate")) return;
  const aiConfig = getAiConfig();
  try {
    const text = customer
      ? await aiProxy.generateForCustomer(aiConfig, customer, mode)
      : await aiProxy.testConnection(aiConfig);
    audit.record({
      userId: session.userId,
      action: customer ? `ai.generate.${mode}` : "ai.test",
      target: customer ? customer.id : null,
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "success",
    });
    sendJson(ctx.res, 200, { ok: true, content: text }, ctx.req);
  } catch (err) {
    audit.record({
      userId: session.userId,
      action: customer ? `ai.generate.${mode}.fail` : "ai.test.fail",
      target: customer ? customer.id : null,
      ip: ctx.ip,
      userAgent: ctx.req.headers["user-agent"],
      result: "fail",
      detail: err.code || "error",
    });
    if (err.code === "ai_not_configured") {
      return sendJson(ctx.res, 400, { error: "ai_not_configured", message: "AI 未配置或未启用" }, ctx.req);
    }
    if (err.code === "bad_mode") {
      return sendJson(ctx.res, 400, { error: "bad_mode", message: "未知 AI 模式" }, ctx.req);
    }
    return sendJson(
      ctx.res,
      502,
      { error: "ai_upstream_error", message: "上游 AI 服务错误", status: err.status || 0 },
      ctx.req
    );
  }
}

router.add("POST", "/ai/test", async (ctx) => {
  await callAi(ctx, null, null);
});

router.add("POST", "/customers/:id/ai/:mode", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ai.generate")) return;

  const customer = customerRepo.findById(ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  // 非 owner 只能访问自己负责的客户，防止跨客户 IDOR
  const caller = userRepo.findById(session.userId);
  if (caller && caller.role !== "owner") {
    const owned = customer.therapistId === session.userId || customer.operationsOwnerId === session.userId;
    if (!owned) return sendJson(ctx.res, 403, { error: "forbidden", message: "无权访问该客户" }, ctx.req);
  }

  const mode = ctx.params.mode;
  if (!["insight", "memberMessage", "teamPlan"].includes(mode)) {
    return sendJson(ctx.res, 400, { error: "bad_mode", message: "未知 AI 模式" }, ctx.req);
  }
  await callAi(ctx, mode, customer);
});

// ─── Audit (owner only) ───
router.add("GET", "/audit", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const user = userRepo.findById(session.userId);
  if (!user || user.role !== "owner") {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "仅门店老板可查看审计日志" }, ctx.req);
  }
  const q = ctx.url.searchParams;
  try {
    sendJson(
      ctx.res,
      200,
      audit.paginate(q.get("page"), q.get("pageSize"), {
        action: q.get("action") || "",
        userId: q.get("userId") || "",
        result: q.get("result") || "",
        from: q.get("from") || "",
        to: q.get("to") || "",
      }),
      ctx.req
    );
  } catch (err) {
    if (err && err.code === "bad_audit_query") {
      return sendJson(ctx.res, 400, { error: "bad_request", message: err.message }, ctx.req);
    }
    throw err;
  }
});

// ─── Startup ───
async function initialize() {
  // 1. 初始化数据库和运行迁移
  const db = require("./lib/db");
  const migrations = require("./lib/migrations");
  db.init();
  migrations.runMigrations();
  log("info", "Database initialized and migrations applied");

  // 2. 加载 workspace。SQLite 是主数据源；JSON 只作为镜像/导入导出兼容。
  store.load();
  const ws = store.get();

  // 3. 迁移明文密码
  const migrated = await auth.migratePasswords(ws.users || []);
  if (migrated) {
    store.set(ws);
    store.flush();
    log("info", "Migrated plaintext passwords to bcrypt hashes");
  }

  // 4. 启动时把当前 SQLite 快照刷新到 JSON 镜像，保证 legacy /workspace 一致。
  refreshWorkspaceMirror();
  log("info", "Workspace loaded from SQLite and JSON mirror refreshed");

  return router.handle;
}

async function boot() {
  const server = http.createServer(await initialize());

  function shutdown() {
    log("info", "Shutting down...");
    store.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  server.listen(PORT, HOST, () => {
    log("info", `rehab-scrm-backend running at http://${HOST}:${PORT}`);
  });
}

module.exports = { initialize };
if (require.main === module)
  boot().catch((err) => {
    log("error", `Boot failed: ${err.message}`);
    process.exit(1);
  });
