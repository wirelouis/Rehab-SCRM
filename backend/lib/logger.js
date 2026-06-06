const fs = require("fs");
const path = require("path");
const { maskDiagnosticText } = require("./diagnostics");

const LOG_LEVEL = (process.env.LOG_LEVEL || "info").toLowerCase();
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const threshold = LEVELS[LOG_LEVEL] ?? 1;

const LOG_TO_FILE = process.env.LOG_TO_FILE === "1" || process.env.NODE_ENV === "production";
const LOG_DIR = process.env.LOG_DIR || path.join(__dirname, "..", "data", "logs");
const LOG_RETENTION_DAYS = Number(process.env.LOG_RETENTION_DAYS || 30);

let currentDate = "";
let currentStream = null;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function dateStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function timestamp() {
  const d = new Date();
  return `${dateStamp(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
}

function pruneOldLogs() {
  try {
    const cutoff = Date.now() - LOG_RETENTION_DAYS * 86400_000;
    for (const file of fs.readdirSync(LOG_DIR)) {
      if (!/^server-\d{4}-\d{2}-\d{2}\.log$/.test(file)) continue;
      const full = path.join(LOG_DIR, file);
      if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full);
    }
  } catch {
    // pruning is best-effort; swallow errors so logging never breaks the server
  }
}

function getStream() {
  try {
    const today = dateStamp();
    if (today === currentDate && currentStream) return currentStream;
    if (currentStream) currentStream.end();
    ensureLogDir();
    currentStream = fs.createWriteStream(path.join(LOG_DIR, `server-${today}.log`), { flags: "a" });
    currentStream.on("error", () => {
      currentStream = null;
    });
    currentDate = today;
    pruneOldLogs();
    return currentStream;
  } catch {
    currentStream = null;
    return null;
  }
}

function maskPII(msg) {
  if (typeof msg !== "string") return msg;
  return maskDiagnosticText(msg);
}

function log(level, msg) {
  if ((LEVELS[level] ?? 1) < threshold) return;
  const line = `[${timestamp()}] ${level.toUpperCase().padEnd(5)} ${maskPII(msg)}`;
  console.log(line);
  if (LOG_TO_FILE) {
    const stream = getStream();
    if (stream) stream.write(line + "\n");
  }
}

function requestLog(method, path, status, ms) {
  log("info", `${method} ${path} ${status} ${ms}ms`);
}

module.exports = { log, requestLog, maskPII };
