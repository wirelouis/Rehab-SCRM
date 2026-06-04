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
  // 依赖 resolvedTheme 触发重算，切主题时颜色跟着变
  void ui.resolvedTheme;
  return {
    labels: props.labels,
    datasets: [
      {
        data: props.values,
        borderColor: cssColor("--brand"),
        backgroundColor: cssColor("--brand", 0.1),
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: cssColor("--brand"),
      },
    ],
  };
});

const options = computed<ChartOptions<"line">>(() => {
  void ui.resolvedTheme;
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
        padding: 8,
        callbacks: {
          title: (items) => items[0]?.label ?? "",
          label: (item) => ` ${item.formattedValue} 人`,
        },
      },
    },
    scales: {
      x: { display: false },
      y: { display: false, beginAtZero: true },
    },
    interaction: { intersect: false, mode: "index" },
  };
});
</script>

<template>
  <div :style="{ height: (height || 120) + 'px' }">
    <Line :data="chartData" :options="options" />
  </div>
</template>
