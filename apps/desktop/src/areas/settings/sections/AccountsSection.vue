<script setup lang="ts">
import Accounts from "@/areas/site/assistant/Accounts.vue";
</script>

<template>
  <div class="space-y-5">
    <p class="max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground">They work in the sites, in Brief and in the AI Agent, with the subscription you already pay for, with an API key or with a model of this computer. Each conversation can use a different one.</p>
    <Accounts data-setting="accounts" />
  </div>
</template>
