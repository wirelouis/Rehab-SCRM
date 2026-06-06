#!/usr/bin/env node

const fs = require("fs");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");
const path = require("path");

const root = path.resolve(__dirname, "..");

function parseEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const rawLine of fs.readFileSync(file, "utf-8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 0) continue;
    env[line.slice(0, index).trim()] = line
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const env = { ...parseEnv(path.join(root, ".env")), ...process.env };
const baseUrl = (env.SMOKE_BASE_URL || `http://127.0.0.1:${env.APP_HOST_PORT || 18080}`).replace(/\/+$/, "");
const timeoutMs = Number(env.SMOKE_TIMEOUT_MS || 60_000);
const requestTimeoutMs = Number(env.SMOKE_REQUEST_TIMEOUT_MS || 5_000);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(pathname, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(baseUrl + pathname, { ...options, signal: controller.signal });
    const text = await response.text();
    let body = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // HTML is expected for the frontend root smoke check.
    }
    return { response, body, text };
  } finally {
    clearTimeout(timeout);
  }
}

async function waitForReady() {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const { response, body } = await request("/api/ready");
      if (response.ok && body && body.ok) return;
      lastError = `ready returned ${response.status}: ${maskDiagnosticText(JSON.stringify(body))}`;
    } catch (err) {
      lastError = maskDiagnosticText(err.message);
    }
    await sleep(1000);
  }
  throw new Error(`service did not become ready at ${baseUrl}/api/ready: ${lastError}`);
}

async function main() {
  await waitForReady();

  const live = await request("/api/live");
  if (!live.response.ok || !live.body?.ok) throw new Error(`/api/live failed: ${live.response.status}`);

  const rootPage = await request("/");
  if (!rootPage.response.ok || !/<html|<!doctype/i.test(rootPage.text)) {
    throw new Error(`frontend root smoke failed: ${rootPage.response.status}`);
  }

  if (env.SMOKE_ACCOUNT && env.SMOKE_PASSWORD) {
    const login = await request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: env.SMOKE_ACCOUNT, password: env.SMOKE_PASSWORD }),
    });
    if (!login.response.ok) {
      throw new Error(`login smoke failed: ${login.response.status} ${maskDiagnosticText(login.text)}`);
    }
    const cookie = login.response.headers.get("set-cookie")?.split(";")[0] || "";
    if (!cookie) throw new Error("login smoke did not receive a session cookie");
    const session = await request("/api/auth/session", { headers: { Cookie: cookie } });
    if (!session.response.ok || !session.body?.user) {
      throw new Error(`session smoke failed: ${session.response.status} ${maskDiagnosticText(session.text)}`);
    }
  }

  console.log(`Smoke checks passed: ${baseUrl}`);
}

main().catch((err) => {
  console.error(`Smoke checks failed: ${maskDiagnosticText(err.message)}`);
  process.exit(1);
});
