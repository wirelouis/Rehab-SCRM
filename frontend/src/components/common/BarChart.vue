<script setup lang="ts">
import { computed } from "vue";
import { Bar } from "vue-chartjs";
import type { ChartData, ChartOptions } from "chart.js";
import { cssColor } from "@/lib/chart";
import { useUIStore } from "@/stores/ui";

const props = withDefaults(
  defineProps<{
    values: number[];
    labels: string[];
    height?: number;
    horizontal?: boolean;
    /** y 轴 / x 轴数值后缀，如 "%" 或 "人" */
    unit?: string;
    /** 最大值（横向比例条常用 100） */
    max?: number;
  }>(),
  { horizontal: false, unit: "", height: 200, max: undefined }
);

const ui = useUIStore();

const chartData = computed<ChartData<"bar">>(() => {
  void ui.resolvedTheme;
  return {
    labels: props.labels,
    datasets: [
      {
        data: props.values,
        backgroundColor: cssColor("--brand", 0.88),
        hoverBackgroundColor: cssColor("--brand"),
        borderRadius: props.horizontal ? { topRight: 6, bottomRight: 6 } : { topLeft: 6, topRight: 6 },
        borderSkipped: "start",
        barPercentage: 0.58,
        categoryPercentage: 0.68,
      },
    ],
  };
});

const options = computed<ChartOptions<"bar">>(() => {
  void ui.resolvedTheme;
  const grid = cssColor("--border", 0.7);
  const tick = cssColor("--muted-foreground");
  const unit = props.unit;
  return {
    indexAxis: props.horizontal ? "y" : "x",
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        displayColors: false,
        backgroundColor: cssColor("--popover"),
        titleColor: cssColor("--foreground"),
        bodyColor: cssColor("--foreground"),
        borderColor: cssColor("--border"),
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: (item) => ` ${item.formattedValue}${unit}`,
        },
      },
    },
    scales: {
      x: {
        max: props.horizontal ? props.max : undefined,
        grid: { display: props.horizontal, color: grid },
        border: { display: false },
        ticks: {
          color: tick,
          font: { size: 11 },
          ...(props.horizontal && unit === "%" ? { callback: (value) => `${value}%` } : {}),
        },
      },
      y: {
        max: props.horizontal ? undefined : props.max,
        beginAtZero: true,
        grid: { display: !props.horizontal, color: grid },
        border: { display: false },
        ticks: { color: tick, font: { size: 11 }, precision: 0 },
      },
    },
  };
});
const a11ySummary = computed(() => {
  const items = props.labels.map((l, i) => `${l}：${props.values[i] ?? 0}${props.unit}`);
  return items.join("，");
});
</script>

<template>
  <div :style="{ height: height + 'px' }" role="img" :aria-label="`柱状图。${a11ySummary}`">
    <Bar :data="chartData" :options="options" />
    <span class="sr-only">{{ a11ySummary }}</span>
  </div>
</template>
