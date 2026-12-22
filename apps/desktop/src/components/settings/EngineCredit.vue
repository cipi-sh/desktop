<script setup lang="ts">
import { openInBrowser } from "@/ipc/client";

/** The credit at the foot of Settings for the project the local engine comes from. */
</script>

<template>
  <p class="text-[12px] text-faint">
    <i18n-t scope="global" keypath="settings.madeBy" tag="span">
      <template #brand>
        <button
          type="button"
          class="font-semibold text-foreground underline decoration-live decoration-2 underline-offset-2"
          @click="openInBrowser('https://github.com/forjedio/yerd')"
        >
          Forjed
        </button>
      </template>
    </i18n-t>
  </p>
</template>
