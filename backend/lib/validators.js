// 字段允许清单 + 类型/范围校验。所有 PATCH/SYNC 都走这里。
const STAGES = ["初诊建档", "适应期", "改善期", "巩固期", "续费沟通"];
const STATUSES = ["待跟进", "治疗中", "待续费", "高风险", "已预约"];
const ROLES = ["owner", "operations", "therapist"];
const PRIORITIES = ["critical", "high", "medium", "low"];
const TASK_STATUSES = ["open", "done"];
const ADHERENCES = ["高", "中", "低", ""];
const RENEWAL_INTENTS = ["", "未评估", "暂无意向", "观望中", "有意向", "高意向", "已续费", "已拒绝"];

const TEXT_SHORT = 128;
const TEXT_MED = 512;
const TEXT_LONG = 4000;

function isObject(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function isString(v, max = TEXT_MED) {
  return typeof v === "string" && v.length <= max;
}

function isNonEmptyString(v, max = TEXT_MED) {
  return typeof v === "string" && v.trim().length > 0 && v.length <= max;
}

function isInt(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

function isFiniteNumber(v, min, max) {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function isDateStr(v) {
  if (typeof v !== "string") return false;
  if (v === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(v)) return false;
  const d = new Date(v);
  return !isNaN(d.getTime());
}

function isStringArray(v, maxItems = 32, maxLen = TEXT_SHORT) {
  return Array.isArray(v) && v.length <= maxItems && v.every((x) => typeof x === "string" && x.length <= maxLen);
}

// ─── Login ───
function validateLogin(body) {
  if (!isObject(body)) return "请求体格式错误";
  const { account, password, workspaceCode, rememberDevice } = body;
  if (typeof account !== "string" || !account.trim()) return "账号不能为空";
  if (typeof password !== "string" || !password.trim()) return "密码不能为空";
  if (account.length > TEXT_SHORT) return "账号长度超限";
  if (password.length > TEXT_SHORT) return "密码长度超限";
  if (workspaceCode !== undefined && (typeof workspaceCode !== "string" || workspaceCode.length > TEXT_SHORT)) {
    return "门店编码格式错误";
  }
  if (rememberDevice !== undefined && typeof rememberDevice !== "boolean") {
    return "记住此设备格式错误";
  }
  return null;
}

// ─── Customer PATCH ───
const CUSTOMER_FIELDS = {
  name: (v) => (isNonEmptyString(v, TEXT_SHORT) ? null : "name 必须是非空字符串"),
  gender: (v) => (isString(v, 16) ? null : "gender 格式错误"),
  age: (v) => (isInt(v, 0, 130) ? null : "age 必须为 0-130 的整数"),
  phone: (v) => (isString(v, 32) ? null : "phone 长度超限"),
  source: (v) => (isString(v, TEXT_SHORT) ? null : "source 格式错误"),
  stage: (v) => (STAGES.includes(v) ? null : "stage 取值非法"),
  status: (v) => (STATUSES.includes(v) ? null : "status 取值非法"),
  riskLevel: (v) => (isInt(v, 1, 5) ? null : "riskLevel 必须为 1-5 的整数"),
  issue: (v) => (isString(v, TEXT_LONG) ? null : "issue 长度超限"),
  assessment: (v) => (isString(v, TEXT_LONG) ? null : "assessment 长度超限"),
  goal: (v) => (isString(v, TEXT_LONG) ? null : "goal 长度超限"),
  contraindications: (v) => (isString(v, TEXT_LONG) ? null : "contraindications 长度超限"),
  nextFollowupDate: (v) => (isDateStr(v) ? null : "nextFollowupDate 日期格式错误"),
  nextTreatmentDate: (v) => (isDateStr(v) ? null : "nextTreatmentDate 日期格式错误"),
  tags: (v) => (isStringArray(v) ? null : "tags 必须是字符串数组"),
  operationsOwnerId: (v) => (isString(v, TEXT_SHORT) ? null : "operationsOwnerId 格式错误"),
  therapistId: (v) => (isString(v, TEXT_SHORT) ? null : "therapistId 格式错误"),
  packageValue: (v) => (isFiniteNumber(v, 0, 1e9) ? null : "packageValue 必须是非负数"),
  expectedRenewalValue: (v) => (isFiniteNumber(v, 0, 1e9) ? null : "expectedRenewalValue 必须是非负数"),
  renewalIntent: (v) => (RENEWAL_INTENTS.includes(v) ? null : "renewalIntent 取值非法"),
  riskReason: (v) => (isString(v, TEXT_LONG) ? null : "riskReason 长度超限"),
  lastVisit: (v) => (isDateStr(v) ? null : "lastVisit 日期格式错误"),
  adherence: (v) => (ADHERENCES.includes(v) ? null : "adherence 取值非法"),
  intentScore: (v) => (isInt(v, 0, 100) ? null : "intentScore 必须为 0-100 的整数"),
  summary: (v) => (isString(v, TEXT_LONG) ? null : "summary 长度超限"),
  memberMessage: (v) => (isString(v, TEXT_LONG) ? null : "memberMessage 长度超限"),
  teamPlan: (v) => (isString(v, TEXT_LONG) ? null : "teamPlan 长度超限"),
  ai: (v) => (isObject(v) ? null : "ai 必须是对象"),
  followups: (v) => (Array.isArray(v) ? null : "followups 必须是数组"),
};

function validateCustomerPatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  const keys = Object.keys(body);
  if (keys.length === 0) return "没有要更新的字段";
  for (const key of keys) {
    if (!(key in CUSTOMER_FIELDS)) return `未知字段：${key}`;
    const err = CUSTOMER_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Customer CREATE ───
function validateCustomerCreate(body) {
  if (!isObject(body)) return "请求体格式错误";
  const { name, stage, status } = body;
  if (!isNonEmptyString(name, TEXT_SHORT)) return "name 必填且不能为空";
  if (!stage || !STAGES.includes(stage)) return "stage 必填且取值必须合法";
  if (!status || !STATUSES.includes(status)) return "status 必填且取值必须合法";

  // 验证其他可选字段
  for (const key of Object.keys(body)) {
    if (key === "id") continue; // id 由服务器生成
    if (!(key in CUSTOMER_FIELDS)) return `未知字段：${key}`;
    const err = CUSTOMER_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Task PATCH ───
const TASK_FIELDS = {
  customerId: (v) => (isString(v, TEXT_SHORT) ? null : "customerId 格式错误"),
  title: (v) => (isNonEmptyString(v, TEXT_MED) ? null : "title 不能为空"),
  type: (v) => (isString(v, TEXT_SHORT) ? null : "type 格式错误"),
  dueDate: (v) => (isDateStr(v) ? null : "dueDate 日期格式错误"),
  priority: (v) => (PRIORITIES.includes(v) ? null : "priority 取值非法"),
  status: (v) => (TASK_STATUSES.includes(v) ? null : "status 取值非法（仅 open/done）"),
  assignedRole: (v) => (ROLES.includes(v) ? null : "assignedRole 取值非法"),
  assignedUserId: (v) => (isString(v, TEXT_SHORT) ? null : "assignedUserId 格式错误"),
  note: (v) => (isString(v, TEXT_LONG) ? null : "note 长度超限"),
  completedAt: (v) => (isString(v, TEXT_SHORT) ? null : "completedAt 格式错误"),
  nextStep: (v) => (isString(v, TEXT_LONG) ? null : "nextStep 长度超限"),
  reason: (v) => (isString(v, TEXT_LONG) ? null : "reason 长度超限"),
};

function validateTaskPatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  const keys = Object.keys(body);
  if (keys.length === 0) return "没有要更新的字段";
  for (const key of keys) {
    if (!(key in TASK_FIELDS)) return `未知字段：${key}`;
    const err = TASK_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Task CREATE ───
function validateTaskCreate(body) {
  if (!isObject(body)) return "请求体格式错误";
  const { title, status } = body;
  if (!isNonEmptyString(title, TEXT_MED)) return "title 必填且不能为空";
  if (status && !TASK_STATUSES.includes(status)) return "status 取值非法（仅 open/done）";

  // 验证其他可选字段
  for (const key of Object.keys(body)) {
    if (key === "id") continue; // id 由服务器生成
    if (!(key in TASK_FIELDS)) return `未知字段：${key}`;
    const err = TASK_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Workspace meta PATCH ───
const META_FIELDS = {
  clinicName: (v) => (isString(v, TEXT_SHORT) ? null : "clinicName 长度超限"),
  branchName: (v) => (isString(v, TEXT_SHORT) ? null : "branchName 长度超限"),
  servicePhone: (v) => (isString(v, 32) ? null : "servicePhone 格式错误"),
  address: (v) => (isString(v, TEXT_MED) ? null : "address 长度超限"),
  lastSavedAt: (v) => (isString(v, TEXT_SHORT) ? null : "lastSavedAt 格式错误"),
};

function validateMetaPatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  const keys = Object.keys(body);
  if (keys.length === 0) return "没有要更新的字段";
  for (const key of keys) {
    if (!(key in META_FIELDS)) return `未知字段：${key}`;
    const err = META_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── AI config PATCH ───
const AI_FIELDS = {
  enabled: (v) => (typeof v === "boolean" ? null : "enabled 必须为布尔值"),
  baseUrl: (v) => {
    if (typeof v !== "string") return "baseUrl 格式错误";
    if (v.length > TEXT_MED) return "baseUrl 长度超限";
    if (v && !/^https?:\/\//i.test(v)) return "baseUrl 必须是 http(s) 链接";
    // 拒绝内网/回环地址，防止 SSRF 探测内网服务
    if (
      process.env.NODE_ENV !== "test" &&
      v &&
      /^https?:\/\/(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|::1|0\.0\.0\.0)/i.test(v)
    ) {
      return "baseUrl 不允许指向内网或回环地址";
    }
    return null;
  },
  model: (v) => (isString(v, TEXT_SHORT) ? null : "model 长度超限"),
  apiKey: (v) => (isString(v, 1024) ? null : "apiKey 长度超限"),
  temperature: (v) => (isFiniteNumber(v, 0, 2) ? null : "temperature 必须为 0-2 的数字"),
  lastCheckedAt: (v) => (isString(v, TEXT_SHORT) ? null : "lastCheckedAt 格式错误"),
};

function validateAiPatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  const keys = Object.keys(body);
  if (keys.length === 0) return "没有要更新的字段";
  for (const key of keys) {
    if (!(key in AI_FIELDS)) return `未知字段：${key}`;
    const err = AI_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Onboarding PATCH ───
const ONBOARDING_FIELDS = {
  permissionsReviewedAt: (v) => (isString(v, TEXT_SHORT) ? null : "permissionsReviewedAt 格式错误"),
  completedAt: (v) => (isString(v, TEXT_SHORT) ? null : "completedAt 格式错误"),
};

function validateOnboardingPatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  const keys = Object.keys(body);
  if (keys.length === 0) return "没有要更新的字段";
  for (const key of keys) {
    if (!(key in ONBOARDING_FIELDS)) return `未知字段：${key}`;
    const err = ONBOARDING_FIELDS[key](body[key]);
    if (err) return err;
  }
  return null;
}

// ─── Workspace sync ───
// 整体结构校验：拒绝非法 customers/tasks/users 数组，避免脏数据落盘。
function validateSync(body) {
  if (!isObject(body)) return "请求体格式错误";
  if (!isObject(body.workspace)) return "缺少 workspace 字段";
  const ws = body.workspace;

  if (ws.meta !== undefined && !isObject(ws.meta)) return "workspace.meta 必须是对象";
  if (ws.ai !== undefined && !isObject(ws.ai)) return "workspace.ai 必须是对象";
  if (ws.permissions !== undefined && !isObject(ws.permissions)) return "workspace.permissions 必须是对象";
  if (ws.onboarding !== undefined && !isObject(ws.onboarding)) return "workspace.onboarding 必须是对象";

  if (ws.users !== undefined) {
    if (!Array.isArray(ws.users)) return "workspace.users 必须是数组";
    for (const u of ws.users) {
      if (!isObject(u)) return "users 内含非法元素";
      if (typeof u.id !== "string" || !u.id) return "user.id 必填";
      if (typeof u.account !== "string" || !u.account) return "user.account 必填";
      if (u.role && !ROLES.includes(u.role)) return "user.role 取值非法";
    }
  }

  if (ws.customers !== undefined) {
    if (!Array.isArray(ws.customers)) return "workspace.customers 必须是数组";
    for (const c of ws.customers) {
      if (!isObject(c)) return "customers 内含非法元素";
      if (typeof c.id !== "string" || !c.id) return "customer.id 必填";
      if (c.stage && !STAGES.includes(c.stage)) return `customer.stage 取值非法：${c.stage}`;
      if (c.status && !STATUSES.includes(c.status)) return `customer.status 取值非法：${c.status}`;
      if (c.riskLevel !== undefined && !isInt(c.riskLevel, 1, 5)) return "customer.riskLevel 越界";
    }
  }

  if (ws.tasks !== undefined) {
    if (!Array.isArray(ws.tasks)) return "workspace.tasks 必须是数组";
    for (const t of ws.tasks) {
      if (!isObject(t)) return "tasks 内含非法元素";
      if (typeof t.id !== "string" || !t.id) return "task.id 必填";
      if (t.priority && !PRIORITIES.includes(t.priority)) return `task.priority 取值非法：${t.priority}`;
      if (t.status && !TASK_STATUSES.includes(t.status)) return `task.status 取值非法：${t.status}`;
      if (t.assignedRole && !ROLES.includes(t.assignedRole)) return `task.assignedRole 取值非法：${t.assignedRole}`;
    }
  }

  if (ws.activities !== undefined && !Array.isArray(ws.activities)) return "workspace.activities 必须是数组";

  return null;
}

// 兼容旧调用：通用的最小字段校验
function validatePatch(body) {
  if (!isObject(body)) return "请求体格式错误";
  if (Object.keys(body).length === 0) return "没有要更新的字段";
  return null;
}

// ─── User create / password change ───
function validateUserCreate(body) {
  if (!isObject(body)) return "请求体格式错误";
  const { name, account, password, role, title } = body;
  if (!isNonEmptyString(name, TEXT_SHORT)) return "name 不能为空";
  if (!isNonEmptyString(account, TEXT_SHORT)) return "account 不能为空";
  if (!isNonEmptyString(password, TEXT_SHORT)) return "password 不能为空";
  if (password.length < 8) return "密码长度至少 8 位";
  if (!ROLES.includes(role)) return "role 取值非法";
  if (title !== undefined && !isString(title, TEXT_SHORT)) return "title 长度超限";
  const allowed = new Set(["name", "account", "password", "role", "title"]);
  for (const k of Object.keys(body)) if (!allowed.has(k)) return `未知字段：${k}`;
  return null;
}

function validatePasswordChange(body) {
  if (!isObject(body)) return "请求体格式错误";
  const { newPassword, currentPassword } = body;
  if (!isNonEmptyString(newPassword, TEXT_SHORT)) return "newPassword 不能为空";
  if (newPassword.length < 8) return "密码长度至少 8 位";
  if (currentPassword !== undefined && !isString(currentPassword, TEXT_SHORT)) return "currentPassword 长度超限";
  const allowed = new Set(["newPassword", "currentPassword"]);
  for (const k of Object.keys(body)) if (!allowed.has(k)) return `未知字段：${k}`;
  return null;
}

module.exports = {
  validateLogin,
  validateSync,
  validatePatch,
  validateCustomerPatch,
  validateCustomerCreate,
  validateTaskPatch,
  validateTaskCreate,
  validateMetaPatch,
  validateAiPatch,
  validateOnboardingPatch,
  validateUserCreate,
  validatePasswordChange,
  // 暴露常量便于测试 / 复用
  STAGES,
  STATUSES,
  ROLES,
  PRIORITIES,
  TASK_STATUSES,
};
