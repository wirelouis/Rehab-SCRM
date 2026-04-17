const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3030);
const HOST = process.env.HOST || "127.0.0.1";
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");

const sessions = new Map();

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(seed, amount) {
  const date = seed ? new Date(seed + "T00:00:00") : new Date();
  date.setDate(date.getDate() + amount);
  return date.toISOString().slice(0, 10);
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function defaultPermissions() {
  return {
    owner: ["analytics.view", "customers.view_all", "tasks.view_all", "permissions.manage", "ai.manage", "sync.manage", "settings.view"],
    operations: ["customer_pool.manage", "tasks.execute", "outreach.manage", "risk.manage", "ai.generate", "settings.view"],
    therapist: ["therapy.schedule", "followup.record", "rehab.feedback", "plan.manage", "customer_detail.view", "settings.view"],
  };
}

function seedWorkspace() {
  const todayValue = today();
  return {
    workspaceCode: "rehab-jingan-001",
    meta: {
      clinicName: "愈康康复门店管理系统",
      branchName: "静安旗舰门店",
      servicePhone: "400-820-2026",
      address: "上海市静安区康复路 18 号",
      lastSavedAt: "",
    },
    ai: {
      enabled: false,
      baseUrl: "https://api.openai.com/v1",
      model: "",
      apiKey: "",
      temperature: 0.4,
      lastCheckedAt: "",
    },
    permissions: defaultPermissions(),
    users: [
      {
        id: "user-owner-1",
        account: "boss",
        password: "boss123456",
        name: "吴总",
        title: "门店老板",
        role: "owner",
      },
      {
        id: "user-ops-1",
        account: "ops",
        password: "ops123456",
        name: "陈运营",
        title: "运营主管",
        role: "operations",
      },
      {
        id: "user-therapist-1",
        account: "therapist",
        password: "therapist123",
        name: "李治疗师",
        title: "首席治疗师",
        role: "therapist",
      },
    ],
    customers: [
      {
        id: "customer-101",
        name: "林小雅",
        gender: "女",
        age: 29,
        phone: "13822314567",
        source: "门店转介绍",
        stage: "巩固期",
        status: "待续费",
        riskLevel: 3,
        issue: "肩颈紧张，右侧肩胛稳定不足",
        goal: "稳定改善肩颈不适，减少高压工作周反复发作",
        tags: ["肩颈", "白领", "久坐"],
        operationsOwnerId: "user-ops-1",
        therapistId: "user-therapist-1",
        packageValue: 9800,
        expectedRenewalValue: 4200,
        lastVisit: addDays(todayValue, -2),
        adherence: "中",
        intentScore: 84,
        summary: "症状下降明显，已进入巩固窗口，适合推进续费。",
        memberMessage: "这两周肩颈紧张已经稳定很多，接下来重点是把变化维持住，避免忙起来后再次反复。",
        teamPlan: "先确认改善，再提醒高压周风险，最后推进巩固续费。",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [
          {
            id: "followup-101-1",
            date: addDays(todayValue, -2),
            type: "训练复盘",
            summary: "肩胛代偿下降，胸椎活动度提升。",
            progress: "抬手更顺，按压痛下降。",
            attention: "连续久坐 4 小时后仍会发紧。",
            feeling: "这周下班后没有以前那么僵。",
            plan: "发送阶段总结，并锁定 8 次巩固方案。",
          },
        ],
      },
      {
        id: "customer-102",
        name: "周先生",
        gender: "男",
        age: 34,
        phone: "13987124518",
        source: "大众点评",
        stage: "改善期",
        status: "待跟进",
        riskLevel: 4,
        issue: "腰背酸胀，出差导致训练节奏中断",
        goal: "恢复站立耐受，重建到店频率",
        tags: ["腰背", "出差多", "执行波动"],
        operationsOwnerId: "user-ops-1",
        therapistId: "user-therapist-1",
        packageValue: 7600,
        expectedRenewalValue: 0,
        lastVisit: addDays(todayValue, -6),
        adherence: "低",
        intentScore: 58,
        summary: "效果正在出现，但最近一周节奏中断，已经接近流失边缘。",
        memberMessage: "你现在最关键的不是加大训练，而是先把频率稳住，节奏一旦拉回来，改善会明显很多。",
        teamPlan: "先确认出差结束时间，再补排两次固定档期。",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [
          {
            id: "followup-102-1",
            date: addDays(todayValue, -6),
            type: "训练复盘",
            summary: "站立后的腰背酸胀下降。",
            progress: "动作完成度提升。",
            attention: "家庭训练断续，最近加班后未完成拉伸。",
            feeling: "一忙起来就很难按计划练。",
            plan: "本周优先恢复到店节奏。",
          },
        ],
      },
    ],
    tasks: [
      {
        id: "task-101",
        customerId: "customer-101",
        title: "推进巩固续费",
        type: "续费沟通",
        dueDate: todayValue,
        priority: "high",
        status: "open",
        assignedRole: "operations",
        assignedUserId: "user-ops-1",
        note: "发送阶段总结后，确认 8 次巩固方案。",
        createdAt: addDays(todayValue, -1),
        completedAt: "",
      },
      {
        id: "task-102",
        customerId: "customer-102",
        title: "恢复到店排期",
        type: "回访排期",
        dueDate: addDays(todayValue, -1),
        priority: "critical",
        status: "open",
        assignedRole: "operations",
        assignedUserId: "user-ops-1",
        note: "优先确认出差结束时间，把训练节奏拉回每周两次。",
        createdAt: addDays(todayValue, -3),
        completedAt: "",
      },
    ],
    activities: [
      {
        id: "activity-1",
        date: todayValue,
        type: "阶段反馈已发送",
        customerId: "customer-101",
        actor: "陈运营",
        content: "已完成本周总结，准备进入续费沟通。",
      },
    ],
  };
}

function loadWorkspace() {
  ensureDir();
  if (!fs.existsSync(DATA_FILE)) {
    const initial = seedWorkspace();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), "utf-8");
    return initial;
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
}

function saveWorkspace(workspace) {
  ensureDir();
  fs.writeFileSync(DATA_FILE, JSON.stringify(workspace, null, 2), "utf-8");
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,OPTIONS",
  });
  res.end(JSON.stringify(payload));
}

function readJson(req) {
  return new Promise(function (resolve, reject) {
    let body = "";
    req.on("data", function (chunk) {
      body += chunk;
      if (body.length > 1024 * 1024 * 3) {
        reject(new Error("payload_too_large"));
      }
    });
    req.on("end", function () {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function bearerToken(req) {
  const raw = req.headers.authorization || "";
  return raw.startsWith("Bearer ") ? raw.slice(7) : "";
}

function requireSession(req, res) {
  const token = bearerToken(req);
  const session = sessions.get(token);
  if (!token || !session) {
    sendJson(res, 401, { error: "unauthorized" });
    return null;
  }
  return session;
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    account: user.account,
    password: user.password,
    name: user.name,
    title: user.title,
    role: user.role,
  };
}

function sanitizeWorkspace(workspace) {
  const next = deepClone(workspace);
  next.users = Array.isArray(next.users)
    ? next.users.map(function (user) {
        return sanitizeUser(user);
      })
    : [];
  return next;
}

function workspaceSummary(workspace) {
  return {
    workspaceCode: workspace.workspaceCode,
    customerCount: Array.isArray(workspace.customers) ? workspace.customers.length : 0,
    taskCount: Array.isArray(workspace.tasks) ? workspace.tasks.length : 0,
    activityCount: Array.isArray(workspace.activities) ? workspace.activities.length : 0,
    userCount: Array.isArray(workspace.users) ? workspace.users.length : 0,
    lastSavedAt: workspace.meta && workspace.meta.lastSavedAt ? workspace.meta.lastSavedAt : "",
  };
}

function buildWorkspaceFromIncoming(current, incoming) {
  return {
    workspaceCode: current.workspaceCode,
    meta: incoming.meta || current.meta,
    ai: incoming.ai || current.ai,
    permissions: incoming.permissions || current.permissions || defaultPermissions(),
    users: Array.isArray(incoming.users) ? incoming.users : current.users,
    customers: Array.isArray(incoming.customers) ? incoming.customers : current.customers,
    tasks: Array.isArray(incoming.tasks) ? incoming.tasks : current.tasks,
    activities: Array.isArray(incoming.activities) ? incoming.activities : current.activities,
  };
}

function currentUserForSession(session, workspace) {
  return (
    workspace.users.find(function (user) {
      return user.id === session.userId;
    }) || null
  );
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    sendJson(res, 200, { ok: true });
    return;
  }

  const url = new URL(req.url, "http://" + req.headers.host);

  if (req.method === "GET" && url.pathname === "/health") {
    const workspace = loadWorkspace();
    sendJson(res, 200, {
      ok: true,
      service: "rehab-scrm-backend",
      workspaceCode: workspace.workspaceCode,
      summary: workspaceSummary(workspace),
      timestamp: new Date().toISOString(),
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/auth/login") {
    try {
      const body = await readJson(req);
      const workspace = loadWorkspace();
      if (body.workspaceCode && body.workspaceCode !== workspace.workspaceCode) {
        sendJson(res, 404, { error: "workspace_not_found" });
        return;
      }
      const user = workspace.users.find(function (item) {
        return item.account === body.account && item.password === body.password;
      });
      if (!user) {
        sendJson(res, 401, { error: "invalid_credentials" });
        return;
      }
      const token = crypto.randomBytes(24).toString("hex");
      sessions.set(token, {
        userId: user.id,
        workspaceCode: workspace.workspaceCode,
        createdAt: new Date().toISOString(),
      });
      sendJson(res, 200, {
        token: token,
        user: sanitizeUser(user),
        workspace: sanitizeWorkspace(workspace),
        summary: workspaceSummary(workspace),
      });
    } catch (error) {
      sendJson(res, 400, { error: "bad_request", detail: String(error.message || error) });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/auth/session") {
    const session = requireSession(req, res);
    if (!session) return;
    const workspace = loadWorkspace();
    const user = currentUserForSession(session, workspace);
    if (!user) {
      sendJson(res, 404, { error: "user_not_found" });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      user: sanitizeUser(user),
      summary: workspaceSummary(workspace),
      createdAt: session.createdAt,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/auth/logout") {
    const token = bearerToken(req);
    if (token) sessions.delete(token);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "GET" && url.pathname === "/workspace") {
    const session = requireSession(req, res);
    if (!session) return;
    const workspace = loadWorkspace();
    sendJson(res, 200, {
      workspace: sanitizeWorkspace(workspace),
      summary: workspaceSummary(workspace),
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/workspace/sync") {
    const session = requireSession(req, res);
    if (!session) return;
    try {
      const body = await readJson(req);
      const current = loadWorkspace();
      const incoming = body && body.workspace ? body.workspace : null;
      if (!incoming) {
        sendJson(res, 400, { error: "missing_workspace" });
        return;
      }
      const next = buildWorkspaceFromIncoming(current, incoming);
      saveWorkspace(next);
      sendJson(res, 200, {
        ok: true,
        workspace: sanitizeWorkspace(next),
        summary: workspaceSummary(next),
        syncedAt: new Date().toISOString(),
      });
    } catch (error) {
      sendJson(res, 400, { error: "bad_request", detail: String(error.message || error) });
    }
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}

const server = http.createServer(function (req, res) {
  handler(req, res).catch(function (error) {
    console.error(error);
    sendJson(res, 500, { error: "server_error", detail: String(error.message || error) });
  });
});

server.listen(PORT, HOST, function () {
  console.log("rehab-scrm-backend running at http://" + HOST + ":" + PORT);
});
