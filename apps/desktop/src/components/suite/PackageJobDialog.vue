<script setup lang="ts">
import { CheckCircle2, CircleSlash, TriangleAlert } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useAutoScroll } from "@/composables/useAutoScroll";
import { usePackageJobs } from "@/composables/usePackageJobs";

/**
 * What Composer or a package's command says while it runs. Closing it does not
 * stop the run; Cancel does.
 */
const { current, show, cancel } = usePackageJobs();
const lines = computed(() => current.value?.lines ?? []);
const running = computed(() => current.value?.phase === "running");
const logBox = useAutoScroll(() => lines.value.length);
</script>

<template>
  <DialogFrame :open="current !== null" :title="current?.title ?? ''" width="xl" @update:open="(v: boolean) => v || show(null)">
    <template #title>
      <Spinner v-if="running" class="size-4 shrink-0 text-brand" />
      <CheckCircle2 v-else-if="current?.phase === 'done'" class="size-4 shrink-0 text-success" />
      <CircleSlash v-else-if="current?.phase === 'cancelled'" class="size-4 shrink-0 text-faint" />
      <TriangleAlert v-else class="size-4 shrink-0 text-destructive" />
      <span class="truncate" data-testid="package-job-title">{{ current?.title }}</span>
    </template>

    <p v-if="current?.error" class="selectable mb-3 text-[13px] text-destructive" role="alert" data-testid="package-job-error">{{ current.error }}</p>
    <p v-else-if="current?.phase === 'cancelled'" class="mb-3 text-[13px] text-muted-foreground">{{ $t("suite.cancelled") }}</p>
    <pre
      ref="logBox"
      class="selectable h-[min(26rem,52vh)] overflow-y-auto whitespace-pre-wrap rounded-lg border bg-background p-3 font-mono text-[11px] leading-relaxed text-muted-foreground"
      data-testid="package-job-log"
    ><template v-if="lines.length"><span
      v-for="(line, i) in lines"
      :key="i"
      :class="['block', line.startsWith('$ ') && 'mt-1 font-semibold text-foreground first:mt-0']"
    >{{ line }}</span></template><template v-else>{{ $t("tooling.starting") }}</template></pre>

    <template #footer-start>
      <span v-if="running">{{ $t("tooling.keepsGoing") }}</span>
    </template>
    <template #footer>
      <Button v-if="running && current" variant="ghost" data-testid="package-job-cancel" @click="cancel(current.site)">{{ $t("common.cancel") }}</Button>
      <Button variant="outline" @click="show(null)">{{ $t("common.close") }}</Button>
    </template>
  </DialogFrame>
</template>
