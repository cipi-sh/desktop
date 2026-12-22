<script setup lang="ts">
import { RotateCw } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { date, moment } from "../lib/format";
import { serviceTone } from "../lib/status";
import { useRestart } from "../useRestart";
import Status from "./Status.vue";

/** The services of the server: how each is, since when, and a restart. */
defineProps<{ services: readonly { name: string; state: string; since?: unknown }[] }>();
const { restart, restarting } = useRestart();
</script>

<template>
  <ul>
    <li v-for="service in services" :key="service.name" class="flex h-10 items-center gap-4 border-b px-5 text-[13px] last:border-b-0">
      <span class="w-44 truncate font-mono text-[12.5px]">{{ service.name }}</span>
      <Status class="w-28" :tone="serviceTone(service.state)">{{ service.state.replace(/_/g, " ") }}</Status>
      <span class="hidden flex-1 truncate text-xs text-muted-foreground md:block">{{ date(service.since) ? `since ${moment(service.since)}` : "" }}</span>
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto h-7"
        :disabled="serviceTone(service.state) === 'idle' || restarting(service.name)"
        :aria-label="`Restart ${service.name}`"
        @click="restart(service.name)"
      >
        <Spinner v-if="restarting(service.name)" class="size-3.5" />
        <RotateCw v-else /> Restart
      </Button>
    </li>
    <li v-if="!services.length" class="px-5 py-6 text-center text-[13px] text-muted-foreground">The server listed no services.</li>
  </ul>
</template>
