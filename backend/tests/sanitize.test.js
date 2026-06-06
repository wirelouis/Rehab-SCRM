const test = require("node:test");
const assert = require("node:assert/strict");
const enc = require("../lib/crypto");
const { sanitizeUser, sanitizeWorkspace } = require("../lib/sanitize");

test("sanitizeUser strips password and other extra fields", () => {
  const user = {
    id: "u1",
    account: "boss",
    name: "Alice",
    title: "Owner",
    role: "owner",
    password: "$2a$10$hashed",
    secret: "sneaky",
  };
  const safe = sanitizeUser(user);
  assert.equal(safe.password, undefined);
  assert.equal(safe.secret, undefined);
  assert.equal(safe.id, "u1");
  assert.equal(safe.role, "owner");
});

test("sanitizeUser returns null for falsy input", () => {
  assert.equal(sanitizeUser(null), null);
  assert.equal(sanitizeUser(undefined), null);
});

test("sanitizeWorkspace strips passwords from all users", () => {
  const ws = {
    workspaceCode: "ws-1",
    users: [
      { id: "u1", account: "a", name: "A", title: "T", role: "owner", password: "secret1" },
      { id: "u2", account: "b", name: "B", title: "T", role: "operations", password: "secret2" },
    ],
    customers: [],
    tasks: [],
    ai: { enabled: false, apiKey: "" },
  };
  const safe = sanitizeWorkspace(ws);
  for (const u of safe.users) {
    assert.equal(u.password, undefined);
  }
  const json = JSON.stringify(safe);
  assert.equal(json.includes("secret1"), false);
  assert.equal(json.includes("secret2"), false);
});

test("sanitizeWorkspace masks apiKey", () => {
  const ws = {
    users: [],
    ai: { enabled: true, apiKey: "sk-abcdef1234567890" },
  };
  const safe = sanitizeWorkspace(ws);
  assert.notEqual(safe.ai.apiKey, "sk-abcdef1234567890");
  assert.match(safe.ai.apiKey, /\*+/);
});

test("sanitizeWorkspace masks malformed encrypted apiKey without throwing", () => {
  const ws = {
    users: [],
    ai: { enabled: true, apiKey: "enc:bad:bad:bad" },
  };
  const safe = sanitizeWorkspace(ws);
  assert.equal(safe.ai.apiKey, "****");
});

test("sanitizeWorkspace handles missing ai/users gracefully", () => {
  const safe = sanitizeWorkspace({ workspaceCode: "ws" });
  assert.deepEqual(safe.users, []);
});

test("encrypt rejects plaintext AI key in production without ENCRYPTION_KEY", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevKey = process.env.ENCRYPTION_KEY;
  process.env.NODE_ENV = "production";
  delete process.env.ENCRYPTION_KEY;
  try {
    assert.throws(() => enc.encrypt("sk-production-secret"), /ENCRYPTION_KEY/);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = prevKey;
  }
});
