import {
  Chart,
  LineElement,
  PointElement,
  BarElement,
  LineController,
  BarController,
  CategoryScale,
  LinearScale,
  Tooltip,
  Filler,
} from "chart.js";

Chart.register(
  LineElement,
  PointElement,
  BarElement,
  LineController,
  BarController,
  CategoryScale,
  LinearScale,
  Tooltip,
  Filler
);

/**
 * 把 CSS 变量（HSL 三元组，如 "199 89% 48%"）解析成 canvas 能用的 hsl() 字符串。
 * chart.js 在 canvas 里画，拿不到 CSS 变量，必须先 getComputedStyle 解析。
 */
export function cssColor(varName: string, alpha = 1): string {
  if (typeof window === "undefined") return "#0ea5e9";
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  if (!raw) return "#0ea5e9";
  return alpha === 1 ? `hsl(${raw})` : `hsl(${raw} / ${alpha})`;
}
