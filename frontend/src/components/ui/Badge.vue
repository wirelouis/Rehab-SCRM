<script setup lang="ts">
import { computed } from "vue";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      tone: {
        slate: "border-transparent bg-muted text-muted-foreground",
        info: "border-brand/20 bg-brand-soft text-brand",
        cyan: "border-brand/20 bg-brand-soft text-brand",
        ok: "border-transparent bg-[hsl(var(--ok)/0.12)] text-[hsl(var(--ok))]",
        emerald: "border-transparent bg-[hsl(var(--ok)/0.12)] text-[hsl(var(--ok))]",
        warn: "border-transparent bg-[hsl(var(--warn)/0.14)] text-[hsl(var(--warn))]",
        amber: "border-transparent bg-[hsl(var(--warn)/0.14)] text-[hsl(var(--warn))]",
        gold: "border-transparent bg-[hsl(var(--warn)/0.14)] text-[hsl(var(--warn))]",
        danger: "border-transparent bg-[hsl(var(--danger)/0.14)] text-[hsl(var(--danger))]",
        rose: "border-transparent bg-[hsl(var(--danger)/0.14)] text-[hsl(var(--danger))]",
        violet: "border-transparent bg-[hsl(262_75%_60%/0.14)] text-[hsl(262_75%_60%)]",
      },
    },
    defaultVariants: { tone: "slate" },
  }
);

type Tone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;
const props = withDefaults(defineProps<{ tone?: Tone; class?: string }>(), { tone: "slate", class: "" });
const classes = computed(() => cn(badgeVariants({ tone: props.tone }), props.class));
</script>

<template>
  <span :class="classes"><slot /></span>
</template>
