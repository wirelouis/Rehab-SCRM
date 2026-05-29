const LOG_LEVEL = (process.env.LOG_LEVEL || "info").toLowerCase();
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const threshold = LEVELS[LOG_LEVEL] ?? 1;

function pad2(n) { return String(n).padStart(2, "0"); }

function timestamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function log(level, msg) {
  if ((LEVELS[level] ?? 1) < threshold) return;
  const prefix = `[${timestamp()}] ${level.toUpperCase().padEnd(5)}`;
  console.log(`${prefix} ${msg}`);
}

function requestLog(method, path, status, ms) {
  log("info", `${method} ${path} ${status} ${ms}ms`);
}

module.exports = { log, requestLog };
