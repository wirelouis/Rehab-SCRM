<script setup lang="ts">
import { computed } from "vue";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    /** 形状：行（默认）/ 圆形 / 矩形 */
    shape?: "line" | "circle" | "rect";
    /** 宽度，CSS 值，默认 100% */
    width?: string;
    /** 高度，CSS 值。line 默认 1em，circle 默认 2.5rem，rect 默认 8rem */
    height?: string;
    /** 圆角 */
    rounded?: boolean;
    /** 重复 N 行（仅 shape=line 生效） */
    lines?: number;
    /** 额外 class */
    class?: string;
  }>(),
  { shape: "line", width: undefined, height: undefined, rounded: true, lines: 1, class: "" }
);

const baseStyle = computed(() => {
  const h = props.height ?? (props.shape === "circle" ? "2.5rem" : props.shape === "rect" ? "8rem" : "1em");
  const w = props.width ?? (props.shape === "circle" ? h : "100%");
  return { width: w, height: h };
});
</script>

<template>
  <span
    v-if="shape === 'line' && lines === 1"
    :style="baseStyle"
    :class="cn('inline-block animate-pulse bg-muted', rounded && 'rounded-md', props.class)"
    aria-hidden="true"
  />
  <div
    v-else-if="shape === 'circle'"
    :style="baseStyle"
    :class="cn('animate-pulse rounded-full bg-muted', props.class)"
    aria-hidden="true"
  />
  <div
    v-else-if="shape === 'rect'"
    :style="baseStyle"
    :class="cn('animate-pulse bg-muted', rounded && 'rounded-lg', props.class)"
    aria-hidden="true"
  />
  <div v-else class="space-y-2" aria-hidden="true">
    <span
      v-for="i in lines"
      :key="i"
      :style="{ width: i === lines && lines > 1 ? '70%' : (props.width ?? '100%'), height: props.height ?? '1em' }"
      :class="cn('block animate-pulse bg-muted', rounded && 'rounded-md', props.class)"
    />
  </div>
</template>
