<script setup lang="ts">
import { computed } from "vue";
import { stageOptions, stageRate } from "@/lib/seeds";

const props = defineProps<{ distribution: Record<string, number> }>();

const total = computed(() => Object.values(props.distribution).reduce((sum, n) => sum + n, 0));

const rows = computed(() =>
  stageOptions.map((stage) => {
    const count = props.distribution[stage] || 0;
    const ratio = total.value > 0 ? Math.round((count / total.value) * 100) : 0;
    return { stage, count, ratio, recommended: stageRate(stage) };
  })
);
</script>

<template>
  <div class="space-y-3">
    <div v-for="(row, index) in rows" :key="row.stage" class="space-y-1.5">
      <div class="flex items-baseline justify-between text-xs">
        <span class="font-medium text-foreground">{{ row.stage }}</span>
        <span class="text-muted-foreground">{{ row.count }} 人 · {{ row.ratio }}%</span>
      </div>
      <div class="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          class="h-full rounded-full bg-brand transition-[width]"
          :style="{
            width: Math.max(row.ratio, row.count > 0 ? 4 : 0) + '%',
            transitionDelay: index * 80 + 'ms',
            willChange: 'width',
          }"
        />
      </div>
    </div>
  </div>
</template>
