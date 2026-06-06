const fs = require("fs");
const path = require("path");
const { StringDecoder } = require("string_decoder");
const { maskDiagnosticText } = require("./diagnostics");

const SCAN_CHUNK_BYTES = 64 * 1024;
const MAX_PAGE = 1000;
const MAX_PAGE_SIZE = 100;

function auditFile() {
  return path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "audit.log");
}

function ensureDir() {
  const dir = path.dirname(auditFile());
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
  fs.appendFileSync(auditFile(), JSON.stringify(entry) + "\n");
}

function parseAuditLine(line) {
  try {
    const entry = JSON.parse(line);
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { entry: null, malformed: true };
    return { entry, malformed: false };
  } catch {
    return { entry: null, malformed: true };
  }
}

function scanAuditFile(file, visitor) {
  if (!fs.existsSync(file)) return { entries: [], malformedCount: 0, lineCount: 0 };
  const fd = fs.openSync(file, "r");
  const decoder = new StringDecoder("utf8");
  const buffer = Buffer.allocUnsafe(SCAN_CHUNK_BYTES);
  let malformedCount = 0;
  let lineCount = 0;
  let carry = "";

  function processLine(rawLine) {
    const line = rawLine.replace(/\r$/, "");
    if (!line) return;
    lineCount += 1;
    const parsed = parseAuditLine(line);
    if (parsed.malformed) {
      malformedCount += 1;
      return;
    }
    visitor(parsed.entry);
  }

  try {
    while (true) {
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      const text = carry + decoder.write(buffer.subarray(0, bytesRead));
      const lines = text.split("\n");
      carry = lines.pop() || "";
      for (const line of lines) {
        processLine(line);
      }
    }
    const tail = carry + decoder.end();
    processLine(tail);
  } finally {
    fs.closeSync(fd);
  }

  return { malformedCount, lineCount };
}

function readEntriesWithStats(file = auditFile()) {
  const entries = [];
  const stats = scanAuditFile(file, (entry) => {
    entries.push(entry);
  });
  if (!fs.existsSync(file)) return stats;
  return { entries: entries.reverse(), malformedCount: stats.malformedCount, lineCount: stats.lineCount };
}

function summarizeFile(file = auditFile()) {
  const byResult = {};
  const byAction = {};
  const recentEntries = [];
  let total = 0;
  let latestAt = "";

  const stats = scanAuditFile(file, (entry) => {
    total += 1;
    latestAt = entry.timestamp || latestAt;
    const result = maskAuditValue(entry.result || "success");
    byResult[result] = (byResult[result] || 0) + 1;
    if (entry.action) {
      const action = maskAuditValue(entry.action);
      byAction[action] = (byAction[action] || 0) + 1;
    }
    recentEntries.push(entry);
    if (recentEntries.length > 20) recentEntries.shift();
  });

  if (!fs.existsSync(file)) {
    return {
      ok: true,
      present: false,
      total: 0,
      malformedCount: 0,
      latestAt: "",
      recentFailureCount: 0,
      byResult: {},
      topActions: [],
    };
  }

  const topActions = Object.entries(byAction)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 8)
    .map(([action, count]) => ({ action, count }));
  return {
    ok: stats.malformedCount === 0,
    present: total > 0 || stats.malformedCount > 0,
    total,
    malformedCount: stats.malformedCount,
    latestAt,
    recentFailureCount: recentEntries.filter((entry) => entry.result && entry.result !== "success").length,
    byResult,
    topActions,
  };
}

function readAll() {
  return readEntriesWithStats().entries;
}

function maskAuditValue(value) {
  return maskDiagnosticText(value).slice(0, 120);
}

function sanitizeEntry(entry) {
  return {
    timestamp: entry.timestamp || "",
    userId: maskAuditValue(entry.userId || "anonymous"),
    action: maskAuditValue(entry.action || ""),
    result: maskAuditValue(entry.result || "success"),
  };
}

function queryError(message) {
  const err = new Error(message);
  err.code = "bad_audit_query";
  return err;
}

function parseDate(value, label) {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw queryError(`${label} 必须是有效时间`);
  return ms;
}

function filterEntries(entries, filters = {}) {
  const predicate = auditPredicate(filters);
  return entries.filter(predicate);
}

function auditPredicate(filters = {}) {
  const fromMs = parseDate(filters.from, "from");
  const toMs = parseDate(filters.to, "to");
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    throw queryError("from 不能晚于 to");
  }
  return (entry) => {
    if (filters.action && entry.action !== filters.action) return false;
    if (filters.userId && entry.userId !== filters.userId) return false;
    if (filters.result && entry.result !== filters.result) return false;
    if (fromMs !== null || toMs !== null) {
      const timestampMs = Date.parse(entry.timestamp || "");
      if (!Number.isFinite(timestampMs)) return false;
      if (fromMs !== null && timestampMs < fromMs) return false;
      if (toMs !== null && timestampMs > toMs) return false;
    }
    return true;
  };
}

function paginate(page, pageSize, filters = {}) {
  const p = Math.min(MAX_PAGE, Math.max(1, Number(page) || 1));
  const ps = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(pageSize) || 20));
  const start = (p - 1) * ps;
  const keepLimit = start + ps;
  const predicate = auditPredicate(filters);
  const recentWindow = [];
  let total = 0;
  scanAuditFile(auditFile(), (entry) => {
    if (!predicate(entry)) return;
    total += 1;
    recentWindow.push(entry);
    if (recentWindow.length > keepLimit) recentWindow.shift();
  });
  const items = recentWindow
    .reverse()
    .slice(start, start + ps)
    .map(sanitizeEntry);
  return { items, total, page: p, pageSize: ps };
}

function summarize() {
  return summarizeFile(auditFile());
}

module.exports = {
  auditFile,
  record,
  readAll,
  readEntriesWithStats,
  scanAuditFile,
  paginate,
  filterEntries,
  auditPredicate,
  summarize,
  summarizeFile,
  sanitizeEntry,
};
