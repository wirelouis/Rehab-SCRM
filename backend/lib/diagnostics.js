const fs = require("fs");

function maskDiagnosticText(value) {
  return String(value || "")
    .replace(/\b(?:Authorization)\s*:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "Authorization: [secret]")
    .replace(/\b(?:X-API-Key|API-Key|OpenAI-API-Key)\s*:\s*[^\r\n]+/gi, (match) => `${match.split(":")[0]}: [secret]`)
    .replace(/\b(?:Cookie|Set-Cookie)\s*:\s*[^\r\n]+/gi, (match) => match.split(":")[0] + ": [secret]")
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
    .replace(/(^|[\s("'])\/(?:app|data|etc|home|mnt|opt|root|srv|tmp|usr|var|Users)(?:\/[^\s"'<>)]*)+/g, "$1[path]");
}

function readTailLines(file, maxBytes = 256 * 1024) {
  const stat = fs.statSync(file);
  const size = stat.size;
  const bytesToRead = Math.min(size, maxBytes);
  const start = Math.max(0, size - bytesToRead);
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(bytesToRead);
    fs.readSync(fd, buffer, 0, bytesToRead, start);
    let text = buffer.toString("utf-8");
    if (start > 0) {
      const firstNewline = text.indexOf("\n");
      text = firstNewline >= 0 ? text.slice(firstNewline + 1) : "";
    }
    return text.split(/\r?\n/).filter(Boolean);
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { maskDiagnosticText, readTailLines };
