function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(seed, amount) {
  const date = seed ? new Date(seed + "T00:00:00") : new Date();
  date.setDate(date.getDate() + amount);
  return date.toISOString().slice(0, 10);
}

module.exports = function seedWorkspace() {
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
    permissions: {
      owner: ["analytics.view", "customers.view_all", "tasks.view_all", "permissions.manage", "ai.manage", "sync.manage", "settings.view"],
      operations: ["customer_pool.manage", "tasks.execute", "outreach.manage", "risk.manage", "ai.generate", "settings.view"],
      therapist: ["therapy.schedule", "followup.record", "rehab.feedback", "plan.manage", "customer_detail.view", "settings.view"],
    },
    users: [
      { id: "user-owner-1", account: "boss", password: "boss123456", name: "吴总", title: "门店老板", role: "owner" },
      { id: "user-ops-1", account: "ops", password: "ops123456", name: "陈运营", title: "运营主管", role: "operations" },
      { id: "user-therapist-1", account: "therapist", password: "therapist123", name: "李治疗师", title: "首席治疗师", role: "therapist" },
    ],
    customers: [
      {
        id: "customer-101", name: "林小雅", gender: "女", age: 29, phone: "13822314567",
        source: "门店转介绍", stage: "巩固期", status: "待续费", riskLevel: 3,
        issue: "肩颈紧张，右侧肩胛稳定不足", goal: "稳定改善肩颈不适，减少高压工作周反复发作",
        tags: ["肩颈", "白领", "久坐"], operationsOwnerId: "user-ops-1", therapistId: "user-therapist-1",
        packageValue: 9800, expectedRenewalValue: 4200, lastVisit: addDays(todayValue, -2),
        adherence: "中", intentScore: 84,
        summary: "症状下降明显，已进入巩固窗口，适合推进续费。",
        memberMessage: "这两周肩颈紧张已经稳定很多，接下来重点是把变化维持住。",
        teamPlan: "先确认改善，再提醒高压周风险，最后推进巩固续费。",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [{ id: "followup-101-1", date: addDays(todayValue, -2), type: "训练复盘", summary: "肩胛代偿下降，胸椎活动度提升。", progress: "抬手更顺，按压痛下降。", attention: "连续久坐 4 小时后仍会发紧。", feeling: "这周下班后没有以前那么僵。", plan: "发送阶段总结，并锁定 8 次巩固方案。" }],
      },
      {
        id: "customer-102", name: "周先生", gender: "男", age: 34, phone: "13987124518",
        source: "大众点评", stage: "改善期", status: "待跟进", riskLevel: 4,
        issue: "腰背酸胀，出差导致训练节奏中断", goal: "恢复站立耐受，重建到店频率",
        tags: ["腰背", "出差多", "执行波动"], operationsOwnerId: "user-ops-1", therapistId: "user-therapist-1",
        packageValue: 7600, expectedRenewalValue: 0, lastVisit: addDays(todayValue, -6),
        adherence: "低", intentScore: 58,
        summary: "效果正在出现，但最近一周节奏中断，已经接近流失边缘。",
        memberMessage: "你现在最关键的不是加大训练，而是先把频率稳住。",
        teamPlan: "先确认出差结束时间，再补排两次固定档期。",
        ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
        followups: [{ id: "followup-102-1", date: addDays(todayValue, -6), type: "训练复盘", summary: "站立后的腰背酸胀下降。", progress: "动作完成度提升。", attention: "家庭训练断续。", feeling: "一忙起来就很难按计划练。", plan: "本周优先恢复到店节奏。" }],
      },
    ],
    tasks: [
      { id: "task-101", customerId: "customer-101", title: "推进巩固续费", type: "续费沟通", dueDate: todayValue, priority: "high", status: "open", assignedRole: "operations", assignedUserId: "user-ops-1", note: "发送阶段总结后，确认 8 次巩固方案。", createdAt: addDays(todayValue, -1), completedAt: "" },
      { id: "task-102", customerId: "customer-102", title: "恢复到店排期", type: "回访排期", dueDate: addDays(todayValue, -1), priority: "critical", status: "open", assignedRole: "operations", assignedUserId: "user-ops-1", note: "优先确认出差结束时间。", createdAt: addDays(todayValue, -3), completedAt: "" },
    ],
    activities: [
      { id: "activity-1", date: todayValue, type: "阶段反馈已发送", customerId: "customer-101", actor: "陈运营", content: "已完成本周总结，准备进入续费沟通。" },
    ],
  };
};
