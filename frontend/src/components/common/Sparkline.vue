<script setup lang="ts">
import { computed } from "vue";
import { Line } from "vue-chartjs";
import type { ChartData, ChartOptions } from "chart.js";
import { cssColor } from "@/lib/chart";
import { useUIStore } from "@/stores/ui";

const props = defineProps<{
  values: number[];
  labels: string[];
  height?: number;
}>();

const ui = useUIStore();

const chartData = computed<ChartData<"line">>(() => {
  void ui.resolvedTheme;
  return {
    labels: props.labels,
    datasets: [
      {
        data: props.values,
        borderColor: cssColor("--brand"),
        backgroundColor: cssColor("--brand", 0.12),
        borderWidth: 2,
        fill: true,
        tension: 0.32,
        pointRadius: 2.5,
        pointBorderWidth: 0,
        pointBackgroundColor: cssColor("--brand"),
        pointHoverRadius: 5,
        pointHoverBackgroundColor: cssColor("--brand"),
      },
    ],
  };
});

const options = computed<ChartOptions<"line">>(() => {
  void ui.resolvedTheme;
  const grid = cssColor("--border", 0.7);
  const tick = cssColor("--muted-foreground");
  return {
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
          title: (items) => items[0]?.label ?? "",
          label: (item) => ` ${item.formattedValue} 人`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: tick,
          font: { size: 11 },
          maxTicksLimit: 7,
          maxRotation: 0,
        },
      },
      y: {
        beginAtZero: true,
        grid: { color: grid },
        border: { display: false },
        ticks: {
          color: tick,
          font: { size: 11 },
          precision: 0,
          maxTicksLimit: 5,
        },
      },
    },
    interaction: { intersect: false, mode: "index" },
  };
});

const a11ySummary = computed(() => props.labels.map((label, i) => `${label}：${props.values[i] ?? 0}人`).join("，"));
</script>

<template>
  <div :style="{ height: (height || 180) + 'px' }" role="img" :aria-label="`折线图。${a11ySummary}`">
    <Line :data="chartData" :options="options" />
    <span class="sr-only">{{ a11ySummary }}</span>
  </div>
</template>
