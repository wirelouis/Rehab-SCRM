const bcrypt = require("bcryptjs");
const crypto = require("crypto");

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const SESSION_TTL = positiveNumber(process.env.SESSION_TTL_HOURS || 24, 24) * 3600 * 1000;
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL / 1000);
const REMEMBER_SESSION_TTL = positiveNumber(process.env.REMEMBER_SESSION_TTL_DAYS || 30, 30) * 24 * 3600 * 1000;
const REMEMBER_SESSION_TTL_SECONDS = Math.floor(REMEMBER_SESSION_TTL / 1000);
const RATE_WINDOW = 5 * 60 * 1000;
const RATE_MAX = process.env.NODE_ENV === "test" ? 1000 : 10;

// Fallback in-memory storage for when SQLite is unavailable
const sessionsFallback = new Map();
const loginAttempts = new Map();

let cleanupTimer = null;
let dbAvailable = null; // null = unknown, true = available, false = unavailable

function checkDbAvailable() {
  if (dbAvailable !== null) return dbAvailable;
  try {
    const { getDb } = require("./db");
    const db = getDb();
    // Try a simple query to verify sessions table exists
    db.prepare("SELECT COUNT(*) FROM sessions").get();
    dbAvailable = true;
    return true;
  } catch {
    dbAvailable = false;
    return false;
  }
}

function startCleanup() {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    // Clean up expired sessions
    if (checkDbAvailable()) {
      try {
        const { getDb } = require("./db");
        const db = getDb();
        db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
      } catch {
        // Ignore cleanup errors
      }
    } else {
      // Cleanup fallback Map
      for (const [token, session] of sessionsFallback) {
        if (now > session.expiresAt) sessionsFallback.delete(token);
      }
    }
    // Clean up rate limit attempts
    for (const [ip, record] of loginAttempts) {
      record.attempts = record.attempts.filter((t) => now - t < RATE_WINDOW);
      if (record.attempts.length === 0) loginAttempts.delete(ip);
    }
  }, 60_000);
  cleanupTimer.unref();
}

function sessionTtlMs(options = {}) {
  return options.rememberDevice ? REMEMBER_SESSION_TTL : SESSION_TTL;
}

function sessionMaxAgeSeconds(options = {}) {
  return Math.floor(sessionTtlMs(options) / 1000);
}

function createSession(userId, workspaceCode, options = {}) {
  const token = crypto.randomBytes(24).toString("hex");
  const createdAt = new Date().toISOString();
  const expiresAt = Date.now() + sessionTtlMs(options);

  if (checkDbAvailable()) {
    try {
      const { getDb } = require("./db");
      const db = getDb();
      db.prepare(
        "INSERT INTO sessions (token, user_id, workspace_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
      ).run(token, userId, workspaceCode, createdAt, expiresAt);
    } catch {
      // Fallback to Map
      dbAvailable = false;
      sessionsFallback.set(token, { userId, workspaceCode, createdAt, expiresAt });
    }
  } else {
    // Use fallback Map
    sessionsFallback.set(token, { userId, workspaceCode, createdAt, expiresAt });
  }

  startCleanup();
  return token;
}

function getSession(token) {
  if (!token) return null;

  if (checkDbAvailable()) {
    try {
      const { getDb } = require("./db");
      const db = getDb();
      const row = db.prepare("SELECT * FROM sessions WHERE token = ?").get(token);
      if (!row) return null;

      const now = Date.now();
      if (now > row.expires_at) {
        // Expired, delete it
        db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
        return null;
      }

      return {
        userId: row.user_id,
        workspaceCode: row.workspace_code,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      };
    } catch {
      // Fallback to Map
      dbAvailable = false;
    }
  }

  // Use fallback Map
  const session = sessionsFallback.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessionsFallback.delete(token);
    return null;
  }
  return session;
}

function deleteSession(token) {
  if (!token) return;

  if (checkDbAvailable()) {
    try {
      const { getDb } = require("./db");
      const db = getDb();
      db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
      return;
    } catch {
      dbAvailable = false;
    }
  }

  // Use fallback Map
  sessionsFallback.delete(token);
}

function revokeUserSessions(userId) {
  if (checkDbAvailable()) {
    try {
      const { getDb } = require("./db");
      const db = getDb();
      const result = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
      return result.changes || 0;
    } catch {
      dbAvailable = false;
    }
  }

  // Use fallback Map
  let count = 0;
  for (const [token, session] of sessionsFallback) {
    if (session.userId === userId) {
      sessionsFallback.delete(token);
      count++;
    }
  }
  return count;
}

function checkRateLimit(ip) {
  const now = Date.now();
  let record = loginAttempts.get(ip);
  if (!record) {
    record = { attempts: [] };
    loginAttempts.set(ip, record);
  }
  record.attempts = record.attempts.filter((t) => now - t < RATE_WINDOW);
  if (record.attempts.length >= RATE_MAX) return false;
  record.attempts.push(now);
  return true;
}

async function hashPassword(plain) {
  return bcrypt.hash(plain, 10);
}

async function verifyPassword(plain, hashed) {
  return bcrypt.compare(plain, hashed);
}

function isHashed(pw) {
  return typeof pw === "string" && pw.startsWith("$2");
}

async function migratePasswords(users) {
  let changed = false;
  for (const user of users) {
    if (user.password && !isHashed(user.password)) {
      user.password = await hashPassword(user.password);
      changed = true;
    }
  }
  return changed;
}

async function ensureHashedPasswords(users) {
  for (const user of users) {
    if (user.password && !isHashed(user.password)) {
      user.password = await hashPassword(user.password);
    }
  }
}

module.exports = {
  SESSION_TTL_SECONDS,
  REMEMBER_SESSION_TTL_SECONDS,
  sessionMaxAgeSeconds,
  createSession,
  getSession,
  deleteSession,
  revokeUserSessions,
  checkRateLimit,
  hashPassword,
  verifyPassword,
  isHashed,
  migratePasswords,
  ensureHashedPasswords,
};
