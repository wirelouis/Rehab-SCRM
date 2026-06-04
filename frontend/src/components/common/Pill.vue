<script setup lang="ts">
import { computed } from "vue";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const pillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
  {
    variants: {
      tone: {
        slate: "bg-muted text-muted-foreground",
        cyan: "bg-brand-soft text-brand",
        info: "bg-brand-soft text-brand",
        emerald: "bg-[hsl(var(--ok))]/14 text-[hsl(var(--ok))]",
        ok: "bg-[hsl(var(--ok))]/14 text-[hsl(var(--ok))]",
        amber: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))]",
        warn: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))]",
        gold: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))]",
        rose: "bg-[hsl(var(--danger))]/14 text-[hsl(var(--danger))]",
        danger: "bg-[hsl(var(--danger))]/14 text-[hsl(var(--danger))]",
        violet: "bg-[hsl(262_75%_60%)]/14 text-[hsl(262_75%_60%)]",
        sky: "bg-brand-soft text-brand",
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
    slate: "hover:bg-muted-foreground/20",
    cyan: "hover:bg-brand/20",
    info: "hover:bg-brand/20",
    emerald: "hover:bg-[hsl(var(--ok))]/25",
    ok: "hover:bg-[hsl(var(--ok))]/25",
    amber: "hover:bg-[hsl(var(--warn))]/25",
    warn: "hover:bg-[hsl(var(--warn))]/25",
    gold: "hover:bg-[hsl(var(--warn))]/25",
    rose: "hover:bg-[hsl(var(--danger))]/25",
    danger: "hover:bg-[hsl(var(--danger))]/25",
    violet: "hover:bg-[hsl(262_75%_60%)]/25",
    sky: "hover:bg-brand/20",
  };

  return `cursor-pointer ${hoverMap[props.tone]} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1`;
});

const classes = computed(() => cn(pillVariants({ tone: props.tone }), interactiveClasses.value, props.class));
</script>

<template>
  <span :class="classes" :tabindex="interactive ? 0 : undefined"><slot /></span>
</template>
