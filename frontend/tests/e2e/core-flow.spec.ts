import { test, expect, type Page } from "@playwright/test";

/**
 * 核心流程 e2e：登录 → 新建客户 → 进详情加跟进 → 回任务中心完成任务。
 *
 * 后端用 page.route 网络层 mock，测试自带种子数据 → 确定性、可重复、无需真实 backend 进程。
 * 登录表单的 API Base 填成页面同源(localhost:5173)，避免跨域预检。
 */

const todayStr = new Date().toISOString().slice(0, 10);

const OWNER = {
  id: "user-owner-1",
  account: "boss",
  name: "吴总",
  title: "门店老板",
  role: "owner",
};

function seedWorkspace() {
  return {
    meta: { clinicName: "测试门店", branchName: "测试分店", servicePhone: "", address: "", lastSavedAt: "" },
    sync: { mode: "remote", apiBase: "", workspaceCode: "rehab-jingan-001", backendConnected: true, lastSyncedAt: "" },
    ai: { enabled: false, baseUrl: "", model: "", apiKey: "", temperature: 0.4, lastCheckedAt: "" },
    permissions: {
      owner: [
        "analytics.view",
        "customers.view_all",
        "tasks.view_all",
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
        goal: "测试目标",
        tags: ["测试"],
        operationsOwnerId: "",
        therapistId: "",
        packageValue: 0,
        expectedRenewalValue: 0,
        lastVisit: todayStr,
        adherence: "中",
        intentScore: 60,
        summary: "",
        memberMessage: "",
        teamPlan: "",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [],
      },
    ],
    tasks: [
      {
        id: "t-seed",
        customerId: "c-seed",
        title: "种子任务-待完成",
        type: "回访排期",
        dueDate: todayStr,
        priority: "high",
        status: "open",
        assignedRole: "operations",
        assignedUserId: "user-owner-1",
        note: "e2e 测试任务",
        createdAt: todayStr,
        completedAt: "",
      },
    ],
    activities: [],
  };
}

async function mockBackend(page: Page) {
  await page.route("**/auth/login", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ token: "e2e-token", user: OWNER }),
    })
  );
  await page.route("**/workspace", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ workspace: seedWorkspace() }),
    })
  );
  await page.route("**/workspace/sync", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, syncedAt: todayStr, workspace: seedWorkspace() }),
    })
  );
}

test("核心流程：登录 → 新建客户 → 加跟进 → 完成任务", async ({ page }) => {
  await mockBackend(page);

  // 1. 登录
  await page.goto("/");
  await page.fill("#login-api", "http://localhost:5173");
  await page.fill("#login-account", "boss");
  await page.fill("#login-password", "boss123456");
  await page.getByRole("button", { name: "登录", exact: true }).click();

  // 进入工作台
  await expect(page).toHaveURL(/#\/dashboard/);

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
  await expect(page.getByRole("heading", { name: "E2E 客户", level: 2 })).toBeVisible();

  await page.getByRole("button", { name: "新增跟进" }).click();
  await page.getByPlaceholder("本次跟进的核心结论").fill("e2e 跟进记录：首次评估完成");
  await page.getByRole("button", { name: "保存跟进" }).click();

  // 时间线出现该跟进
  await expect(page.getByText("e2e 跟进记录：首次评估完成")).toBeVisible();

  // 4. 回任务中心完成任务（默认「今日」筛选）
  await page.getByRole("link", { name: "任务中心" }).click();
  await expect(page).toHaveURL(/#\/tasks/);
  await expect(page.getByText("种子任务-待完成")).toBeVisible();
  await page.getByRole("button", { name: "标记完成" }).click();

  // 该任务完成后离开「今日」列表 → 今日为空
  await expect(page.getByText("当前筛选下没有任务")).toBeVisible();
});
