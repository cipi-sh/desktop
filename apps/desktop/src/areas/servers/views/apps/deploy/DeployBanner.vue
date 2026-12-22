<script setup lang="ts">
import { ChevronDown, ChevronUp, Clock, TriangleAlert } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Elapsed from "../../../jobs/Elapsed.vue";
import Terminal from "../../../ui/Terminal.vue";
import type { App } from "../app";
import { useAppActions } from "../useAppActions";
import { useDeploy } from "./data";

/** Says over every section of the app that a deploy runs, waits or was cut
 *  short, whoever started it, and that automatic deploys are on hold. */
const props = defineProps<{ app: App }>();
const { banner, status, pausedCommit } = useDeploy(props.app.app);
const { unlock, deploy, isBusy } = useAppActions();
const reading = ref(false);
const working = computed(() => isBusy(`unlock/${props.app.app}`) || isBusy(`deploy/${props.app.app}`));
const facts = computed(() => (banner.value?.branch ? `branch ${banner.value.branch}` : ""));
</script>

<template>
  <div v-if="banner" class="border-b px-6 py-3" :class="banner.state === 'interrupted' ? 'bg-warning/10' : 'bg-selected/60'" role="status">
    <div class="flex items-start gap-3" :class="banner.state === 'interrupted' ? 'flex-wrap lg:flex-nowrap' : ''">
      <span class="mt-0.5 grid size-4 shrink-0 place-items-center">
        <TriangleAlert v-if="banner.state === 'interrupted'" class="size-4 text-warning" aria-hidden="true" />
        <Clock v-else-if="banner.state === 'queued'" class="size-4 text-muted-foreground" aria-hidden="true" />
        <Spinner v-else class="size-4" />
      </span>
      <div class="min-w-0 flex-1 text-[13px]" :class="banner.state === 'interrupted' ? 'basis-[calc(100%-2rem)] lg:basis-0' : ''">
        <p class="font-medium">
          {{ banner.title }}
          <Elapsed v-if="banner.state === 'running' && banner.startedAt" class="ml-1.5 text-xs font-normal text-muted-foreground" :from="banner.startedAt" :to="null" />
          <span v-if="facts" class="ml-1.5 font-mono text-xs font-normal text-muted-foreground">{{ facts }}</span>
        </p>
        <p class="mt-0.5 leading-relaxed text-muted-foreground">{{ banner.detail }}</p>
      </div>
      <div class="flex shrink-0 items-center gap-2" :class="banner.state === 'interrupted' ? 'pl-4 lg:pl-0' : ''">
        <Button v-if="banner.tail.length" variant="ghost" size="sm" :aria-expanded="reading" @click="reading = !reading"><component :is="reading ? ChevronUp : ChevronDown" /> {{ reading ? "Hide the output" : "Show the output" }}</Button>
        <template v-if="banner.state === 'interrupted'">
          <Button v-if="status?.locked !== false" variant="outline" size="sm" :disabled="working" @click="unlock(app, 'lock')">Remove the lock</Button>
          <Button variant="outline" size="sm" :disabled="working" @click="deploy(app.app)">Deploy again</Button>
        </template>
      </div>
    </div>
    <Terminal v-if="reading" class="mt-3" :lines="banner.tail" title="The last lines of the deploy" height="17rem" follow />
  </div>
  <div v-if="pausedCommit && banner?.state !== 'running'" class="flex items-start gap-3 border-b bg-warning/10 px-6 py-3 text-[13px]" role="status">
    <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="font-medium">Pushes of <code class="font-mono text-[12.5px]">{{ pausedCommit.slice(0, 12) }}</code> are not deployed again</p>
      <p class="mt-0.5 leading-relaxed text-muted-foreground">Its deploy failed. The next commit deploys as usual, and so does a deploy started here.</p>
    </div>
    <Button variant="outline" size="sm" class="shrink-0" :disabled="working" @click="unlock(app, 'pause')">Allow it again</Button>
  </div>
</template>
