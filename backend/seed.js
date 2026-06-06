const { cloneDefaultRolePermissions } = require("./lib/permissions");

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
    permissions: cloneDefaultRolePermissions(),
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
