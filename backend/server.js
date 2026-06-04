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
  validateUserCreate,
  validatePasswordChange,
} = require("./lib/validators");
const audit = require("./lib/audit");
const enc = require("./lib/crypto");
const aiProxy = require("./lib/ai");
const { sanitizeUser, sanitizeWorkspace } = require("./lib/sanitize");

const PORT = Number(process.env.PORT || 3030);
const HOST = process.env.HOST || "127.0.0.1";

const router = createRouter();

function summary(ws) {
  return {
    workspaceCode: ws.workspaceCode,
    customerCount: (ws.customers || []).length,
    taskCount: (ws.tasks || []).length,
    activityCount: (ws.activities || []).length,
    userCount: (ws.users || []).length,
    lastSavedAt: ws.meta?.lastSavedAt || "",
  };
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

function requirePermission(ctx, session, permId) {
  const ws = store.get();
  const user = (ws.users || []).find((u) => u.id === session.userId);
  if (!user) {
    sendJson(ctx.res, 401, { error: "unauthorized", message: "用户不存在" }, ctx.req);
    return false;
  }
  if (user.role === "owner") return true;
  const allowed = (ws.permissions?.[user.role] || []).includes(permId);
  if (!allowed) {
    sendJson(ctx.res, 403, { error: "forbidden", message: `缺少权限：${permId}` }, ctx.req);
    return false;
  }
  return true;
}

// 检查用户是否有权限（不发送响应）
function hasPermission(ws, userId, permId) {
  const user = (ws.users || []).find((u) => u.id === userId);
  if (!user) return false;
  if (user.role === "owner") return true;
  return (ws.permissions?.[user.role] || []).includes(permId);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// ─── Health ───
router.add("GET", "/health", (ctx) => {
  const ws = store.get();
  sendJson(
    ctx.res,
    200,
    {
      ok: true,
      service: "rehab-scrm-backend",
      workspaceCode: ws.workspaceCode,
      summary: summary(ws),
      timestamp: new Date().toISOString(),
    },
    ctx.req
  );
});

// ─── Auth ───
router.add("POST", "/auth/login", async (ctx) => {
  const body = await readJson(ctx.req);
  const err = validateLogin(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  if (!auth.checkRateLimit(ctx.ip)) {
    return sendJson(ctx.res, 429, { error: "rate_limited", message: "登录尝试过于频繁，请稍后再试" }, ctx.req);
  }

  const ws = store.get();
  if (body.workspaceCode && body.workspaceCode !== ws.workspaceCode) {
    return sendJson(ctx.res, 404, { error: "workspace_not_found", message: "门店编码不匹配" }, ctx.req);
  }

  const user = (ws.users || []).find((u) => u.account === body.account);
  if (!user) return sendJson(ctx.res, 401, { error: "invalid_credentials", message: "账号或密码错误" }, ctx.req);

  const valid = await auth.verifyPassword(body.password, user.password);
  if (!valid) return sendJson(ctx.res, 401, { error: "invalid_credentials", message: "账号或密码错误" }, ctx.req);

  const token = auth.createSession(user.id, ws.workspaceCode);

  // Set HttpOnly cookie
  const isSecure = ctx.req.headers.host && !ctx.req.headers.host.includes("localhost");
  const cookieValue = `token=${token}; HttpOnly; Path=/; Max-Age=86400; SameSite=Strict${isSecure ? "; Secure" : ""}`;
  ctx.res.setHeader("Set-Cookie", cookieValue);

  audit.record({
    userId: user.id,
    action: "login",
    target: user.account,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
    result: "success",
  });
  sendJson(
    ctx.res,
    200,
    { token, user: sanitizeUser(user), workspace: sanitizeWorkspace(ws), summary: summary(ws) },
    ctx.req
  );
});

router.add("GET", "/auth/session", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const ws = store.get();
  const user = (ws.users || []).find((u) => u.id === session.userId);
  if (!user) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  sendJson(
    ctx.res,
    200,
    { ok: true, userId: session.userId, user: sanitizeUser(user), summary: summary(ws), createdAt: session.createdAt },
    ctx.req
  );
});

router.add("POST", "/auth/logout", (ctx) => {
  const token = cookieToken(ctx.req) || bearerToken(ctx.req);
  auth.deleteSession(token);
  // Clear cookie
  ctx.res.setHeader("Set-Cookie", "token=; HttpOnly; Path=/; Max-Age=0");
  sendJson(ctx.res, 200, { ok: true }, ctx.req);
});

router.add("POST", "/auth/verify-password", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const body = await readJson(ctx.req);
  const ws = store.get();
  const user = (ws.users || []).find((u) => u.id === session.userId);
  if (!user) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  const valid = await auth.verifyPassword(String(body.password || ""), user.password);
  sendJson(ctx.res, 200, { ok: valid }, ctx.req);
});

// ─── Workspace (full sync, LEGACY - use granular APIs instead) ───
router.add("GET", "/workspace", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const ws = store.get();
  ctx.res.setHeader("X-Deprecated", "true");
  ctx.res.setHeader("X-Deprecated-Message", "Use granular APIs: GET /customers, GET /tasks, etc.");
  sendJson(ctx.res, 200, { workspace: sanitizeWorkspace(ws), summary: summary(ws) }, ctx.req);
});

router.add("POST", "/workspace/sync", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  // LEGACY: workspace/sync is deprecated, admin-only
  const ws = store.get();
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (!currentUser || currentUser.role !== "owner") {
    return sendJson(
      ctx.res,
      403,
      {
        error: "forbidden",
        message: "workspace/sync 已废弃，仅 owner 可用。请使用细粒度接口：POST /customers, POST /tasks 等",
      },
      ctx.req
    );
  }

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
    next.ai.apiKey = enc.encrypt(next.ai.apiKey);
  }
  store.set(next);
  store.trimActivities();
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
      workspace: sanitizeWorkspace(store.get()),
      summary: summary(store.get()),
      syncedAt: new Date().toISOString(),
    },
    ctx.req
  );
});

// ─── Snapshots ───
router.add("GET", "/workspace/snapshots", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  sendJson(ctx.res, 200, { snapshots: store.listSnapshots() }, ctx.req);
});

router.add("POST", "/workspace/restore/:id", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "sync.manage")) return;
  const data = store.restoreSnapshot(ctx.params.id);
  if (!data) return sendJson(ctx.res, 404, { error: "not_found", message: "快照不存在" }, ctx.req);
  audit.record({
    userId: session.userId,
    action: "workspace.restore",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, workspace: sanitizeWorkspace(data), summary: summary(data) }, ctx.req);
});

// ─── User Management ───
router.add("POST", "/users", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "users.manage")) return;

  const body = await readJson(ctx.req);
  const err = validateUserCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "invalid_input", message: err }, ctx.req);

  const ws = store.get();

  // 检查账号是否已存在
  if ((ws.users || []).some((u) => u.account === body.account)) {
    return sendJson(ctx.res, 400, { error: "account_exists", message: "账号已存在" }, ctx.req);
  }

  // 创建用户
  const newUser = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    account: body.account,
    password: bcrypt.hashSync(body.password, 10),
    name: body.name,
    title: body.title || "",
    role: body.role,
  };

  ws.users.push(newUser);
  store.set(ws);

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

  const ws = store.get();
  const userId = ctx.params.id;

  // 不能删除自己
  if (userId === session.userId) {
    return sendJson(ctx.res, 400, { error: "cannot_delete_self", message: "不能删除自己" }, ctx.req);
  }

  const userIndex = ws.users.findIndex((u) => u.id === userId);
  if (userIndex === -1) {
    return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  }

  const deletedUser = ws.users.splice(userIndex, 1)[0];
  store.set(ws);

  audit.record({
    userId: session.userId,
    action: "user.delete",
    target: userId,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, deleted: sanitizeUser(deletedUser) }, ctx.req);
});

router.add("POST", "/users/:id/change-password", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const targetUserId = ctx.params.id;
  const body = await readJson(ctx.req);
  const err = validatePasswordChange(body);
  if (err) return sendJson(ctx.res, 400, { error: "invalid_input", message: err }, ctx.req);

  const ws = store.get();
  const targetUser = ws.users.find((u) => u.id === targetUserId);
  if (!targetUser) {
    return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);
  }

  // 权限检查：只能改自己的密码，或者有 users.manage 权限
  const canManageUsers = hasPermission(ws, session.userId, "users.manage");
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
  targetUser.password = bcrypt.hashSync(body.newPassword, 10);
  store.set(ws);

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
  const ws = store.get();
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);

  let list = ws.customers || [];

  // 数据级权限：therapist 只能看自己负责的客户
  if (currentUser.role === "therapist") {
    list = list.filter((c) => c.therapistId === session.userId);
  }

  const q = ctx.url.searchParams;
  const search = (q.get("search") || "").toLowerCase();
  const stage = q.get("stage");
  const status = q.get("status");
  if (search) list = list.filter((c) => c.name.toLowerCase().includes(search) || (c.phone || "").includes(search));
  if (stage) list = list.filter((c) => c.stage === stage);
  if (status) list = list.filter((c) => c.status === status);
  sendJson(ctx.res, 200, paginate(list, q.get("page"), q.get("pageSize")), ctx.req);
});

router.add("POST", "/customers", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "customer_pool.manage")) return;

  const body = await readJson(ctx.req);
  const err = validateCustomerCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  const newCustomer = customerRepo.create({
    id: "cust-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    ...body,
    tags: body.tags || [],
    followups: body.followups || [],
  });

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

  // 数据级权限：therapist 只能看自己负责的客户
  const ws = store.get();
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (currentUser && currentUser.role === "therapist" && customer.therapistId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权访问此客户" }, ctx.req);
  }

  sendJson(ctx.res, 200, { customer }, ctx.req);
});

router.add("POST", "/customers/:id/followups", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;

  const ws = store.get();
  const customer = (ws.customers || []).find((c) => c.id === ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  // 数据级权限：therapist 只能为自己负责的客户添加随访
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (currentUser && currentUser.role === "therapist" && customer.therapistId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权操作此客户" }, ctx.req);
  }

  const body = await readJson(ctx.req);
  if (!body.date || typeof body.date !== "string") {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "date 必填" }, ctx.req);
  }
  if (!body.content || typeof body.content !== "string" || body.content.length > 4000) {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "content 必填且长度不超过 4000" }, ctx.req);
  }

  const followup = {
    id: "followup-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    date: body.date,
    content: body.content,
    createdBy: session.userId,
    createdAt: new Date().toISOString(),
  };

  customer.followups = customer.followups || [];
  customer.followups.push(followup);
  store.set(ws);

  audit.record({
    userId: session.userId,
    action: "customer.followup.add",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 201, { ok: true, customer, followup }, ctx.req);
});

router.add("GET", "/tasks", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const ws = store.get();
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);

  let list = ws.tasks || [];

  // 数据级权限：therapist 只能看分配给自己的任务
  if (currentUser.role === "therapist") {
    list = list.filter((t) => t.assignedUserId === session.userId);
  }

  const q = ctx.url.searchParams;
  const filter = q.get("filter");
  const todayStr = today();
  if (filter === "today") list = list.filter((t) => t.status === "open" && t.dueDate === todayStr);
  else if (filter === "overdue") list = list.filter((t) => t.status === "open" && t.dueDate < todayStr);
  else if (filter === "done") list = list.filter((t) => t.status === "done");
  else if (filter === "open") list = list.filter((t) => t.status === "open");
  sendJson(ctx.res, 200, paginate(list, q.get("page"), q.get("pageSize")), ctx.req);
});

router.add("POST", "/tasks", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;

  const body = await readJson(ctx.req);
  const err = validateTaskCreate(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);

  const ws = store.get();
  const newTask = {
    id: "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    status: "open",
    createdAt: new Date().toISOString(),
    completedAt: "",
    ...body,
  };

  ws.tasks = ws.tasks || [];
  ws.tasks.push(newTask);
  store.set(ws);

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

  const ws = store.get();
  const task = (ws.tasks || []).find((t) => t.id === ctx.params.id);
  if (!task) return sendJson(ctx.res, 404, { error: "not_found", message: "任务不存在" }, ctx.req);

  // 数据级权限：therapist 只能完成分配给自己的任务
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (currentUser && currentUser.role === "therapist" && task.assignedUserId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权操作此任务" }, ctx.req);
  }

  const body = await readJson(ctx.req);
  task.status = "done";
  task.completedAt = new Date().toISOString();
  if (body.note) task.note = String(body.note).slice(0, 4000);

  store.set(ws);

  audit.record({
    userId: session.userId,
    action: "task.complete",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });

  sendJson(ctx.res, 200, { ok: true, task }, ctx.req);
});

router.add("GET", "/activities", (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const ws = store.get();
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (!currentUser) return sendJson(ctx.res, 404, { error: "user_not_found", message: "用户不存在" }, ctx.req);

  let list = ws.activities || [];

  // 数据级权限：therapist 只能看自己负责客户的活动
  if (currentUser.role === "therapist") {
    const myCustomerIds = new Set(
      (ws.customers || []).filter((c) => c.therapistId === session.userId).map((c) => c.id)
    );
    list = list.filter((a) => !a.customerId || myCustomerIds.has(a.customerId));
  }

  sendJson(
    ctx.res,
    200,
    paginate(list, ctx.url.searchParams.get("page"), ctx.url.searchParams.get("pageSize")),
    ctx.req
  );
});

// ─── PATCH endpoints ───
router.add("PATCH", "/customers/:id", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "customer_pool.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateCustomerPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const ws = store.get();
  const customer = (ws.customers || []).find((c) => c.id === ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);

  // 数据级权限：therapist 只能修改自己负责的客户
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (currentUser && currentUser.role === "therapist" && customer.therapistId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权修改此客户" }, ctx.req);
  }

  Object.assign(customer, body, { id: customer.id });
  store.set(ws);
  audit.record({
    userId: session.userId,
    action: "customer.patch",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, customer }, ctx.req);
});

router.add("PATCH", "/tasks/:id", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "tasks.execute")) return;
  const body = await readJson(ctx.req);
  const err = validateTaskPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const ws = store.get();
  const task = (ws.tasks || []).find((t) => t.id === ctx.params.id);
  if (!task) return sendJson(ctx.res, 404, { error: "not_found", message: "任务不存在" }, ctx.req);

  // 数据级权限：therapist 只能修改分配给自己的任务
  const currentUser = (ws.users || []).find((u) => u.id === session.userId);
  if (currentUser && currentUser.role === "therapist" && task.assignedUserId !== session.userId) {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "无权修改此任务" }, ctx.req);
  }

  Object.assign(task, body, { id: task.id });
  store.set(ws);
  audit.record({
    userId: session.userId,
    action: "task.patch",
    target: ctx.params.id,
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, task }, ctx.req);
});

router.add("PATCH", "/workspace/meta", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  const body = await readJson(ctx.req);
  const err = validateMetaPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const ws = store.get();
  ws.meta = { ...ws.meta, ...body };
  store.set(ws);
  audit.record({
    userId: session.userId,
    action: "workspace.meta.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, meta: ws.meta }, ctx.req);
});

router.add("PATCH", "/workspace/ai", async (ctx) => {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ai.manage")) return;
  const body = await readJson(ctx.req);
  const err = validateAiPatch(body);
  if (err) return sendJson(ctx.res, 400, { error: "bad_request", message: err }, ctx.req);
  const ws = store.get();
  if (body.apiKey && !enc.isEncrypted(body.apiKey)) {
    body.apiKey = enc.encrypt(body.apiKey);
  }
  ws.ai = { ...ws.ai, ...body };
  store.set(ws);
  audit.record({
    userId: session.userId,
    action: "workspace.ai.patch",
    ip: ctx.ip,
    userAgent: ctx.req.headers["user-agent"],
  });
  sendJson(ctx.res, 200, { ok: true, ai: { ...ws.ai, apiKey: enc.mask(ws.ai.apiKey) } }, ctx.req);
});

// ─── AI proxy (key stays server-side) ───
async function callAi(ctx, mode, customer) {
  const session = requireAuth(ctx);
  if (!session) return;
  if (!requirePermission(ctx, session, "ai.generate")) return;
  const ws = store.get();
  try {
    const text = customer
      ? await aiProxy.generateForCustomer(ws.ai, customer, mode)
      : await aiProxy.testConnection(ws.ai);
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
  const ws = store.get();
  const customer = (ws.customers || []).find((c) => c.id === ctx.params.id);
  if (!customer) return sendJson(ctx.res, 404, { error: "not_found", message: "客户不存在" }, ctx.req);
  // 非 owner 只能访问自己负责的客户，防止跨客户 IDOR
  const caller = (ws.users || []).find((u) => u.id === session.userId);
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
  const ws = store.get();
  const user = (ws.users || []).find((u) => u.id === session.userId);
  if (!user || user.role !== "owner") {
    return sendJson(ctx.res, 403, { error: "forbidden", message: "仅门店老板可查看审计日志" }, ctx.req);
  }
  const q = ctx.url.searchParams;
  sendJson(ctx.res, 200, audit.paginate(q.get("page"), q.get("pageSize")), ctx.req);
});

// ─── Startup ───
async function boot() {
  store.load();
  const ws = store.get();
  const migrated = await auth.migratePasswords(ws.users || []);
  if (migrated) {
    store.set(ws);
    store.flush();
    log("info", "Migrated plaintext passwords to bcrypt hashes");
  }

  const server = http.createServer((req, res) => {
    router.handle(req, res);
  });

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

boot().catch((err) => {
  log("error", `Boot failed: ${err.message}`);
  process.exit(1);
});
