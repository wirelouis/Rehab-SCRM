#!/usr/bin/env node
/**
 * init-admin.js - 生产环境初始化第一个 owner 账号
 *
 * 用法：
 *   node init-admin.js
 *
 * 交互式创建第一个管理员账号，密码自动用 bcrypt 加密。
 */

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const bcrypt = require("bcryptjs");

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");

// 确保目录存在
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 检查 workspace.json 是否已存在
if (fs.existsSync(DATA_FILE)) {
  console.error("❌ workspace.json 已存在，初始化终止。");
  console.error("   如需重新初始化，请先备份并删除现有文件：");
  console.error(`   cp ${DATA_FILE} ${DATA_FILE}.backup && rm ${DATA_FILE}`);
  process.exit(1);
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

function questionSecret(prompt) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;

    process.stdout.write(prompt);

    if (stdin.setRawMode) {
      stdin.setRawMode(true);
    }

    let password = "";

    stdin.once("data", function onData(char) {
      char = char.toString("utf-8");

      switch (char) {
        case "\n":
        case "\r":
        case "": // Ctrl-D
          stdin.setRawMode(wasRaw);
          process.stdout.write("\n");
          resolve(password);
          break;
        case "": // Ctrl-C
          stdin.setRawMode(wasRaw);
          process.stdout.write("\n");
          process.exit(1);
          break;
        case "": // Backspace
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
  console.log("🚀 Rehab SCRM - 初始化管理员账号\n");

  const workspaceCode = await question("门店编码 (例如 rehab-jingan-001): ");
  if (!workspaceCode.trim()) {
    console.error("❌ 门店编码不能为空");
    process.exit(1);
  }

  const clinicName = await question("门店名称 (例如 愈康康复门店): ");
  const branchName = await question("分店名称 (例如 静安旗舰店): ");

  console.log("\n--- 创建第一个管理员账号 (role: owner) ---\n");

  const account = await question("管理员账号: ");
  if (!account.trim() || account.length < 3) {
    console.error("❌ 账号不能为空且至少 3 个字符");
    process.exit(1);
  }

  const password = await questionSecret("管理员密码: ");
  if (!password || password.length < 6) {
    console.error("❌ 密码不能为空且至少 6 个字符");
    process.exit(1);
  }

  const passwordConfirm = await questionSecret("确认密码: ");
  if (password !== passwordConfirm) {
    console.error("❌ 两次密码输入不一致");
    process.exit(1);
  }

  const name = await question("管理员姓名: ");
  const title = await question("职位 (例如 门店老板): ");

  rl.close();

  console.log("\n⏳ 正在生成 bcrypt 密码哈希...");
  const hashedPassword = bcrypt.hashSync(password, 10);

  const workspace = {
    workspaceCode: workspaceCode.trim(),
    meta: {
      clinicName: clinicName.trim() || "康复门店",
      branchName: branchName.trim() || "",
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
    users: [
      {
        id: `user-${Date.now()}`,
        account: account.trim(),
        password: hashedPassword,
        name: name.trim() || account.trim(),
        title: title.trim() || "管理员",
        role: "owner",
      },
    ],
    customers: [],
    tasks: [],
    activities: [],
  };

  const json = JSON.stringify(workspace, null, 2);
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, json, "utf-8");
  fs.renameSync(tmp, DATA_FILE);

  console.log(`\n✅ 初始化完成！`);
  console.log(`   workspace.json 已创建：${DATA_FILE}`);
  console.log(`   门店编码：${workspaceCode}`);
  console.log(`   管理员账号：${account}`);
  console.log(`\n🚀 现在可以启动后端服务：`);
  console.log(`   cd backend && node server.js`);
}

main().catch((err) => {
  console.error(`\n❌ 初始化失败：${err.message}`);
  process.exit(1);
});
