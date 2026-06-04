const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const SESSION_TTL = Number(process.env.SESSION_TTL_HOURS || 24) * 3600 * 1000;
const RATE_WINDOW = 5 * 60 * 1000;
const RATE_MAX = process.env.NODE_ENV === "test" ? 1000 : 10;

const sessions = new Map();
const loginAttempts = new Map();

let cleanupTimer = null;

function startCleanup() {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (now > session.expiresAt) sessions.delete(token);
    }
    for (const [ip, record] of loginAttempts) {
      record.attempts = record.attempts.filter((t) => now - t < RATE_WINDOW);
      if (record.attempts.length === 0) loginAttempts.delete(ip);
    }
  }, 60_000);
  cleanupTimer.unref();
}

function createSession(userId, workspaceCode) {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, {
    userId,
    workspaceCode,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_TTL,
  });
  startCleanup();
  return token;
}

function getSession(token) {
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function deleteSession(token) {
  sessions.delete(token);
}

function revokeUserSessions(userId) {
  let count = 0;
  for (const [token, session] of sessions) {
    if (session.userId === userId) {
      sessions.delete(token);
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
