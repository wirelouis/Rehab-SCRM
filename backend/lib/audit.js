const fs = require("fs");
const path = require("path");

const AUDIT_FILE = path.join(__dirname, "..", "data", "audit.log");

function ensureDir() {
  const dir = path.dirname(AUDIT_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function record({ userId, action, target, ip, detail, userAgent, result }) {
  ensureDir();
  const entry = {
    timestamp: new Date().toISOString(),
    userId: userId || "anonymous",
    action,
    target: target || null,
    ip: ip || "unknown",
    userAgent: userAgent || "unknown",
    result: result || "success",
    detail: detail || null,
  };
  fs.appendFileSync(AUDIT_FILE, JSON.stringify(entry) + "\n");
}

function readAll() {
  if (!fs.existsSync(AUDIT_FILE)) return [];
  const lines = fs.readFileSync(AUDIT_FILE, "utf-8").trim().split("\n").filter(Boolean);
  const entries = [];
  for (const line of lines) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      /* skip malformed */
    }
  }
  return entries.reverse();
}

function paginate(page, pageSize) {
  const all = readAll();
  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const start = (p - 1) * ps;
  return { items: all.slice(start, start + ps), total: all.length, page: p, pageSize: ps };
}

module.exports = { record, readAll, paginate };
