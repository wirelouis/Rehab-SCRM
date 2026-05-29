export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

export function now(): string {
  return new Date().toISOString();
}

export function addDays(seed: string | undefined, amount: number): string {
  const date = seed ? new Date(seed + "T00:00:00") : new Date();
  date.setDate(date.getDate() + amount);
  const pad = (n: number) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "未安排";
  return value.slice(5).replace("-", "/");
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "未记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    " " +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

export function daysUntil(dateValue: string): number {
  const oneDay = 1000 * 60 * 60 * 24;
  const target = new Date(dateValue + "T00:00:00").getTime();
  const current = new Date(today() + "T00:00:00").getTime();
  return Math.round((target - current) / oneDay);
}

export function dueLabel(dueDate: string): string {
  const diff = daysUntil(dueDate);
  if (diff < 0) return "逾期 " + Math.abs(diff) + " 天";
  if (diff === 0) return "今日处理";
  if (diff === 1) return "明日处理";
  return formatDate(dueDate);
}
