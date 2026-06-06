const VALID_ROLE_IDS = ["owner", "operations", "therapist"];

const VALID_PERMISSION_IDS = [
  "analytics.view",
  "customers.view_all",
  "customer_pool.manage",
  "customer_detail.view",
  "tasks.view_all",
  "tasks.execute",
  "therapy.schedule",
  "followup.record",
  "rehab.feedback",
  "plan.manage",
  "outreach.manage",
  "risk.manage",
  "users.manage",
  "permissions.manage",
  "ai.manage",
  "ai.generate",
  "sync.manage",
  "ops.view",
  "settings.view",
];

const DEFAULT_ROLE_PERMISSIONS = {
  owner: [
    "analytics.view",
    "customers.view_all",
    "tasks.view_all",
    "users.manage",
    "permissions.manage",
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
};

const OWNER_REQUIRED_PERMISSION_IDS = DEFAULT_ROLE_PERMISSIONS.owner;

const HIGH_RISK_NON_OWNER_PERMISSION_IDS = [
  "users.manage",
  "permissions.manage",
  "sync.manage",
  "ai.manage",
  "customers.view_all",
  "tasks.view_all",
];

function cloneDefaultRolePermissions() {
  return Object.fromEntries(
    Object.entries(DEFAULT_ROLE_PERMISSIONS).map(([role, permissions]) => [role, [...permissions]])
  );
}

module.exports = {
  VALID_ROLE_IDS,
  VALID_PERMISSION_IDS,
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_REQUIRED_PERMISSION_IDS,
  HIGH_RISK_NON_OWNER_PERMISSION_IDS,
  cloneDefaultRolePermissions,
};
