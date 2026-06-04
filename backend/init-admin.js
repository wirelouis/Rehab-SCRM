#!/usr/bin/env node
/**
 * 生产环境初始化第一个 owner 账号。
 *
 * 用法：
 *   node init-admin.js
 *
 * 如果当前 workspace 中已经存在用户，脚本会拒绝覆盖。
 * 如果只有空 workspace.json 或空 SQLite 库，脚本会写入第一个管理员账号。
 */

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const bcrypt = require("bcryptjs");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readJsonWorkspace() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  } catch (err) {
    console.error(`workspace.json 解析失败：${err.message}`);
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
  console.error("如需重建，请先备份并清理现有数据文件。");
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
    console.warn(`SQLite 同步失败，但 workspace.json 已写入：${err.message}`);
  }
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

function questionWithDefault(label, value) {
  const suffix = value ? ` [${value}]` : "";
  return question(`${label}${suffix}: `);
}

function questionSecret(prompt) {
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

async function main() {
  const existing = baseWorkspace();

  console.log("Rehab-SCRM 管理员初始化\n");

  const workspaceCodeInput = await questionWithDefault("门店编码", existing.workspaceCode || "");
  const workspaceCode = workspaceCodeInput.trim() || existing.workspaceCode || "";
  if (!workspaceCode) {
    console.error("门店编码不能为空");
    process.exit(1);
  }

  const clinicNameInput = await questionWithDefault("门店名称", existing.meta?.clinicName || "");
  const branchNameInput = await questionWithDefault("分店名称", existing.meta?.branchName || "");

  console.log("\n创建第一个管理员账号（role: owner）\n");

  const account = await question("管理员账号: ");
  if (!account.trim() || account.trim().length < 3) {
    console.error("账号不能为空，且至少 3 个字符");
    process.exit(1);
  }

  const password = await questionSecret("管理员密码: ");
  if (!password || password.length < 6) {
    console.error("密码不能为空，且至少 6 个字符");
    process.exit(1);
  }

  const passwordConfirm = await questionSecret("确认密码: ");
  if (password !== passwordConfirm) {
    console.error("两次密码输入不一致");
    process.exit(1);
  }

  const name = await question("管理员姓名: ");
  const title = await question("职位: ");

  rl.close();

  const workspace = {
    ...existing,
    workspaceCode,
    meta: {
      ...(existing.meta || {}),
      clinicName: clinicNameInput.trim() || existing.meta?.clinicName || "康复门店",
      branchName: branchNameInput.trim() || existing.meta?.branchName || "",
      servicePhone: existing.meta?.servicePhone || "",
      address: existing.meta?.address || "",
      lastSavedAt: existing.meta?.lastSavedAt || "",
    },
    users: [
      {
        id: `user-${Date.now()}`,
        account: account.trim(),
        password: bcrypt.hashSync(password, 10),
        name: name.trim() || account.trim(),
        title: title.trim() || "管理员",
        role: "owner",
      },
    ],
    customers: existing.customers || [],
    tasks: existing.tasks || [],
    activities: existing.activities || [],
  };

  writeWorkspace(workspace);

  console.log("\n初始化完成。");
  console.log(`workspace.json：${DATA_FILE}`);
  console.log(`门店编码：${workspaceCode}`);
  console.log(`管理员账号：${account.trim()}`);
  console.log("\n现在可以启动后端服务：");
  console.log("npm.cmd run dev");
}

main().catch((err) => {
  console.error(`初始化失败：${err.message}`);
  process.exit(1);
});
