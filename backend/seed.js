module.exports = function seedWorkspace() {
  return {
    workspaceCode: "",
    meta: {
      clinicName: "",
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
        "settings.view",
      ],
    },
    onboarding: {
      permissionsReviewedAt: "",
      permissionsChangedAt: "",
      completedAt: "",
      updatedAt: "",
    },
    users: [],
    customers: [],
    tasks: [],
    activities: [],
  };
};
