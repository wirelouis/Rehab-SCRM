import { describe, it, expect } from "vitest";
import { today, addDays, formatDate, daysUntil, dueLabel } from "@/composables/useDates";

describe("useDates", () => {
  it("today returns YYYY-MM-DD", () => {
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("addDays adds correctly", () => {
    expect(addDays("2024-01-01", 5)).toBe("2024-01-06");
    expect(addDays("2024-01-31", 1)).toBe("2024-02-01");
  });

  it("formatDate formats MM/DD", () => {
    expect(formatDate("2024-03-15")).toBe("03/15");
    expect(formatDate(null)).toBe("未安排");
  });

  it("daysUntil calculates difference", () => {
    const tomorrow = addDays(today(), 1);
    expect(daysUntil(tomorrow)).toBe(1);
    const yesterday = addDays(today(), -1);
    expect(daysUntil(yesterday)).toBe(-1);
  });

  it("dueLabel returns correct labels", () => {
    expect(dueLabel(today())).toBe("今日处理");
    expect(dueLabel(addDays(today(), 1))).toBe("明日处理");
    expect(dueLabel(addDays(today(), -2))).toBe("逾期 2 天");
  });
});
