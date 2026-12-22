<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { RefreshCw, Rocket } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { humaniseAgo } from "@/lib/utils";

import { gitCompare, type Compare } from "../api";
import { problemOf } from "../lib/problem";
import type { Target } from "../lib/targets";
import { many, short } from "../lib/words";
import type { Repo } from "../useRepo";

/** What a deploy would put live, before it does: the commits, and the changes
 *  that ask for care on a server. */
const props = defineProps<{ repo: Repo; target: Target | null; tip: string | null }>();
const emit = defineEmits<{ close: []; deploy: [Target] }>();

const compare = shallowRef<Compare | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function load(): Promise<void> {
  compare.value = null;
  error.value = null;
  const { target, tip } = props;
  if (!target?.live || !tip) return;
  loading.value = true;
  try {
    compare.value = await gitCompare(props.repo.id, target.live.commit, tip);
  } catch (e) {
    error.value = problemOf(e).message;
  } finally {
    loading.value = false;
  }
}
watch([() => props.target, () => props.tip], () => void load());

const same = computed(() => compare.value !== null && !compare.value.commits.length && !compare.value.lost);
const production = computed(() => props.target?.env === "production" && !props.target.previewOf);
/** The live commit, or the branch, is not in this clone. */
const unknown = computed(() => Boolean(props.target?.live) && !loading.value && !error.value && !compare.value);

const cautions = computed(() => {
  const c = compare.value;
  if (!c) return [];
  return [
    c.lost ? `${many(c.lost, "commit")} that ${c.lost === 1 ? "is" : "are"} live now ${c.lost === 1 ? "is" : "are"} not on this branch, and would go.` : "",
    c.migrations.length ? `${many(c.migrations.length, "migration")} would run: ${c.migrations.map((m) => m.split("/").pop()).join(", ")}` : "",
    c.env_example ? "The example of the environment file changed. The server may need new variables." : "",
    c.lockfiles.length ? `Packages change (${c.lockfiles.join(", ")}).` : "",
    c.cipi_yml ? "cipi.yml changed. Look at its plan on the server after the deploy." : "",
  ].filter(Boolean);
});
</script>

<template>
  <DialogFrame :open="target !== null" :title="`Deploy ${target?.app}`" width="lg" @update:open="emit('close')">
    <div v-if="target" class="space-y-4 text-[13px]">
      <p class="leading-relaxed text-muted-foreground">
        <span class="font-mono text-[12px] text-foreground">{{ target.branch }}</span> goes live on
        <span class="font-medium text-foreground">{{ target.server.name }}</span
        ><template v-if="target.domain"> at <span class="font-mono text-[12px]">{{ target.domain }}</span></template
        >{{ production ? ", in production." : "." }}
      </p>
      <InfoBanner v-if="!target.live">This app was never deployed, so the whole branch goes live.</InfoBanner>
      <InfoBanner v-else-if="unknown" variant="warning">
        What would change is not known here: the live commit {{ short(target.live.commit) }}, or the branch on the remote, is not in
        this folder. Fetch to see it.
        <Button variant="outline" size="sm" class="mt-2 flex" :disabled="repo.busy.value !== null" @click="repo.act({ do: 'fetch' }).then(load)">
          <RefreshCw /> Fetch
        </Button>
      </InfoBanner>
      <AsyncState v-else :loading="loading" :error="error" pad="py-6" @retry="load">
        <template v-if="compare">
          <InfoBanner v-if="same">
            The newest commit is live already. A deploy now builds and publishes it again.
          </InfoBanner>
          <ul v-if="cautions.length" class="space-y-1.5" data-testid="cautions">
            <li v-for="caution in cautions" :key="caution" class="flex gap-2.5">
              <span class="mt-[7px] size-2 shrink-0 bg-warning" aria-hidden="true" />
              <span class="min-w-0 [overflow-wrap:anywhere]">{{ caution }}</span>
            </li>
          </ul>
          <section v-if="compare.commits.length">
            <h3 class="eyebrow mb-1.5">{{ many(compare.commits.length, "new commit") }}{{ compare.more ? " and more" : "" }}, {{ many(compare.files.length, "file") }}</h3>
            <ul class="max-h-[240px] divide-y overflow-y-auto border bg-background">
              <li v-for="commit in compare.commits" :key="commit.hash" class="flex items-baseline gap-3 px-3 py-2">
                <span class="shrink-0 font-mono text-[11.5px] text-muted-foreground">{{ short(commit.hash) }}</span>
                <span class="min-w-0 flex-1 truncate" :title="commit.subject">{{ commit.subject }}</span>
                <span class="shrink-0 text-[11.5px] text-muted-foreground">{{ commit.author }}, {{ humaniseAgo(commit.date) }}</span>
              </li>
            </ul>
          </section>
        </template>
      </AsyncState>
    </div>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="loading" data-testid="deploy" @click="target && emit('deploy', target)"><Rocket /> {{ same ? "Deploy again" : "Deploy" }}</Button>
    </template>
  </DialogFrame>
</template>
