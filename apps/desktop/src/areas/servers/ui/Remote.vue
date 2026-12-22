<script setup lang="ts" generic="T">
import { ArrowUpCircle, KeyRound, Unplug } from "lucide-vue-next";
import { computed } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { ResourceHandle } from "@/composables/useResource";

import { toServerError } from "../api";
import { useServer } from "../useServer";

/**
 * Something read from the server, in whichever state it is: being read, read
 * (the slot, with `data`), or not readable, and then why and what to do. A
 * Cipi too old for it, or a token that may not see it, is no failure: it says
 * so quietly. Once read, a later failure keeps what was there.
 */
const props = defineProps<{
  from: ResourceHandle<T>;
  /** What this is, for the sentence: "Backups". */
  what: string;
  /** Height of the waiting state, so that nothing jumps when it ends. */
  height?: string;
  /** Inside a card already: no border of its own. */
  bare?: boolean;
  /** Nice to have: on a Cipi without it, nothing at all is shown. */
  optional?: boolean;
}>();

const { id } = useServer();
const data = computed(() => props.from.data.value);
const error = computed(() => (props.from.error.value ? toServerError(props.from.error.value) : null));
const absent = computed(() => error.value?.code === "needs_newer_cipi" || error.value?.code === "not_found");
const story = computed(() => {
  const e = error.value;
  if (!e) return null;
  if (absent.value) {
    return { icon: ArrowUpCircle, title: `${props.what}: not on this server yet`, body: "The Cipi on this server does not have it. Update Cipi, then come back.", update: true };
  }
  if (e.code === "forbidden") {
    return { icon: KeyRound, title: `${props.what}: the token may not see it`, body: `${e.message} Give the app a token with every ability to manage all of the server.`, update: false };
  }
  return { icon: Unplug, title: `${props.what}: could not be read`, body: e.message, update: false };
});
</script>

<template>
  <slot v-if="data !== null" :data="data as T" :error="error" />
  <template v-else-if="optional && absent" />
  <div v-else-if="story" class="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center" :class="bare ? '' : 'border bg-card'" :style="{ minHeight: height }">
    <component :is="story.icon" class="size-6 text-muted-foreground" aria-hidden="true" />
    <div>
      <p class="text-sm font-medium">{{ story.title }}</p>
      <p class="mx-auto mt-1 max-w-[52ch] text-[13px] leading-relaxed text-muted-foreground">{{ story.body }}</p>
    </div>
    <RouterLink v-if="story.update" v-slot="{ navigate }" :to="`/servers/${id}/updates`" custom>
      <Button variant="outline" size="sm" @click="navigate">Go to updates</Button>
    </RouterLink>
    <Button v-else variant="outline" size="sm" @click="from.refresh()">Try again</Button>
  </div>
  <div v-else class="grid place-items-center py-10" :class="bare ? '' : 'border bg-card'" :style="{ minHeight: height }" aria-busy="true">
    <Spinner class="size-5" />
    <span class="sr-only">Reading {{ what.toLowerCase() }}</span>
  </div>
</template>
