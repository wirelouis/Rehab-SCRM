#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const envArg = process.argv.find((arg) => !arg.startsWith("--") && arg !== process.argv[0] && arg !== process.argv[1]);
const envPath = envArg ? path.resolve(root, envArg) : path.join(root, ".env");
const composePath = path.join(root, "docker-compose.prod.yml");
const caddyPath = path.join(root, "docker", "Caddyfile");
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

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    warn(`已创建目录：${path.relative(root, dir)}。请确认部署用户和 Docker 对它有读写权限。`);
    return;
  }
  pass(`目录存在：${path.relative(root, dir)}`);
}

function commandExists(command, args = ["--version"]) {
  const result = spawnSync(command, args, { encoding: "utf-8" });
  return result.status === 0;
}

console.log("Rehab-SCRM 生产预检\n");

const major = Number(process.versions.node.split(".")[0]);
if (major >= 20) pass(`Node.js 版本满足要求：${process.version}`);
else fail(`Node.js 版本过低：${process.version}。请使用 Node.js 20 或更高版本。`);

if (!fs.existsSync(envPath)) {
  fail(`未找到环境变量文件：${envPath}。请先复制 .env.example 为 .env 并填写真实值。`);
} else {
  pass(`已找到环境变量文件：${path.relative(root, envPath) || ".env"}`);
  const env = parseEnv(fs.readFileSync(envPath, "utf-8"));
  if (env.SITE_DOMAIN) pass(`SITE_DOMAIN 已填写：${env.SITE_DOMAIN}`);
  if (env.ACME_EMAIL) pass(`ACME_EMAIL 已填写：${env.ACME_EMAIL}`);
}

if (!fs.existsSync(composePath)) fail("未找到 docker-compose.prod.yml。");
else pass("已找到 docker-compose.prod.yml。");

if (!fs.existsSync(caddyPath)) {
  fail("未找到 docker/Caddyfile。");
} else {
  const caddy = fs.readFileSync(caddyPath, "utf-8");
  if (!caddy.includes("{$SITE_DOMAIN}")) fail("docker/Caddyfile 没有使用 {$SITE_DOMAIN}，生产域名无法由 .env 驱动。");
  else pass("Caddy 站点域名已改为读取 SITE_DOMAIN。");
  if (!caddy.includes("{$ACME_EMAIL}")) fail("docker/Caddyfile 没有使用 {$ACME_EMAIL}，证书通知邮箱无法由 .env 驱动。");
  else pass("Caddy 证书邮箱已改为读取 ACME_EMAIL。");
}

for (const dir of ["workspace", "logs", "snapshots", "backups"]) {
  ensureDir(path.join(dataRoot, dir));
}

if (fs.existsSync(envPath)) {
  const result = spawnSync(process.execPath, [path.join("scripts", "check-production-env.js"), envPath], {
    cwd: root,
    encoding: "utf-8",
  });
  if (result.status === 0) pass("生产环境变量检查通过。");
  else fail(`生产环境变量检查失败，请按提示修改 .env：\n${(result.stderr || result.stdout).trim()}`);
}

if (!commandExists("docker")) {
  warn("未检测到 Docker CLI。只在纯脚本检查环境可以忽略；正式服务器必须安装 Docker 和 Docker Compose。");
} else {
  pass("已检测到 Docker CLI。");
  const compose = spawnSync("docker", ["compose", "--env-file", envPath, "-f", composePath, "config"], {
    cwd: root,
    encoding: "utf-8",
  });
  if (compose.status === 0) pass("docker compose 生产配置可以正确合成。");
  else
    warn(
      `docker compose config 未通过。请确认 Docker 正在运行，并检查配置：\n${(compose.stderr || compose.stdout).trim()}`
    );
}

if (warnings.length > 0) {
  console.log("警告：");
  warnings.forEach((item) => console.log(`- ${item}`));
  console.log("");
}

if (passes.length > 0) {
  console.log("通过：");
  passes.forEach((item) => console.log(`- ${item}`));
  console.log("");
}

if (failures.length > 0) {
  console.error("预检失败：");
  failures.forEach((item) => console.error(`- ${item}`));
  console.error("\n请先修复以上问题，再执行 docker compose -f docker-compose.prod.yml up -d --build。");
  process.exit(1);
}

console.log("生产预检完成。可以继续执行初始化、启动和健康检查。");
