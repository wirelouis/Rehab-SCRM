import { describe, it, expect } from "vitest";
import { cn, deepClone, makeId } from "@/lib/utils";

describe("utils", () => {
  it("cn merges classes", () => {
    expect(cn("px-2", "py-1")).toBe("px-2 py-1");
    expect(cn("px-2", "px-4")).toBe("px-4");
  });

  it("deepClone creates independent copy", () => {
    const obj = { a: [1, 2], b: { c: 3 } };
    const clone = deepClone(obj);
    clone.a.push(3);
    expect(obj.a).toHaveLength(2);
  });

  it("makeId generates prefixed unique ids", () => {
    const id1 = makeId("test");
    const id2 = makeId("test");
    expect(id1).toMatch(/^test-/);
    expect(id1).not.toBe(id2);
  });
});
