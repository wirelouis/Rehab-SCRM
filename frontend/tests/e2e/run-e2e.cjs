const { spawn, spawnSync } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const url = "http://127.0.0.1:5173/";
const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
const playwrightBin = path.join(root, "node_modules", "playwright", "cli.js");

let server = null;
let ownsServer = false;

function isReady() {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForReady() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await isReady()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Vite dev server did not become ready");
}

function startServer() {
  server = spawn(process.execPath, [viteBin, "--host", "127.0.0.1"], {
    cwd: root,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  ownsServer = true;

  server.stdout.on("data", (chunk) => process.stdout.write(`[vite] ${chunk}`));
  server.stderr.on("data", (chunk) => process.stderr.write(`[vite] ${chunk}`));
  server.once("exit", (code) => {
    if (code !== 0 && code !== null) {
      process.stderr.write(`[vite] exited with code ${code}\n`);
    }
  });
}

function runPlaywright() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [playwrightBin, "test", ...process.argv.slice(2)], {
      cwd: root,
      env: { ...process.env, PLAYWRIGHT_SKIP_WEBSERVER: "1" },
      stdio: "inherit",
    });
    child.on("exit", (code, signal) => {
      resolve(signal ? 1 : code || 0);
    });
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!server || !ownsServer || server.killed) return resolve();
    const timer = setTimeout(() => {
      if (process.platform === "win32" && server.pid) {
        spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        server.kill("SIGKILL");
      }
      resolve();
    }, 3000);
    server.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    server.kill("SIGTERM");
  });
}

async function main() {
  if (!(await isReady())) {
    startServer();
    await waitForReady();
  }

  const code = await runPlaywright();
  await stopServer();
  process.exit(code);
}

process.on("SIGINT", async () => {
  await stopServer();
  process.exit(130);
});

process.on("SIGTERM", async () => {
  await stopServer();
  process.exit(143);
});

main().catch(async (err) => {
  console.error(err.message);
  await stopServer();
  process.exit(1);
});
