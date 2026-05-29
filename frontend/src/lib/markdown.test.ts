import { describe, it, expect } from "vitest";
import { renderMarkdown } from "@/lib/markdown";

describe("markdown", () => {
  it("renders empty as placeholder", () => {
    expect(renderMarkdown("")).toContain("暂无内容");
    expect(renderMarkdown(null)).toContain("暂无内容");
  });

  it("renders headings", () => {
    expect(renderMarkdown("# Title")).toContain("<h2>Title</h2>");
    expect(renderMarkdown("## Sub")).toContain("<h3>Sub</h3>");
    expect(renderMarkdown("### Small")).toContain("<h4>Small</h4>");
  });

  it("renders paragraphs", () => {
    expect(renderMarkdown("Hello world")).toBe("<p>Hello world</p>");
  });

  it("renders inline formatting", () => {
    const result = renderMarkdown("**bold** and *italic* and `code`");
    expect(result).toContain("<strong>bold</strong>");
    expect(result).toContain("<em>italic</em>");
    expect(result).toContain("<code>code</code>");
  });

  it("renders lists", () => {
    const result = renderMarkdown("- item1\n- item2");
    expect(result).toContain("<ul>");
    expect(result).toContain("<li>item1</li>");
    expect(result).toContain("<li>item2</li>");
  });

  it("escapes HTML", () => {
    const result = renderMarkdown("<script>alert('xss')</script>");
    expect(result).not.toContain("<script>");
    expect(result).toContain("&lt;script&gt;");
  });
});
