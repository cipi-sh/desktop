<script setup lang="ts">
import { GitBranch, Rocket } from "lucide-vue-next";
import { computed } from "vue";
import { useRouter } from "vue-router";

import { standingOf } from "@/areas/git/lib/standing";
import { targetKey, type Target } from "@/areas/git/lib/targets";
import { useSiteCode } from "@/areas/git/lib/useSiteCode";
import { statesOf, type State } from "@/areas/git/lib/words";
import Button from "@/components/ui/Button.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import type { SiteEntry } from "@/ipc/types";

/** The site's branch, and where its code runs on the user's servers. Without a
 *  repository there is nothing to say, and no card. */
const props = defineProps<{ site: SiteEntry }>();
const router = useRouter();
const { repository, summary, targets, branches } = useSiteCode(() => props.site.name);

const SQUARE: Record<State["tone"], string> = {
  ok: "bg-live",
  attention: "bg-warning",
  bad: "bg-destructive",
  idle: "bg-faint/50",
};

const states = computed(() => (summary.value ? statesOf(summary.value) : []));
const apps = computed(() =>
  (targets.value?.targets ?? [])
    .filter((t) => !t.previewOf)
    .map((target) => ({ target, key: targetKey(target), standing: standingOf(target, branches.value) })),
);

const appPage = (t: Target): string => `/servers/${t.server.id}/apps/${encodeURIComponent(t.app)}`;
function review(target: Target): void {
  void router.push({ path: `/git/${repository.value?.id}/servers`, query: { deploy: targetKey(target) } });
}
</script>

<template>
  <section v-if="repository && summary" data-testid="code-card">
    <h3 class="mb-2 px-1" :class="SECTION_LABEL">{{ $t("sites.code.heading") }}</h3>
    <div class="divide-y border bg-card">
      <div class="flex min-h-14 items-center gap-3 px-4 py-2.5">
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-1.5 font-mono text-[13px]">
            <GitBranch class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
            <span class="truncate">{{ summary.branch ?? $t("sites.code.noBranch") }}</span>
          </p>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] text-muted-foreground" data-testid="code-states">
            <span v-for="state in states" :key="state.text" class="flex items-center gap-1.5">
              <span class="size-1.5" :class="SQUARE[state.tone]" aria-hidden="true" />{{ state.text }}
            </span>
          </p>
        </div>
        <Button variant="outline" size="sm" data-testid="code-open-git" @click="router.push(`/git/${repository.id}`)">
          {{ $t("sites.code.openGit") }}
        </Button>
      </div>

      <div v-for="{ target, key, standing } in apps" :key="key" class="flex min-h-14 items-center gap-3 px-4 py-2.5" data-testid="code-app">
        <div class="min-w-0 flex-1">
          <p class="truncate text-[13px]">
            <span class="font-semibold">{{ target.app }}</span>
            <span class="text-muted-foreground">{{ $t("sites.code.onServer", { server: target.server.name }) }}</span>
          </p>
          <p class="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
            <span class="size-1.5 shrink-0" :class="standing.square" aria-hidden="true" />
            <span class="truncate">{{ standing.text }} · {{ target.domain }}</span>
          </p>
        </div>
        <Button v-if="standing.behind" variant="outline" size="sm" data-testid="code-deploy" @click="review(target)">
          <Rocket /> {{ $t("sites.code.deploy") }}
        </Button>
        <Button variant="ghost" size="sm" data-testid="code-open-app" @click="router.push(appPage(target))">
          {{ $t("sites.code.openApp") }}
        </Button>
      </div>
    </div>
  </section>
</template>
