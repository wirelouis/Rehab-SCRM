import type { OpsStatus } from "@/api/workspace";
import { formatDateTime } from "@/composables/useDates";

function opsLabel(ok?: boolean, fallback = "待检查") {
  if (ok === true) return "正常";
  if (ok === false) return "需处理";
  return fallback;
}

function formatMiB(value: number | null | undefined) {
  if (value === null || value === undefined) return "不可用";
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  return `${value} MiB`;
}

export const OPS_STATUS_LABELS: Record<string, string> = {
  healthy: "正常",
  warning: "需关注",
  critical: "严重",
  not_checked: "未检查",
  stale: "过期",
  missing: "缺失",
  no_success: "无成功备份",
  failed: "失败",
  invalid: "损坏",
  unavailable: "不可用",
  present: "已存在",
  checked: "已检查",
  error: "错误",
};

export function opsStatusText(status: string | undefined) {
  return status ? OPS_STATUS_LABELS[status] || status : "待检查";
}

export function maskDiagnosticText(value: string) {
  return String(value || "")
    .replace(/\b(?:Authorization)\s*:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "Authorization: [secret]")
    .replace(/\b(?:X-API-Key|API-Key|OpenAI-API-Key)\s*:\s*[^\r\n]+/gi, (match) => `${match.split(":")[0]}: [secret]`)
    .replace(/\b(?:Cookie|Set-Cookie)\s*:\s*[^\r\n]+/gi, (match) => `${match.split(":")[0]}: [secret]`)
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[secret]")
    .replace(/\benc:[A-Za-z0-9+/=_-]+(?::[A-Za-z0-9+/=_-]+){1,}\b/g, "[secret]")
    .replace(
      /(["']?(?:api[_-]?key|token|secret|password|encryption_key|authorization|cookie|session)["']?\s*:\s*["'])[^"'\r\n]+(["'])/gi,
      "$1[secret]$2"
    )
    .replace(/(\d{3})\d{4}(\d{4})/g, "$1****$2")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (match) => (match === "127.0.0.1" || match === "0.0.0.0" ? match : "[ip]"))
    .replace(/\b(?:[a-f0-9]{0,4}:){2,}[a-f0-9]{0,4}\b/gi, (match) => {
      if (match === "::1") return match;
      if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(match)) return match;
      return "[ip]";
    })
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[secret]")
    .replace(
      /\b([A-Z0-9_]*(?:API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|SECRET|PASSWORD|ENCRYPTION_KEY)[A-Z0-9_]*\s*=\s*)\S+/gi,
      "$1[secret]"
    )
    .replace(
      /\b((?:api[_-]?key|token|secret|password|encryption_key|authorization|cookie|session|sessionid|connect\.sid|sid)\s*[=:]\s*)\S+/gi,
      "$1[secret]"
    )
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [secret]")
    .replace(/[A-Za-z]:[\\/][^\r\n"'<>]+/g, "[path]")
    .replace(/(^|[\s(])\/(?:app|data|etc|home|mnt|opt|root|srv|tmp|usr|var|Users)(?:\/[^\s"'<>)]*)+/g, "$1[path]");
}

export function buildDiagnosticSummary(status: OpsStatus, options: { includeAudit: boolean }) {
  const dataQuality = status.dataQuality;
  const lines = [
    "Rehab-SCRM 诊断摘要",
    `检查时间：${formatDateTime(status.checkedAt)}`,
    `整体：${status.ok ? "正常" : "需要关注"}`,
    `Ready：${opsLabel(status.readiness.ok)}`,
    `Database：${status.database.quickCheck ? "quick_check ok" : status.database.quickCheckResult || "需检查"}`,
    `Backup：${opsStatusText(status.backup.status)}，最近成功 ${formatDateTime(status.backup.lastSuccessAt)}`,
    `Release：${
      status.release.present
        ? `${opsStatusText(status.release.status)} ${status.release.version || status.release.commit || "已记录"}`
        : opsStatusText(status.release.status || "missing")
    }`,
    `Storage：可用 ${formatMiB(status.storage.freeMiB)}，已用 ${status.storage.usedPct ?? "-"}%`,
    `DataQuality：${opsStatusText(dataQuality.status)}，问题 ${dataQuality.issueCount} 项`,
    `DataQuality 分布：critical ${dataQuality.severityCounts.critical} / warning ${dataQuality.severityCounts.warning} / notChecked ${dataQuality.severityCounts.notChecked}`,
    `Logs：ERROR ${status.logs.errorCount} 条，最近 ${formatDateTime(status.logs.latestErrorAt)}`,
    `Security：${opsLabel(status.security.ok)}`,
  ];

  if (options.includeAudit && !status.audit.hidden) {
    lines.push(
      `Audit：共 ${status.audit.total} 条，异常行 ${status.audit.malformedCount ?? 0} 条，近期非成功 ${status.audit.recentFailureCount} 条，最近 ${formatDateTime(status.audit.latestAt)}`,
      `Audit 结果分布：${
        Object.entries(status.audit.byResult)
          .map(([result, count]) => `${result}:${count}`)
          .join(", ") || "无"
      }`
    );
  }

  const qualityIssues = dataQuality.checks.filter((check) => check.status !== "healthy").slice(0, 6);
  if (qualityIssues.length) {
    lines.push("DataQuality 明细：");
    for (const check of qualityIssues) {
      lines.push(`- ${check.label}：${check.summary}`);
    }
  }
  if (status.recommendations.length) {
    lines.push("建议：");
    for (const item of status.recommendations.slice(0, 8)) {
      lines.push(`- [${item.severity}] ${item.message}`);
    }
  }
  if (options.includeAudit && !status.audit.hidden && status.audit.topActions.length) {
    lines.push("Audit 动作分布：");
    for (const item of status.audit.topActions.slice(0, 6)) {
      lines.push(`- ${item.action}: ${item.count}`);
    }
  }
  return maskDiagnosticText(lines.join("\n"));
}
