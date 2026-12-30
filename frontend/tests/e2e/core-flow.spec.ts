import { test, expect, type Page } from "@playwright/test";

/**
 * 核心流程 e2e：登录 → 新建客户 → 进详情加跟进 → 回任务中心完成任务。
 *
 * 后端用 page.route 网络层 mock，测试自带种子数据 → 确定性、可重复、无需真实 backend 进程。
 * 登录表单的 API Base 填成页面同源(localhost:5173)，避免跨域预检。
 */

function localToday() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const todayStr = localToday();

const OWNER = {
  id: "e2e-user-owner",
  account: "e2e-owner",
  name: "吴总",
  title: "老板/管理员",
  role: "owner",
};

function seedWorkspace() {
  return {
    meta: { clinicName: "测试门店", branchName: "测试分店", servicePhone: "", address: "", lastSavedAt: "" },
    sync: { mode: "remote", apiBase: "", workspaceCode: "clinic-e2e-001", backendConnected: true, lastSyncedAt: "" },
    ai: { enabled: false, baseUrl: "", model: "", apiKey: "", temperature: 0.4, lastCheckedAt: "" },
    permissions: {
      owner: [
        "analytics.view",
        "customers.view_all",
        "customer_pool.manage",
        "tasks.view_all",
        "tasks.execute",
        "permissions.manage",
        "ai.manage",
        "sync.manage",
        "settings.view",
      ],
      operations: [
        "customer_pool.manage",
        "tasks.execute",
        "outreach.manage",
        "risk.manage",
        "ai.generate",
        "settings.view",
      ],
      therapist: [
        "therapy.schedule",
        "followup.record",
        "rehab.feedback",
        "plan.manage",
        "customer_detail.view",
        "settings.view",
      ],
    },
    users: [OWNER],
    onboarding: {
      permissionsReviewedAt: "",
      permissionsChangedAt: "",
      completedAt: "",
      updatedAt: "",
    },
    customers: [
      {
        id: "c-seed",
        name: "种子客户",
        gender: "女",
        age: 30,
        phone: "13800000000",
        source: "测试",
        stage: "初诊建档",
        status: "待跟进",
        riskLevel: 2,
        issue: "测试问题",
        assessment: "",
        goal: "测试目标",
        contraindications: "",
        nextFollowupDate: "",
        nextTreatmentDate: "",
        tags: ["测试"],
        operationsOwnerId: "",
        therapistId: "",
        packageValue: 0,
        expectedRenewalValue: 0,
        renewalIntent: "未评估",
        riskReason: "",
        lastVisit: todayStr,
        adherence: "中",
        intentScore: 60,
        summary: "",
        memberMessage: "",
        teamPlan: "",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [],
      },
      ...Array.from({ length: 25 }, (_, index) => ({
        id: `c-extra-${index + 1}`,
        name: `分页外客户 ${index + 1}`,
        gender: "女",
        age: 31,
        phone: `139000000${String(index + 1).padStart(2, "0")}`,
        source: "测试",
        stage: "适应期",
        status: "治疗中",
        riskLevel: 2,
        issue: "分页测试问题",
        assessment: "",
        goal: "分页测试目标",
        contraindications: "",
        nextFollowupDate: "",
        nextTreatmentDate: "",
        tags: ["分页"],
        operationsOwnerId: "",
        therapistId: "",
        packageValue: 0,
        expectedRenewalValue: 0,
        renewalIntent: "未评估",
        riskReason: "",
        lastVisit: todayStr,
        adherence: "中",
        intentScore: 60,
        summary: "",
        memberMessage: "",
        teamPlan: "",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [],
      })),
    ],
    tasks: [
      {
        id: "t-seed",
        customerId: "c-seed",
        title: "种子任务-待完成",
        type: "客户回访",
        dueDate: todayStr,
        priority: "high",
        status: "open",
        assignedRole: "operations",
        assignedUserId: "e2e-user-owner",
        note: "e2e 测试任务",
        createdAt: todayStr,
        completedAt: "",
      },
    ],
    activities: [],
  };
}

async function mockBackend(page: Page) {
  let sessionValid = false;
  const workspaceState = seedWorkspace();
  let nextCustomerNumber = 1;

  function pageResult<T>(items: T[], url: URL) {
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize")) || 20));
    const start = (page - 1) * pageSize;
    return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize };
  }

  function filteredTasks(url: URL) {
    const filter = url.searchParams.get("filter");
    if (filter === "today") {
      return workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate === todayStr);
    }
    if (filter === "week") {
      return workspaceState.tasks.filter((task) => task.status === "open");
    }
    if (filter === "done") {
      return workspaceState.tasks.filter((task) => task.status === "done");
    }
    if (filter === "overdue") {
      return workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate < todayStr);
    }
    if (filter === "open") {
      return workspaceState.tasks.filter((task) => task.status === "open");
    }
    return workspaceState.tasks;
  }

  function taskCounts() {
    return {
      today: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate === todayStr).length,
      week: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate >= todayStr).length,
      overdue: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate < todayStr).length,
      all: workspaceState.tasks.filter((task) => task.status === "open").length,
      done: workspaceState.tasks.filter((task) => task.status === "done").length,
    };
  }

  function workspaceOverview() {
    const highRisk = workspaceState.customers.filter((customer) => customer.riskLevel >= 4);
    const renewal = workspaceState.customers.filter(
      (customer) => customer.status === "待续费" || ["有意向", "高意向", "观望中"].includes(customer.renewalIntent)
    );
    const stageDistribution = workspaceState.customers.reduce<Record<string, number>>((map, customer) => {
      map[customer.stage] = (map[customer.stage] || 0) + 1;
      return map;
    }, {});
    const counts = taskCounts();
    return {
      customers: {
        total: workspaceState.customers.length,
        highRiskCount: highRisk.length,
        renewalCount: renewal.length,
        focusCount: new Set([...highRisk, ...renewal].map((customer) => customer.id)).size,
        followupDueCount: 0,
        treatmentDueCount: 0,
        staleFollowupCount: 0,
        metrics: { count: workspaceState.customers.length, avgIntent: 60, highRiskPct: 0, avgStage: 36 },
        stageDistribution,
        recentTrend: [{ date: todayStr, label: todayStr.slice(5), value: workspaceState.customers.length }],
        focus: {
          highRisk: highRisk.slice(0, 6),
          renewal: renewal.slice(0, 6),
          followupDue: [],
          treatmentDue: [],
          staleFollowup: [],
          operations: [...highRisk, ...renewal].slice(0, 6),
          therapistTreatments: [],
        },
      },
      tasks: {
        openCount: counts.all,
        doneCount: counts.done,
        todayOpenCount: counts.today,
        weekOpenCount: counts.week,
        overdueOpenCount: counts.overdue,
        today: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate === todayStr).slice(0, 6),
        overdue: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate < todayStr).slice(0, 6),
        upcoming: workspaceState.tasks.filter((task) => task.status === "open" && task.dueDate > todayStr).slice(0, 6),
        completionByUser: [],
      },
    };
  }

  await page.route("**/auth/login", (route) => {
    sessionValid = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Set-Cookie": "token=e2e-session; HttpOnly; Path=/; SameSite=Strict" },
      body: JSON.stringify({ user: OWNER }),
    });
  });
  await page.route("**/auth/logout", (route) => {
    sessionValid = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/auth/session", (route) =>
    route.fulfill(
      sessionValid
        ? {
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, user: OWNER, userId: OWNER.id }),
          }
        : {
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({ error: "unauthorized" }),
          }
    )
  );
  await page.route("**/workspace/meta", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ meta: workspaceState.meta, workspaceCode: workspaceState.sync.workspaceCode }),
    })
  );
  await page.route("**/workspace/ai", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ai: workspaceState.ai }),
    })
  );
  await page.route("**/workspace/permissions", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ permissions: workspaceState.permissions }),
    })
  );
  await page.route("**/workspace/onboarding", async (route) => {
    if (route.request().method() === "PATCH") {
      workspaceState.onboarding = {
        ...workspaceState.onboarding,
        ...route.request().postDataJSON(),
        updatedAt: new Date().toISOString(),
      };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, onboarding: workspaceState.onboarding }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ onboarding: workspaceState.onboarding }),
    });
  });
  await page.route("**/workspace/overview", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(workspaceOverview()),
    })
  );
  await page.route("**/workspace", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ workspace: workspaceState }),
    })
  );
  await page.route(/.*\/users(?:\?.*)?$/, async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageResult(workspaceState.users, new URL(route.request().url()))),
    });
  });
  await page.route("**/workspace/sync", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, syncedAt: todayStr, workspace: workspaceState }),
    })
  );
  await page.route(/.*\/customers(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      const customer = {
        ...body,
        id: `e2e-customer-${nextCustomerNumber++}`,
        followups: [],
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
      };
      workspaceState.customers.unshift(customer);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, customer }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageResult(workspaceState.customers, new URL(route.request().url()))),
    });
  });
  await page.route(/.*\/customers\/([^/?]+)$/, async (route) => {
    const customerId =
      route
        .request()
        .url()
        .match(/\/customers\/([^/?]+)$/)?.[1] || "";
    const index = workspaceState.customers.findIndex((item) => item.id === customerId);
    if (index < 0) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_found" }),
      });
    }
    if (route.request().method() === "PATCH") {
      workspaceState.customers[index] = { ...workspaceState.customers[index], ...route.request().postDataJSON() };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, customer: workspaceState.customers[index] }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ customer: workspaceState.customers[index] }),
    });
  });
  await page.route(/.*\/customers\/([^/]+)\/followups$/, async (route) => {
    const customerId =
      route
        .request()
        .url()
        .match(/\/customers\/([^/]+)\/followups$/)?.[1] || "";
    const customer = workspaceState.customers.find((item) => item.id === customerId);
    if (!customer) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_found" }),
      });
    }

    const body = route.request().postDataJSON();
    const followup = {
      id: `e2e-followup-${customer.followups.length + 1}`,
      date: body.date || todayStr,
      type: "跟进记录",
      summary: body.summary || body.content || "",
      progress: body.progress || "",
      attention: body.attention || "",
      feeling: body.feeling || "",
      plan: body.plan || "",
    };
    customer.followups.unshift(followup);
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, customer, followup }),
    });
  });
  await page.route(/.*\/tasks(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      const task = {
        ...body,
        id: `e2e-task-${workspaceState.tasks.length + 1}`,
        status: body.status || "open",
        completedAt: body.completedAt || "",
        createdAt: todayStr,
      };
      workspaceState.tasks.unshift(task);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, task }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageResult(filteredTasks(new URL(route.request().url())), new URL(route.request().url()))),
    });
  });
  await page.route(/.*\/activities(?:\?.*)?$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageResult(workspaceState.activities, new URL(route.request().url()))),
    })
  );
  await page.route(/.*\/tasks\/counts(?:\?.*)?$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(taskCounts()),
    })
  );
  await page.route(/.*\/tasks\/([^/]+)\/complete$/, (route) => {
    const taskId =
      route
        .request()
        .url()
        .match(/\/tasks\/([^/]+)\/complete$/)?.[1] || "";
    const index = workspaceState.tasks.findIndex((task) => task.id === taskId);
    if (index < 0) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_found" }),
      });
    }

    const task = { ...workspaceState.tasks[index], status: "done", completedAt: new Date().toISOString() };
    workspaceState.tasks[index] = task;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, task }),
    });
  });
}

test("核心流程：登录 → 新建客户 → 加跟进 → 完成任务", async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await mockBackend(page);

  // 1. 登录
  await page.goto("/");
  await expect(page.getByText(/快速登录|演示账号|演示密码|e2e-owner-password|owner123|password123/)).toHaveCount(0);
  await page.fill("#login-api", "http://localhost:5173");
  await page.fill("#login-account", "e2e-owner");
  await page.fill("#login-password", "e2e-owner-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();

  // 进入工作台
  await expect(page).toHaveURL(/#\/dashboard/);
  await expect(page.getByRole("button", { name: "任务创建，已完成，查看" })).toBeVisible();
  await expect(page.getByText("创建第一条任务")).toHaveCount(0);

  // 2. 新建客户
  await page.getByRole("link", { name: "客户管理" }).click();
  await expect(page).toHaveURL(/#\/customers/);
  await page.getByRole("button", { name: "新建客户" }).click();
  await page.getByPlaceholder("客户姓名").fill("E2E 客户");
  await page.getByPlaceholder("手机号").fill("13900000000");
  await page.getByRole("button", { name: "创建客户" }).click();

  // 列表出现新客户
  await expect(page.getByText("E2E 客户")).toBeVisible();

  // 3. 进详情 + 加跟进
  await page.getByRole("link", { name: /E2E 客户/ }).click();
  await expect(page).toHaveURL(/#\/customers\//);
  await expect(page.getByRole("heading", { name: "E2E 客户", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "新增跟进" }).first().click();
  await page.getByPlaceholder("本次跟进的核心结论").fill("e2e 跟进记录：首次评估完成");
  await page.getByRole("button", { name: "保存跟进" }).click();

  // 时间线出现该跟进
  await expect(page.getByText("e2e 跟进记录：首次评估完成", { exact: true })).toBeVisible();

  // 4. 回任务中心完成任务（默认「今日」筛选）
  await page.getByRole("link", { name: "任务中心" }).click();
  await expect(page).toHaveURL(/#\/tasks/);
  await expect(page.getByText("种子任务-待完成")).toBeVisible();
  await page.getByRole("button", { name: "标记完成" }).click();

  // 该任务完成后离开「今日待处理」列表，并同步刷新各 tab 计数
  await expect(page.getByText("当前筛选下没有任务")).toBeVisible();
  await expect(page.getByRole("button", { name: /今日待处理\s*0/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /未来 7 天（含今天）\s*0/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /已完成\s*1/ })).toBeVisible();
  await page.getByRole("button", { name: /已完成\s*1/ }).click();
  await expect(page.getByText("种子任务-待完成")).toBeVisible();
  await page.getByRole("button", { name: /今日待处理\s*0/ }).click();
  await expect(page.getByText("种子任务-待完成")).toHaveCount(0);
});

test("直接打开不在当前列表页的客户详情会兜底加载", async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await mockBackend(page);

  await page.goto("/");
  await page.fill("#login-api", "http://localhost:5173");
  await page.fill("#login-account", "e2e-owner");
  await page.fill("#login-password", "e2e-owner-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard/);

  await page.goto("/#/customers/c-extra-25");
  await expect(page.getByRole("heading", { name: "分页外客户 25", level: 1 })).toBeVisible();
});

test("退出登录会结束服务端会话，刷新后仍需登录", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/");
  await page.fill("#login-api", "http://localhost:5173");
  await page.fill("#login-account", "e2e-owner");
  await page.fill("#login-password", "e2e-owner-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("首次配置引导")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("button", { name: "打开导航菜单" }).click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/#\/login/);
  await page.reload();
  await expect(page.locator("#login-account")).toBeVisible();
});
