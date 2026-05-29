function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function inlineFormat(value: string): string {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

export function renderMarkdown(text: string | null | undefined): string {
  const source = String(text || "").trim();
  if (!source) return '<p class="markdown-empty">暂无内容</p>';

  const lines = source.split(/\r?\n/);
  const blocks: string[] = [];
  let listBuffer: string[] = [];

  function flushList() {
    if (!listBuffer.length) return;
    blocks.push("<ul>" + listBuffer.map((item) => "<li>" + item + "</li>").join("") + "</ul>");
    listBuffer = [];
  }

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      return;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      listBuffer.push(inlineFormat(trimmed.replace(/^[-*]\s+/, "")));
      return;
    }
    flushList();
    if (/^###\s+/.test(trimmed)) {
      blocks.push("<h4>" + inlineFormat(trimmed.replace(/^###\s+/, "")) + "</h4>");
    } else if (/^##\s+/.test(trimmed)) {
      blocks.push("<h3>" + inlineFormat(trimmed.replace(/^##\s+/, "")) + "</h3>");
    } else if (/^#\s+/.test(trimmed)) {
      blocks.push("<h2>" + inlineFormat(trimmed.replace(/^#\s+/, "")) + "</h2>");
    } else {
      blocks.push("<p>" + inlineFormat(trimmed) + "</p>");
    }
  });
  flushList();
  return blocks.join("");
}
