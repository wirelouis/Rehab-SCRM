const test = require("node:test");
const assert = require("node:assert/strict");
const auth = require("../lib/auth");

test("auth: hashPassword + verifyPassword roundtrip", async () => {
  const hash = await auth.hashPassword("hunter2");
  assert.equal(typeof hash, "string");
  assert.match(hash, /^\$2/);
  assert.equal(await auth.verifyPassword("hunter2", hash), true);
  assert.equal(await auth.verifyPassword("wrong", hash), false);
});

test("auth: isHashed detects bcrypt format", () => {
  assert.equal(auth.isHashed("$2a$10$abc"), true);
  assert.equal(auth.isHashed("$2b$10$abc"), true);
  assert.equal(auth.isHashed("plain-text"), false);
  assert.equal(auth.isHashed(undefined), false);
});

test("auth: migratePasswords hashes plaintext, leaves hashes alone", async () => {
  const users = [
    { account: "a", password: "plaintext" },
    { account: "b", password: "$2a$10$alreadyhashedXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" },
    { account: "c" },
  ];
  const original = users[1].password;
  const changed = await auth.migratePasswords(users);
  assert.equal(changed, true);
  assert.match(users[0].password, /^\$2/);
  assert.equal(users[1].password, original);
  assert.equal(users[2].password, undefined);

  // second pass should be a no-op
  const changed2 = await auth.migratePasswords(users);
  assert.equal(changed2, false);
});

test("auth: createSession + getSession + deleteSession", () => {
  const token = auth.createSession("u1", "ws-001");
  assert.equal(typeof token, "string");
  assert.equal(token.length, 48);
  const session = auth.getSession(token);
  assert.equal(session.userId, "u1");
  assert.equal(session.workspaceCode, "ws-001");

  auth.deleteSession(token);
  assert.equal(auth.getSession(token), null);
});

test("auth: session max age uses short sessions by default and long sessions when remembering device", () => {
  assert.equal(auth.sessionMaxAgeSeconds(), auth.SESSION_TTL_SECONDS);
  assert.equal(auth.sessionMaxAgeSeconds({ rememberDevice: false }), auth.SESSION_TTL_SECONDS);
  assert.equal(auth.sessionMaxAgeSeconds({ rememberDevice: true }), auth.REMEMBER_SESSION_TTL_SECONDS);
  assert.ok(auth.REMEMBER_SESSION_TTL_SECONDS > auth.SESSION_TTL_SECONDS);
});

test("auth: getSession returns null for unknown token", () => {
  assert.equal(auth.getSession("nope"), null);
});

test("auth: rate limiter allows N attempts then blocks", () => {
  const ip = "10.0.0.42";
  for (let i = 0; i < 10; i++) {
    assert.equal(auth.checkRateLimit(ip), true, `attempt ${i + 1} should pass`);
  }
  assert.equal(auth.checkRateLimit(ip), false, "11th attempt should be blocked");
});
