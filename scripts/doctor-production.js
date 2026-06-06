#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const envArg = process.argv.find((arg) => !arg.startsWith("--") && arg !== process.argv[0] && arg !== process.argv[1]);
const envPath = envArg ? path.resolve(root, envArg) : path.join(root, ".env");
const composePath = path.join(root, "docker-compose.yml");
const dockerignorePath = path.join(root, ".dockerignore");
const dataRoot = path.join(root, "data");

const failures = [];
const warnings = [];
const passes = [];

function pass(message) {
  passes.push(message);
}

function warn(message) {
  warnings.push(message);
}

function fail(message) {
  failures.push(message);
}

function displayPath(file) {
  const relative = path.relative(root, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative;
  return maskDiagnosticText(file);
}

function parseEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function checkDir(dir) {
  if (!fs.existsSync(dir)) {
    fail(`目录不存在：${path.relative(root, dir)}。请先运行 npm run prepare:prod。`);
    return false;
  }
  pass(`目录存在：${path.relative(root, dir)}`);
  return true;
}

function checkWritable(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    pass(`目录具备写权限：${path.relative(root, dir)}`);
  } catch (err) {
    fail(`目录不可写：${path.relative(root, dir)} (${maskDiagnosticText(err.message)})`);
  }
}

function commandExists(command, args = ["--version"]) {
  const result = spawnSync(command, args, { encoding: "utf-8" });
  return result.status === 0;
}

console.log("Rehab-SCRM 单一 Compose 生产预检\n");

const major = Number(process.versions.node.split(".")[0]);
if (major >= 20) pass(`Node.js 版本满足要求：${process.version}`);
else fail(`Node.js 版本过低：${process.version}。请使用 Node.js 20 或更高版本。`);

if (!fs.existsSync(envPath)) {
  fail(`未找到环境变量文件：${displayPath(envPath)}。请先复制 .env.example 为 .env 并填写真实值。`);
} else {
  pass(`已找到环境变量文件：${path.relative(root, envPath) || ".env"}`);
  const env = parseEnv(fs.readFileSync(envPath, "utf-8"));
  if (env.PUBLIC_ORIGIN) pass("PUBLIC_ORIGIN 已填写。");
  if (env.APP_HOST_PORT) pass(`APP_HOST_PORT 已填写：${env.APP_HOST_PORT}`);
}

if (!fs.existsSync(composePath)) fail("未找到 docker-compose.yml。");
else pass("已找到 docker-compose.yml。");

if (!fs.existsSync(dockerignorePath)) {
  fail("未找到 .dockerignore。");
} else {
  const dockerignore = fs.readFileSync(dockerignorePath, "utf-8");
  const ignored = new Set(
    dockerignore
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  );
  if (!ignored.has("data")) fail(".dockerignore 必须排除 data，避免数据库和备份进入 Docker build context。");
  else pass(".dockerignore 已排除 data。");
  if (!ignored.has("backend/data")) fail(".dockerignore 必须排除 backend/data，避免本地开发数据进入后端镜像。");
  else pass(".dockerignore 已排除 backend/data。");
}

for (const dir of ["workspace", "logs", "snapshots", "backups", "releases"]) {
  const full = path.join(dataRoot, dir);
  if (checkDir(full)) checkWritable(full);
}
const secretsDir = path.join(root, "secrets");
if (checkDir(secretsDir)) checkWritable(secretsDir);

if (fs.existsSync(envPath)) {
  const result = spawnSync(process.execPath, [path.join("scripts", "check-production-env.js"), envPath], {
    cwd: root,
    encoding: "utf-8",
  });
  if (result.status === 0) pass("生产环境变量检查通过。");
  else
    fail(`生产环境变量检查失败，请按提示修改 .env：\n${maskDiagnosticText((result.stderr || result.stdout).trim())}`);
}

const backupStatusPath = path.join(dataRoot, "backups", ".backup-status.json");
if (fs.existsSync(backupStatusPath)) {
  try {
    const status = JSON.parse(fs.readFileSync(backupStatusPath, "utf-8"));
    if (status.lastSuccessAt) pass(`最近成功备份：${status.lastSuccessAt}`);
    if (
      status.lastFailureAt &&
      (!status.lastSuccessAt || Date.parse(status.lastFailureAt) > Date.parse(status.lastSuccessAt))
    ) {
      warn(`最近一次备份失败：${maskDiagnosticText(status.error || "未知错误").slice(0, 180)}`);
    }
  } catch {
    warn("备份状态文件不是有效 JSON：data/backups/.backup-status.json");
  }
} else {
  warn("尚未发现备份状态文件。首次部署初始化后，请确认 backup 服务或 npm run backup:prod 已成功运行。");
}

if (!commandExists("docker")) {
  warn("未检测到 Docker CLI。只在纯脚本检查环境可以忽略；正式服务器必须安装 Docker 和 Docker Compose。");
} else if (!commandExists("docker", ["compose", "version"])) {
  warn("已检测到 Docker CLI，但 docker compose 不可用。请安装 Docker Compose V2。");
} else {
  pass("已检测到 Docker CLI 和 Docker Compose。");
  const compose = spawnSync("docker", ["compose", "--env-file", envPath, "-f", composePath, "config", "--quiet"], {
    cwd: root,
    encoding: "utf-8",
  });
  if (compose.status === 0) pass("docker compose 生产配置可以正确合成。");
  else
    warn(
      `docker compose config 未通过。请确认 Docker 正在运行，并检查配置：\n${maskDiagnosticText(
        (compose.stderr || compose.stdout).trim()
      )}`
    );
}

if (warnings.length > 0) {
  console.log("警告：");
  warnings.forEach((item) => console.log(`- ${maskDiagnosticText(item)}`));
  console.log("");
}

if (passes.length > 0) {
  console.log("通过：");
  passes.forEach((item) => console.log(`- ${item}`));
  console.log("");
}

if (failures.length > 0) {
  console.error("预检失败：");
  failures.forEach((item) => console.error(`- ${maskDiagnosticText(item)}`));
  console.error("\n请先修复以上问题，再执行 docker compose up -d --build。");
  process.exit(1);
}

console.log("生产预检完成。可以继续执行初始化、启动和健康检查。");
