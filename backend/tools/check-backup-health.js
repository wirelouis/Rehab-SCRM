#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { maskDiagnosticText } = require("../lib/diagnostics");

const repoRoot = path.resolve(__dirname, "..", "..");
const outputDir = path.resolve(process.env.BACKUP_OUTPUT_DIR || path.join(repoRoot, "data", "backups"));
const statusFile = path.resolve(process.env.BACKUP_STATUS_FILE || path.join(outputDir, ".backup-status.json"));
const maxAgeHours = Number(process.env.BACKUP_MAX_AGE_HOURS || 48);

function fail(message) {
  console.error(maskDiagnosticText(message).slice(0, 180));
  process.exit(1);
}

function displayPath(file) {
  const relative = path.relative(repoRoot, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.replace(/\\/g, "/");
  return maskDiagnosticText(file);
}

if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
  fail("BACKUP_MAX_AGE_HOURS must be a positive number.");
}

if (!fs.existsSync(statusFile)) {
  fail(`Backup status file not found: ${displayPath(statusFile)}`);
}

let status;
try {
  status = JSON.parse(fs.readFileSync(statusFile, "utf-8"));
} catch {
  fail(`Backup status file is not valid JSON: ${displayPath(statusFile)}`);
}

if (!status.lastSuccessAt) {
  fail("No successful backup has been recorded yet.");
}

const lastSuccess = new Date(status.lastSuccessAt).getTime();
if (!Number.isFinite(lastSuccess)) {
  fail(`Invalid lastSuccessAt value: ${status.lastSuccessAt}`);
}

const lastFailure = status.lastFailureAt ? new Date(status.lastFailureAt).getTime() : 0;
if (lastFailure > lastSuccess) {
  fail(`Latest backup attempt failed: ${status.error || "unknown error"}`);
}

const ageHours = (Date.now() - lastSuccess) / 3_600_000;
if (ageHours > maxAgeHours) {
  fail(`Latest successful backup is too old: ${ageHours.toFixed(1)}h > ${maxAgeHours}h`);
}

console.log(`Backup healthy. Latest success: ${status.lastSuccessAt}`);
