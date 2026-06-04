const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

// 禁用 SQLite 双写，避免测试隔离时找不到依赖
process.env.SQLITE_DUAL_WRITE = "false";
process.env.SQLITE_PRIMARY_READ = "false";

// Each test gets an isolated temp dir as the data directory.
// We achieve isolation by clearing the require cache and overriding
// the resolved DATA_DIR via a fake __dirname (the store resolves
// DATA_DIR with `path.join(__dirname, "..", "data")`).

function freshStore(tmpDir) {
  const dataDir = path.join(tmpDir, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  // Seed an empty workspace so load() doesn't pull in seed.js
  fs.writeFileSync(
    path.join(dataDir, "workspace.json"),
    JSON.stringify({
      workspaceCode: "test-ws",
      meta: { lastSavedAt: "" },
      users: [],
      customers: [],
      tasks: [],
      activities: [],
    })
  );
  // Reset module cache and stub the path so __dirname resolves under tmpDir
  delete require.cache[require.resolve("../lib/store")];
  delete require.cache[require.resolve("../lib/logger")];
  // Reload with NODE_PATH trick: simplest path is to copy lib into tmpDir
  const libSrc = path.join(__dirname, "..", "lib");
  const libDst = path.join(tmpDir, "lib");
  fs.mkdirSync(libDst, { recursive: true });
  for (const f of fs.readdirSync(libSrc)) {
    const srcPath = path.join(libSrc, f);
    const dstPath = path.join(libDst, f);
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      // Skip directories (like repositories/)
      continue;
    }
    fs.copyFileSync(srcPath, dstPath);
  }
  // seed.js is required by store.js as "../seed"
  const seedSrc = path.join(__dirname, "..", "seed.js");
  if (fs.existsSync(seedSrc)) fs.copyFileSync(seedSrc, path.join(tmpDir, "seed.js"));
  // Clear cache for the new copy
  const storePath = path.join(libDst, "store.js");
  delete require.cache[storePath];
  return require(storePath);
}

function mkTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rehab-store-"));
}

test("store: load and get round-trip", () => {
  const tmp = mkTmp();
  const store = freshStore(tmp);
  store.load();
  const ws = store.get();
  assert.equal(ws.workspaceCode, "test-ws");
  assert.deepEqual(ws.customers, []);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("store: set + flush persists to disk", async () => {
  const tmp = mkTmp();
  const store = freshStore(tmp);
  store.load();
  const ws = store.get();
  ws.customers.push({ id: "c1", name: "Alice" });
  store.set(ws);
  store.flush();
  const onDisk = JSON.parse(fs.readFileSync(path.join(tmp, "data", "workspace.json"), "utf-8"));
  assert.equal(onDisk.customers.length, 1);
  assert.equal(onDisk.customers[0].name, "Alice");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("store: snapshot creates timestamped file", () => {
  const tmp = mkTmp();
  const store = freshStore(tmp);
  store.load();
  const file = store.snapshot();
  assert.ok(file);
  assert.ok(fs.existsSync(file));
  const list = store.listSnapshots();
  assert.equal(list.length, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("store: trimActivities archives overflow above MAX_ACTIVITIES", () => {
  const tmp = mkTmp();
  const store = freshStore(tmp);
  store.load();
  const ws = store.get();
  ws.activities = Array.from({ length: 600 }, (_, i) => ({ id: `a${i}`, content: `entry ${i}` }));
  store.set(ws);
  store.trimActivities();
  assert.equal(store.get().activities.length, 500);
  // archive file present
  const archives = fs.readdirSync(path.join(tmp, "data")).filter((f) => f.startsWith("activities-archive-"));
  assert.ok(archives.length > 0, "archive file should be written");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("store: restoreSnapshot returns null for unknown id", () => {
  const tmp = mkTmp();
  const store = freshStore(tmp);
  store.load();
  assert.equal(store.restoreSnapshot("does-not-exist"), null);
  fs.rmSync(tmp, { recursive: true, force: true });
});
