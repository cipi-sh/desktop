<script setup lang="ts">
import { ArrowRight, Check, ExternalLink, RefreshCw, Rocket, Server as ServerIcon, Unlink } from "lucide-vue-next";
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";

import DeployDialog from "@/areas/git/components/DeployDialog.vue";
import { remoteTip, standingOf } from "@/areas/git/lib/standing";
import { deploy, everyApp, findTarget, targetKey, type Target } from "@/areas/git/lib/targets";
import { useSiteCode } from "@/areas/git/lib/useSiteCode";
import { useRepo } from "@/areas/git/useRepo";
import { segment, serverApi } from "@/areas/servers/api";
import { dump } from "@/areas/servers/views/apps/env/text";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { readFile } from "../api";
import BringCard from "./BringCard.vue";
import { nextOf, stopsOf } from "./journey";
import { differences, type Differences } from "./settings";

/** The site on the user's servers: how far the work here is from what people
 *  see, the one thing to do next, and the online database. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const emit = defineEmits<{ go: [tab: string, query?: Record<string, string>] }>();

const router = useRouter();
const toast = useToast();
const { repository, summary, targets, branches, reading, refresh } = useSiteCode(() => props.site.name);

// An app the site was tied to by hand: its code may not come from Git at all.
const TIED = `cipi.site.online.${props.site.name}`;
const tied = ref(localStorage.getItem(TIED) ?? "");
const byHand = shallowRef<Target | null>(null);
const apps = ref<{ key: string; label: string }[] | null>(null);
const asking = ref(true);
const loading = computed(() => asking.value || reading.value);

const list = computed(() => [...(byHand.value ? [byHand.value] : []), ...(targets.value?.targets ?? []).filter((t) => !t.previewOf && (!byHand.value || targetKey(t) !== targetKey(byHand.value)))].sort((a, b) => Number(b.env === "production") - Number(a.env === "production")));
const picked = ref("");
const target = computed(() => list.value.find((t) => targetKey(t) === picked.value) ?? list.value[0] ?? null);
const standing = computed(() => (target.value ? standingOf(target.value, branches.value) : null));
const stops = computed(() => (summary.value ? stopsOf(summary.value, target.value, standing.value) : []));
const next = computed(() => (summary.value ? nextOf(summary.value, target.value, standing.value) : null));
const tip = computed(() => (target.value ? remoteTip(branches.value, target.value.branch) : null));
const repo = computed(() => (repository.value ? useRepo(repository.value.id) : null));

async function load(again = true): Promise<void> {
  asking.value = true;
  await Promise.all([
    again ? refresh() : undefined,
    tied.value ? findTarget(tied.value).then((t) => (byHand.value = t), () => undefined) : undefined,
    apps.value ? undefined : everyApp().then((all) => (apps.value = all), () => (apps.value = [])),
  ]);
  asking.value = false;
}
onMounted(() => load(false));

async function tie(key: string): Promise<void> {
  tied.value = picked.value = key;
  if (key) localStorage.setItem(TIED, key);
  else localStorage.removeItem(TIED);
  byHand.value = key ? await findTarget(key).catch(() => null) : null;
}

// ── the next thing ──
const reviewing = shallowRef<Target | null>(null);
const deploying = ref(false);
const busy = computed(() => deploying.value || (repo.value?.busy.value ?? null) !== null);
const BUTTON = { commit: "Look at the changes", conflict: "Open Git", branch: "See the branches", publish: "Publish it", push: "Push", pull: "Bring them here", deploy: "Deploy", nothing: "Open it online" } as const;

async function step(): Promise<void> {
  const id = repository.value?.id;
  const now = next.value?.do;
  if (!now || !id) return;
  if (now === "commit" || now === "conflict") return void router.push(`/git/${id}`);
  if (now === "branch") return void router.push(`/git/${id}/branches`);
  if (now === "deploy") return void (reviewing.value = target.value);
  if (now === "nothing") return openOnline();
  await repo.value?.act({ do: now === "pull" ? "pull" : "push" });
  await refresh();
}
function openOnline(): void {
  const at = target.value?.domain;
  if (at) void toastOnError("Couldn't open the site", () => openInBrowser(`https://${at}`));
}
async function send(t: Target): Promise<void> {
  reviewing.value = null;
  deploying.value = true;
  try {
    await deploy(t);
    toast.success(`${t.app} is online`, `The deploy on ${t.server.name} went well.`);
  } catch (e) {
    toast.error(`The deploy of ${t.app} failed`, (e as Error).message, 12_000);
  } finally {
    deploying.value = false;
    await load();
  }
}

// ── what differs ──
const php = ref<string | null>(null);
const apart = shallowRef<Differences | null>(null);
const closed = ref("");
watch(target, async (t, old) => {
  if (t && old && targetKey(t) === targetKey(old)) return;
  php.value = apart.value = null;
  closed.value = "";
  if (!t) return;
  const api = serverApi(t.server.id);
  const at = `/apps/${segment(t.app)}`;
  void api.get<{ php?: string }>(at).then((a) => (php.value = a.php || null), () => undefined);
  try {
    const here = (await readFile(props.site.name, ".env")).text;
    const online = await api.get<{ text?: string }>(`${at}/env/raw`).then((e) => e.text ?? "", async () => dump((await api.get<{ vars?: Record<string, unknown> }>(`${at}/env`)).vars ?? {}));
    if (target.value === t) apart.value = differences(here, online);
  } catch (e) {
    if ((e as { code?: string }).code === "forbidden") closed.value = (e as Error).message;
  }
}, { immediate: true });
const otherPhp = computed(() => php.value !== null && php.value !== props.site.php);
const appPage = computed(() => (target.value ? `/servers/${target.value.server.id}/apps/${segment(target.value.app)}` : ""));
const same = computed(() => !otherPhp.value && !apart.value?.missingOnline.length && !apart.value?.missingHere.length);

// ── not online yet ──
const guide = computed(() => {
  const remote = (summary.value?.remotes.length ?? 0) > 0;
  const servers = (targets.value?.servers ?? 0) > 0 || (apps.value?.length ?? 0) > 0;
  const steps = [
    { done: !!repository.value, title: "Put the code in Git", text: "A server gets the code from a repository.", button: "Open Git", to: "/git" },
    { done: remote, title: "Send it to GitHub, GitLab or another host", text: "Create an empty repository there, then give its address here.", button: "Add the address", to: repository.value ? `/git/${repository.value.id}` : "/git" },
    { done: servers, title: "Add your Cipi server", text: "Its address and a token, and it is here with everything on it.", button: "Add a server", to: "/servers" },
    { done: false, title: "Create the app on the server", text: "From this repository, with its domain. The first deploy puts it online.", button: "Create it", to: "/servers" },
  ];
  const at = steps.findIndex((s) => !s.done);
  return steps.map((s, i) => ({ ...s, now: i === at }));
});
const SQUARE = { ok: "bg-live", behind: "bg-warning", unknown: "bg-faint/50" } as const;
</script>

<template>
  <div class="min-h-0 overflow-y-auto">
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-4 px-6 py-6">
      <div class="flex items-center gap-3">
        <h2 class="min-w-0 flex-1 font-display text-xl font-semibold">{{ target ? target.domain || target.app : loading ? "Online" : `${site.name} is not online yet` }}</h2>
        <Select v-if="list.length > 1" :model-value="target ? targetKey(target) : ''" :options="list.map((t) => ({ value: targetKey(t), label: `${t.app} on ${t.server.name}, ${t.env}` }))" class="h-8 w-64 text-[13px]" aria-label="Which app" data-testid="online-app" @update:model-value="(v) => (picked = v)" />
        <Button v-if="target" variant="outline" size="sm" @click="openOnline"><ExternalLink />Open it online</Button>
        <Button variant="outline" size="sm" :disabled="loading" @click="load()"><RefreshCw :class="loading && 'animate-spin'" />Look again</Button>
      </div>

      <div v-if="loading && !target" class="flex items-center gap-2.5 py-10 text-[13.5px] text-muted-foreground"><Spinner class="size-4" />Asking your servers</div>

      <section v-if="target && summary && next" :class="CARD" data-testid="journey">
        <ol class="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 px-5 py-4">
          <template v-for="(stop, i) in stops" :key="stop.id">
            <li v-if="i" aria-hidden="true"><ArrowRight class="size-4 text-faint" /></li>
            <li class="min-w-0" :data-testid="`stop-${stop.id}`" :data-state="stop.state">
              <p class="flex items-center gap-2 text-[13.5px] font-semibold"><span class="size-2 shrink-0" :class="SQUARE[stop.state]" /><span class="truncate" :title="stop.name">{{ stop.name }}</span></p>
              <p class="mt-0.5 line-clamp-2 pl-4 text-[12.5px] text-muted-foreground" :title="stop.text">{{ stop.text }}</p>
            </li>
          </template>
        </ol>
        <div class="flex items-center gap-4 border-t px-5 py-3.5" :class="next.do === 'nothing' ? '' : 'bg-selected'" data-testid="next" :data-do="next.do">
          <div class="min-w-0 flex-1">
            <p class="text-[14px] font-semibold">{{ deploying ? `Deploying ${target.app}` : next.title }}</p>
            <p class="text-[13px] text-muted-foreground">{{ deploying ? "It builds beside what is online, which goes on answering until the end." : repo?.progress.value || next.text }}</p>
          </div>
          <Button :variant="next.do === 'nothing' ? 'outline' : 'default'" :disabled="busy" data-testid="next-step" @click="step"><Spinner v-if="busy" class="size-4 text-current" /><Rocket v-else-if="next.do === 'deploy'" />{{ BUTTON[next.do] }}</Button>
        </div>
        <p v-if="target.live" class="border-t px-5 py-2.5 text-[12.5px] text-muted-foreground">Deployed {{ humaniseAgo(Date.parse(target.live.at) / 1000) }}: <span class="font-mono">{{ target.live.commit.slice(0, 7) }}</span> {{ target.live.subject }}</p>
      </section>
      <InfoBanner v-else-if="target && !loading">This site is not a Git repository here, so what is online cannot be compared with it. You can still bring its database.</InfoBanner>

      <section v-if="!target && !loading" :class="CARD" data-testid="guide">
        <p class="px-5 pt-4 text-[13.5px] text-muted-foreground">From here to a server of yours takes four steps. After that, a deploy is one click.</p>
        <ol class="mt-3 divide-y border-t">
          <li v-for="(s, i) in guide" :key="s.title" class="flex items-center gap-4 px-5 py-3.5" :class="s.now && 'bg-selected'">
            <span class="flex size-6 shrink-0 items-center justify-center text-[12.5px] font-semibold" :class="s.done ? 'bg-live text-rail' : 'border text-muted-foreground'"><Check v-if="s.done" class="size-3.5" stroke-width="3" /><template v-else>{{ i + 1 }}</template></span>
            <div class="min-w-0 flex-1"><p class="text-[13.5px] font-semibold" :class="!s.now && 'text-muted-foreground'">{{ s.title }}</p><p v-if="!s.done" class="text-[13px] text-muted-foreground">{{ s.text }}</p></div>
            <Button v-if="s.now" size="sm" @click="router.push(s.to)">{{ s.button }}</Button>
          </li>
        </ol>
        <div v-if="apps?.length" class="flex items-center gap-3 border-t px-5 py-3.5">
          <label class="flex min-w-0 flex-1 items-center gap-3 text-[13px]"><span class="shrink-0">It is online already:</span><Select model-value="" :options="[{ value: '', label: 'Choose its app' }, ...apps.map((a) => ({ value: a.key, label: a.label }))]" class="h-8 max-w-xs text-[13px]" aria-label="Its app" data-testid="tie" @update:model-value="tie" /></label>
        </div>
      </section>

      <section v-if="target && (apart || otherPhp || closed)" :class="CARD" class="px-5 py-4" data-testid="differences">
        <h3 class="text-[15px] font-semibold">{{ same && !closed ? "The settings match" : "What differs" }}</h3>
        <p v-if="same && apart" class="mt-0.5 text-[13px] text-muted-foreground">The same PHP, and every setting is in both places.</p>
        <dl v-else class="mt-2 flex flex-col gap-2.5 text-[13px]">
          <div v-if="otherPhp"><dt class="font-medium">PHP {{ site.php }} here, {{ php }} online</dt><dd class="text-muted-foreground">What works here may not work there. Give the site the same version in Local, Sites.</dd></div>
          <div v-if="apart?.missingOnline.length"><dt class="font-medium">Missing online</dt><dd class="mt-1 flex flex-wrap gap-1.5"><code v-for="k in apart.missingOnline" :key="k" class="bg-warning/15 px-1.5 py-0.5 font-mono text-[12px]">{{ k }}</code></dd></div>
          <div v-if="apart?.missingHere.length"><dt class="font-medium">Only online</dt><dd class="mt-1 flex flex-wrap gap-1.5"><code v-for="k in apart.missingHere" :key="k" class="bg-muted px-1.5 py-0.5 font-mono text-[12px]">{{ k }}</code></dd></div>
          <div v-if="closed" class="text-muted-foreground">The settings online cannot be compared: {{ closed }}</div>
        </dl>
        <div v-if="!same" class="mt-3 flex gap-2"><Button size="sm" variant="outline" @click="router.push(`${appPage}/env`)">Settings online</Button><Button size="sm" variant="ghost" @click="emit('go', 'env')">Settings here</Button></div>
      </section>

      <BringCard v-if="target" :key="targetKey(target)" :site="site" :app="{ server: target.server.id, name: target.app, on: target.server.name }" @setup="emit('go', 'setup')" />

      <p v-if="target" class="flex items-center gap-4 px-1 text-[13px] text-muted-foreground">
        <span :class="SECTION_LABEL">More</span>
        <button type="button" class="flex items-center gap-1.5 hover:text-foreground" @click="router.push(appPage)"><ServerIcon class="size-3.5" />{{ target.app }} on {{ target.server.name }}</button>
        <button v-if="tied" type="button" class="flex items-center gap-1.5 hover:text-foreground" @click="tie('')"><Unlink class="size-3.5" />It is another app</button>
      </p>
    </div>
    <DeployDialog v-if="repo" :repo="repo" :target="reviewing" :tip="tip" @close="reviewing = null" @deploy="send" />
  </div>
</template>
