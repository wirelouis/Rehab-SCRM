<script setup lang="ts">
import { RouterView } from "vue-router";
</script>

<template>
  <div class="relative flex min-h-screen items-center justify-center overflow-hidden p-5">
    <div
      class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(43,91,132,0.08),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(71,85,105,0.07),transparent_42%)] dark:bg-[radial-gradient(circle_at_20%_20%,rgba(91,155,213,0.12),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(30,41,59,0.28),transparent_42%)]"
      aria-hidden="true"
    />
    <div class="relative z-10 flex w-full justify-center">
      <RouterView />
    </div>
  </div>
</template>
