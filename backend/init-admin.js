#!/usr/bin/env node
/**
 * 初始化第一个 owner 管理员账号。
 *
 * 交互模式：
 *   node init-admin.js
 *
 * 非交互模式：
 *   INIT_ADMIN_NON_INTERACTIVE=1 WORKSPACE_CODE=clinic-shanghai-001 \
 *   CLINIC_NAME=某某康复中心 INIT_ADMIN_ACCOUNT=owner \
 *   INIT_ADMIN_PASSWORD=请替换为强密码 node init-admin.js
 *
 * 如果当前 workspace 中已经存在用户，脚本会拒绝覆盖。
 */

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const bcrypt = require("bcryptjs");
const { maskDiagnosticText } = require("./lib/diagnostics");
const { cloneDefaultRolePermissions } = require("./lib/permissions");

const REPO_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");
const NON_INTERACTIVE = process.env.INIT_ADMIN_NON_INTERACTIVE === "1";
const HELP_FLAGS = new Set(["-h", "--help", "help"]);
const LEGACY_PLACEHOLDERS = new Set([
  "rehab-jingan-001",
  "re-jingan-001",
  "Rehab SCRM",
  "Rehab-SCRM",
  "愈康康复门店管理系统",
  "静安旗舰门店",
  "400-820-2026",
  "上海市静安区康复路 18 号",
]);

function printHelp() {
  console.log(`Rehab-SCRM 初始化向导

用途：
  创建系统里的第一个“老板/管理员（owner）”账号。生产环境首次部署必须先完成这一步。

交互模式：
  node init-admin.js

非交互模式，适合自动化部署：
  INIT_ADMIN_NON_INTERACTIVE=1 \\
  WORKSPACE_CODE=clinic-shanghai-001 \\
  CLINIC_NAME=某某康复中心 \\
  INIT_ADMIN_ACCOUNT=owner \\
  INIT_ADMIN_PASSWORD=请替换为强密码 \\
  INIT_ADMIN_NAME=门店负责人 \\
  node init-admin.js

必填环境变量：
  WORKSPACE_CODE        门店编码，用于区分不同门店或工作区
  CLINIC_NAME           门店/机构正式名称
  INIT_ADMIN_ACCOUNT    管理员登录账号，至少 3 个字符
  INIT_ADMIN_PASSWORD   管理员登录密码，至少 8 个字符

可选环境变量：
  BRANCH_NAME           分店名称
  INIT_ADMIN_NAME       管理员姓名，未填写时使用登录账号

角色说明：
  第一个账号固定为老板/管理员（owner），用于完成系统设置、用户管理和权限确认。
  后续团队账号请登录系统后在“基础配置向导”里创建，角色会用中文选项展示。`);
}

if (process.argv.slice(2).some((arg) => HELP_FLAGS.has(arg))) {
  printHelp();
  process.exit(0);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readJsonWorkspace() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  } catch (err) {
    console.error(`workspace.json 解析失败：${maskDiagnosticText(err.message)}`);
    process.exit(1);
  }
}

function hasWorkspaceData(workspace) {
  return Boolean(
    workspace &&
    (workspace.workspaceCode ||
      (workspace.users || []).length ||
      (workspace.customers || []).length ||
      (workspace.tasks || []).length ||
      (workspace.activities || []).length)
  );
}

function loadDatabaseWorkspace() {
  try {
    const db = require("./lib/db");
    const migrations = require("./lib/migrations");
    const store = require("./lib/store");
    db.init();
    migrations.runMigrations();
    return store.loadFromDatabase();
  } catch {
    return null;
  }
}

function failIfUsersExist(workspace, source) {
  if ((workspace?.users || []).length === 0) return;
  console.error(`${source} 中已经存在用户，初始化终止。`);
  console.error("如需重建，请先备份数据，再清理现有数据目录或恢复到新的空目录。");
  process.exit(1);
}

function baseWorkspace() {
  const fromJson = readJsonWorkspace();
  const fromDb = loadDatabaseWorkspace();

  failIfUsersExist(fromDb, "SQLite");
  failIfUsersExist(fromJson, "workspace.json");

  if (hasWorkspaceData(fromDb)) return fromDb;
  if (fromJson) return fromJson;
  return require("./seed")();
}

function writeWorkspace(workspace) {
  ensureDir(DATA_DIR);
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(workspace, null, 2), "utf-8");
  fs.renameSync(tmp, DATA_FILE);

  try {
    const store = require("./lib/store");
    store.syncToDatabase(workspace);
  } catch (err) {
    console.warn(`SQLite 同步失败，但 workspace.json 已写入：${maskDiagnosticText(err.message)}`);
  }
}

function usableExisting(value) {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || isLegacyPlaceholder(trimmed)) return "";
  return trimmed;
}

function isLegacyPlaceholder(value) {
  if (!value || typeof value !== "string") return false;
  return LEGACY_PLACEHOLDERS.has(value.trim());
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function askRequired(label, { description, current, validate } = {}) {
  if (description) console.log(description);
  if (current) console.log(`当前检测到：${current}。直接回车可沿用，输入新内容可覆盖。`);
  while (true) {
    const answer = (await question(`${label}: `)).trim();
    const value = answer || current || "";
    const error = validate ? validate(value) : value ? null : `${label}不能为空`;
    if (!error) return value;
    console.log(`输入不符合要求：${error}`);
  }
}

async function askOptional(label, { description, current } = {}) {
  if (description) console.log(description);
  if (current) console.log(`当前检测到：${current}。直接回车可沿用，输入新内容可覆盖。`);
  const answer = (await question(`${label}（可选）: `)).trim();
  return answer || current || "";
}

function passwordError(value) {
  if (!value || value.length < 8) return "密码至少 8 个字符";
  return null;
}

function questionSecret(prompt) {
  if (!process.stdin.isTTY) return question(prompt);
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;

    process.stdout.write(prompt);
    if (stdin.setRawMode) stdin.setRawMode(true);

    let password = "";

    stdin.once("data", function onData(char) {
      char = char.toString("utf-8");

      switch (char) {
        case "\n":
        case "\r":
        case "\u0004":
          if (stdin.setRawMode) stdin.setRawMode(wasRaw);
          process.stdout.write("\n");
          resolve(password);
          break;
        case "\u0003":
          if (stdin.setRawMode) stdin.setRawMode(wasRaw);
          process.stdout.write("\n");
          process.exit(1);
          break;
        case "\u007f":
        case "\b":
          if (password.length > 0) {
            password = password.slice(0, -1);
            process.stdout.write("\b \b");
          }
          stdin.once("data", onData);
          break;
        default:
          password += char;
          process.stdout.write("*");
          stdin.once("data", onData);
          break;
      }
    });
  });
}

async function askPassword() {
  while (true) {
    const password = await questionSecret("管理员密码（至少 8 个字符）: ");
    const error = passwordError(password);
    if (error) {
      console.log(`输入不符合要求：${error}`);
      continue;
    }
    const passwordConfirm = await questionSecret("再次输入管理员密码: ");
    if (password !== passwordConfirm) {
      console.log("两次密码输入不一致，请重新输入。");
      continue;
    }
    return password;
  }
}

function validateAdminInput(input) {
  const errors = [];
  const workspaceError = workspaceCodeError(input.workspaceCode);
  if (workspaceError)
    errors.push(`WORKSPACE_CODE ${workspaceError}。建议格式：clinic-city-001，例如 clinic-shanghai-001。`);
  const clinicNameError = requiredTextError(input.clinicName, "请填写门店或机构的正式名称");
  if (clinicNameError) errors.push(`CLINIC_NAME ${clinicNameError}。`);
  if (!input.account || input.account.trim().length < 3) {
    errors.push("INIT_ADMIN_ACCOUNT 不能为空，且至少 3 个字符。");
  }
  const pwError = passwordError(input.password);
  if (pwError) errors.push(`INIT_ADMIN_PASSWORD ${pwError}。`);
  return errors;
}

function workspaceCodeError(value) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "不能为空";
  if (isLegacyPlaceholder(trimmed)) return "不能使用历史示例门店编码，请填写你的真实门店编码";
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(trimmed)) return "请使用 3-63 位小写字母、数字或短横线";
  return null;
}

function requiredTextError(value, message) {
  const trimmed = (value || "").trim();
  if (!trimmed) return message;
  if (isLegacyPlaceholder(trimmed)) return "不能使用历史示例值，请填写你的真实信息";
  return null;
}

function displayPath(file) {
  const relative = path.relative(REPO_ROOT, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.replace(/\\/g, "/");
  return maskDiagnosticText(file);
}

function unique(values) {
  return [...new Set(values.map((value) => (typeof value === "string" ? value.trim() : "")).filter(Boolean))];
}

function normalizedPermissions(existingPermissions) {
  const defaults = cloneDefaultRolePermissions();
  const source =
    existingPermissions && typeof existingPermissions === "object" && !Array.isArray(existingPermissions)
      ? existingPermissions
      : {};
  const permissions = { ...source };
  for (const [role, defaultList] of Object.entries(defaults)) {
    const existingList = Array.isArray(source[role]) ? source[role] : [];
    permissions[role] = role === "owner" ? unique([...defaultList, ...existingList]) : unique(existingList);
    if (permissions[role].length === 0) permissions[role] = [...defaultList];
  }
  return permissions;
}

function normalizedAi(existingAi) {
  return {
    enabled: false,
    baseUrl: "https://api.openai.com/v1",
    model: "",
    apiKey: "",
    temperature: 0.4,
    lastCheckedAt: "",
    ...(existingAi && typeof existingAi === "object" && !Array.isArray(existingAi) ? existingAi : {}),
  };
}

function normalizedOnboarding(existingOnboarding) {
  return {
    permissionsReviewedAt: "",
    permissionsChangedAt: "",
    completedAt: "",
    updatedAt: "",
    ...(existingOnboarding && typeof existingOnboarding === "object" && !Array.isArray(existingOnboarding)
      ? existingOnboarding
      : {}),
  };
}

function buildWorkspace(existing, input) {
  return {
    ...existing,
    workspaceCode: input.workspaceCode.trim(),
    meta: {
      ...(existing.meta || {}),
      clinicName: input.clinicName.trim(),
      branchName: input.branchName?.trim() || "",
      servicePhone: existing.meta?.servicePhone || "",
      address: existing.meta?.address || "",
      lastSavedAt: existing.meta?.lastSavedAt || "",
    },
    ai: normalizedAi(existing.ai),
    permissions: normalizedPermissions(existing.permissions),
    onboarding: normalizedOnboarding(existing.onboarding),
    users: [
      {
        id: `user-${Date.now()}`,
        account: input.account.trim(),
        password: bcrypt.hashSync(input.password, 10),
        name: input.name?.trim() || input.account.trim(),
        title: "老板/管理员",
        role: "owner",
      },
    ],
    customers: existing.customers || [],
    tasks: existing.tasks || [],
    activities: existing.activities || [],
  };
}

function printSuccess(workspace, account) {
  console.log("\n初始化完成。");
  console.log(`门店/机构：${workspace.meta.clinicName}`);
  console.log(`门店编码：${workspace.workspaceCode}`);
  console.log(`管理员账号：${account.trim()}`);
  console.log(`数据文件：${displayPath(DATA_FILE)}`);
  console.log("\n下一步：");
  console.log("1. 启动服务：生产环境通常运行 docker compose up -d --build");
  console.log("2. 打开系统：访问你在部署时配置的域名；本地调试默认访问 http://127.0.0.1:5173");
  console.log(`3. 使用管理员账号 ${account.trim()} 登录。密码不会再次显示，请妥善保管。`);
  console.log("4. 登录后进入工作台，按“基础配置向导”完成机构信息、团队账号、角色权限、客户和任务配置。");
}

function nonInteractiveInput() {
  const input = {
    workspaceCode: process.env.WORKSPACE_CODE || "",
    clinicName: process.env.CLINIC_NAME || "",
    branchName: process.env.BRANCH_NAME || "",
    account: process.env.INIT_ADMIN_ACCOUNT || "",
    password: process.env.INIT_ADMIN_PASSWORD || "",
    name: process.env.INIT_ADMIN_NAME || "",
  };
  const errors = validateAdminInput(input);
  if (errors.length > 0) {
    console.error("非交互初始化参数不完整：");
    errors.forEach((err) => console.error(`- ${err}`));
    console.error("\n查看帮助：node init-admin.js --help");
    process.exit(1);
  }
  return input;
}

function printIntro() {
  console.log("Rehab-SCRM 初始化向导\n");
  console.log("这个向导会创建系统里的第一个账号：老板/管理员（owner）。");
  console.log("该账号拥有系统设置、用户管理、权限配置等最高权限。请由门店负责人或受托管理员保管。");
  console.log("第一个账号不需要选择身份；后续运营和治疗师账号会在系统内用中文角色选项创建。");
  console.log("系统不会内置演示账号、演示客户或患者信息。\n");
}

function printSummary(input) {
  console.log("\n请确认初始化信息：");
  console.log(`- 门店/机构名称：${input.clinicName}`);
  console.log(`- 分店名称：${input.branchName || "未填写"}`);
  console.log(`- 门店编码：${input.workspaceCode}`);
  console.log(`- 第一个账号：${input.account}`);
  console.log(`- 账号角色：老板/管理员（owner）`);
  console.log(`- 管理员姓名：${input.name || input.account}`);
}

async function confirmSummary(input) {
  printSummary(input);
  const answer = (await question("\n确认创建以上信息？输入 yes 继续，其他内容取消: ")).trim().toLowerCase();
  return answer === "yes" || answer === "y" || answer === "是";
}

async function interactiveInput(existing) {
  const workspaceCode = await askRequired("门店编码", {
    description: "门店编码用于区分不同门店或工作区。建议使用小写字母、数字和短横线，例如 clinic-shanghai-001。",
    current: usableExisting(existing.workspaceCode),
    validate: workspaceCodeError,
  });
  const clinicName = await askRequired("门店/机构正式名称", {
    description: "请填写营业执照、门头或对外使用的正式名称。这里不会自动使用示例门店名。",
    current: usableExisting(existing.meta?.clinicName),
    validate: (value) => requiredTextError(value, "门店/机构正式名称不能为空"),
  });
  const branchName = await askOptional("分店名称", {
    description: "如果只有一家门店，可以留空；如果有多家门店，可填写如“旗舰店”“城西店”。",
    current: usableExisting(existing.meta?.branchName),
  });

  console.log("\n现在创建第一个登录账号。");
  console.log("这个账号固定为老板/管理员（owner），后续用户和角色请登录系统后在“用户管理”里创建。");
  console.log("角色说明：老板/管理员负责系统设置；运营负责客户跟进；治疗师负责治疗记录和复诊反馈。");
  console.log("登录后的“基础配置向导”会继续带你创建团队账号并确认角色权限。\n");

  const account = await askRequired("管理员登录账号", {
    validate: (value) => (value.trim().length >= 3 ? null : "账号至少 3 个字符"),
  });
  const password = await askPassword();
  const name = await askOptional("管理员姓名");

  return { workspaceCode, clinicName, branchName, account, password, name };
}

async function main() {
  const existing = baseWorkspace();

  if (NON_INTERACTIVE) {
    const input = nonInteractiveInput();
    const workspace = buildWorkspace(existing, input);
    writeWorkspace(workspace);
    printSuccess(workspace, input.account);
    rl.close();
    return;
  }

  printIntro();
  const input = await interactiveInput(existing);
  const confirmed = await confirmSummary(input);
  rl.close();

  if (!confirmed) {
    console.log("已取消初始化，未写入任何数据。");
    return;
  }

  const workspace = buildWorkspace(existing, input);
  writeWorkspace(workspace);
  printSuccess(workspace, input.account);
}

main().catch((err) => {
  console.error(`初始化失败：${maskDiagnosticText(err.message)}`);
  process.exit(1);
});
