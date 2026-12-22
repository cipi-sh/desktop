<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";
import { Cloud, ExternalLink, RefreshCw, Rocket, Server, SquareStack } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";
import { humaniseAgo } from "@/lib/utils";

import DeployDialog from "../components/DeployDialog.vue";
import PromoteDialog from "../components/PromoteDialog.vue";
import { problemOf } from "../lib/problem";
import { createPreview, deploy, findTargets, type Target, type Targets } from "../lib/targets";
import { useBranches } from "../lib/useBranches";
import { short } from "../lib/words";
import type { Repo } from "../useRepo";

/**
 * The branches as the servers see them: each app built from this repository,
 * the commit it serves, and what a deploy would put live.
 */
const props = defineProps<{ repo: Repo }>();
const router = useRouter();
const toast = useToast();

const found = shallowRef<Targets | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const working = ref(new Set<string>());
const comparing = shallowRef<Target | null>(null);
const promoting = shallowRef<{ from: string; into: string } | null>(null);

const { branches, local } = useBranches(props.repo);
const remotes = computed(() => props.repo.snapshot.value?.remotes ?? []);
const targets = computed(() => found.value?.targets ?? []);
const key = (t: Target): string => `${t.server.id}/${t.app}`;

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    found.value = await findTargets(remotes.value);
  } catch (e) {
    error.value = problemOf(e).message;
  } finally {
    loading.value = false;
  }
}
onMounted(() => void load());
watch(() => JSON.stringify(remotes.value), () => void load());

/** The tip of a branch where servers get it from. */
function tipOf(branch: string): string | null {
  const here = branches.value.find((b) => !b.remote && b.name === branch);
  const there = branches.value.find((b) => b.remote && b.name === (here?.upstream ?? `${b.remote}/${branch}`));
  if (there) return there.head;
  return here?.upstream && !here.gone && !here.ahead && !here.behind ? here.head : null;
}

const serves = (live: string, tip: string): boolean => live.startsWith(tip) || tip.startsWith(live);
function standing(t: Target): { square: string; text: string } {
  if (t.problem) return { square: "bg-destructive", text: "Not known" };
  if (!t.live) return { square: "bg-faint/50", text: "Never deployed" };
  const tip = tipOf(t.branch);
  if (!tip) return { square: "bg-faint/50", text: `${t.branch} is not on the remote` };
  return serves(t.live.commit, tip) ? { square: "bg-live", text: "Up to date" } : { square: "bg-warning", text: "Behind its branch" };
}

function liveText({ subject, at }: NonNullable<Target["live"]>): string {
  const when = Date.parse(at);
  return when ? `${subject}, ${humaniseAgo(when / 1000)}` : subject;
}

const main = computed(() => targets.value.find((t) => !t.previewOf && t.env === "production") ?? targets.value.find((t) => !t.previewOf));
/** Branches that could have a preview, and have none. */
const without = computed(() => {
  const app = main.value;
  if (!app) return [];
  const served = new Set(targets.value.map((t) => t.branch));
  return local.value.filter((b) => b.upstream && !b.gone && !served.has(b.name)).slice(0, 12);
});

async function run(id: string, work: () => Promise<void>, done: string, failed: string): Promise<void> {
  working.value = new Set([...working.value, id]);
  try {
    await work();
    toast.success(done);
    await load();
  } catch (e) {
    toast.error(failed, problemOf(e).message, 12_000);
  } finally {
    working.value = new Set([...working.value].filter((w) => w !== id));
  }
}

function start(t: Target): void {
  comparing.value = null;
  void run(key(t), () => deploy(t), `${t.app} is deployed on ${t.server.name}`, `The deploy of ${t.app} failed`);
}
function preview(branch: string): void {
  const app = main.value;
  if (app) void run(`preview ${branch}`, () => createPreview(app, branch), `The preview of ${branch} is ready`, `The preview of ${branch} failed`);
}
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto flex min-h-full max-w-[1100px] flex-col px-6 py-5">
      <AsyncState :loading="loading && !found" :error="found ? null : error" pad="flex-1 py-12" @retry="load">
        <EmptyState
          v-if="found && !targets.length"
          page
          :icon="Server"
          :title="
            !remotes.length ? 'This repository has no remote' : found.servers ? 'No app is built from this repository' : 'No server yet'
          "
          :description="
            !remotes.length
              ? 'Cipi servers get the code from a remote such as GitHub. Add one, push, and create an app from it.'
              : found.servers
                ? 'Create an app on one of your servers with the address of this repository, and it appears here with what it serves.'
                : 'Add a Cipi server to see here which commit each app serves, and to deploy from here.'
          "
        >
          <div class="flex flex-col items-center gap-3">
            <Button v-if="remotes.length" variant="outline" size="sm" @click="router.push('/servers')"><Server /> Go to servers</Button>
            <p v-if="found.silent.length" class="text-[12.5px] text-muted-foreground">{{ found.silent.join(", ") }} did not answer.</p>
          </div>
        </EmptyState>

        <template v-else-if="found">
          <div class="flex items-center gap-3">
            <p class="min-w-0 flex-1 text-[13px] text-muted-foreground">What your servers serve, next to the branches they follow.</p>
            <Button variant="outline" size="sm" :disabled="loading" @click="load"><RefreshCw :class="loading && 'animate-spin'" /> Refresh</Button>
          </div>
          <InfoBanner v-if="found.silent.length" variant="warning" class="mt-3">
            {{ found.silent.join(", ") }} did not answer, so {{ found.silent.length === 1 ? "its" : "their" }} apps are missing here.
          </InfoBanner>
          <ul class="mt-4 divide-y border bg-card">
            <li v-for="t in targets" :key="key(t)" class="flex min-h-[64px] items-center gap-4 py-2.5 pl-4 pr-3" data-testid="target">
              <span class="size-2 shrink-0" :class="standing(t).square" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="flex items-center gap-2 text-[13px]">
                  <span class="truncate font-semibold">{{ t.app }}</span>
                  <span
                    class="shrink-0 border px-1.5 text-[11px] leading-[17px]"
                    :class="t.env === 'production' && !t.previewOf ? 'border-destructive/40 text-destructive' : 'text-muted-foreground'"
                    >{{ t.previewOf ? "Preview" : t.env === "production" ? "Production" : t.env }}</span
                  >
                  <span class="truncate text-muted-foreground">{{ t.server.name }}</span>
                </p>
                <button
                  v-if="t.domain"
                  type="button"
                  class="mt-0.5 flex max-w-full items-center gap-1 font-mono text-[11.5px] text-muted-foreground hover:text-foreground"
                  @click="openInBrowser(`https://${t.domain}`)"
                >
                  <span class="truncate">{{ t.domain }}</span> <ExternalLink class="size-3 shrink-0" />
                </button>
              </div>
              <div class="hidden min-w-0 flex-1 text-[12.5px] lg:block">
                <p class="truncate">
                  <span class="font-mono text-[12px]">{{ t.branch }}</span>
                  <span class="ml-2 text-muted-foreground">{{ standing(t).text }}</span>
                </p>
                <p class="mt-0.5 truncate text-[11.5px] text-muted-foreground" :title="t.live?.subject ?? t.problem ?? undefined">
                  <template v-if="t.live">
                    <span class="font-mono text-[11px]">{{ short(t.live.commit) }}</span> {{ liveText(t.live) }}
                  </template>
                  <template v-else>{{ t.problem ?? "Nothing is live yet" }}</template>
                </p>
              </div>
              <Button variant="outline" size="sm" :disabled="working.has(key(t))" data-testid="review-deploy" @click="comparing = t">
                <Spinner v-if="working.has(key(t))" class="text-current" /><Rocket v-else />
                {{ working.has(key(t)) ? "Deploying" : "Deploy" }}
              </Button>
            </li>
          </ul>

          <section v-if="without.length && main" class="mt-7">
            <h3 class="eyebrow">Branches without an app</h3>
            <p class="mt-1 text-[12.5px] text-muted-foreground">
              A preview is a copy of {{ main.app }} on {{ main.server.name }} for one branch, with an address of its own. It goes away with the branch.
            </p>
            <ul class="mt-2.5 divide-y border bg-card">
              <li v-for="branch in without" :key="branch.name" class="flex h-12 items-center gap-3 pl-4 pr-3">
                <Cloud class="size-4 shrink-0 text-faint" />
                <span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{{ branch.name }}</span>
                <Button variant="ghost" size="sm" :disabled="repo.busy.value !== null" @click="promoting = { from: branch.name, into: main.branch }">
                  Promote to {{ main.branch }}
                </Button>
                <Button variant="outline" size="sm" :disabled="working.has(`preview ${branch.name}`)" @click="preview(branch.name)">
                  <Spinner v-if="working.has(`preview ${branch.name}`)" class="text-current" /><SquareStack v-else /> Create a preview
                </Button>
              </li>
            </ul>
          </section>
        </template>
      </AsyncState>
    </div>
    <DeployDialog :repo="repo" :target="comparing" :tip="comparing ? tipOf(comparing.branch) : null" @close="comparing = null" @deploy="start" />
    <PromoteDialog :repo="repo" :from="promoting?.from ?? null" :into="promoting?.into" :branches="local" @close="promoting = null" />
  </div>
</template>
