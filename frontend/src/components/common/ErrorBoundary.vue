<script setup lang="ts">
import { ref, onErrorCaptured } from "vue";
import { useI18n } from "vue-i18n";
import { AlertTriangle, RotateCcw } from "lucide-vue-next";

const props = defineProps<{
  /** 子树报错时的标题，默认走 i18n errors.boundaryTitle */
  title?: string;
  /** 子树报错时的描述 */
  description?: string;
  /** 是否显示重试按钮 */
  retryable?: boolean;
}>();

const { t } = useI18n();
const error = ref<unknown>(null);
const retryKey = ref(0);

onErrorCaptured((err) => {
  console.error("[ErrorBoundary]", err);
  error.value = err;
  return false; // 阻止冒泡
});

function reset() {
  error.value = null;
  retryKey.value += 1;
}

defineExpose({ reset });
</script>

<template>
  <div v-if="error" role="alert" class="rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-sm">
    <div class="flex items-start gap-3">
      <AlertTriangle class="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" aria-hidden="true" />
      <div class="flex-1 space-y-2">
        <h3 class="text-base font-semibold text-destructive">{{ props.title ?? t("errors.boundaryTitle") }}</h3>
        <p class="text-muted-foreground">
          {{ props.description ?? t("errors.boundaryDescription") }}
        </p>
        <pre class="mt-2 max-h-32 overflow-auto rounded bg-background/60 p-2 text-xs text-muted-foreground">{{
          String((error as Error)?.message ?? error)
        }}</pre>
        <button
          v-if="props.retryable !== false"
          type="button"
          class="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
          @click="reset"
        >
          <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" />
          {{ t("common.retry") }}
        </button>
      </div>
    </div>
  </div>
  <slot v-else :key="retryKey" />
</template>
