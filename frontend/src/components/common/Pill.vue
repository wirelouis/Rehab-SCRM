<script setup lang="ts">
import { computed } from "vue";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const pillVariants = cva("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", {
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
});

type Tone = NonNullable<VariantProps<typeof pillVariants>["tone"]>;
const props = withDefaults(defineProps<{ tone?: Tone; class?: string }>(), { tone: "slate" });
const classes = computed(() => cn(pillVariants({ tone: props.tone }), props.class));
</script>

<template>
  <span :class="classes"><slot /></span>
</template>
