<script setup lang="ts">
import { computed } from "vue";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const pillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-fast hover:scale-105",
  {
    variants: {
      tone: {
        slate: "bg-muted text-muted-foreground hover:bg-muted-foreground/20",
        cyan: "bg-brand-soft text-brand hover:bg-brand/20",
        info: "bg-brand-soft text-brand hover:bg-brand/20",
        emerald: "bg-[hsl(var(--ok))]/14 text-[hsl(var(--ok))] hover:bg-[hsl(var(--ok))]/25",
        ok: "bg-[hsl(var(--ok))]/14 text-[hsl(var(--ok))] hover:bg-[hsl(var(--ok))]/25",
        amber: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))] hover:bg-[hsl(var(--warn))]/25",
        warn: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))] hover:bg-[hsl(var(--warn))]/25",
        gold: "bg-[hsl(var(--warn))]/14 text-[hsl(var(--warn))] hover:bg-[hsl(var(--warn))]/25",
        rose: "bg-[hsl(var(--danger))]/14 text-[hsl(var(--danger))] hover:bg-[hsl(var(--danger))]/25",
        danger: "bg-[hsl(var(--danger))]/14 text-[hsl(var(--danger))] hover:bg-[hsl(var(--danger))]/25",
        violet: "bg-[hsl(262_75%_60%)]/14 text-[hsl(262_75%_60%)] hover:bg-[hsl(262_75%_60%)]/25",
        sky: "bg-brand-soft text-brand hover:bg-brand/20",
      },
    },
    defaultVariants: { tone: "slate" },
  }
);

type Tone = NonNullable<VariantProps<typeof pillVariants>["tone"]>;
const props = withDefaults(defineProps<{ tone?: Tone; class?: string }>(), { tone: "slate" });
const classes = computed(() => cn(pillVariants({ tone: props.tone }), props.class));
</script>

<template>
  <span :class="classes"><slot /></span>
</template>
