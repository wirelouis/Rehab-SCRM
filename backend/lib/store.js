const fs = require("fs");
const path = require("path");
const { log } = require("./logger");

const DATA_DIR = path.join(__dirname, "..", "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");
const SNAPSHOT_DIR = path.join(DATA_DIR, "snapshots");
const MAX_SNAPSHOTS = 10;
const MAX_ACTIVITIES = 500;
const FLUSH_DELAY = 1000;

let cache = null;
let dirty = false;
let flushTimer = null;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeSync(data) {
  ensureDir(DATA_DIR);
  const json = JSON.stringify(data, null, 2);
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, json, "utf-8");
  fs.renameSync(tmp, DATA_FILE);
}

function load() {
  ensureDir(DATA_DIR);
  if (!fs.existsSync(DATA_FILE)) {
    const seed = require("../seed")();
    writeSync(seed);
    cache = seed;
    return cache;
  }
  try {
    cache = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  } catch (err) {
    log("error", `Failed to read workspace.json: ${err.message}`);
    cache = require("../seed")();
    writeSync(cache);
  }
  return cache;
}

function get() {
  if (!cache) load();
  return cache;
}

function set(next) {
  cache = next;
  dirty = true;
  scheduleFlush();
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_DELAY);
}

function flush() {
  if (!dirty || !cache) return;
  dirty = false;
  const json = JSON.stringify(cache, null, 2);
  const tmp = DATA_FILE + ".tmp";
  try {
    ensureDir(DATA_DIR);
    fs.writeFileSync(tmp, json, "utf-8");
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    log("error", `Failed to write workspace.json: ${err.message}`);
    dirty = true;
  }
}

function flushSync() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  flush();
}

function snapshot() {
  ensureDir(SNAPSHOT_DIR);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(SNAPSHOT_DIR, `workspace-${ts}.json`);
  try {
    fs.writeFileSync(file, JSON.stringify(get(), null, 2), "utf-8");
  } catch (err) {
    log("warn", `Snapshot failed: ${err.message}`);
    return null;
  }
  pruneSnapshots();
  return file;
}

function pruneSnapshots() {
  try {
    const files = fs
      .readdirSync(SNAPSHOT_DIR)
      .filter((f) => f.startsWith("workspace-") && f.endsWith(".json"))
      .sort();
    while (files.length > MAX_SNAPSHOTS) {
      const oldest = files.shift();
      fs.unlinkSync(path.join(SNAPSHOT_DIR, oldest));
    }
  } catch {
    /* ignore */
  }
}

function listSnapshots() {
  ensureDir(SNAPSHOT_DIR);
  try {
    return fs
      .readdirSync(SNAPSHOT_DIR)
      .filter((f) => f.startsWith("workspace-") && f.endsWith(".json"))
      .sort()
      .reverse()
      .map((f) => ({ id: f.replace(".json", ""), file: f }));
  } catch {
    return [];
  }
}

function restoreSnapshot(id) {
  const file = path.join(SNAPSHOT_DIR, id + ".json");
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf-8"));
    set(data);
    flushSync();
    return data;
  } catch {
    return null;
  }
}

function trimActivities() {
  if (!cache || !Array.isArray(cache.activities)) return;
  if (cache.activities.length <= MAX_ACTIVITIES) return;
  const overflow = cache.activities.splice(MAX_ACTIVITIES);
  const ts = new Date().toISOString().slice(0, 10);
  const archiveFile = path.join(DATA_DIR, `activities-archive-${ts}.json`);
  try {
    let existing = [];
    if (fs.existsSync(archiveFile)) {
      existing = JSON.parse(fs.readFileSync(archiveFile, "utf-8"));
    }
    fs.writeFileSync(archiveFile, JSON.stringify([...existing, ...overflow], null, 2), "utf-8");
  } catch (err) {
    log("warn", `Activity archive failed: ${err.message}`);
  }
}

module.exports = { load, get, set, flush: flushSync, snapshot, listSnapshots, restoreSnapshot, trimActivities };
