// Windows 单机体验版。独立数据目录与本机入口，网站部署不加载这个模块。
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const data = path.join(root, "local-workspace");
const web = path.join(root, "frontend", "dist");
const host = "127.0.0.1";
const port = 18674;
const origin = "http://" + host + ":" + port;
const setupKey = crypto.randomBytes(24).toString("hex");
const db = path.join(data, "workspace.db");
const keyFile = path.join(data, "local.key");
let api;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
const assets = new Map();
for (const file of fs.readdirSync(web, { recursive: true })) {
  if (types[path.extname(file)]) assets.set("/" + file.replaceAll("\\", "/"), path.join(web, file));
}

function reply(res, status, message) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}
function file(res, filename) {
  res.setHeader("Content-Type", types[path.extname(filename)]);
  fs.createReadStream(filename)
    .on("error", () => res.destroy())
    .pipe(res);
}

async function setup(req, res) {
  if (req.method !== "POST" || req.headers.origin !== origin || req.headers["x-local-setup"] !== setupKey)
    return reply(res, 403, "请从启动窗口重新打开设置页面。");
  const body = await require("../../backend/lib/router").readJson(req, 8192);
  const { clinic, account, password } = body;
  if (
    ![clinic, account, password].every(
      (s) => typeof s === "string" && s.trim() && s.length <= 128 && !s.includes("\0")
    ) ||
    account.trim().length < 3 ||
    password.length < 8 ||
    Buffer.byteLength(password) > 72
  )
    return reply(res, 400, "请检查机构名称和账号。密码至少 8 位，最长 72 字节。");
  if (api) return reply(res, 409, "工作区已创建，请刷新后登录。");
  // Use the same validation, unique owner and database initialization as the server.
  try {
    execFileSync(process.execPath, [path.join(root, "backend", "init-admin.js")], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      maxBuffer: 64 * 1024,
      timeout: 20000,
      env: {
        ...process.env,
        INIT_ADMIN_NON_INTERACTIVE: "1",
        WORKSPACE_CODE: "local-" + crypto.randomBytes(6).toString("hex"),
        CLINIC_NAME: clinic,
        INIT_ADMIN_ACCOUNT: account,
        INIT_ADMIN_NAME: account,
        BRANCH_NAME: "",
        INIT_ADMIN_PASSWORD: password,
      },
    });
  } catch (err) {
    const detail =
      String(err?.stderr || "")
        .trim()
        .split("\n")
        .filter(Boolean)
        .pop() || "";
    const safeDetail = detail && detail.length <= 160 && !/[\\/]/.test(detail) ? detail : "";
    return reply(res, 400, safeDetail || "初始化失败，请检查机构名称、账号格式和密码要求后重试。");
  }
  api = await require("../../backend/server").initialize();
  reply(res, 200, "已创建");
}
async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.headers.host !== host + ":" + port || (req.headers.origin && req.headers.origin !== origin))
    return reply(res, 403, "仅允许本机访问");
  const route = req.url.split("?")[0];
  if (!api) {
    if (route === "/setup" && req.method === "POST") return setup(req, res);
    if (route === "/setup" && req.method === "GET") return file(res, path.join(__dirname, "setup.html"));
    return reply(res, 403, "请从启动窗口打开首次设置页面。");
  }
  if (route.startsWith("/api/")) {
    req.url = req.url.slice(4);
    return api(req, res);
  }
  if (route === "/setup") {
    res.writeHead(303, { Location: "/#/login" });
    return res.end();
  }
  const filename = assets.get(route === "/" ? "/index.html" : route);
  if (filename === assets.get("/index.html")) {
    res.setHeader("Content-Type", types[".html"]);
    return res.end(
      fs.readFileSync(filename, "utf8").replace("<head>", '<head><meta name="rehab-standalone" content="local">')
    );
  }
  if (req.method !== "GET" || !filename) return reply(res, 404, "未找到页面");
  file(res, filename);
}
const server = http.createServer((req, res) =>
  handle(req, res).catch(() => {
    if (!res.headersSent) reply(res, 500, "处理失败。请检查填写的信息及目录写入权限，重新启动后再试。");
    else res.destroy();
  })
);
server.on("error", () => {
  console.error("本机端口已被占用，请先关闭已打开的体验版窗口。");
  process.exit(1);
});
server.listen(port, host, async () => {
  try {
    fs.mkdirSync(data, { recursive: true });
    let existing = fs.existsSync(path.join(data, "workspace.json"));
    if (!existing && fs.existsSync(db)) {
      const Database = require("../../backend/node_modules/better-sqlite3");
      const local = new Database(db, { readonly: true });
      existing = Boolean(local.prepare("SELECT id FROM users LIMIT 1").get());
      local.close();
    }
    if (!existing && !fs.existsSync(keyFile))
      fs.writeFileSync(keyFile, crypto.randomBytes(32).toString("hex"), { flag: "wx" });
    Object.assign(process.env, {
      NODE_ENV: "production",
      CORS_ORIGINS: origin,
      PUBLIC_ORIGIN: origin,
      DATA_DIR: data,
      DB_FILE: db,
      LOG_TO_FILE: "0",
      ENCRYPTION_KEY: fs.readFileSync(keyFile, "utf8").trim(),
    });
    if (existing) api = await require("../../backend/server").initialize();
    const url = origin + (api ? "/" : "/setup#" + setupKey);
    console.log(
      "\nRehab SCRM  ·  本机体验版\n\n请在浏览器打开下方地址，使用期间请保留此窗口。\n\n" +
        url +
        "\n\n结束体验请先退出登录，再关闭此窗口。\n"
    );
    if (process.argv.includes("--open"))
      spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => console.log("请手动打开上方地址。")
      );
  } catch {
    console.error("无法加载本地工作区，请检查解压是否完整、目录是否可写。请保留 local-workspace 文件夹。");
    process.exit(1);
  }
});
