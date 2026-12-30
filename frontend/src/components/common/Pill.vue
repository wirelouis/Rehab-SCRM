<script setup lang="ts">
import { computed } from "vue";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const pillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] font-medium leading-4 whitespace-nowrap transition-colors",
  {
    variants: {
      tone: {
        slate:
          "border-slate-200/80 bg-slate-100/90 text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300",
        cyan: "border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/60 dark:text-sky-300",
        sky: "border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/60 dark:text-sky-300",
        info: "border-brand/20 bg-brand-soft text-brand",
        emerald:
          "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300",
        ok: "border-[hsl(var(--ok))]/20 bg-[hsl(var(--ok))]/10 text-[hsl(var(--ok))]",
        amber:
          "border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300",
        warn: "border-[hsl(var(--warn))]/25 bg-[hsl(var(--warn))]/10 text-[hsl(var(--warn))]",
        gold: "border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300",
        rose: "border-red-200/80 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/60 dark:text-red-300",
        danger: "border-[hsl(var(--danger))]/25 bg-[hsl(var(--danger))]/10 text-[hsl(var(--danger))]",
        violet:
          "border-indigo-200/80 bg-indigo-50 text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-300",
      },
    },
    defaultVariants: { tone: "slate" },
  }
);

type Tone = NonNullable<VariantProps<typeof pillVariants>["tone"]>;
const props = withDefaults(defineProps<{ tone?: Tone; class?: string; interactive?: boolean }>(), {
  tone: "slate",
  class: "",
  interactive: false,
});

const interactiveClasses = computed(() => {
  if (!props.interactive) return "";

  const hoverMap: Record<Tone, string> = {
    slate: "hover:bg-slate-200/80 dark:hover:bg-slate-700/80",
    cyan: "hover:bg-sky-100 dark:hover:bg-sky-900/60",
    sky: "hover:bg-sky-100 dark:hover:bg-sky-900/60",
    info: "hover:bg-brand/15",
    emerald: "hover:bg-emerald-100 dark:hover:bg-emerald-900/60",
    ok: "hover:bg-[hsl(var(--ok))]/20",
    amber: "hover:bg-amber-100 dark:hover:bg-amber-900/60",
    warn: "hover:bg-[hsl(var(--warn))]/20",
    gold: "hover:bg-amber-100 dark:hover:bg-amber-900/60",
    rose: "hover:bg-red-100 dark:hover:bg-red-900/60",
    danger: "hover:bg-[hsl(var(--danger))]/20",
    violet: "hover:bg-indigo-100 dark:hover:bg-indigo-900/60",
  };

  return `cursor-pointer ${hoverMap[props.tone]} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1`;
});

const classes = computed(() => cn(pillVariants({ tone: props.tone }), interactiveClasses.value, props.class));
</script>

<template>
  <span :class="classes" :tabindex="interactive ? 0 : undefined"><slot /></span>
</template>
