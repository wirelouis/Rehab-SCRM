const fs = require("node:fs");
const path = require("node:path");

const TEST_ACCOUNTS = {
  owner: {
    id: "test-user-owner",
    account: "test-owner",
    password: "test-owner-password",
    name: "Test Owner",
    title: "Owner",
    role: "owner",
  },
  operations: {
    id: "test-user-operations",
    account: "test-operations",
    password: "test-operations-password",
    name: "Test Operations",
    title: "Operations",
    role: "operations",
  },
  therapist: {
    id: "test-user-therapist",
    account: "test-therapist",
    password: "test-therapist-password",
    name: "Test Therapist",
    title: "Therapist",
    role: "therapist",
  },
};

function createTestWorkspace(overrides = {}) {
  return {
    workspaceCode: "rehab-test-workspace",
    meta: {
      clinicName: "Rehab SCRM Test",
      branchName: "",
      servicePhone: "",
      address: "",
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
    permissions: {
      owner: [
        "analytics.view",
        "customers.view_all",
        "tasks.view_all",
        "permissions.manage",
        "users.manage",
        "ai.manage",
        "sync.manage",
        "ops.view",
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
        "tasks.execute",
        "settings.view",
      ],
    },
    onboarding: {
      permissionsReviewedAt: "",
      permissionsChangedAt: "",
      completedAt: "",
      updatedAt: "",
    },
    users: Object.values(TEST_ACCOUNTS),
    customers: [],
    tasks: [],
    activities: [],
    ...overrides,
  };
}

function writeTestWorkspace(dataDir, overrides = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const workspace = createTestWorkspace(overrides);
  fs.writeFileSync(path.join(dataDir, "workspace.json"), JSON.stringify(workspace, null, 2), "utf-8");
  return workspace;
}

module.exports = {
  TEST_ACCOUNTS,
  createTestWorkspace,
  writeTestWorkspace,
};
