(function () {
  if (!window.Vue) {
    console.error("Vue runtime is unavailable. The app cannot boot without vue.global.prod.js.");
    if (typeof window.__REHAB_SHOW_BOOT_ERROR__ === "function") {
      window.__REHAB_SHOW_BOOT_ERROR__(
        "应用主脚本已加载，但 Vue 运行库没有加载成功，所以前端无法挂载。请先检查网络连通性，或者把 Vue 改成项目内本地文件再加载。"
      );
    }
    return;
  }
  const { createApp, reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } = Vue;

  const STORAGE_KEY = "rehab_scrm_vue_workspace_v2_shell";
  const BOOT_ROUTE = window.__REHAB_BOOT_ROUTE__ || "dashboard";

  function normalizeThemeMode(mode) {
    return mode === "light" || mode === "dark" || mode === "system" ? mode : "system";
  }

  function preferredSystemTheme() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function resolveThemeValue(mode) {
    return normalizeThemeMode(mode) === "system" ? preferredSystemTheme() : normalizeThemeMode(mode);
  }

  function applyDocumentTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme;
  }

  function bootstrapTheme() {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (!cached) {
        applyDocumentTheme(resolveThemeValue("system"));
        return;
      }
      const parsed = JSON.parse(cached);
      const themeMode = parsed && parsed.ui ? normalizeThemeMode(parsed.ui.themeMode) : "system";
      applyDocumentTheme(resolveThemeValue(themeMode));
    } catch (error) {
      applyDocumentTheme(resolveThemeValue("system"));
    }
  }

  bootstrapTheme();

  const routeMeta = {
    dashboard: "工作台",
    customers: "客户管理",
    detail: "客户档案",
    tasks: "任务中心",
    analytics: "经营分析",
    users: "用户管理",
    settings: "系统设置",
  };

  const roleMeta = {
    owner: {
      label: "门店老板",
      tone: "gold",
      nav: ["dashboard", "analytics", "customers", "tasks", "users", "settings"],
      dashboardTitle: "经营驾驶舱",
    },
    operations: {
      label: "运营人员",
      tone: "cyan",
      nav: ["dashboard", "customers", "tasks", "users", "settings"],
      dashboardTitle: "运营工作台",
    },
    therapist: {
      label: "康复治疗师",
      tone: "violet",
      nav: ["dashboard", "customers", "tasks", "users", "settings"],
      dashboardTitle: "治疗工作台",
    },
  };

  const stageOptions = ["初诊建档", "适应期", "改善期", "巩固期", "续费沟通"];
  const statusOptions = ["待跟进", "治疗中", "待续费", "高风险", "已预约"];

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function now() {
    return new Date().toISOString();
  }

  function addDays(seed, amount) {
    const date = seed ? new Date(seed + "T00:00:00") : new Date();
    date.setDate(date.getDate() + amount);
    return date.toISOString().slice(0, 10);
  }

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function makeId(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 10);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderMarkdown(text) {
    const source = String(text || "").trim();
    if (!source) return '<p class="markdown-empty">暂无内容</p>';

    const lines = source.split(/\r?\n/);
    const blocks = [];
    let listBuffer = [];

    function flushList() {
      if (!listBuffer.length) return;
      blocks.push("<ul>" + listBuffer.map(function (item) { return "<li>" + item + "</li>"; }).join("") + "</ul>");
      listBuffer = [];
    }

    function inlineFormat(value) {
      return escapeHtml(value)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");
    }

    lines.forEach(function (line) {
      const trimmed = line.trim();
      if (!trimmed) {
        flushList();
        return;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        listBuffer.push(inlineFormat(trimmed.replace(/^[-*]\s+/, "")));
        return;
      }
      flushList();
      if (/^###\s+/.test(trimmed)) {
        blocks.push("<h4>" + inlineFormat(trimmed.replace(/^###\s+/, "")) + "</h4>");
      } else if (/^##\s+/.test(trimmed)) {
        blocks.push("<h3>" + inlineFormat(trimmed.replace(/^##\s+/, "")) + "</h3>");
      } else if (/^#\s+/.test(trimmed)) {
        blocks.push("<h2>" + inlineFormat(trimmed.replace(/^#\s+/, "")) + "</h2>");
      } else {
        blocks.push("<p>" + inlineFormat(trimmed) + "</p>");
      }
    });
    flushList();
    return blocks.join("");
  }

  function formatDate(value) {
    if (!value) return "未安排";
    return value.slice(5).replace("-", "/");
  }

  function formatDateTime(value) {
    if (!value) return "未记录";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const pad = function (n) {
      return String(n).padStart(2, "0");
    };
    return (
      date.getFullYear() +
      "-" +
      pad(date.getMonth() + 1) +
      "-" +
      pad(date.getDate()) +
      " " +
      pad(date.getHours()) +
      ":" +
      pad(date.getMinutes())
    );
  }

  function daysUntil(dateValue) {
    const oneDay = 1000 * 60 * 60 * 24;
    const target = new Date(dateValue + "T00:00:00").getTime();
    const current = new Date(today() + "T00:00:00").getTime();
    return Math.round((target - current) / oneDay);
  }

  function dueLabel(task) {
    const diff = daysUntil(task.dueDate);
    if (diff < 0) return "逾期 " + Math.abs(diff) + " 天";
    if (diff === 0) return "今日处理";
    if (diff === 1) return "明日处理";
    return formatDate(task.dueDate);
  }

  function stageRate(stage) {
    const map = {
      "初诊建档": 18,
      "适应期": 36,
      "改善期": 58,
      "巩固期": 80,
      "续费沟通": 94,
    };
    return map[stage] || 20;
  }

  function priorityTone(priority) {
    if (priority === "critical") return "rose";
    if (priority === "high") return "amber";
    if (priority === "medium") return "sky";
    return "slate";
  }

  function statusTone(status) {
    const map = {
      "待跟进": "amber",
      "治疗中": "cyan",
      "待续费": "emerald",
      "高风险": "rose",
      "已预约": "sky",
    };
    return map[status] || "slate";
  }

  function riskTone(level) {
    if (level >= 5) return "rose";
    if (level >= 4) return "amber";
    if (level >= 3) return "sky";
    return "emerald";
  }

  function riskLabel(level) {
    if (level >= 5) return "高危";
    if (level >= 4) return "重点";
    if (level >= 3) return "观察";
    return "稳定";
  }

  const permissionCatalog = [
    {
      key: "overview",
      label: "经营与总览",
      items: [
        { id: "analytics.view", label: "经营分析" },
        { id: "customers.view_all", label: "全客户视图" },
        { id: "tasks.view_all", label: "全任务视图" },
      ],
    },
    {
      key: "operations",
      label: "运营与执行",
      items: [
        { id: "customer_pool.manage", label: "客户池管理" },
        { id: "tasks.execute", label: "任务执行" },
        { id: "outreach.manage", label: "触达话术" },
        { id: "risk.manage", label: "风险回收" },
      ],
    },
    {
      key: "therapy",
      label: "治疗与服务",
      items: [
        { id: "therapy.schedule", label: "治疗安排" },
        { id: "followup.record", label: "跟进记录" },
        { id: "rehab.feedback", label: "康复反馈" },
        { id: "plan.manage", label: "训练计划" },
        { id: "customer_detail.view", label: "客户档案查看" },
      ],
    },
    {
      key: "system",
      label: "系统与配置",
      items: [
        { id: "permissions.manage", label: "角色权限管理" },
        { id: "users.manage", label: "系统用户管理" },
        { id: "ai.manage", label: "AI 配置" },
        { id: "ai.generate", label: "AI 生成" },
        { id: "sync.manage", label: "同步配置" },
        { id: "settings.view", label: "系统设置入口" },
      ],
    },
  ];

  const defaultRolePermissions = {
    owner: ["analytics.view", "customers.view_all", "tasks.view_all", "permissions.manage", "users.manage", "ai.manage", "sync.manage", "settings.view"],
    operations: ["customer_pool.manage", "tasks.execute", "outreach.manage", "risk.manage", "ai.generate", "settings.view"],
    therapist: ["therapy.schedule", "followup.record", "rehab.feedback", "plan.manage", "customer_detail.view", "settings.view"],
  };

  function permissionLabel(permissionId) {
    for (let groupIndex = 0; groupIndex < permissionCatalog.length; groupIndex += 1) {
      const group = permissionCatalog[groupIndex];
      for (let itemIndex = 0; itemIndex < group.items.length; itemIndex += 1) {
        if (group.items[itemIndex].id === permissionId) {
          return group.items[itemIndex].label;
        }
      }
    }
    return permissionId;
  }

  function buildDefaultPermissions() {
    return deepClone(defaultRolePermissions);
  }

  function normalizePermissions(raw) {
    const next = buildDefaultPermissions();
    if (!raw || typeof raw !== "object") return next;
    Object.keys(next).forEach(function (role) {
      if (Array.isArray(raw[role])) {
        next[role] = raw[role].filter(Boolean);
      }
    });
    return next;
  }

  function permissionListForRole(permissions, role) {
    const ids = permissions && Array.isArray(permissions[role]) ? permissions[role] : defaultRolePermissions[role] || [];
    return ids.map(permissionLabel);
  }

  function sortByDateDesc(list, key) {
    return list.slice().sort(function (left, right) {
      return String(right[key] || "").localeCompare(String(left[key] || ""));
    });
  }

  function buildDefaultState() {
    const todayValue = today();
    return {
      meta: {
        clinicName: "愈康康复门店管理系统",
        branchName: "静安旗舰门店",
        servicePhone: "400-820-2026",
        address: "上海市静安区康复路18号",
        lastSavedAt: "",
      },
      session: {
        userId: "",
      },
      sync: {
        mode: "local",
        apiBase: "",
        workspaceCode: "rehab-jingan-001",
        token: "",
        backendConnected: false,
        lastSyncedAt: "",
      },
      ai: {
        enabled: false,
        baseUrl: "https://api.openai.com/v1",
        model: "",
        apiKey: "",
        temperature: 0.4,
        lastCheckedAt: "",
      },
      ui: {
        route: BOOT_ROUTE,
        themeMode: "system",
        customerSearch: "",
        customerStage: "all",
        taskFilter: "today",
        activeCustomerId: "",
        sidebarCollapsed: false,
      },
      permissions: buildDefaultPermissions(),
      users: [
        {
          id: "user-owner-1",
          account: "boss",
          password: "boss123456",
          name: "默认老板",
          title: "门店老板",
          role: "owner",
        },
      ],
      customers: [],
      tasks: [],
      activities: [],
    };
  }

  function normalizeState(raw) {
    const base = buildDefaultState();
    const next = deepClone(base);
    if (!raw || typeof raw !== "object") return next;

    next.meta = Object.assign({}, next.meta, raw.meta || {});
    next.session = Object.assign({}, next.session, raw.session || {});
    next.sync = Object.assign({}, next.sync, raw.sync || {});
    next.ai = Object.assign({}, next.ai, raw.ai || {});
    next.ui = Object.assign({}, next.ui, raw.ui || {});
    next.ui.themeMode = normalizeThemeMode(next.ui.themeMode);
    next.permissions = normalizePermissions(raw.permissions);
    next.users = Array.isArray(raw.users) && raw.users.length ? raw.users : next.users;
    next.customers = Array.isArray(raw.customers) && raw.customers.length ? raw.customers : next.customers;
    next.tasks = Array.isArray(raw.tasks) ? raw.tasks : next.tasks;
    next.activities = Array.isArray(raw.activities) ? raw.activities : next.activities;

    if (!next.customers.find(function (item) { return item.id === next.ui.activeCustomerId; })) {
      next.ui.activeCustomerId = next.customers[0] ? next.customers[0].id : "";
    }

    return next;
  }

  function loadState() {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (cached) return normalizeState(JSON.parse(cached));
    } catch (error) {
      console.warn("state_load_failed", error);
    }
    return normalizeState(buildDefaultState());
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(deepClone(state)));
    } catch (error) {
      console.warn("state_save_failed", error);
    }
  }

  function createPendingTask(taskSeed) {
    return {
      id: makeId("task"),
      customerId: taskSeed.customerId,
      title: taskSeed.title,
      type: taskSeed.type,
      dueDate: taskSeed.dueDate,
      priority: taskSeed.priority || "medium",
      status: "open",
      assignedRole: taskSeed.assignedRole,
      assignedUserId: taskSeed.assignedUserId,
      note: taskSeed.note,
      createdAt: today(),
      completedAt: "",
    };
  }

  function taskPriorityRank(priority) {
    if (priority === "critical") return 4;
    if (priority === "high") return 3;
    if (priority === "medium") return 2;
    return 1;
  }

  function compareTaskPriority(left, right) {
    const leftDue = daysUntil(left.dueDate);
    const rightDue = daysUntil(right.dueDate);
    if (leftDue !== rightDue) return leftDue - rightDue;
    if (taskPriorityRank(left.priority) !== taskPriorityRank(right.priority)) {
      return taskPriorityRank(right.priority) - taskPriorityRank(left.priority);
    }
    return String(left.createdAt || "").localeCompare(String(right.createdAt || ""));
  }

  function nextTaskSeedFromCompletion(task, customer) {
    if (task.type === "风险救回") {
      return {
        title: "确认返店时间",
        type: "回访排期",
        dueDate: addDays(today(), 1),
        priority: "high",
        assignedRole: "operations",
        assignedUserId: customer.operationsOwnerId,
        note: "确认客户恢复联系后的首次返店时间。",
      };
    }
    if (task.type === "回访排期") {
      return {
        title: "发送到店提醒",
        type: "到店提醒",
        dueDate: addDays(today(), 2),
        priority: "medium",
        assignedRole: "therapist",
        assignedUserId: customer.therapistId,
        note: "提醒到店并同步本次训练重点。",
      };
    }
    if (task.type === "首访总结") {
      return {
        title: "锁定首次训练",
        type: "到店提醒",
        dueDate: addDays(today(), 2),
        priority: "medium",
        assignedRole: "therapist",
        assignedUserId: customer.therapistId,
        note: "确认首次正式训练时间和注意事项。",
      };
    }
    if (task.type === "续费沟通") {
      return {
        title: "巩固回访",
        type: "阶段回访",
        dueDate: addDays(today(), 4),
        priority: "medium",
        assignedRole: "operations",
        assignedUserId: customer.operationsOwnerId,
        note: "确认续费后训练执行情况，并补发巩固建议。",
      };
    }
    if (task.type === "到店提醒") {
      return {
        title: "疗效复盘",
        type: "治疗复盘",
        dueDate: addDays(today(), 3),
        priority: "medium",
        assignedRole: "therapist",
        assignedUserId: customer.therapistId,
        note: "复盘本次训练变化，并同步新的家庭练习重点。",
      };
    }
    return {
      title: "下一次跟进",
      type: "常规跟进",
      dueDate: addDays(today(), 3),
      priority: "medium",
      assignedRole: task.assignedRole,
      assignedUserId: task.assignedUserId,
      note: "延续当前节奏，安排下一次触达或到店。",
    };
  }

  const PillTag = {
    props: ["label", "tone"],
    template:
      '<span class="pill" :class="tone ? `tone-${tone}` : \'tone-slate\'">{{ label }}</span>',
  };

  const LoginView = {
    props: ["flash", "busy", "onLogin", "onRegister"],
    setup: function (props) {
      const form = reactive({
        account: "",
        password: "",
      });
      const registerForm = reactive({
        name: "",
        account: "",
        password: "",
        role: "operations",
      });
      const mode = ref("login");

      function submit() {
        props.onLogin(form.account, form.password);
      }

      function submitRegister() {
        props.onRegister({
          name: registerForm.name,
          account: registerForm.account,
          password: registerForm.password,
          role: registerForm.role,
        });
      }

      return {
        form: form,
        registerForm: registerForm,
        mode: mode,
        submit: submit,
        submitRegister: submitRegister,
      };
    },
    template: `
      <div class="login-shell">
        <div class="login-left">
          <h1>康复门店协同运营系统</h1>
          <p>愈康康复门店管理系统</p>
        </div>
        <div class="login-panel">
          <div class="auth-mode-row">
            <button class="auth-mode-btn" :class="{ active: mode === 'login' }" @click="mode = 'login'" :disabled="busy">登录</button>
            <button class="auth-mode-btn" :class="{ active: mode === 'register' }" @click="mode = 'register'" :disabled="busy">注册</button>
          </div>
          <div class="panel-head">
            <h2>{{ mode === 'login' ? '登录系统' : '注册账号' }}</h2>
          </div>
          <div class="flash-bar danger" v-if="flash">{{ flash }}</div>
          <template v-if="mode === 'login'">
            <label class="field-label">账号
              <input v-model="form.account" class="field" placeholder="请输入账号">
            </label>
            <label class="field-label">密码
              <input v-model="form.password" class="field" type="password" placeholder="请输入密码">
            </label>
            <button class="primary-btn wide" @click="submit" :disabled="busy">{{ busy ? '登录中...' : '进入系统' }}</button>
          </template>
          <template v-else>
            <label class="field-label">姓名
              <input v-model="registerForm.name" class="field" placeholder="请输入姓名">
            </label>
            <label class="field-label">账号
              <input v-model="registerForm.account" class="field" placeholder="请输入登录账号">
            </label>
            <label class="field-label">密码
              <input v-model="registerForm.password" class="field" type="password" placeholder="请输入登录密码">
            </label>
            <label class="field-label">角色
              <select v-model="registerForm.role" class="field">
                <option value="operations">运营人员</option>
                <option value="therapist">康复治疗师</option>
              </select>
            </label>
            <button class="primary-btn wide" @click="submitRegister" :disabled="busy">{{ busy ? '提交中...' : '注册并登录' }}</button>
          </template>
        </div>
      </div>
    `,
  };

  const MetricCard = {
    props: ["label", "value", "note", "tone"],
    template: `
      <div class="metric-card" :class="'metric-' + (tone || 'slate')">
        <span>{{ label }}</span>
        <strong>{{ value }}</strong>
        <p>{{ note }}</p>
      </div>
    `,
  };

  const App = {
    components: {
      PillTag: PillTag,
      LoginView: LoginView,
      MetricCard: MetricCard,
    },
    setup: function () {
      const state = reactive(loadState());
      const flash = reactive({
        text: "",
        type: "info",
      });
      const booted = ref(false);
      const navMainRef = ref(null);
      const systemThemeMedia = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
      let isPersisting = false;
      let isApplyingRemote = false;
      let syncInFlight = false;
      let autoSyncTimer = 0;

      const customerForm = reactive({
        mode: "create",
        id: "",
        name: "",
        gender: "女",
        age: 30,
        phone: "",
        source: "",
        stage: "初诊建档",
        status: "待跟进",
        riskLevel: 3,
        issue: "",
        goal: "",
        tags: "",
        therapistId: "user-therapist-1",
        operationsOwnerId: "user-ops-1",
        summary: "",
      });

      const followupForm = reactive({
        date: today(),
        type: "训练复盘",
        summary: "",
        progress: "",
        attention: "",
        feeling: "",
        plan: "",
      });

      const ui = reactive({
        loginError: "",
        loginBusy: false,
        showCustomerDrawer: false,
        showFollowupDrawer: false,
        activeTaskId: "",
        aiBusyKey: "",
        syncBusyKey: "",
        aiTab: "insight",
        permissionRole: "owner",
        sidebarAnimating: false,
      });
      const userForm = reactive({
        name: "",
        account: "",
        password: "",
        role: "operations",
      });
      const passwordForm = reactive({
        targetUserId: "",
        currentPassword: "",
        nextPassword: "",
        confirmPassword: "",
      });
      let sidebarAnimationTimer = 0;

      function emitFlash(text, type) {
        flash.text = text;
        flash.type = type || "info";
        window.clearTimeout(emitFlash.timer);
        emitFlash.timer = window.setTimeout(function () {
          flash.text = "";
          flash.type = "info";
        }, 2600);
      }

      function applyTheme() {
        applyDocumentTheme(resolvedTheme.value);
      }

      function setThemeMode(mode) {
        state.ui.themeMode = normalizeThemeMode(mode);
        applyTheme();
      }

      function toggleThemeQuick() {
        setThemeMode(resolvedTheme.value === "dark" ? "light" : "dark");
      }

      function backendBaseUrl() {
        return String(state.sync.apiBase || "").trim().replace(/\/+$/, "");
      }

      function hasBackendConfig() {
        return !!backendBaseUrl();
      }

      function backendAuthHeaders() {
        return state.sync.token
          ? {
              Authorization: "Bearer " + state.sync.token,
            }
          : {};
      }

      async function requestBackend(path, options) {
        const baseUrl = backendBaseUrl();
        if (!baseUrl) {
          throw new Error("missing_api_base");
        }

        const requestOptions = Object.assign(
          {
            method: "GET",
            headers: {},
          },
          options || {}
        );

        requestOptions.headers = Object.assign({}, requestOptions.headers || {});

        const response = await fetch(baseUrl + path, requestOptions);
        const text = await response.text();
        let payload = {};

        if (text) {
          try {
            payload = JSON.parse(text);
          } catch (error) {
            payload = { detail: text };
          }
        }

        if (!response.ok) {
          const failure = new Error(payload.detail || payload.error || text || ("request_failed_" + response.status));
          failure.status = response.status;
          failure.payload = payload;
          throw failure;
        }

        return payload;
      }

      function replaceState(nextState) {
        isApplyingRemote = true;
        Object.keys(state).forEach(function (key) {
          state[key] = nextState[key];
        });
        window.setTimeout(function () {
          isApplyingRemote = false;
        }, 0);
      }

      function workspacePayload() {
        return {
          workspaceCode: state.sync.workspaceCode,
          meta: deepClone(state.meta),
          ai: deepClone(state.ai),
          permissions: deepClone(state.permissions),
          users: deepClone(state.users),
          customers: deepClone(state.customers),
          tasks: deepClone(state.tasks),
          activities: deepClone(state.activities),
        };
      }

      async function testBackendConnection(options) {
        const silent = !!(options && options.silent);
        if (!hasBackendConfig()) {
          state.sync.backendConnected = false;
          if (!silent) emitFlash("请先填写同步接口地址", "danger");
          return false;
        }

        if (!silent) ui.syncBusyKey = "health";
        try {
          const payload = await requestBackend("/health");
          state.sync.backendConnected = true;
          if (payload.workspaceCode) {
            state.sync.workspaceCode = payload.workspaceCode;
          }
          if (!silent) emitFlash("后端连接成功", "success");
          return true;
        } catch (error) {
          console.error(error);
          state.sync.backendConnected = false;
          if (!silent) emitFlash("后端连接失败，请检查地址或服务是否启用", "danger");
          return false;
        } finally {
          if (!silent) ui.syncBusyKey = "";
        }
      }

      async function restoreBackendSession() {
        if (!hasBackendConfig() || !state.sync.token) {
          return false;
        }
        try {
          await requestBackend("/auth/session", {
            headers: backendAuthHeaders(),
          });
          state.sync.backendConnected = true;
          return true;
        } catch (error) {
          console.error(error);
          state.sync.backendConnected = false;
          state.sync.mode = "local";
          state.sync.token = "";
          return false;
        }
      }

      async function pullWorkspaceFromBackend() {
        if (!state.sync.token) {
          emitFlash("请先通过后端账号登录，再拉取工作区", "danger");
          return;
        }

        ui.syncBusyKey = "pull";
        try {
          const payload = await requestBackend("/workspace", {
            headers: backendAuthHeaders(),
          });
          const nextState = normalizeState(
            Object.assign({}, payload.workspace || {}, {
              session: deepClone(state.session),
              ui: deepClone(state.ui),
              sync: Object.assign({}, state.sync, {
                backendConnected: true,
                mode: "online",
                lastSyncedAt: now(),
              }),
            })
          );
          replaceState(nextState);
          emitFlash("已从后端拉取最新工作区", "success");
        } catch (error) {
          console.error(error);
          state.sync.backendConnected = false;
          emitFlash("拉取失败，请确认登录态和后端服务状态", "danger");
        } finally {
          ui.syncBusyKey = "";
        }
      }

      async function pushWorkspaceToBackend(options) {
        const silent = !!(options && options.silent);

        if (!state.sync.token) {
          if (!silent) emitFlash("请先通过后端账号登录，再推送工作区", "danger");
          return false;
        }

        if (syncInFlight) {
          return false;
        }

        if (!silent) ui.syncBusyKey = "push";
        syncInFlight = true;
        try {
          const payload = await requestBackend("/workspace/sync", {
            method: "POST",
            headers: Object.assign(
              {
                "Content-Type": "application/json",
              },
              backendAuthHeaders()
            ),
            body: JSON.stringify({
              workspace: workspacePayload(),
            }),
          });
          state.sync.backendConnected = true;
          state.sync.mode = "online";
          state.sync.lastSyncedAt = payload.syncedAt || now();
          if (!silent) emitFlash("本地工作区已推送到后端", "success");
          return true;
        } catch (error) {
          console.error(error);
          state.sync.backendConnected = false;
          if (!silent) emitFlash("推送失败，请检查登录态或后端服务", "danger");
          return false;
        } finally {
          syncInFlight = false;
          if (!silent) ui.syncBusyKey = "";
        }
      }

      function scheduleAutoSync() {
        window.clearTimeout(autoSyncTimer);
        if (state.sync.mode !== "online" || !state.sync.token || !hasBackendConfig()) {
          return;
        }
        autoSyncTimer = window.setTimeout(function () {
          pushWorkspaceToBackend({ silent: true });
        }, 900);
      }

      function toggleSyncMode() {
        if (state.sync.mode === "online") {
          state.sync.mode = "local";
          emitFlash("已切回本地模式", "success");
          return;
        }
        if (!state.sync.token) {
          emitFlash("请先登录后端账号，再启用在线同步", "danger");
          return;
        }
        state.sync.mode = "online";
        scheduleAutoSync();
        emitFlash("已启用在线同步", "success");
      }

      const currentUser = computed(function () {
        return (
          state.users.find(function (user) {
            return user.id === state.session.userId;
          }) || null
        );
      });

      const currentRole = computed(function () {
        return currentUser.value ? currentUser.value.role : "";
      });

      const canManagePermissions = computed(function () {
        return currentRole.value === "owner";
      });

      const canManageUsers = computed(function () {
        return currentRole.value === "owner";
      });

      const currentRoleMeta = computed(function () {
        return roleMeta[currentRole.value] || null;
      });

      const allowedRoutes = computed(function () {
        return currentRoleMeta.value ? currentRoleMeta.value.nav.concat(["detail"]) : [];
      });

      const primaryNavRoutes = computed(function () {
        const ordered = currentRole.value === "owner"
          ? ["dashboard", "customers", "detail", "tasks", "analytics"]
          : ["dashboard", "customers", "detail", "tasks"];
        return ordered.filter(function (route) {
          return allowedRoutes.value.indexOf(route) >= 0;
        });
      });

      const utilityNavRoutes = computed(function () {
        const routes = [];
        if (allowedRoutes.value.indexOf("users") >= 0) routes.push("users");
        if (allowedRoutes.value.indexOf("settings") >= 0) routes.push("settings");
        return routes;
      });

      const accessibleUsers = computed(function () {
        if (!currentUser.value) return [];
        if (canManageUsers.value) return state.users;
        return state.users.filter(function (user) {
          return user.id === currentUser.value.id;
        });
      });

      const selectedUserTarget = computed(function () {
        const candidates = accessibleUsers.value;
        if (!candidates.length) return null;
        const matched = candidates.find(function (user) {
          return user.id === passwordForm.targetUserId;
        });
        return matched || candidates[0];
      });

      const pageTitle = computed(function () {
        if (!currentUser.value) return "登录";
        return routeMeta[state.ui.route] || "工作台";
      });

      const resolvedTheme = computed(function () {
        return resolveThemeValue(state.ui.themeMode);
      });

      const todayString = computed(function () {
        return formatDate(today());
      });

      const currentRouteIsAccessible = computed(function () {
        return allowedRoutes.value.indexOf(state.ui.route) >= 0;
      });

      function ensureRoute() {
        if (!currentUser.value) return;
        if (!currentRouteIsAccessible.value) {
          state.ui.route = currentRoleMeta.value.nav[0];
        }
      }

      const visibleCustomers = computed(function () {
        const list = state.customers.filter(function (customer) {
          if (currentRole.value === "therapist") {
            return customer.therapistId === currentUser.value.id;
          }
          return true;
        });

        return list.filter(function (customer) {
          const matchesSearch =
            !state.ui.customerSearch ||
            [customer.name, customer.phone, customer.issue, customer.goal, customer.source]
              .join(" ")
              .toLowerCase()
              .indexOf(state.ui.customerSearch.toLowerCase()) >= 0;
          const matchesStage = state.ui.customerStage === "all" || customer.stage === state.ui.customerStage;
          return matchesSearch && matchesStage;
        });
      });

      const activeCustomer = computed(function () {
        return (
          state.customers.find(function (customer) {
            return customer.id === state.ui.activeCustomerId;
          }) || visibleCustomers.value[0] || null
        );
      });

      const customerPoolMetrics = computed(function () {
        const customerIds = {};
        visibleCustomers.value.forEach(function (customer) {
          customerIds[customer.id] = true;
        });
        const relatedOpenTasks = state.tasks.filter(function (task) {
          return task.status === "open" && customerIds[task.customerId];
        });
        return {
          total: visibleCustomers.value.length,
          renewal: visibleCustomers.value.filter(function (customer) {
              return customer.status === "待续费";
          }).length,
          risk: visibleCustomers.value.filter(function (customer) {
              return customer.riskLevel >= 4 || customer.status === "高风险";
          }).length,
          openTasks: relatedOpenTasks.length,
        };
      });

      const openTasks = computed(function () {
        return state.tasks
          .filter(function (task) {
            return task.status === "open";
          })
          .filter(function (task) {
            if (currentRole.value === "owner") return true;
            if (currentRole.value === "operations") return task.assignedRole !== "therapist";
            return task.assignedRole === "therapist" || task.assignedUserId === currentUser.value.id;
          })
          .sort(compareTaskPriority);
      });

      const taskScope = computed(function () {
        return state.tasks.filter(function (task) {
          if (currentRole.value === "owner") return true;
          if (currentRole.value === "operations") return task.assignedRole !== "therapist";
          return task.assignedRole === "therapist" || task.assignedUserId === currentUser.value.id;
        });
      });

      const filteredTasks = computed(function () {
        const filter = state.ui.taskFilter;
        return taskScope.value
          .filter(function (task) {
            return priorityFilterMatch(task, filter);
          })
          .sort(function (left, right) {
            if (filter === "completed") {
              return String(right.completedAt || "").localeCompare(String(left.completedAt || ""));
            }
            return compareTaskPriority(left, right);
          });
      });

      const recentActivities = computed(function () {
        return sortByDateDesc(state.activities, "date").slice(0, 8);
      });

      const ownerMetrics = computed(function () {
        const totalRevenue = state.customers.reduce(function (sum, customer) {
          return sum + Number(customer.packageValue || 0);
        }, 0);
        const renewalPotential = state.customers.reduce(function (sum, customer) {
          return sum + Number(customer.expectedRenewalValue || 0);
        }, 0);
        const highRisk = state.customers.filter(function (customer) {
          return customer.riskLevel >= 4;
        }).length;
        const todayTasks = state.tasks.filter(function (task) {
          return task.status === "open" && daysUntil(task.dueDate) <= 0;
        }).length;
        return {
          totalRevenue: totalRevenue,
          renewalPotential: renewalPotential,
          highRisk: highRisk,
          todayTasks: todayTasks,
        };
      });

      const operationsMetrics = computed(function () {
        const newLeads = state.customers.filter(function (customer) {
          return customer.stage === "初诊建档";
        }).length;
        const renewals = state.customers.filter(function (customer) {
          return customer.status === "待续费";
        }).length;
        const riskCustomers = state.customers.filter(function (customer) {
          return customer.riskLevel >= 4;
        }).length;
        const todayTasksCount = openTasks.value.filter(function (task) {
          return daysUntil(task.dueDate) <= 0;
        }).length;
        return {
          newLeads: newLeads,
          renewals: renewals,
          riskCustomers: riskCustomers,
          todayTasksCount: todayTasksCount,
        };
      });

      const therapistMetrics = computed(function () {
        const sessionsToday = openTasks.value.filter(function (task) {
          return task.assignedRole === "therapist" && daysUntil(task.dueDate) <= 1;
        }).length;
        const customersInCare = visibleCustomers.value.filter(function (customer) {
          return customer.status === "治疗中" || customer.status === "已预约";
        }).length;
        const highAttention = visibleCustomers.value.filter(function (customer) {
          return customer.riskLevel >= 4;
        }).length;
        const followupsToWrite = openTasks.value.filter(function (task) {
          return task.assignedRole === "therapist" && (task.type === "治疗复盘" || task.type === "到店提醒");
        }).length;
        return {
          sessionsToday: sessionsToday,
          customersInCare: customersInCare,
          highAttention: highAttention,
          followupsToWrite: followupsToWrite,
        };
      });

      const stageStats = computed(function () {
        const total = visibleCustomers.value.length || 1;
        return stageOptions.map(function (stage) {
          const count = visibleCustomers.value.filter(function (customer) {
            return customer.stage === stage;
          }).length;
          return {
            stage: stage,
            count: count,
            rate: Math.round((count / total) * 100),
          };
        });
      });

      const teamLoad = computed(function () {
        return state.users.map(function (user) {
          const assignedCustomers = state.customers.filter(function (customer) {
            if (user.role === "operations") return customer.operationsOwnerId === user.id;
            if (user.role === "therapist") return customer.therapistId === user.id;
            return true;
          });
          const openCount = state.tasks.filter(function (task) {
            return task.status === "open" && (task.assignedUserId === user.id || (user.role === "owner" && task.assignedRole === "owner"));
          }).length;
          return {
            id: user.id,
            name: user.name,
            title: user.title,
            role: user.role,
            customerCount: assignedCustomers.length,
            openTasks: openCount,
          };
        });
      });

      const permissionList = computed(function () {
        return permissionListForRole(state.permissions, currentRole.value);
      });

      const selectedPermissionRole = computed(function () {
        if (!canManagePermissions.value) {
          return currentRole.value || "owner";
        }
        return roleMeta[ui.permissionRole] ? ui.permissionRole : (currentRole.value || "owner");
      });

      const selectedPermissionSummary = computed(function () {
        return {
          role: selectedPermissionRole.value,
          label: roleBadge(selectedPermissionRole.value),
          tone: roleTone(selectedPermissionRole.value),
          permissions: permissionListForRole(state.permissions, selectedPermissionRole.value),
        };
      });

      function roleBadge(role) {
        return roleMeta[role] ? roleMeta[role].label : role;
      }

      function roleTone(role) {
        return roleMeta[role] ? roleMeta[role].tone : "slate";
      }

      function setPermissionRole(role) {
        ui.permissionRole = roleMeta[role] ? role : (currentRole.value || "owner");
      }

      function roleHasPermission(role, permissionId) {
        const list = state.permissions && Array.isArray(state.permissions[role]) ? state.permissions[role] : [];
        return list.indexOf(permissionId) >= 0;
      }

      function toggleRolePermission(role, permissionId) {
        if (!canManagePermissions.value) return;
        if (!state.permissions[role]) {
          state.permissions[role] = [];
        }
        const next = state.permissions[role].slice();
        const index = next.indexOf(permissionId);
        if (index >= 0) {
          next.splice(index, 1);
        } else {
          next.push(permissionId);
        }
        state.permissions[role] = next;
        emitFlash(roleMeta[role].label + " 权限已更新", "success");
      }

      function resetRolePermissions(role) {
        if (!canManagePermissions.value) return;
        state.permissions[role] = deepClone(defaultRolePermissions[role] || []);
        emitFlash(roleMeta[role].label + " 已恢复默认权限", "success");
      }

      function findCustomer(customerId) {
        return state.customers.find(function (customer) {
          return customer.id === customerId;
        });
      }

      function customerOpenTask(customerId) {
        return state.tasks
          .filter(function (task) {
            return task.customerId === customerId && task.status === "open";
          })
          .sort(compareTaskPriority)[0] || null;
      }

      function navIcon(route) {
        const map = {
          dashboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5"></path><path d="M6.5 10v9h11v-9"></path></svg>',
          customers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"></path><path d="M4 19a4 4 0 0 1 8 0"></path><path d="M16.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"></path><path d="M14.5 18a3.5 3.5 0 0 1 5.5-2.8"></path></svg>',
          detail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H10l1.7 2H17.5A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-11Z"></path><path d="M8 11h8"></path><path d="M8 15h5"></path></svg>',
          tasks: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11.5 11 13.5 15.5 9"></path><rect x="4" y="4" width="16" height="16" rx="3"></rect></svg>',
          analytics: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19h14"></path><path d="M7.5 16V10"></path><path d="M12 16V6"></path><path d="M16.5 16v-4"></path></svg>',
          users: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"></path><path d="M4.5 19a4.5 4.5 0 0 1 9 0"></path><path d="M17 9.5h3"></path><path d="M18.5 8v3"></path></svg>',
          settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"></path><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a7.6 7.6 0 0 0-1.7-1L14.5 3h-5L9 6a7.6 7.6 0 0 0-1.7 1L4.9 6 3 9.5 5 11a7 7 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 3h5l.3-3a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5c.1-.3.1-.7.1-1Z"></path></svg>',
        };
        return map[route] || routeMeta[route] || route;
      }

      function syncSidebarScroll() {
        if (!navMainRef.value) return;
        navMainRef.value.scrollTop = 0;
      }

      function toggleSidebar() {
        ui.sidebarAnimating = true;
        if (sidebarAnimationTimer) {
          window.clearTimeout(sidebarAnimationTimer);
        }
        state.ui.sidebarCollapsed = !state.ui.sidebarCollapsed;
        nextTick(function () {
          syncSidebarScroll();
          window.requestAnimationFrame(function () {
            syncSidebarScroll();
          });
        });
        sidebarAnimationTimer = window.setTimeout(function () {
          ui.sidebarAnimating = false;
          sidebarAnimationTimer = 0;
        }, 240);
      }

      function logoutIcon() {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"></path><path d="M13 8l4 4-4 4"></path><path d="M9 12h8"></path></svg>';
      }

      function followupActionLabel() {
        return activeCustomer.value ? "记录" + activeCustomer.value.name + "跟进" : "记录跟进";
      }

      function customerByTask(task) {
        return findCustomer(task.customerId);
      }

      function selectCustomer(customerId) {
        state.ui.activeCustomerId = customerId;
      }

      function setRoute(route) {
        if (!currentUser.value) return;
        if (allowedRoutes.value.indexOf(route) === -1) return;
        state.ui.route = route;
      }

      function openCustomer(customerId) {
        selectCustomer(customerId);
        if (allowedRoutes.value.indexOf("detail") === -1) {
          state.ui.route = "customers";
        } else {
          state.ui.route = "detail";
        }
      }

      function quickLogin(userId) {
        const user = state.users.find(function (item) {
          return item.id === userId;
        });
        if (!user) return;
        login(user.account, user.password);
      }

      function roleTitle(role) {
        return roleMeta[role] ? roleMeta[role].label : "系统用户";
      }

      function resetUserForm() {
        userForm.name = "";
        userForm.account = "";
        userForm.password = "";
        userForm.role = "operations";
      }

      function resetPasswordForm() {
        passwordForm.currentPassword = "";
        passwordForm.nextPassword = "";
        passwordForm.confirmPassword = "";
      }

      function syncPasswordTarget() {
        if (!accessibleUsers.value.length) {
          passwordForm.targetUserId = "";
          return;
        }
        const exists = accessibleUsers.value.some(function (user) {
          return user.id === passwordForm.targetUserId;
        });
        if (!exists) {
          passwordForm.targetUserId = accessibleUsers.value[0].id;
        }
      }

      function createLocalUser(payload) {
        return {
          id: makeId("user"),
          account: String(payload.account || "").trim(),
          password: String(payload.password || "").trim(),
          name: String(payload.name || "").trim(),
          title: roleTitle(payload.role),
          role: payload.role,
        };
      }

      function registerUser(payload, options) {
        const name = String(payload.name || "").trim();
        const account = String(payload.account || "").trim();
        const password = String(payload.password || "").trim();
        const role = roleMeta[payload.role] ? payload.role : "operations";
        if (!name || !account || !password) {
          ui.loginError = "请完整填写姓名、账号和密码";
          return;
        }
        const duplicated = state.users.find(function (user) {
          return user.account === account;
        });
        if (duplicated) {
          ui.loginError = "该账号已存在，请更换后再试";
          return;
        }
        const user = createLocalUser({
          name: name,
          account: account,
          password: password,
          role: role,
        });
        state.users.unshift(user);
        ui.loginError = "";
        if (options && options.loginAfterCreate) {
          state.session.userId = user.id;
          ensureRoute();
          emitFlash("注册成功，已进入工作台", "success");
        } else {
          emitFlash("系统用户已创建", "success");
        }
        resetUserForm();
      }

      function registerFromLogin(payload) {
        if (payload.role === "owner") {
          ui.loginError = "注册入口不支持创建门店老板账号";
          return;
        }
        registerUser(payload, { loginAfterCreate: true });
      }

      function removeUser(userId) {
        const targetIndex = state.users.findIndex(function (user) {
          return user.id === userId;
        });
        const target = targetIndex >= 0 ? state.users[targetIndex] : null;
        if (!target) return;
        if (currentUser.value && currentUser.value.id === userId) {
          emitFlash("不能删除当前登录账号", "danger");
          return;
        }
        state.users.splice(targetIndex, 1);
        syncPasswordTarget();
        emitFlash("系统用户已删除", "success");
      }

      function selectUserTarget(userId) {
        passwordForm.targetUserId = userId;
        resetPasswordForm();
      }

      function canEditUserPassword(user) {
        if (!user || !currentUser.value) return false;
        return canManageUsers.value || currentUser.value.id === user.id;
      }

      function updateUserPassword() {
        const target = selectedUserTarget.value;
        if (!target || !canEditUserPassword(target)) {
          emitFlash("当前没有可修改密码的账号", "danger");
          return;
        }
        const nextPassword = String(passwordForm.nextPassword || "").trim();
        const confirmPassword = String(passwordForm.confirmPassword || "").trim();
        if (!nextPassword || !confirmPassword) {
          emitFlash("请完整填写新密码和确认密码", "danger");
          return;
        }
        if (nextPassword !== confirmPassword) {
          emitFlash("两次输入的新密码不一致", "danger");
          return;
        }
        const isSelf = currentUser.value && currentUser.value.id === target.id;
        if (!canManageUsers.value && isSelf) {
          if (String(passwordForm.currentPassword || "") !== String(target.password || "")) {
            emitFlash("当前密码不正确", "danger");
            return;
          }
        }
        if (nextPassword.length < 6) {
          emitFlash("密码长度至少 6 位", "danger");
          return;
        }
        target.password = nextPassword;
        resetPasswordForm();
        emitFlash(isSelf ? "密码已更新" : "目标用户密码已更新", "success");
      }

      async function login(account, password) {
        const matched = state.users.find(function (user) {
          return user.account === account && user.password === password;
        });

        ui.loginBusy = true;
        ui.loginError = "";

        if (hasBackendConfig()) {
          try {
            const payload = await requestBackend("/auth/login", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                workspaceCode: state.sync.workspaceCode,
                account: account,
                password: password,
              }),
            });
            state.sync.token = payload.token || "";
            state.sync.backendConnected = true;
            if (payload.user && payload.user.id) {
              const existingIndex = state.users.findIndex(function (user) {
                return user.id === payload.user.id;
              });
              if (existingIndex >= 0) {
                state.users.splice(existingIndex, 1, Object.assign({}, state.users[existingIndex], payload.user));
              } else {
                state.users.unshift(payload.user);
              }
            }
            state.session.userId = payload.user && payload.user.id ? payload.user.id : matched && matched.id;
            if (payload.summary && payload.summary.workspaceCode) {
              state.sync.workspaceCode = payload.summary.workspaceCode;
            }
            ensureRoute();
            emitFlash("已连接后端并进入工作台", "success");
            ui.loginBusy = false;
            return;
          } catch (error) {
            console.error(error);
            state.sync.backendConnected = false;
            state.sync.token = "";
            state.sync.mode = "local";
            if (!matched) {
              ui.loginError = error.status === 401 ? "账号或密码不正确" : "后端不可用，请检查服务后重试";
              ui.loginBusy = false;
              return;
            }
            state.session.userId = matched.id;
            ensureRoute();
            emitFlash("后端暂未连通，已切换到本地模式", "info");
            ui.loginBusy = false;
            return;
          }
        }

        if (!matched) {
          ui.loginError = "账号或密码不正确";
          ui.loginBusy = false;
          return;
        }

        state.session.userId = matched.id;
        ensureRoute();
        emitFlash("已进入" + roleMeta[matched.role].label + " 工作台", "success");
        ui.loginBusy = false;
      }

      async function logout() {
        if (state.sync.token && hasBackendConfig()) {
          try {
            await requestBackend("/auth/logout", {
              method: "POST",
              headers: backendAuthHeaders(),
            });
          } catch (error) {
            console.error(error);
          }
        }

        state.session.userId = "";
        state.sync.token = "";
        state.sync.mode = "local";
        state.sync.backendConnected = false;
        ui.loginBusy = false;
        ui.loginError = "";
        state.ui.route = BOOT_ROUTE;
      }

      function openCustomerDrawer(mode) {
        ui.showCustomerDrawer = true;
        customerForm.mode = mode;
        if (mode === "edit" && activeCustomer.value) {
          const customer = activeCustomer.value;
          customerForm.id = customer.id;
          customerForm.name = customer.name;
          customerForm.gender = customer.gender;
          customerForm.age = customer.age;
          customerForm.phone = customer.phone;
          customerForm.source = customer.source;
          customerForm.stage = customer.stage;
          customerForm.status = customer.status;
          customerForm.riskLevel = customer.riskLevel;
          customerForm.issue = customer.issue;
          customerForm.goal = customer.goal;
          customerForm.tags = customer.tags.join(", ");
          customerForm.therapistId = customer.therapistId;
          customerForm.operationsOwnerId = customer.operationsOwnerId;
          customerForm.summary = customer.summary;
        } else {
          customerForm.id = "";
          customerForm.name = "";
          customerForm.gender = "女";
          customerForm.age = 30;
          customerForm.phone = "";
          customerForm.source = "";
          customerForm.stage = "初诊建档";
          customerForm.status = "待跟进";
          customerForm.riskLevel = 3;
          customerForm.issue = "";
          customerForm.goal = "";
          customerForm.tags = "";
          customerForm.therapistId = "user-therapist-1";
          customerForm.operationsOwnerId = "user-ops-1";
          customerForm.summary = "";
        }
      }

      function saveCustomer() {
        if (!customerForm.name || !customerForm.phone || !customerForm.issue || !customerForm.goal) {
          emitFlash("请先补全客户关键信息", "danger");
          return;
        }
        if (customerForm.mode === "edit" && customerForm.id) {
          const target = findCustomer(customerForm.id);
          if (!target) return;
          target.name = customerForm.name;
          target.gender = customerForm.gender;
          target.age = Number(customerForm.age);
          target.phone = customerForm.phone;
          target.source = customerForm.source;
          target.stage = customerForm.stage;
          target.status = customerForm.status;
          target.riskLevel = Number(customerForm.riskLevel);
          target.issue = customerForm.issue;
          target.goal = customerForm.goal;
          target.tags = customerForm.tags
            .split(",")
            .map(function (item) { return item.trim(); })
            .filter(Boolean);
          target.therapistId = customerForm.therapistId;
          target.operationsOwnerId = customerForm.operationsOwnerId;
          target.summary = customerForm.summary || target.summary;
          state.activities.unshift({
            id: makeId("activity"),
            date: today(),
            type: "客户更新",
            customerId: target.id,
            actor: currentUser.value.name,
            content: "已更新客户档案和责任人配置。",
          });
          emitFlash("客户信息已保存", "success");
        } else {
          const newCustomerId = makeId("customer");
          state.customers.unshift({
            id: newCustomerId,
            name: customerForm.name,
            gender: customerForm.gender,
            age: Number(customerForm.age),
            phone: customerForm.phone,
            source: customerForm.source || "主动录入",
            stage: customerForm.stage,
            status: customerForm.status,
            riskLevel: Number(customerForm.riskLevel),
            issue: customerForm.issue,
            goal: customerForm.goal,
            tags: customerForm.tags
              .split(",")
              .map(function (item) { return item.trim(); })
              .filter(Boolean),
            operationsOwnerId: customerForm.operationsOwnerId,
            therapistId: customerForm.therapistId,
            packageValue: 6800,
            expectedRenewalValue: 2200,
            lastVisit: today(),
            adherence: "中",
            intentScore: customerForm.status === "待续费" ? 72 : 60,
            summary: customerForm.summary || "客户已建档，待补充首次正式跟进。",
            memberMessage: "",
            teamPlan: "",
            ai: {
              insight: "",
              memberMessage: "",
              teamPlan: "",
              updatedAt: "",
            },
            followups: [],
          });
          state.tasks.unshift(
            createPendingTask({
              customerId: newCustomerId,
              title: "补充首次跟进",
              type: "首访总结",
              dueDate: today(),
              priority: "medium",
              assignedRole: "operations",
              assignedUserId: customerForm.operationsOwnerId,
              note: "完成首访总结并安排首次训练。",
            })
          );
          state.activities.unshift({
            id: makeId("activity"),
            date: today(),
            type: "客户建档",
            customerId: newCustomerId,
            actor: currentUser.value.name,
            content: "已录入新客户并生成首条任务。",
          });
          state.ui.activeCustomerId = newCustomerId;
          state.ui.route = "detail";
          emitFlash("新客户已建档", "success");
        }
        ui.showCustomerDrawer = false;
      }

      function openFollowupDrawer() {
        if (!activeCustomer.value) return;
        followupForm.date = today();
        followupForm.type = "训练复盘";
        followupForm.summary = activeCustomer.value.summary || "";
        followupForm.progress = "";
        followupForm.attention = "";
        followupForm.feeling = "";
        followupForm.plan = "";
        ui.showFollowupDrawer = true;
      }

      function saveFollowup() {
        const customer = activeCustomer.value;
        if (!customer) return;
        if (!followupForm.progress || !followupForm.attention || !followupForm.plan) {
          emitFlash("请补全跟进记录中的改善、风险和计划", "danger");
          return;
        }
        customer.followups.unshift({
          id: makeId("followup"),
          date: followupForm.date,
          type: followupForm.type,
          summary: followupForm.summary,
          progress: followupForm.progress,
          attention: followupForm.attention,
          feeling: followupForm.feeling,
          plan: followupForm.plan,
        });
        customer.summary = followupForm.progress + "；仍需关注：" + followupForm.attention;
        customer.memberMessage = "本次看到的主要改善是" + followupForm.progress + "。接下来重点还是放在" + followupForm.attention + "，这样更容易把变化稳定住。";
        customer.teamPlan = "先确认改善：" + followupForm.progress + "；再说明风险：" + followupForm.attention + "；最后推进动作：" + followupForm.plan + "。";
        customer.lastVisit = followupForm.date;
        state.activities.unshift({
          id: makeId("activity"),
          date: today(),
          type: "跟进已保存",
          customerId: customer.id,
          actor: currentUser.value.name,
          content: "已写入新的治疗跟进记录。",
        });
        ui.showFollowupDrawer = false;
        emitFlash("跟进记录已保存", "success");
      }

      function completeTask(taskId) {
        const task = state.tasks.find(function (item) {
          return item.id === taskId;
        });
        if (!task || task.status === "completed") return;

        const customer = findCustomer(task.customerId);
        if (!customer) return;

        task.status = "completed";
        task.completedAt = now();
        task.completedBy = currentUser.value.id;
        if (ui.activeTaskId === task.id) {
          ui.activeTaskId = "";
        }
        customer.lastVisit = today();

        if (task.type === "风险救回") {
          customer.status = "待跟进";
          customer.riskLevel = 4;
        } else if (task.type === "续费沟通") {
          customer.status = "治疗中";
          customer.stage = "巩固期";
          customer.expectedRenewalValue = 0;
        } else if (task.type === "首访总结") {
          customer.status = "已预约";
          customer.stage = "适应期";
        }

        const nextTaskSeed = nextTaskSeedFromCompletion(task, customer);
        state.tasks.unshift(
          createPendingTask({
            customerId: customer.id,
            title: nextTaskSeed.title,
            type: nextTaskSeed.type,
            dueDate: nextTaskSeed.dueDate,
            priority: nextTaskSeed.priority,
            assignedRole: nextTaskSeed.assignedRole,
            assignedUserId: nextTaskSeed.assignedUserId,
            note: nextTaskSeed.note,
          })
        );

        state.activities.unshift({
          id: makeId("activity"),
          date: today(),
          type: "任务完成",
          customerId: customer.id,
          actor: currentUser.value.name,
          content: "已完成“" + task.title + "”，并生成下一步任务。",
        });

        emitFlash("任务已完成，下一步任务已生成", "success");
      }

      function snoozeTask(taskId, amount) {
        const task = state.tasks.find(function (item) {
          return item.id === taskId;
        });
        if (!task || task.status === "completed") return;
        const baseDate = daysUntil(task.dueDate) < 0 ? today() : task.dueDate;
        task.dueDate = addDays(baseDate, amount || 1);
        state.activities.unshift({
          id: makeId("activity"),
          date: today(),
          type: "任务延后",
          customerId: task.customerId,
          actor: currentUser.value.name,
          content: "已将“" + task.title + "”顺延到 " + formatDate(task.dueDate) + "。",
        });
        emitFlash("任务已顺延到 " + formatDate(task.dueDate), "success");
      }

      function focusTask(taskId) {
        ui.activeTaskId = taskId;
        state.ui.taskFilter = "open";
        state.ui.route = "tasks";
      }

      function nextTaskPreview(task) {
        if (!task || task.status === "completed") return "";
        const customer = findCustomer(task.customerId);
        if (!customer) return "";
        const nextTask = nextTaskSeedFromCompletion(task, customer);
        return "完成后将自动进入“" + nextTask.title + "”，由" + taskRoleLabel(nextTask.assignedRole) + "继续跟进。";
      }

      async function requestAi(messages) {
        const response = await fetch(String(state.ai.baseUrl || "").replace(/\/+$/, "") + "/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.ai.apiKey,
          },
          body: JSON.stringify({
            model: state.ai.model,
            temperature: Number(state.ai.temperature) || 0.4,
            messages: messages,
          }),
        });

        if (!response.ok) {
          throw new Error(await response.text());
        }

        const payload = await response.json();
        const content = payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content;
        return Array.isArray(content)
          ? content.map(function (part) { return typeof part === "string" ? part : part.text || ""; }).join("").trim()
          : String(content || "").trim();
      }

      async function testAiConnection() {
        if (!state.ai.enabled || !state.ai.baseUrl || !state.ai.model || !state.ai.apiKey) {
          emitFlash("请先补全 AI 配置", "danger");
          return;
        }
        ui.aiBusyKey = "test";
        try {
          const result = await requestAi([{ role: "user", content: "请只回复：连接成功" }]);
          state.ai.lastCheckedAt = now();
          emitFlash("AI 连接成功：" + result, "success");
        } catch (error) {
          console.error(error);
          emitFlash("AI 连接失败，请检查接口地址和密钥", "danger");
        } finally {
          ui.aiBusyKey = "";
        }
      }

      async function generateAi(mode) {
        if (!activeCustomer.value) return;
        if (!state.ai.enabled || !state.ai.baseUrl || !state.ai.model || !state.ai.apiKey) {
          emitFlash("请先在系统设置中完成 AI 接入", "danger");
          return;
        }
        ui.aiBusyKey = mode;
        ui.aiTab = mode;
        try {
          const customer = activeCustomer.value;
          const context = JSON.stringify(
            {
              客户: customer.name,
              阶段: customer.stage,
              状态: customer.status,
              风险: customer.riskLevel,
              问题: customer.issue,
              目标: customer.goal,
              最近总结: customer.summary,
              最新跟进: customer.followups[0] || null,
            },
            null,
            2
          );
          let messages = [];
          if (mode === "insight") {
            messages = [
              { role: "system", content: "你是康复门店的资深运营顾问，请输出今日运营洞察、风险判断和下一步动作。" },
              { role: "user", content: context },
            ];
          } else if (mode === "memberMessage") {
            messages = [
              { role: "system", content: "你是康复门店顾问，请生成一段可直接发给客户的中文消息，简洁自然，不要过度营销。" },
              { role: "user", content: context },
            ];
          } else {
            messages = [
              { role: "system", content: "你是门店执行助理，请生成内部执行脚本，分成开场、判断和收尾动作。" },
              { role: "user", content: context },
            ];
          }
          const result = await requestAi(messages);
          customer.ai[mode] = result;
          customer.ai.updatedAt = now();
          state.activities.unshift({
            id: makeId("activity"),
            date: today(),
            type: "AI 输出已更新",
            customerId: customer.id,
            actor: currentUser.value.name,
            content: "已生成 " + customer.name + " 的 AI 内容。",
          });
          emitFlash("AI 内容已写入客户档案", "success");
        } catch (error) {
          console.error(error);
          emitFlash("AI 生成失败，请检查当前接口配置", "danger");
        } finally {
          ui.aiBusyKey = "";
        }
      }

      function exportJson() {
        const blob = new Blob([JSON.stringify(deepClone(state), null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "rehab-scrm-workspace-" + today() + ".json";
        link.click();
        URL.revokeObjectURL(url);
        state.sync.lastSyncedAt = now();
        emitFlash("工作区数据已导出", "success");
      }

      function importJson(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function (loadEvent) {
          try {
            const next = normalizeState(JSON.parse(String(loadEvent.target.result || "{}")));
            Object.keys(state).forEach(function (key) {
              state[key] = next[key];
            });
            emitFlash("工作区数据已导入", "success");
          } catch (error) {
            console.error(error);
            emitFlash("导入失败，请确认文件格式正确", "danger");
          }
        };
        reader.readAsText(file, "utf-8");
        event.target.value = "";
      }

      function resetWorkspace() {
        if (!window.confirm("确认恢复初始化数据吗？当前本地数据将被覆盖。")) return;
        const next = buildDefaultState();
        Object.keys(state).forEach(function (key) {
          state[key] = next[key];
        });
        emitFlash("初始化数据已恢复", "success");
      }

      function userName(userId) {
        const user = state.users.find(function (item) {
          return item.id === userId;
        });
        return user ? user.name : "未分配";
      }

      function priorityLabel(priority) {
        if (priority === "critical") return "特急";
        if (priority === "high") return "高优先";
        if (priority === "medium") return "常规";
        return "低优先";
      }

      function priorityDescription(priority) {
        if (priority === "critical") return "立即升级处理";
        if (priority === "high") return "优先安排处理";
        if (priority === "medium") return "按计划完成";
        return "排入低优先队列";
      }

      function urgencyTone(task) {
        const diff = daysUntil(task.dueDate);
        if (task.status === "completed") return "emerald";
        if (diff < 0) return "rose";
        if (diff === 0) return "amber";
        if (diff === 1) return "sky";
        return "slate";
      }

      function priorityFilterMatch(task, filter) {
        if (filter === "today") return task.status === "open" && daysUntil(task.dueDate) <= 0;
        if (filter === "open") return task.status === "open";
        if (filter === "completed") return task.status === "completed";
        if (filter === "critical") return task.status === "open" && (task.priority === "critical" || task.priority === "high");
        return true;
      }

      function taskFilterLabel(filter) {
        const map = {
          today: "今日与逾期",
          open: "全部未完成",
          critical: "高优先级",
          completed: "已完成",
        };
        return map[filter] || "任务队列";
      }

      function activeTaskSummary(filter) {
        if (filter === "today") return "只显示今天必须处理和已经逾期的任务。";
        if (filter === "open") return "显示当前仍需推进的全部任务。";
        if (filter === "critical") return "显示特急和高优先两档任务，标签和配色完全一致。";
        if (filter === "completed") return "显示已归档任务，便于复盘完成时间和责任人。";
        return "";
      }

      function taskCardClass(task) {
        if (task.status === "completed") return "task-card-done";
        if (daysUntil(task.dueDate) < 0 || task.priority === "critical") return "task-card-hot";
        if (daysUntil(task.dueDate) === 0 || task.priority === "high") return "task-card-focus";
        return "task-card-normal";
      }

      function taskPriorityBannerClass(task) {
        if (task.priority === "critical") return "priority-banner-critical";
        if (task.priority === "high") return "priority-banner-high";
        if (task.priority === "medium") return "priority-banner-medium";
        return "priority-banner-low";
      }

      function taskRoleLabel(role) {
        if (role === "operations") return "运营处理";
        if (role === "therapist") return "治疗执行";
        if (role === "owner") return "老板关注";
        return "待分配";
      }

      function taskUrgencyLabel(task) {
        const diff = daysUntil(task.dueDate);
        if (task.status === "completed") return "已完成";
        if (diff < 0) return "已逾期 " + Math.abs(diff) + " 天";
        if (diff === 0) return "今天必须处理";
        if (diff === 1) return "明天处理";
        return formatDate(task.dueDate);
      }

      function taskReason(task) {
        const customer = customerByTask(task);
        if (!customer) return "当前任务缺少对应客户信息";
        if (task.priority === "critical") return "客户风险高，继续拖延会直接影响到店或留存。";
        if (customer.status === "待续费") return "已经进入续费窗口，应尽快推进承接动作。";
        if (task.assignedRole === "therapist") return "这项任务和治疗体验直接相关，需要治疗师跟进。";
        return "这是当前阶段的正常推进动作，需要按节奏完成。";
      }

      function detailFocusCards(customer) {
        if (!customer) return [];
        if (currentRole.value === "operations") {
          return [
            { label: "留存风险", value: riskLabel(customer.riskLevel) + " / " + customer.status },
            { label: "续费机会", value: "¥" + Number(customer.expectedRenewalValue || 0).toLocaleString() },
            { label: "沟通负责人", value: userName(customer.operationsOwnerId) },
            { label: "当前目标", value: customer.goal },
          ];
        }
        if (currentRole.value === "therapist") {
          return [
            { label: "治疗目标", value: customer.goal },
            { label: "服务关注点", value: customer.issue },
            { label: "家庭执行", value: customer.adherence || "未记录" },
            { label: "治疗负责人", value: userName(customer.therapistId) },
          ];
        }
        return [
          { label: "客户总包金额", value: "¥" + Number(customer.packageValue || 0).toLocaleString() },
          { label: "续费潜力", value: "¥" + Number(customer.expectedRenewalValue || 0).toLocaleString() },
          { label: "运营负责人", value: userName(customer.operationsOwnerId) },
          { label: "治疗负责人", value: userName(customer.therapistId) },
        ];
      }

      function roleDetailTitle() {
        if (currentRole.value === "operations") return "留存与转化视图";
        if (currentRole.value === "therapist") return "治疗与服务视图";
        return "经营总览";
      }

      function roleDetailSummary(customer) {
        if (!customer) return "";
        if (currentRole.value === "operations") {
          return customer.teamPlan || customer.summary;
        }
        if (currentRole.value === "therapist") {
          return customer.followups[0]
            ? customer.followups[0].progress + "；需继续关注：" + customer.followups[0].attention
            : customer.summary;
        }
        return customer.summary;
      }

      function aiTabLabel(tab) {
        if (tab === "insight") return currentRole.value === "therapist" ? "治疗洞察" : "运营洞察";
        if (tab === "memberMessage") return "客户消息";
        return currentRole.value === "therapist" ? "服务脚本" : "执行脚本";
      }

      function aiTabContent(customer, tab) {
        if (!customer) return "";
        if (tab === "insight") return customer.ai.insight || customer.summary;
        if (tab === "memberMessage") return customer.ai.memberMessage || customer.memberMessage;
        return customer.ai.teamPlan || customer.teamPlan;
      }

      function generatedAiValue(customer, tab) {
        if (!customer || !customer.ai) return "";
        if (tab === "insight") return customer.ai.insight || "";
        if (tab === "memberMessage") return customer.ai.memberMessage || "";
        return customer.ai.teamPlan || "";
      }

      function aiActionLabel(customer, tab) {
        return (generatedAiValue(customer, tab) ? "重新生成" : "生成") + aiTabLabel(tab);
      }

      function persistWorkspace() {
        if (isPersisting) return;
        isPersisting = true;
        state.meta.lastSavedAt = now();
        saveState(state);
        isPersisting = false;
      }

      watch(
        function () {
          const snapshot = deepClone(state);
          snapshot.meta.lastSavedAt = "";
          return snapshot;
        },
        function () {
          if (!booted.value || isPersisting || isApplyingRemote) return;
          persistWorkspace();
          scheduleAutoSync();
        },
        { deep: true }
      );

      watch(
        function () {
          return state.session.userId;
        },
        function () {
          ensureRoute();
          setPermissionRole(currentRole.value || "owner");
          syncPasswordTarget();
          resetPasswordForm();
        }
      );

      watch(
        function () {
          return accessibleUsers.value.map(function (user) {
            return user.id;
          }).join("|");
        },
        function () {
          syncPasswordTarget();
        }
      );

      watch(
        function () {
          return state.ui.route + "::" + state.meta.clinicName;
        },
        function () {
          document.title = state.meta.clinicName + " - " + (routeMeta[state.ui.route] || "工作台");
        }
      );

      watch(
        function () {
          return resolvedTheme.value;
        },
        function () {
          applyTheme();
        }
      );

      onMounted(function () {
        booted.value = true;
        ensureRoute();
        syncPasswordTarget();
        document.title = state.meta.clinicName + " - " + (routeMeta[state.ui.route] || "工作台");
        applyTheme();
        if (systemThemeMedia) {
          if (systemThemeMedia.addEventListener) {
            systemThemeMedia.addEventListener("change", applyTheme);
          } else if (systemThemeMedia.addListener) {
            systemThemeMedia.addListener(applyTheme);
          }
        }
        if (hasBackendConfig()) {
          testBackendConnection({ silent: true });
          restoreBackendSession();
        }
      });

      onBeforeUnmount(function () {
        if (!systemThemeMedia) return;
        if (systemThemeMedia.removeEventListener) {
          systemThemeMedia.removeEventListener("change", applyTheme);
        } else if (systemThemeMedia.removeListener) {
          systemThemeMedia.removeListener(applyTheme);
        }
      });

      return {
        state: state,
        flash: flash,
        ui: ui,
        customerForm: customerForm,
        followupForm: followupForm,
        currentUser: currentUser,
        currentRole: currentRole,
        currentRoleMeta: currentRoleMeta,
        allowedRoutes: allowedRoutes,
        pageTitle: pageTitle,
        todayString: todayString,
        primaryNavRoutes: primaryNavRoutes,
        utilityNavRoutes: utilityNavRoutes,
        resolvedTheme: resolvedTheme,
        visibleCustomers: visibleCustomers,
        activeCustomer: activeCustomer,
        customerPoolMetrics: customerPoolMetrics,
        openTasks: openTasks,
        taskScope: taskScope,
        filteredTasks: filteredTasks,
        recentActivities: recentActivities,
        ownerMetrics: ownerMetrics,
        operationsMetrics: operationsMetrics,
        therapistMetrics: therapistMetrics,
        stageStats: stageStats,
        teamLoad: teamLoad,
        permissionList: permissionList,
        canManagePermissions: canManagePermissions,
        canManageUsers: canManageUsers,
        selectedPermissionRole: selectedPermissionRole,
        selectedPermissionSummary: selectedPermissionSummary,
        accessibleUsers: accessibleUsers,
        selectedUserTarget: selectedUserTarget,
        permissionCatalog: permissionCatalog,
        routeMeta: routeMeta,
        roleMeta: roleMeta,
        roleTitle: roleTitle,
        stageOptions: stageOptions,
        statusOptions: statusOptions,
        setRoute: setRoute,
        openCustomer: openCustomer,
        quickLogin: quickLogin,
        login: login,
        registerFromLogin: registerFromLogin,
        registerUser: registerUser,
        logout: logout,
        roleBadge: roleBadge,
        roleTone: roleTone,
        setPermissionRole: setPermissionRole,
        roleHasPermission: roleHasPermission,
        toggleRolePermission: toggleRolePermission,
        resetRolePermissions: resetRolePermissions,
        permissionListForRole: permissionListForRole,
        customerOpenTask: customerOpenTask,
        customerByTask: customerByTask,
        selectCustomer: selectCustomer,
        navIcon: navIcon,
        logoutIcon: logoutIcon,
        toggleSidebar: toggleSidebar,
        navMainRef: navMainRef,
        followupActionLabel: followupActionLabel,
        formatDate: formatDate,
        formatDateTime: formatDateTime,
        daysUntil: daysUntil,
        renderMarkdown: renderMarkdown,
        dueLabel: dueLabel,
        priorityTone: priorityTone,
        priorityLabel: priorityLabel,
        priorityDescription: priorityDescription,
        urgencyTone: urgencyTone,
        taskFilterLabel: taskFilterLabel,
        activeTaskSummary: activeTaskSummary,
        taskCardClass: taskCardClass,
        taskPriorityBannerClass: taskPriorityBannerClass,
        taskRoleLabel: taskRoleLabel,
        taskUrgencyLabel: taskUrgencyLabel,
        taskReason: taskReason,
        statusTone: statusTone,
        riskTone: riskTone,
        riskLabel: riskLabel,
        stageRate: stageRate,
        detailFocusCards: detailFocusCards,
        roleDetailTitle: roleDetailTitle,
        roleDetailSummary: roleDetailSummary,
        aiTabLabel: aiTabLabel,
        aiTabContent: aiTabContent,
        generatedAiValue: generatedAiValue,
        aiActionLabel: aiActionLabel,
        openCustomerDrawer: openCustomerDrawer,
        saveCustomer: saveCustomer,
        openFollowupDrawer: openFollowupDrawer,
        saveFollowup: saveFollowup,
        completeTask: completeTask,
        snoozeTask: snoozeTask,
        focusTask: focusTask,
        nextTaskPreview: nextTaskPreview,
        generateAi: generateAi,
        setThemeMode: setThemeMode,
        toggleThemeQuick: toggleThemeQuick,
        testBackendConnection: testBackendConnection,
        pullWorkspaceFromBackend: pullWorkspaceFromBackend,
        pushWorkspaceToBackend: pushWorkspaceToBackend,
        toggleSyncMode: toggleSyncMode,
        testAiConnection: testAiConnection,
        exportJson: exportJson,
        importJson: importJson,
        resetWorkspace: resetWorkspace,
        userName: userName,
        userForm: userForm,
        resetUserForm: resetUserForm,
        removeUser: removeUser,
        passwordForm: passwordForm,
        resetPasswordForm: resetPasswordForm,
        selectUserTarget: selectUserTarget,
        canEditUserPassword: canEditUserPassword,
        updateUserPassword: updateUserPassword,
      };
    },
    template: `
      <div class="app-root">
        <LoginView
          v-if="!currentUser"
          :flash="ui.loginError"
          :busy="ui.loginBusy"
          :on-login="login"
          :on-register="registerFromLogin"
        />

        <div v-else class="workspace-shell" :class="{ 'sidebar-collapsed': state.ui.sidebarCollapsed, 'sidebar-animating': ui.sidebarAnimating }">
          <aside class="nav-shell">
            <div class="nav-head">
              <div class="brand-block">
                <div class="brand-mark">
                  <div class="brand-logo-slot" aria-label="系统 Logo 预留位">
                    <img src="assets/brand-logo.png" alt="Rehab SCRM Logo">
                  </div>
                  <div class="brand-meta">
                    <div class="brand-chip">Rehab SCRM</div>
                  </div>
                </div>
                <h1 class="brand-title">{{ state.meta.clinicName }}</h1>
                <div class="branch-row">
                  <span class="brand-branch">{{ state.meta.branchName }}</span>
                </div>
              </div>
              <div class="nav-head-controls">
                <button class="nav-toggle-btn" @click="toggleSidebar" :title="state.ui.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'" :aria-label="state.ui.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'">
                  {{ state.ui.sidebarCollapsed ? '>' : '<' }}
                </button>
                <div class="sidebar-theme-panel">
                  <div class="sidebar-theme-switcher vertical" role="group" aria-label="主题模式">
                    <button class="sidebar-theme-btn" :class="{ active: state.ui.themeMode === 'light' }" @click="setThemeMode('light')" title="白天模式" aria-label="白天模式">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.25a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V5a.75.75 0 0 1 .75-.75Zm0 12.5a.75.75 0 0 1 .75.75V19a.75.75 0 0 1-1.5 0v-1.5a.75.75 0 0 1 .75-.75Zm7.75-4.75a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5H19a.75.75 0 0 1 .75.75Zm-12.5 0a.75.75 0 0 1-.75.75H5a.75.75 0 0 1 0-1.5h1.5a.75.75 0 0 1 .75.75Zm9.132-5.632a.75.75 0 0 1 1.06 1.06l-1.06 1.061a.75.75 0 1 1-1.06-1.06l1.06-1.061Zm-7.764 7.764a.75.75 0 0 1 1.06 1.06l-1.06 1.061a.75.75 0 1 1-1.06-1.06l1.06-1.061Zm8.824 2.121a.75.75 0 0 1 0 1.06.75.75 0 0 1-1.06 0l-1.061-1.06a.75.75 0 1 1 1.06-1.061l1.061 1.06Zm-7.764-7.764a.75.75 0 0 1 0 1.06.75.75 0 0 1-1.06 0L6.557 7.428a.75.75 0 0 1 1.06-1.06l1.061 1.06ZM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/></svg>
                    </button>
                    <button class="sidebar-theme-btn" :class="{ active: state.ui.themeMode === 'system' }" @click="setThemeMode('system')" title="跟随系统" aria-label="跟随系统">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 5.25A3.25 3.25 0 0 0 3.25 8.5v7A3.25 3.25 0 0 0 6.5 18.75h11A3.25 3.25 0 0 0 20.75 15.5v-7A3.25 3.25 0 0 0 17.5 5.25h-11ZM4.75 8.5c0-.966.784-1.75 1.75-1.75h11c.966 0 1.75.784 1.75 1.75v5.25H4.75V8.5Zm0 6.75v-.75h14.5v.75c0 .966-.784 1.75-1.75 1.75h-11a1.75 1.75 0 0 1-1.75-1.75Zm5.5.25a.75.75 0 0 0 0 1.5h3.5a.75.75 0 0 0 0-1.5h-3.5Z"/></svg>
                    </button>
                    <button class="sidebar-theme-btn" :class="{ active: state.ui.themeMode === 'dark' }" @click="setThemeMode('dark')" title="夜晚模式" aria-label="夜晚模式">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.225 3.354a.75.75 0 0 1 .837.937 7.25 7.25 0 0 0 8.647 8.648.75.75 0 0 1 .937.836A10.502 10.502 0 1 1 13.225 3.354Zm-.88 1.78a9 9 0 1 0 6.51 13.364 8.75 8.75 0 0 1-6.51-13.365Z"/></svg>
                    </button>
                  </div>
                  <span class="sidebar-theme-caption">{{ state.ui.themeMode === 'light' ? '白天' : state.ui.themeMode === 'dark' ? '夜晚' : '跟随系统' }}</span>
                </div>
              </div>
            </div>

            <div class="nav-main" ref="navMainRef">
              <nav class="nav-list">
                <button
                  v-for="route in primaryNavRoutes"
                  :key="route"
                  class="nav-item"
                  :class="{ active: state.ui.route === route }"
                  @click="setRoute(route)"
                  :title="routeMeta[route]"
                  :data-label="routeMeta[route]"
                >
                  <span v-if="state.ui.sidebarCollapsed" class="nav-icon" v-html="navIcon(route)"></span>
                  <span v-else>{{ routeMeta[route] }}</span>
                </button>
              </nav>

              <div class="role-panel" :class="'role-' + currentRoleMeta.tone">
                <div>
                  <strong>{{ currentUser.name }}</strong>
                  <span>{{ currentUser.title }}</span>
                </div>
                <em>{{ currentRoleMeta.label }}</em>
              </div>

              <div class="permission-panel">
                <span>当前权限</span>
                <ul>
                  <li v-for="item in permissionList" :key="item">{{ item }}</li>
                </ul>
              </div>
            </div>

            <div class="nav-footer">
              <nav class="nav-list" v-if="utilityNavRoutes.length">
                <button
                  v-for="route in utilityNavRoutes"
                  :key="route"
                  class="nav-item nav-item-utility"
                  :class="{ active: state.ui.route === route }"
                  @click="setRoute(route)"
                  :title="routeMeta[route]"
                  :data-label="routeMeta[route]"
                >
                  <span v-if="state.ui.sidebarCollapsed" class="nav-icon" v-html="navIcon(route)"></span>
                  <span v-else>{{ routeMeta[route] }}</span>
                </button>
              </nav>
              <button
                class="nav-item nav-item-utility nav-logout-btn"
                @click="logout"
                :title="'退出登录'"
                data-label="退出登录"
              >
                <span v-if="state.ui.sidebarCollapsed" class="nav-icon" v-html="logoutIcon()"></span>
                <span v-else>退出登录</span>
              </button>
            </div>
          </aside>

          <main class="main-shell">
            <div class="flash-bar" :class="flash.type" v-if="flash.text">{{ flash.text }}</div>

            <section v-if="state.ui.route === 'dashboard'" class="page-grid">
              <template v-if="currentRole === 'owner'">
                <div class="metric-grid">
                  <MetricCard label="总在管收入" :value="'¥' + ownerMetrics.totalRevenue.toLocaleString()" note="当前客户包总额" tone="gold" />
                  <MetricCard label="续费潜力" :value="'¥' + ownerMetrics.renewalPotential.toLocaleString()" note="待推进续费金额" tone="emerald" />
                  <MetricCard label="高风险客户" :value="String(ownerMetrics.highRisk)" note="需要管理层关注" tone="rose" />
                  <MetricCard label="今日任务" :value="String(ownerMetrics.todayTasks)" note="全门店待处理任务" tone="cyan" />
                </div>
                <div class="content-grid wide">
                  <section class="section-card">
                    <div class="section-head">
                      <h3>门店任务总览</h3>
                    </div>
                    <div class="task-stack">
                      <button class="task-entry" v-for="task in openTasks.slice(0, 6)" :key="task.id" @click="openCustomer(task.customerId)">
                        <div>
                          <strong>{{ task.title }}</strong>
                          <span>{{ customerByTask(task).name }} · {{ dueLabel(task) }}</span>
                        </div>
                        <PillTag :label="priorityLabel(task.priority)" :tone="priorityTone(task.priority)" />
                      </button>
                    </div>
                  </section>
                  <section class="section-card">
                    <div class="section-head">
                      <h3>团队负载</h3>
                    </div>
                    <div class="team-grid">
                      <div class="team-card" v-for="member in teamLoad" :key="member.id">
                        <strong>{{ member.name }}</strong>
                        <span>{{ roleBadge(member.role) }}</span>
                        <div class="team-metrics">
                          <div><em>客户</em><b>{{ member.customerCount }}</b></div>
                          <div><em>待办</em><b>{{ member.openTasks }}</b></div>
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              </template>

              <template v-else-if="currentRole === 'operations'">
                <div class="metric-grid">
                  <MetricCard label="今日待办" :value="String(operationsMetrics.todayTasksCount)" note="今日与逾期任务" tone="cyan" />
                  <MetricCard label="新客承接" :value="String(operationsMetrics.newLeads)" note="初诊建档中的客户" tone="sky" />
                  <MetricCard label="续费窗口" :value="String(operationsMetrics.renewals)" note="待续费客户" tone="emerald" />
                  <MetricCard label="风险回收" :value="String(operationsMetrics.riskCustomers)" note="高风险客户数量" tone="rose" />
                </div>
                <div class="content-grid wide">
                  <section class="section-card">
                    <div class="section-head">
                      <h3>优先执行队列</h3>
                    </div>
                    <div class="task-stack">
                      <div class="task-entry active" v-for="task in openTasks.slice(0, 6)" :key="task.id">
                        <div>
                          <strong>{{ task.title }}</strong>
                          <span>{{ customerByTask(task).name }} · {{ task.note }}</span>
                        </div>
                        <div class="task-actions">
                          <PillTag :label="dueLabel(task)" :tone="priorityTone(task.priority)" />
                          <button class="mini-btn" @click="completeTask(task.id)">完成</button>
                        </div>
                      </div>
                    </div>
                  </section>
                  <section class="section-card">
                    <div class="section-head">
                      <h3>今日动态</h3>
                    </div>
                    <div class="activity-stack">
                      <div class="activity-row" v-for="activity in recentActivities" :key="activity.id">
                        <strong>{{ activity.type }}</strong>
                        <span>{{ formatDate(activity.date) }} · {{ activity.actor }}</span>
                        <p>{{ activity.content }}</p>
                      </div>
                    </div>
                  </section>
                </div>
              </template>

              <template v-else>
                <div class="metric-grid">
                  <MetricCard label="今日治疗安排" :value="String(therapistMetrics.sessionsToday)" note="治疗类任务数量" tone="violet" />
                  <MetricCard label="在管客户" :value="String(therapistMetrics.customersInCare)" note="当前治疗中的客户" tone="cyan" />
                  <MetricCard label="高关注客户" :value="String(therapistMetrics.highAttention)" note="需要重点观察" tone="rose" />
                  <MetricCard label="待写复盘" :value="String(therapistMetrics.followupsToWrite)" note="需要补充记录的任务" tone="sky" />
                </div>
                <div class="content-grid wide">
                  <section class="section-card">
                    <div class="section-head">
                      <h3>今日治疗列表</h3>
                    </div>
                    <div class="task-stack">
                      <div class="task-entry active" v-for="task in filteredTasks.slice(0, 6)" :key="task.id">
                        <div>
                          <strong>{{ task.title }}</strong>
                          <span>{{ customerByTask(task).name }} · {{ dueLabel(task) }}</span>
                        </div>
                        <div class="task-actions">
                          <button class="mini-btn" @click="openCustomer(task.customerId)">客户档案</button>
                          <button class="mini-btn" @click="completeTask(task.id)" v-if="task.status === 'open'">完成</button>
                        </div>
                      </div>
                    </div>
                  </section>
                  <section class="section-card">
                    <div class="section-head">
                      <h3>最近治疗动态</h3>
                    </div>
                    <div class="activity-stack">
                      <div class="activity-row" v-for="activity in recentActivities" :key="activity.id">
                        <strong>{{ activity.type }}</strong>
                        <span>{{ formatDate(activity.date) }} · {{ activity.actor }}</span>
                        <p>{{ activity.content }}</p>
                      </div>
                    </div>
                  </section>
                </div>
              </template>
            </section>

            <section v-if="state.ui.route === 'customers'" class="page-grid">
              <div class="content-grid wide">
                <section class="section-card">
                  <div class="section-head split">
                    <h3>客户池</h3>
                    <div class="section-head-actions">
                      <button class="primary-btn compact-action" @click="openCustomerDrawer('create')" v-if="currentRole !== 'therapist'">新增客户</button>
                    </div>
                  </div>
                  <div class="filter-row customer-filter-row">
                      <input class="field compact" v-model="state.ui.customerSearch" placeholder="搜索姓名、电话、问题、来源">
                      <select class="field compact" v-model="state.ui.customerStage">
                        <option value="all">全部阶段</option>
                        <option v-for="stage in stageOptions" :key="stage" :value="stage">{{ stage }}</option>
                      </select>
                  </div>
                  <div class="customer-pool-overview">
                    <div class="pool-metric-card">
                      <span>当前客户</span>
                      <strong>{{ customerPoolMetrics.total }}</strong>
                      <em>符合当前筛选条件的客户数量</em>
                    </div>
                    <div class="pool-metric-card">
                      <span>续费窗口</span>
                      <strong>{{ customerPoolMetrics.renewal }}</strong>
                      <em>已进入续费承接阶段的客户</em>
                    </div>
                    <div class="pool-metric-card">
                      <span>风险关注</span>
                      <strong>{{ customerPoolMetrics.risk }}</strong>
                      <em>高风险或需要重点挽回的客户</em>
                    </div>
                    <div class="pool-metric-card">
                      <span>当前待办</span>
                      <strong>{{ customerPoolMetrics.openTasks }}</strong>
                      <em>与客户池关联的未完成任务</em>
                    </div>
                  </div>
                  <div class="table-shell customer-table-shell">
                    <table class="data-table customer-table">
                      <thead>
                        <tr>
                          <th>客户信息</th>
                          <th>阶段与状态</th>
                          <th>责任分工</th>
                          <th>当前任务</th>
                          <th>最近到店</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="customer in visibleCustomers"
                          :key="customer.id"
                          @click="selectCustomer(customer.id)"
                          :class="{ 'selected-row': activeCustomer && activeCustomer.id === customer.id }"
                        >
                          <td class="customer-primary-cell">
                            <strong>{{ customer.name }}</strong>
                            <span>{{ customer.phone }} · {{ customer.source }}</span>
                            <span class="cell-note">{{ customer.issue }}</span>
                          </td>
                          <td>
                            <div class="stacked-meta">
                              <PillTag :label="customer.stage" tone="slate" />
                              <PillTag :label="customer.status" :tone="statusTone(customer.status)" />
                            </div>
                          </td>
                          <td>
                            <div class="owner-stack">
                              <strong>运营：{{ userName(customer.operationsOwnerId) }}</strong>
                              <span>治疗：{{ userName(customer.therapistId) }}</span>
                            </div>
                          </td>
                          <td>
                            <div class="task-stack-cell" v-if="customerOpenTask(customer.id)">
                              <strong>{{ customerOpenTask(customer.id).title }}</strong>
                              <span>{{ priorityLabel(customerOpenTask(customer.id).priority) }} · {{ taskUrgencyLabel(customerOpenTask(customer.id)) }}</span>
                            </div>
                            <span v-else class="muted-line">当前暂无待办</span>
                          </td>
                          <td>
                            <strong>{{ formatDate(customer.lastVisit) }}</strong>
                            <span class="cell-note">最近一次到店时间</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>
                <section class="section-card">
                  <div class="section-head">
                    <h3>当前选中客户</h3>
                  </div>
                  <template v-if="activeCustomer">
                    <div class="profile-card">
                      <div class="profile-head">
                        <div>
                          <h4>{{ activeCustomer.name }}</h4>
                          <span>{{ activeCustomer.issue }}</span>
                        </div>
                        <div class="pill-row">
                          <PillTag :label="activeCustomer.stage" tone="slate" />
                          <PillTag :label="riskLabel(activeCustomer.riskLevel)" :tone="riskTone(activeCustomer.riskLevel)" />
                        </div>
                      </div>
                      <div class="profile-grid">
                        <div><label>来源</label><strong>{{ activeCustomer.source }}</strong></div>
                        <div><label>电话</label><strong>{{ activeCustomer.phone }}</strong></div>
                        <div><label>运营</label><strong>{{ userName(activeCustomer.operationsOwnerId) }}</strong></div>
                        <div><label>治疗师</label><strong>{{ userName(activeCustomer.therapistId) }}</strong></div>
                      </div>
                      <div class="summary-box">{{ activeCustomer.summary }}</div>
                      <div class="profile-grid">
                        <div v-for="item in detailFocusCards(activeCustomer)" :key="item.label">
                          <label>{{ item.label }}</label>
                          <strong>{{ item.value }}</strong>
                        </div>
                      </div>
                      <div class="tag-row">
                        <PillTag v-for="tag in activeCustomer.tags" :key="tag" :label="tag" tone="slate" />
                      </div>
                      <div class="drawer-actions">
                        <button class="primary-btn" @click="setRoute('detail')">打开档案</button>
                        <button class="ghost-btn" @click="openFollowupDrawer()">记录{{ activeCustomer.name }}跟进</button>
                        <button class="ghost-btn" @click="openCustomerDrawer('edit')" v-if="currentRole !== 'therapist'">编辑客户</button>
                      </div>
                    </div>
                  </template>
                </section>
              </div>
            </section>

            <section v-if="state.ui.route === 'detail' && activeCustomer" class="page-grid">
              <div class="content-grid wide detail-layout">
                <section class="section-card">
                  <div class="section-head">
                    <h3>{{ roleDetailTitle() }}</h3>
                  </div>
                  <div class="profile-card hero-profile">
                    <div class="profile-head">
                      <div>
                        <h4>{{ activeCustomer.name }}</h4>
                        <span>{{ activeCustomer.goal }}</span>
                      </div>
                      <div class="pill-row">
                        <PillTag :label="activeCustomer.stage" tone="slate" />
                        <PillTag :label="activeCustomer.status" :tone="statusTone(activeCustomer.status)" />
                        <PillTag :label="riskLabel(activeCustomer.riskLevel)" :tone="riskTone(activeCustomer.riskLevel)" />
                      </div>
                    </div>
                    <div class="profile-grid four">
                      <div><label>联系电话</label><strong>{{ activeCustomer.phone }}</strong></div>
                      <div><label>运营负责人</label><strong>{{ userName(activeCustomer.operationsOwnerId) }}</strong></div>
                      <div><label>治疗师</label><strong>{{ userName(activeCustomer.therapistId) }}</strong></div>
                      <div><label>最近到店</label><strong>{{ formatDate(activeCustomer.lastVisit) }}</strong></div>
                    </div>
                    <div class="summary-box">{{ roleDetailSummary(activeCustomer) }}</div>
                    <div class="profile-grid four">
                      <div v-for="item in detailFocusCards(activeCustomer)" :key="item.label">
                        <label>{{ item.label }}</label>
                        <strong>{{ item.value }}</strong>
                      </div>
                    </div>
                  </div>

                  <div class="section-head split gap-top">
                    <h3>跟进时间线</h3>
                    <button class="ghost-btn" @click="openFollowupDrawer()">{{ followupActionLabel() }}</button>
                  </div>
                  <div class="timeline-stack">
                    <div class="timeline-item" v-for="item in activeCustomer.followups" :key="item.id">
                      <div class="timeline-date">{{ formatDate(item.date) }}</div>
                      <div class="timeline-card">
                        <div class="timeline-card-head">
                          <strong>{{ item.type }}</strong>
                          <span class="timeline-summary">{{ item.summary }}</span>
                        </div>
                        <div class="timeline-grid">
                          <div class="timeline-metric"><label>改善</label><p>{{ item.progress }}</p></div>
                          <div class="timeline-metric"><label>仍需关注</label><p>{{ item.attention }}</p></div>
                          <div class="timeline-metric"><label>客户反馈</label><p>{{ item.feeling }}</p></div>
                          <div class="timeline-metric"><label>下一步</label><p>{{ item.plan }}</p></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section class="section-card">
                  <div class="section-head">
                    <h3>{{ currentRole === 'therapist' ? '治疗支持区' : 'AI 工作区' }}</h3>
                  </div>
                  <div class="ai-workspace-head">
                    <div class="filter-row ai-tab-row">
                      <button class="tab-btn" :class="{ active: ui.aiTab === 'insight' }" @click="ui.aiTab = 'insight'">{{ aiTabLabel('insight') }}</button>
                      <button class="tab-btn" :class="{ active: ui.aiTab === 'memberMessage' }" @click="ui.aiTab = 'memberMessage'">客户消息</button>
                      <button class="tab-btn" :class="{ active: ui.aiTab === 'teamPlan' }" @click="ui.aiTab = 'teamPlan'">{{ aiTabLabel('teamPlan') }}</button>
                    </div>
                    <button class="primary-btn" @click="generateAi(ui.aiTab)">
                      {{ ui.aiBusyKey === ui.aiTab ? '生成中...' : aiActionLabel(activeCustomer, ui.aiTab) }}
                    </button>
                  </div>
                  <div class="ai-card markdown-card">
                    <label>{{ aiTabLabel(ui.aiTab) }}</label>
                    <div class="markdown-body" v-html="renderMarkdown(aiTabContent(activeCustomer, ui.aiTab))"></div>
                  </div>
                  <div class="section-head gap-top">
                    <h3>当前待办</h3>
                  </div>
                  <div class="task-mini-card" v-if="customerOpenTask(activeCustomer.id)">
                    <strong>{{ customerOpenTask(activeCustomer.id).title }}</strong>
                    <span>{{ taskUrgencyLabel(customerOpenTask(activeCustomer.id)) }} · {{ taskRoleLabel(customerOpenTask(activeCustomer.id).assignedRole) }}</span>
                    <p>{{ customerOpenTask(activeCustomer.id).note }}</p>
                    <div class="task-reason">{{ taskReason(customerOpenTask(activeCustomer.id)) }}</div>
                    <div class="task-next-step">{{ nextTaskPreview(customerOpenTask(activeCustomer.id)) }}</div>
                    <div class="task-actions wide-actions">
                      <button class="primary-btn" @click="completeTask(customerOpenTask(activeCustomer.id).id)">标记完成</button>
                      <button class="ghost-btn" @click="snoozeTask(customerOpenTask(activeCustomer.id).id, 1)">延后 1 天</button>
                      <button class="ghost-btn" @click="focusTask(customerOpenTask(activeCustomer.id).id)">进入任务中心</button>
                    </div>
                  </div>
                  <div class="empty-card" v-else>当前没有未完成任务</div>
                </section>
              </div>
            </section>

            <section v-if="state.ui.route === 'tasks'" class="page-grid">
              <div class="metric-grid">
                <MetricCard label="今日任务" :value="String(taskScope.filter(task => task.status === 'open' && daysUntil(task.dueDate) <= 0).length)" note="今日与逾期待办" tone="cyan" />
                <MetricCard label="高优先级" :value="String(taskScope.filter(task => task.status === 'open' && (task.priority === 'critical' || task.priority === 'high')).length)" note="包含特急与高优先级" tone="rose" />
                <MetricCard label="已完成" :value="String(taskScope.filter(task => task.status === 'completed').length)" note="当前角色可查看的已完成任务" tone="emerald" />
                <MetricCard label="总任务数" :value="String(taskScope.length)" note="当前角色可查看的全部任务" tone="sky" />
              </div>

              <section class="section-card">
                <div class="section-head split">
                  <h3>任务看板</h3>
                  <div class="filter-row">
                    <button class="tab-btn" :class="{ active: state.ui.taskFilter === 'today' }" @click="state.ui.taskFilter = 'today'">今日与逾期</button>
                    <button class="tab-btn" :class="{ active: state.ui.taskFilter === 'open' }" @click="state.ui.taskFilter = 'open'">全部未完成</button>
                    <button class="tab-btn" :class="{ active: state.ui.taskFilter === 'critical' }" @click="state.ui.taskFilter = 'critical'">高优先级</button>
                    <button class="tab-btn" :class="{ active: state.ui.taskFilter === 'completed' }" @click="state.ui.taskFilter = 'completed'">已完成</button>
                  </div>
                </div>
                <div class="task-legend">
                  <strong>{{ taskFilterLabel(state.ui.taskFilter) }}</strong>
                  <span>{{ activeTaskSummary(state.ui.taskFilter) }} 你当前看到的是{{ currentRole === 'operations' ? '运营任务' : currentRole === 'therapist' ? '治疗任务' : '全门店任务' }}。</span>
                </div>
                <div class="task-board">
                  <div class="task-board-card" v-for="task in filteredTasks" :key="task.id" :class="[taskCardClass(task), { active: ui.activeTaskId === task.id }]">
                    <div class="task-board-head">
                      <div>
                        <strong>{{ task.title }}</strong>
                        <span>{{ customerByTask(task).name }} · {{ userName(task.assignedUserId) }} · {{ taskRoleLabel(task.assignedRole) }}</span>
                      </div>
                      <div class="pill-row task-pill-row">
                        <PillTag :label="priorityLabel(task.priority)" :tone="priorityTone(task.priority)" />
                        <PillTag :label="taskUrgencyLabel(task)" :tone="urgencyTone(task)" />
                      </div>
                    </div>
                    <div class="task-priority-banner" :class="taskPriorityBannerClass(task)" v-if="task.status === 'open'">
                      {{ priorityDescription(task.priority) }}
                    </div>
                    <p>{{ task.note }}</p>
                    <div class="task-reason">{{ taskReason(task) }}</div>
                    <div class="task-next-step" v-if="task.status === 'open'">{{ nextTaskPreview(task) }}</div>
                    <div class="task-actions">
                      <button class="ghost-btn" @click="openCustomer(task.customerId)">客户档案</button>
                      <button class="ghost-btn" @click="snoozeTask(task.id, 1)" v-if="task.status === 'open'">延后 1 天</button>
                      <button class="primary-btn" @click="completeTask(task.id)" v-if="task.status === 'open'">标记完成</button>
                      <span class="task-complete-time" v-else>{{ formatDateTime(task.completedAt) }}</span>
                    </div>
                  </div>
                </div>
              </section>
            </section>

            <section v-if="state.ui.route === 'analytics' && currentRole === 'owner'" class="page-grid">
              <div class="metric-grid">
                  <MetricCard label="客户总量" :value="String(state.customers.length)" note="当前纳入经营的客户" tone="gold" />
                  <MetricCard label="平均意向分" :value="state.customers.length ? String(Math.round(state.customers.reduce((sum, customer) => sum + customer.intentScore, 0) / state.customers.length)) : '0'" note="续费与转化成熟度" tone="cyan" />
                  <MetricCard label="高风险占比" :value="state.customers.length ? String(Math.round((state.customers.filter(customer => customer.riskLevel >= 4).length / state.customers.length) * 100)) + '%' : '0%'" note="需要管理层关注的风险程度" tone="rose" />
                  <MetricCard label="平均阶段推进" :value="state.customers.length ? String(Math.round(stageStats.reduce((sum, item) => sum + stageRate(item.stage) * item.count, 0) / state.customers.length)) + '%' : '0%'" note="当前阶段推进完成度" tone="emerald" />
              </div>
              <div class="content-grid wide">
                <section class="section-card">
                  <div class="section-head">
                    <h3>客户阶段结构</h3>
                  </div>
                  <div class="stage-stack">
                    <div class="stage-row" v-for="item in stageStats" :key="item.stage">
                      <div class="stage-title">
                        <strong>{{ item.stage }}</strong>
                        <span>{{ item.count }} 人</span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" :style="{ width: Math.max(item.rate, item.count ? 8 : 0) + '%' }"></div>
                      </div>
                      <em>{{ item.rate }}%</em>
                    </div>
                  </div>
                </section>
                <section class="section-card">
                    <div class="section-head">
                      <h3>人员与权限</h3>
                    </div>
                  <div class="team-grid">
                    <div class="team-card permission-card" v-for="user in state.users" :key="user.id">
                      <strong>{{ user.name }}</strong>
                      <span>{{ user.title }}</span>
                      <div class="permission-list">
                          <i v-for="item in permissionListForRole(state.permissions, user.role)" :key="item">{{ item }}</i>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </section>

            <section v-if="state.ui.route === 'users'" class="page-grid">
              <div class="content-grid wide">
                <section class="section-card settings-card">
                  <div class="section-head split">
                    <h3>系统用户管理</h3>
                    <span class="settings-badge">{{ canManageUsers ? '可管理全部账号' : '仅可管理本人账号' }}</span>
                  </div>
                  <p class="settings-copy">{{ canManageUsers ? '老板可以查看全部用户，并修改所有账号密码。' : '这里可以查看当前账号信息，并修改自己的登录密码。' }}</p>
                  <div class="team-grid">
                    <div
                      class="team-card permission-card user-admin-card"
                      :class="{ 'selected-row': selectedUserTarget && selectedUserTarget.id === user.id }"
                      v-for="user in accessibleUsers"
                      :key="user.id"
                      @click="selectUserTarget(user.id)"
                    >
                      <strong>{{ user.name }}</strong>
                      <span>{{ roleTitle(user.role) }}</span>
                      <div class="permission-list">
                        <i>账号：{{ user.account }}</i>
                        <i>权限：{{ roleTitle(user.role) }}</i>
                      </div>
                      <div class="drawer-actions" v-if="canManageUsers">
                        <button class="ghost-btn danger" @click.stop="removeUser(user.id)" :disabled="currentUser && currentUser.id === user.id">删除用户</button>
                      </div>
                    </div>
                  </div>
                </section>

                <div class="settings-stack">
                  <section class="section-card settings-card">
                    <div class="section-head split">
                      <h3>更改密码</h3>
                      <span class="settings-badge">{{ selectedUserTarget ? selectedUserTarget.name : '未选择账号' }}</span>
                    </div>
                    <p class="settings-copy">{{ canManageUsers ? '老板可以为任意账号直接设置新密码。' : '修改自己的密码时，需要先输入当前密码。' }}</p>
                    <div class="form-grid">
                      <label class="field-label">目标账号
                        <input class="field" :value="selectedUserTarget ? selectedUserTarget.account : ''" disabled>
                      </label>
                      <label class="field-label">角色
                        <input class="field" :value="selectedUserTarget ? roleTitle(selectedUserTarget.role) : ''" disabled>
                      </label>
                      <label class="field-label full-span" v-if="!canManageUsers">当前密码
                        <input class="field" v-model="passwordForm.currentPassword" type="password" placeholder="请输入当前密码">
                      </label>
                      <label class="field-label">新密码
                        <input class="field" v-model="passwordForm.nextPassword" type="password" placeholder="请输入新密码">
                      </label>
                      <label class="field-label">确认新密码
                        <input class="field" v-model="passwordForm.confirmPassword" type="password" placeholder="请再次输入新密码">
                      </label>
                    </div>
                    <div class="settings-action-row">
                      <button class="primary-btn" @click="updateUserPassword">保存新密码</button>
                      <button class="ghost-btn" @click="resetPasswordForm">清空输入</button>
                    </div>
                  </section>

                  <section class="section-card settings-card" v-if="canManageUsers">
                    <div class="section-head split">
                      <h3>新增系统用户</h3>
                      <span class="settings-badge">老板可创建</span>
                    </div>
                    <p class="settings-copy">新增后可直接在登录界面使用该账号登录。建议按岗位分配角色。</p>
                    <div class="form-grid">
                      <label class="field-label">姓名
                        <input class="field" v-model="userForm.name" placeholder="请输入姓名">
                      </label>
                      <label class="field-label">账号
                        <input class="field" v-model="userForm.account" placeholder="请输入登录账号">
                      </label>
                      <label class="field-label">密码
                        <input class="field" v-model="userForm.password" type="password" placeholder="请输入登录密码">
                      </label>
                      <label class="field-label">角色
                        <select class="field" v-model="userForm.role">
                          <option value="owner">门店老板</option>
                          <option value="operations">运营人员</option>
                          <option value="therapist">康复治疗师</option>
                        </select>
                      </label>
                    </div>
                    <div class="settings-action-row">
                      <button class="primary-btn" @click="registerUser(userForm)">创建用户</button>
                      <button class="ghost-btn" @click="resetUserForm">清空表单</button>
                    </div>
                  </section>
                </div>
              </div>
            </section>

            <section v-if="state.ui.route === 'settings'" class="page-grid">
              <div class="settings-grid" :class="{ 'settings-grid-full': currentRole === 'therapist' }">
                <div class="settings-stack">
                  <section class="section-card settings-card">
                    <div class="section-head split">
                      <h3>角色权限</h3>
                      <span class="settings-badge">{{ canManagePermissions ? '当前账号可编辑权限' : '当前账号仅可查看权限' }}</span>
                    </div>
                    <p class="settings-copy">{{ canManagePermissions ? '先选择一个角色，再配置它的默认权限。修改后会立刻体现在左侧“当前权限”中。' : '当前账号只能查看权限，只有老板账号可以更改角色权限。' }}</p>
                    <div class="permission-role-picker">
                      <button
                        v-for="role in Object.keys(roleMeta)"
                        :key="'role-picker-' + role"
                        class="permission-role-chip"
                        :class="[{ active: selectedPermissionRole === role }, 'permission-tone-' + roleTone(role)]"
                        :disabled="!canManagePermissions"
                        @click="setPermissionRole(role)"
                      >
                        {{ roleBadge(role) }}
                      </button>
                    </div>
                    <div class="permission-editor-card single" :class="'permission-tone-' + roleTone(selectedPermissionSummary.role)">
                      <div class="permission-editor-head">
                        <div>
                          <strong>{{ selectedPermissionSummary.label }}</strong>
                          <span>已启用 {{ selectedPermissionSummary.permissions.length }} 项权限</span>
                        </div>
                        <button class="ghost-btn compact-action" @click="resetRolePermissions(selectedPermissionSummary.role)" :disabled="!canManagePermissions">恢复默认</button>
                      </div>
                      <div class="permission-group-grid">
                        <div class="permission-group-card" v-for="group in permissionCatalog" :key="'selected-' + group.key">
                          <div class="permission-group-title">
                            <strong>{{ group.label }}</strong>
                            <span>{{ group.items.filter(item => roleHasPermission(selectedPermissionSummary.role, item.id)).length }}/{{ group.items.length }}</span>
                          </div>
                          <div class="permission-toggle-list permission-toggle-list-single">
                            <label class="permission-toggle" :class="{ disabled: !canManagePermissions }" v-for="item in group.items" :key="'selected-' + item.id">
                              <input type="checkbox" :checked="roleHasPermission(selectedPermissionSummary.role, item.id)" :disabled="!canManagePermissions" @change="toggleRolePermission(selectedPermissionSummary.role, item.id)">
                              <span>{{ item.label }}</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section class="section-card settings-card ai-settings-card">
                    <div class="section-head split">
                      <h3>AI 接入</h3>
                      <span class="settings-badge">{{ state.ai.enabled ? 'AI 已启用' : 'AI 未启用' }}</span>
                    </div>
                    <p class="settings-copy">这里用于配置模型、密钥与连接测试。建议先验证连接，再在客户详情页使用 AI 能力。</p>
                    <div class="form-grid ai-form-grid">
                      <label class="field-label">Base URL
                        <input class="field" v-model="state.ai.baseUrl">
                      </label>
                      <label class="field-label">模型名称
                        <input class="field" v-model="state.ai.model" placeholder="例如 gpt-4.1-mini">
                      </label>
                      <label class="field-label">API Key
                        <input class="field" v-model="state.ai.apiKey" type="password">
                      </label>
                      <label class="field-label ai-temperature-field">温度
                        <input class="field" v-model="state.ai.temperature" type="number" min="0" max="1" step="0.1">
                      </label>
                    </div>
                    <div class="settings-action-row ai-settings-action-row">
                      <label class="toggle-line settings-toggle ai-settings-toggle">
                        <input type="checkbox" v-model="state.ai.enabled">
                        启用 AI 能力
                      </label>
                      <button class="primary-btn" @click="testAiConnection">{{ ui.aiBusyKey === 'test' ? '检测中...' : '测试 AI 连接' }}</button>
                      <span class="hint-text">最近检测：{{ formatDateTime(state.ai.lastCheckedAt) }}</span>
                    </div>
                  </section>

                </div>

                <div class="settings-stack settings-stack-secondary" v-if="currentRole !== 'therapist'">
                  <section class="section-card settings-card">
                    <div class="section-head split">
                      <h3>门店与同步</h3>
                      <span class="settings-badge">{{ state.sync.backendConnected ? '后端已连接' : '后端未连接' }}</span>
                    </div>
                    <p class="settings-copy">这里管理门店基础信息和后端同步。先检测连接，再决定拉取、推送或启用在线同步。</p>
                    <div class="form-grid">
                      <label class="field-label">门店名称
                        <input class="field" v-model="state.meta.clinicName">
                      </label>
                      <label class="field-label">门店分支
                        <input class="field" v-model="state.meta.branchName">
                      </label>
                      <label class="field-label">同步接口地址
                        <input class="field" v-model="state.sync.apiBase" placeholder="例如 https://api.yourdomain.com">
                      </label>
                      <label class="field-label">工作区编码
                        <input class="field" v-model="state.sync.workspaceCode">
                      </label>
                      <label class="field-label full-span">同步令牌
                        <input class="field" v-model="state.sync.token" type="password" placeholder="请输入同步令牌">
                      </label>
                    </div>
                    <div class="status-row settings-status-row">
                      <div><span>当前模式</span><strong>{{ state.sync.mode === 'local' ? '门店部署' : '在线同步' }}</strong></div>
                      <div><span>同步状态</span><strong>{{ state.sync.backendConnected ? '已连接' : '未连接' }}</strong></div>
                      <div><span>最近保存</span><strong>{{ formatDateTime(state.meta.lastSavedAt) }}</strong></div>
                    </div>
                    <div class="settings-action-grid">
                      <button class="primary-btn" @click="testBackendConnection">{{ ui.syncBusyKey === 'health' ? '检测中...' : '测试后端连接' }}</button>
                      <button class="ghost-btn" @click="pullWorkspaceFromBackend">{{ ui.syncBusyKey === 'pull' ? '拉取中...' : '从后端拉取' }}</button>
                      <button class="ghost-btn" @click="pushWorkspaceToBackend()">{{ ui.syncBusyKey === 'push' ? '推送中...' : '推送到后端' }}</button>
                      <button class="ghost-btn" @click="toggleSyncMode">{{ state.sync.mode === 'online' ? '切回本地模式' : '启用在线同步' }}</button>
                    </div>
                    <div class="settings-footnote">最近同步：{{ formatDateTime(state.sync.lastSyncedAt) }}</div>
                  </section>

                  <section class="section-card settings-card">
                    <div class="section-head split">
                      <h3>数据管理</h3>
                      <span class="settings-badge">导入、导出与重置</span>
                    </div>
                    <p class="settings-copy">导出当前工作区作为备份，导入历史 JSON 恢复内容，或将演示数据重置为初始化状态。</p>
                    <div class="settings-action-column">
                      <button class="primary-btn" @click="exportJson">导出当前工作区</button>
                      <label class="upload-btn">
                        导入备份 JSON
                        <input type="file" accept="application/json" @change="importJson">
                      </label>
                      <button class="ghost-btn danger" @click="resetWorkspace">恢复初始化数据</button>
                    </div>
                  </section>

                </div>
              </div>

            </section>
          </main>

          <div class="drawer-mask" v-if="ui.showCustomerDrawer || ui.showFollowupDrawer" @click="ui.showCustomerDrawer = false; ui.showFollowupDrawer = false"></div>

          <aside class="drawer-panel" v-if="ui.showCustomerDrawer" @click.stop>
            <div class="drawer-head">
              <h3>{{ customerForm.mode === 'edit' ? '编辑客户' : '新增客户' }}</h3>
              <button class="icon-btn" @click="ui.showCustomerDrawer = false">脳</button>
            </div>
            <div class="drawer-form">
              <label class="field-label">客户姓名<input class="field" v-model="customerForm.name"></label>
              <label class="field-label">联系电话<input class="field" v-model="customerForm.phone"></label>
              <label class="field-label">年龄<input class="field" type="number" v-model="customerForm.age"></label>
              <label class="field-label">性别
                <select class="field" v-model="customerForm.gender">
                  <option>女</option>
                  <option>男</option>
                </select>
              </label>
              <label class="field-label">来源<input class="field" v-model="customerForm.source"></label>
              <label class="field-label">阶段
                <select class="field" v-model="customerForm.stage">
                  <option v-for="stage in stageOptions" :key="stage">{{ stage }}</option>
                </select>
              </label>
              <label class="field-label">状态
                <select class="field" v-model="customerForm.status">
                  <option v-for="status in statusOptions" :key="status">{{ status }}</option>
                </select>
              </label>
              <label class="field-label">风险等级<input class="field" type="number" min="1" max="5" v-model="customerForm.riskLevel"></label>
              <label class="field-label full-span">主要问题<textarea class="field area" v-model="customerForm.issue"></textarea></label>
              <label class="field-label full-span">阶段目标<textarea class="field area" v-model="customerForm.goal"></textarea></label>
              <label class="field-label full-span">标签<input class="field" v-model="customerForm.tags" placeholder="用逗号分隔"></label>
              <label class="field-label">运营负责人
                <select class="field" v-model="customerForm.operationsOwnerId">
                  <option v-for="user in state.users.filter(user => user.role === 'operations')" :key="user.id" :value="user.id">{{ user.name }}</option>
                </select>
              </label>
              <label class="field-label">治疗师
                <select class="field" v-model="customerForm.therapistId">
                  <option v-for="user in state.users.filter(user => user.role === 'therapist')" :key="user.id" :value="user.id">{{ user.name }}</option>
                </select>
              </label>
              <label class="field-label full-span">客户摘要<textarea class="field area" v-model="customerForm.summary"></textarea></label>
            </div>
            <div class="drawer-actions">
              <button class="primary-btn" @click="saveCustomer">保存客户</button>
              <button class="ghost-btn" @click="ui.showCustomerDrawer = false">取消</button>
            </div>
          </aside>

          <aside class="drawer-panel" v-if="ui.showFollowupDrawer" @click.stop>
            <div class="drawer-head">
              <h3>{{ activeCustomer ? '记录' + activeCustomer.name + '跟进' : '记录跟进' }}</h3>
              <button class="icon-btn" @click="ui.showFollowupDrawer = false">脳</button>
            </div>
            <div class="drawer-form">
              <label class="field-label">日期<input class="field" type="date" v-model="followupForm.date"></label>
              <label class="field-label">类型<input class="field" v-model="followupForm.type"></label>
              <label class="field-label full-span">摘要<textarea class="field area" v-model="followupForm.summary"></textarea></label>
              <label class="field-label full-span">已见改善<textarea class="field area" v-model="followupForm.progress"></textarea></label>
              <label class="field-label full-span">仍需关注<textarea class="field area" v-model="followupForm.attention"></textarea></label>
              <label class="field-label full-span">客户反馈<textarea class="field area" v-model="followupForm.feeling"></textarea></label>
              <label class="field-label full-span">下一步动作<textarea class="field area" v-model="followupForm.plan"></textarea></label>
            </div>
            <div class="drawer-actions">
              <button class="primary-btn" @click="saveFollowup">保存记录</button>
              <button class="ghost-btn" @click="ui.showFollowupDrawer = false">取消</button>
            </div>
          </aside>
        </div>
      </div>
    `,
  };

  createApp(App).mount("#app");
})();




