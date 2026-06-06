const fs = require("fs");
const path = require("path");
const { isEncrypted } = require("./crypto");
const { maskDiagnosticText } = require("./diagnostics");
const {
  VALID_ROLE_IDS,
  VALID_PERMISSION_IDS,
  OWNER_REQUIRED_PERMISSION_IDS,
  HIGH_RISK_NON_OWNER_PERMISSION_IDS,
} = require("./permissions");

const MiB = 1024 * 1024;
const LOG_WARNING_MIB = 500;
const LOG_CRITICAL_MIB = 2048;
const AUDIT_WARNING_MIB = 50;
const AUDIT_CRITICAL_MIB = 200;
const DEFAULT_VOLUME_THRESHOLDS = {
  customers: 20_000,
  tasks: 50_000,
  activities: 100_000,
  deletedRows: 50_000,
};

const VALID_ROLES = new Set(VALID_ROLE_IDS);
const OWNER_REQUIRED_PERMISSIONS = new Set(OWNER_REQUIRED_PERMISSION_IDS);
const HIGH_RISK_NON_OWNER_PERMISSIONS = new Set(HIGH_RISK_NON_OWNER_PERMISSION_IDS);
const VALID_PERMISSIONS = new Set(VALID_PERMISSION_IDS);

function count(db, sql, params = []) {
  return Number(db.prepare(sql).get(...params)?.count || 0);
}

function tableColumns(db, table) {
  return new Set(
    db
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((column) => column.name)
  );
}

function safeJson(value) {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch {
    return { ok: false, value: null };
  }
}

function formatMiB(bytes) {
  return Number((bytes / MiB).toFixed(1));
}

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += dirSizeBytes(file);
      else if (entry.isFile()) total += fs.statSync(file).size;
    } catch {
      /* ignore files that rotate while status is collected */
    }
  }
  return total;
}

function fileSizeBytes(file) {
  try {
    return fs.existsSync(file) ? fs.statSync(file).size : 0;
  } catch {
    return 0;
  }
}

function statusFromCount(countValue, severity) {
  if (countValue <= 0) return "healthy";
  return severity === "critical" ? "critical" : "warning";
}

function makeCheck({ id, label, severity = "warning", count: countValue, summary, recommendation, meta }) {
  return {
    id,
    label,
    status: statusFromCount(countValue, severity),
    severity,
    count: countValue,
    summary,
    recommendation,
    ...(meta ? { meta } : {}),
  };
}

function makeNotCheckedCheck({ id, label, summary, recommendation, meta }) {
  return {
    id,
    label,
    status: "not_checked",
    severity: "info",
    count: 0,
    summary,
    recommendation,
    ...(meta ? { meta } : {}),
  };
}

function ownerAccountCheck(db) {
  const owners = count(db, "SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL AND role = 'owner'");
  const issueCount = owners === 0 || owners > 2 ? 1 : 0;
  return makeCheck({
    id: "ownerAccounts",
    label: "Owner 账号",
    severity: owners === 0 ? "critical" : "warning",
    count: issueCount,
    summary:
      owners === 0
        ? "当前没有可用 owner 账号。"
        : owners > 2
          ? `当前有 ${owners} 个 owner 账号，高于建议数量。`
          : `当前有 ${owners} 个 owner 账号，数量正常。`,
    recommendation:
      owners === 0
        ? "立即创建或恢复 owner 账号，否则无法完成权限、审计和系统配置交接。"
        : "企业交付建议只保留 1-2 个 owner 账号，其余人员通过角色权限授权。",
    meta: { owners },
  });
}

function accountLoginObservabilityCheck(db) {
  const columns = tableColumns(db, "users");
  if (!columns.has("last_login_at")) {
    return makeNotCheckedCheck({
      id: "accountLoginObservability",
      label: "账号登录可观测性",
      summary: "当前 schema 未记录 last_login_at，无法判断长期未登录或从未登录账号。",
      recommendation: "交付时请结合审计日志抽查登录记录；后续可增加 last_login_at 字段做账号生命周期巡检。",
    });
  }

  const staleBefore = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const neverLoggedIn = count(
    db,
    "SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL AND NULLIF(TRIM(COALESCE(last_login_at, '')), '') IS NULL"
  );
  const stale = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM users
      WHERE deleted_at IS NULL
        AND NULLIF(TRIM(COALESCE(last_login_at, '')), '') IS NOT NULL
        AND last_login_at < ?
    `,
    [staleBefore]
  );
  const total = neverLoggedIn + stale;
  return makeCheck({
    id: "accountLoginObservability",
    label: "账号登录新鲜度",
    count: total,
    summary: total ? `${neverLoggedIn} 个账号从未登录，${stale} 个账号 90 天未登录。` : "账号登录新鲜度正常。",
    recommendation: "停用不再使用的账号，或要求交付负责人确认账号归属。",
    meta: { neverLoggedIn, stale, staleDays: 90 },
  });
}

function passwordStorageCheck(db) {
  let missing = 0;
  let nonBcrypt = 0;
  let weakCost = 0;
  const rows = db.prepare("SELECT password FROM users WHERE deleted_at IS NULL").iterate();
  for (const row of rows) {
    const password = String(row.password || "");
    if (!password.trim()) {
      missing += 1;
      continue;
    }
    const match = password.match(/^\$2[aby]\$(\d{2})\$/);
    if (!match) {
      nonBcrypt += 1;
      continue;
    }
    if (Number(match[1]) < 10) weakCost += 1;
  }
  const total = missing + nonBcrypt + weakCost;
  return makeCheck({
    id: "passwordStorage",
    label: "密码存储",
    severity: "critical",
    count: total,
    summary: total
      ? `${missing} 个账号缺少密码，${nonBcrypt} 个账号密码不是 bcrypt 哈希，${weakCost} 个账号 bcrypt cost 低于 10。`
      : "账号密码均以 bcrypt 哈希保存，基础存储形态正常。",
    recommendation: "交付前请重置异常账号密码，并确认初始化管理员和后续新增账号都已完成哈希迁移。",
    meta: { missing, nonBcrypt, weakCost },
  });
}

function orphanTaskCheck(db) {
  const taskCount = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM tasks t
      LEFT JOIN customers c ON c.id = t.customer_id AND c.deleted_at IS NULL
      WHERE t.deleted_at IS NULL
        AND NULLIF(TRIM(t.customer_id), '') IS NOT NULL
        AND c.id IS NULL
    `
  );
  return makeCheck({
    id: "orphanTasks",
    label: "孤儿任务",
    count: taskCount,
    summary: taskCount ? `${taskCount} 个未删除任务引用了不存在或已停用的客户。` : "未发现孤儿任务。",
    recommendation: "清理这些任务，或重新绑定到有效客户后再交付使用。",
  });
}

function taskAssigneeCheck(db) {
  const invalid = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assigned_user_id AND u.deleted_at IS NULL
      WHERE t.deleted_at IS NULL
        AND NULLIF(TRIM(t.assigned_user_id), '') IS NOT NULL
        AND u.id IS NULL
    `
  );
  const roleMismatch = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM tasks t
      JOIN users u ON u.id = t.assigned_user_id AND u.deleted_at IS NULL
      WHERE t.deleted_at IS NULL
        AND NULLIF(TRIM(t.assigned_user_id), '') IS NOT NULL
        AND NULLIF(TRIM(t.assigned_role), '') IS NOT NULL
        AND t.assigned_role != u.role
    `
  );
  const total = invalid + roleMismatch;
  return makeCheck({
    id: "taskAssignees",
    label: "任务指派",
    count: total,
    summary: total ? `${invalid} 个任务指派用户失效，${roleMismatch} 个任务指派角色不匹配。` : "任务指派引用正常。",
    recommendation: "重新分配异常任务，避免待办无法进入正确人员工作台。",
    meta: { invalid, roleMismatch },
  });
}

function customerOwnerCheck(db) {
  const missing = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM customers
      WHERE deleted_at IS NULL
        AND NULLIF(TRIM(COALESCE(operations_owner_id, '')), '') IS NULL
    `
  );
  const invalid = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM customers c
      LEFT JOIN users u ON u.id = c.operations_owner_id AND u.deleted_at IS NULL
      WHERE c.deleted_at IS NULL
        AND NULLIF(TRIM(c.operations_owner_id), '') IS NOT NULL
        AND u.id IS NULL
    `
  );
  const roleMismatch = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM customers c
      JOIN users u ON u.id = c.operations_owner_id AND u.deleted_at IS NULL
      WHERE c.deleted_at IS NULL
        AND NULLIF(TRIM(c.operations_owner_id), '') IS NOT NULL
        AND u.role NOT IN ('owner', 'operations')
    `
  );
  const total = missing + invalid + roleMismatch;
  return makeCheck({
    id: "customerOwners",
    label: "客户负责人",
    count: total,
    summary: total
      ? `${missing} 个客户未分配运营负责人，${invalid} 个负责人引用失效，${roleMismatch} 个负责人角色异常。`
      : "客户运营负责人引用正常。",
    recommendation: "在客户池中补齐运营负责人，并处理已停用或角色不匹配的账号引用。",
    meta: { missing, invalid, roleMismatch },
  });
}

function activityReferenceCheck(db) {
  const invalid = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM activities a
      LEFT JOIN customers c ON c.id = a.customer_id AND c.deleted_at IS NULL
      WHERE a.deleted_at IS NULL
        AND NULLIF(TRIM(a.customer_id), '') IS NOT NULL
        AND c.id IS NULL
    `
  );
  return makeCheck({
    id: "activityReferences",
    label: "活动记录引用",
    count: invalid,
    summary: invalid ? `${invalid} 条活动记录引用了不存在或已停用的客户。` : "活动记录客户引用正常。",
    recommendation: "保留审计意义时可归档异常活动；需要业务追溯时先恢复或重绑定客户。",
    meta: { invalid },
  });
}

function therapistReferenceCheck(db) {
  const invalidCustomers = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM customers c
      LEFT JOIN users u ON u.id = c.therapist_id AND u.deleted_at IS NULL
      WHERE c.deleted_at IS NULL
        AND NULLIF(TRIM(c.therapist_id), '') IS NOT NULL
        AND (u.id IS NULL OR u.role != 'therapist')
    `
  );
  const invalidTasks = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assigned_user_id AND u.deleted_at IS NULL
      WHERE t.deleted_at IS NULL
        AND t.assigned_role = 'therapist'
        AND NULLIF(TRIM(t.assigned_user_id), '') IS NOT NULL
        AND (u.id IS NULL OR u.role != 'therapist')
    `
  );
  const total = invalidCustomers + invalidTasks;
  return makeCheck({
    id: "therapistReferences",
    label: "治疗师引用",
    count: total,
    summary: total
      ? `${invalidCustomers} 个客户治疗师引用异常，${invalidTasks} 个治疗师任务指派异常。`
      : "治疗师引用正常。",
    recommendation: "重新分配客户治疗师和治疗师任务，避免治疗排程丢失责任人。",
    meta: { invalidCustomers, invalidTasks },
  });
}

function permissionAnomalyCheck(db) {
  const permissionsRow = db.prepare("SELECT value FROM workspace_meta WHERE key = 'permissions'").get();
  const parsed = safeJson(permissionsRow?.value || "");
  const invalidUserRoles = count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM users
      WHERE deleted_at IS NULL
        AND role NOT IN ('owner', 'operations', 'therapist')
    `
  );

  if (!parsed.ok) {
    return makeCheck({
      id: "permissionAnomalies",
      label: "权限角色",
      severity: "critical",
      count: invalidUserRoles + 1,
      summary: `权限矩阵 JSON 损坏；另有 ${invalidUserRoles} 个用户角色不在标准角色内。`,
      recommendation: "立即恢复权限矩阵配置，再检查异常用户角色。",
      meta: {
        invalidUserRoles,
        invalidRoleKeys: 0,
        nonArrayRoles: 0,
        unknownPermissions: 0,
        missingOwnerRequired: 0,
        highRiskNonOwner: 0,
        duplicatePermissions: 0,
      },
    });
  }

  const permissions =
    parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value) ? parsed.value : {};
  const roles = Object.keys(permissions);
  const invalidRoleKeys = roles.filter((role) => !VALID_ROLES.has(role)).length;
  const nonArrayRoles = roles.filter((role) => !Array.isArray(permissions[role])).length;
  let unknownPermissions = 0;
  let highRiskNonOwner = 0;
  let duplicatePermissions = 0;
  for (const role of roles) {
    if (!Array.isArray(permissions[role])) continue;
    const rolePermissions = permissions[role];
    unknownPermissions += rolePermissions.filter((perm) => !VALID_PERMISSIONS.has(perm)).length;
    duplicatePermissions += rolePermissions.length - new Set(rolePermissions).size;
    if (role !== "owner") {
      highRiskNonOwner += rolePermissions.filter((perm) => HIGH_RISK_NON_OWNER_PERMISSIONS.has(perm)).length;
    }
  }
  const ownerPermissions = Array.isArray(permissions.owner) ? permissions.owner : [];
  const missingOwnerRequired = [...OWNER_REQUIRED_PERMISSIONS].filter(
    (perm) => !ownerPermissions.includes(perm)
  ).length;
  const missingStandardRoles = [...VALID_ROLES].filter(
    (role) => !Object.prototype.hasOwnProperty.call(permissions, role)
  );
  const total =
    invalidUserRoles +
    invalidRoleKeys +
    nonArrayRoles +
    unknownPermissions +
    missingStandardRoles.length +
    missingOwnerRequired +
    highRiskNonOwner +
    duplicatePermissions;
  return makeCheck({
    id: "permissionAnomalies",
    label: "权限角色",
    count: total,
    summary: total
      ? `${invalidUserRoles} 个用户角色异常，${invalidRoleKeys} 个未知权限角色，${unknownPermissions} 个未知权限项，${duplicatePermissions} 个重复权限项，缺少 ${missingStandardRoles.length} 个标准角色，owner 缺少 ${missingOwnerRequired} 个关键权限，非 owner 有 ${highRiskNonOwner} 个高风险授权。`
      : "权限角色和权限项均在标准目录内。",
    recommendation: "通过系统设置重新保存角色权限，并确认 owner、operations、therapist 三类角色完整存在。",
    meta: {
      invalidUserRoles,
      invalidRoleKeys,
      nonArrayRoles,
      unknownPermissions,
      missingStandardRoles: missingStandardRoles.length,
      missingOwnerRequired,
      highRiskNonOwner,
      duplicatePermissions,
    },
  });
}

function jsonFieldCheck(db) {
  const fieldCounts = { customerTags: 0, customerAi: 0, customerFollowups: 0, permissions: 0, onboarding: 0 };
  const rows = db.prepare("SELECT tags, ai, followups FROM customers WHERE deleted_at IS NULL").iterate();
  for (const row of rows) {
    if (!safeJson(row.tags).ok) fieldCounts.customerTags += 1;
    if (!safeJson(row.ai).ok) fieldCounts.customerAi += 1;
    if (!safeJson(row.followups).ok) fieldCounts.customerFollowups += 1;
  }
  const metaRows = db.prepare("SELECT key, value FROM workspace_meta WHERE key IN ('permissions', 'onboarding')").all();
  for (const row of metaRows) {
    if (!safeJson(row.value).ok) fieldCounts[row.key] += 1;
  }
  const total = Object.values(fieldCounts).reduce((sum, value) => sum + value, 0);
  return makeCheck({
    id: "jsonFields",
    label: "JSON 字段",
    severity: "critical",
    count: total,
    summary: total ? `${total} 处 JSON 字段无法解析。` : "客户与系统 JSON 字段均可解析。",
    recommendation: "先备份数据库，再用最近一次正常备份或人工校正修复损坏 JSON 字段。",
    meta: fieldCounts,
  });
}

function aiConfigCheck(db) {
  const rows = db
    .prepare(
      "SELECT key, value FROM workspace_meta WHERE key IN ('ai_enabled', 'ai_baseUrl', 'ai_model', 'ai_apiKey', 'ai_temperature')"
    )
    .all();
  const meta = Object.fromEntries(rows.map((row) => [row.key, row.value || ""]));
  const enabled = meta.ai_enabled === "1" || meta.ai_enabled === "true";
  const missingBaseUrl = enabled && !String(meta.ai_baseUrl || "").trim();
  const missingModel = enabled && !String(meta.ai_model || "").trim();
  const apiKeyValue = String(meta.ai_apiKey || "").trim();
  const missingKey = enabled && !apiKeyValue;
  const plaintextKey = enabled && Boolean(apiKeyValue) && !isEncrypted(apiKeyValue);
  const temperature = Number(meta.ai_temperature || 0.4);
  const invalidTemperature = !Number.isFinite(temperature) || temperature < 0 || temperature > 1;
  const total =
    Number(missingBaseUrl) +
    Number(missingModel) +
    Number(missingKey) +
    Number(plaintextKey) +
    Number(invalidTemperature);
  return makeCheck({
    id: "aiConfig",
    label: "AI 配置完整性",
    count: total,
    summary: total
      ? `AI 已启用但存在 ${total} 个配置问题。`
      : enabled
        ? "AI 已启用，基础配置字段完整。"
        : "AI 未启用，配置完整性不作为上线阻断项。",
    recommendation: "启用 AI 前请确认 Base URL、模型、API Key 加密状态和温度范围；诊断不会输出 AI Key 明文。",
    meta: { enabled, missingBaseUrl, missingModel, missingKey, plaintextKey, invalidTemperature },
  });
}

function onboardingCheck(db) {
  const row = db.prepare("SELECT value FROM workspace_meta WHERE key = 'onboarding'").get();
  const parsed = safeJson(row?.value || "");
  if (!parsed.ok) {
    return makeCheck({
      id: "onboarding",
      label: "交付确认状态",
      severity: "critical",
      count: 1,
      summary: "onboarding JSON 损坏，无法判断基础配置确认状态。",
      recommendation: "先修复 onboarding 配置，再重新完成角色权限确认和基础配置向导。",
    });
  }
  const onboarding = parsed.value && typeof parsed.value === "object" ? parsed.value : {};
  const permissionsReviewedAt = Date.parse(onboarding.permissionsReviewedAt || "");
  const permissionsChangedAt = Date.parse(onboarding.permissionsChangedAt || "");
  const permissionUnreviewed =
    !Number.isFinite(permissionsReviewedAt) ||
    (Number.isFinite(permissionsChangedAt) && permissionsChangedAt > permissionsReviewedAt);
  const completed = Boolean(onboarding.completedAt);
  const total = Number(permissionUnreviewed) + Number(!completed);
  return makeCheck({
    id: "onboarding",
    label: "交付确认状态",
    count: total,
    summary: total
      ? `${permissionUnreviewed ? "角色权限尚未确认或确认已过期；" : ""}${!completed ? "基础配置向导尚未完成。" : ""}`
      : "基础配置和角色权限确认已完成。",
    recommendation: "交付前请由 owner 完成基础配置向导，并在权限变更后重新确认角色权限。",
    meta: { permissionUnreviewed, completed },
  });
}

function tableVolumeCheck(db, options = {}) {
  const thresholds = { ...DEFAULT_VOLUME_THRESHOLDS, ...(options.volumeThresholds || {}) };
  const activeCustomers = count(db, "SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NULL");
  const activeTasks = count(db, "SELECT COUNT(*) AS count FROM tasks WHERE deleted_at IS NULL");
  const activities = count(db, "SELECT COUNT(*) AS count FROM activities WHERE deleted_at IS NULL");
  const deletedRows =
    count(db, "SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NOT NULL") +
    count(db, "SELECT COUNT(*) AS count FROM tasks WHERE deleted_at IS NOT NULL") +
    count(db, "SELECT COUNT(*) AS count FROM activities WHERE deleted_at IS NOT NULL");
  const overThreshold = [
    activeCustomers > thresholds.customers,
    activeTasks > thresholds.tasks,
    activities > thresholds.activities,
    deletedRows > thresholds.deletedRows,
  ].filter(Boolean).length;

  return makeCheck({
    id: "tableVolume",
    label: "业务数据容量",
    count: overThreshold,
    summary: overThreshold
      ? `当前客户 ${activeCustomers}、任务 ${activeTasks}、活动 ${activities}、软删除记录 ${deletedRows}，有 ${overThreshold} 项超过单机巡检阈值。`
      : `当前客户 ${activeCustomers}、任务 ${activeTasks}、活动 ${activities}、软删除记录 ${deletedRows}，处于单机巡检阈值内。`,
    recommendation:
      "定期归档旧活动和软删除记录；数据量持续接近阈值时，先评估查询性能、备份耗时和恢复演练结果，再规划更高规格主机或下一阶段架构升级。",
    meta: {
      activeCustomers,
      activeTasks,
      activities,
      deletedRows,
      thresholds,
    },
  });
}

function logAuditCheck(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, "..", "data");
  const logDir = options.logDir || process.env.LOG_DIR || path.join(dataDir, "logs");
  const auditFile = options.auditFile || path.join(dataDir, "audit.log");
  const logBytes = dirSizeBytes(logDir);
  const auditBytes = fileSizeBytes(auditFile);
  const logMiB = formatMiB(logBytes);
  const auditMiB = formatMiB(auditBytes);
  const logRisk = logMiB >= LOG_CRITICAL_MIB ? 2 : logMiB >= LOG_WARNING_MIB ? 1 : 0;
  const auditRisk = auditMiB >= AUDIT_CRITICAL_MIB ? 2 : auditMiB >= AUDIT_WARNING_MIB ? 1 : 0;
  const countValue = Number(logRisk > 0) + Number(auditRisk > 0);
  const severity = logRisk === 2 || auditRisk === 2 ? "critical" : "warning";
  return makeCheck({
    id: "logAuditSize",
    label: "日志与审计容量",
    severity,
    count: countValue,
    summary: countValue
      ? `服务日志约 ${logMiB} MiB，审计日志约 ${auditMiB} MiB，存在容量增长风险。`
      : `服务日志约 ${logMiB} MiB，审计日志约 ${auditMiB} MiB，容量正常。`,
    recommendation: "确认日志轮转、备份和归档策略，避免 data 分区被日志或审计记录占满。",
    meta: { logMiB, auditMiB },
  });
}

function notCheckedDataQualityStatus(reason) {
  return {
    ok: false,
    status: "not_checked",
    issueCount: 0,
    checkedAt: new Date().toISOString(),
    totals: { users: null, customers: null, tasks: null, activities: null },
    severityCounts: { critical: 0, warning: 0, healthy: 0, notChecked: 1 },
    checks: [
      {
        id: "dataQualityUnavailable",
        label: "数据质量",
        status: "not_checked",
        severity: "warning",
        count: 0,
        summary: maskDiagnosticText(reason),
        recommendation: "安装后端依赖或在后端容器内运行状态检查。",
      },
    ],
  };
}

function severityCounts(checks) {
  return checks.reduce(
    (counts, check) => {
      if (check.status === "critical") counts.critical += 1;
      else if (check.status === "warning") counts.warning += 1;
      else if (check.status === "not_checked") counts.notChecked += 1;
      else counts.healthy += 1;
      return counts;
    },
    { critical: 0, warning: 0, healthy: 0, notChecked: 0 }
  );
}

function buildDataQualityStatus(db, options = {}) {
  if (!db) return notCheckedDataQualityStatus("SQLite 数据库不可用，未执行数据质量检查。");

  try {
    const checks = [
      ownerAccountCheck(db),
      accountLoginObservabilityCheck(db),
      passwordStorageCheck(db),
      orphanTaskCheck(db),
      taskAssigneeCheck(db),
      customerOwnerCheck(db),
      therapistReferenceCheck(db),
      activityReferenceCheck(db),
      permissionAnomalyCheck(db),
      jsonFieldCheck(db),
      aiConfigCheck(db),
      onboardingCheck(db),
      tableVolumeCheck(db, options),
      logAuditCheck(options),
    ];
    const issueCount = checks.reduce((sum, check) => sum + Number(check.count || 0), 0);
    const critical = checks.some((check) => check.status === "critical");
    const warning = checks.some((check) => check.status === "warning");
    const notChecked = checks.some((check) => check.status === "not_checked");
    return {
      ok: !critical && !warning && !notChecked,
      status: critical ? "critical" : warning || notChecked ? "warning" : "healthy",
      issueCount,
      checkedAt: new Date().toISOString(),
      severityCounts: severityCounts(checks),
      totals: {
        users: count(db, "SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL"),
        customers: count(db, "SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NULL"),
        tasks: count(db, "SELECT COUNT(*) AS count FROM tasks WHERE deleted_at IS NULL"),
        activities: count(db, "SELECT COUNT(*) AS count FROM activities WHERE deleted_at IS NULL"),
      },
      checks,
    };
  } catch (err) {
    return notCheckedDataQualityStatus(`数据质量检查失败：${maskDiagnosticText(err.message)}`);
  }
}

module.exports = {
  buildDataQualityStatus,
  notCheckedDataQualityStatus,
  maskSensitiveText: maskDiagnosticText,
};
