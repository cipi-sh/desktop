<script setup lang="ts">
import { Check, ChevronDown, CircleAlert, ExternalLink, FileCode2, MinusCircle, RefreshCw, RotateCcw, Square, WandSparkles } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { openInBrowser } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";
import { cn } from "@/lib/utils";

import { engines, isDatabaseName, kindOf, settingsFile, type StepId } from "./plan";
import { useSetup } from "./useSetup";

/** The setup of a site: what it has, what it lacks, and one button for it. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const emit = defineEmits<{ edit: [path: string]; go: [tab: string, query?: Record<string, string>] }>();

const setup = useSetup(props.site);
const { facts, steps, choices, ticked, outcomes, log, error, running, ended } = setup;

const KINDS: Record<string, string> = { laravel: "a Laravel app", wordpress: "a WordPress site", symfony: "a Symfony app", craft: "a Craft site", statamic: "a Statamic site", drupal: "a Drupal site" };
const kind = computed(() => KINDS[props.site.framework ?? ""] ?? "a site");
const looking = ref(false);

async function look(): Promise<void> {
  looking.value = true;
  await setup.look(props.site);
  ended.value = "";
  for (const key of Object.keys(outcomes)) delete outcomes[key];
  looking.value = false;
}
onMounted(() => {
  if (!running.value && !ended.value) void look();
});

const all = computed(() => (facts.value ? engines(facts.value) : []));
const engineOptions = computed(() => all.value.map((e) => ({ value: e.id, label: e.note ? `${e.name}, ${e.note}` : e.name })));
const engine = computed(() => all.value.find((e) => e.id === choices.engine));
const todo = computed(() => steps.value.filter((s) => s.state === "todo"));
const fine = computed(() => steps.value.filter((s) => s.state === "done"));
const chosen = computed(() => todo.value.filter((s) => ticked[s.id]));
const problem = computed(() => {
  if (ticked.database && engine.value?.type !== "sqlite" && !isDatabaseName(choices.database)) return "The name of the database takes letters, digits and _, and does not start with a digit.";
  if (ticked.wordpress && (!choices.user.trim() || !choices.email.includes("@") || choices.password.length < 8)) return "The administrator needs a name, an email and a password of 8 characters or more.";
  if (ticked.login && !ticked.wordpress && choices.reset && choices.password.length < 8) return "The password needs 8 characters or more.";
  return "";
});
/** What a step asks, when it is going to run. */
const asks = (id: StepId): boolean => !running.value && !ended.value && ticked[id] === true;
const outcome = (id: StepId): string => outcomes[id]?.outcome ?? "";
const failed = computed(() => steps.value.filter((s) => outcome(s.id) === "failed" || outcome(s.id) === "skipped"));
const did = computed(() => Object.values(outcomes).filter((o) => o.outcome === "done").length);

const admins = computed(() => {
  const list = facts.value?.wordpress?.admins ?? [];
  return (list.length ? list : [choices.user]).map((a) => ({ value: a, label: a }));
});
watch(() => choices.user, (user) => {
  if (!facts.value?.wordpress?.admins.length) choices.admin = user;
});

async function again(): Promise<void> {
  const left = failed.value.map((s) => s.id as string);
  const { engine: was, ...kept } = choices;
  await setup.look(props.site);
  Object.assign(choices, kept, all.value.some((e) => e.id === was) ? { engine: was } : {});
  for (const step of steps.value) ticked[step.id] = step.state === "todo" && left.includes(step.id);
  void setup.start();
}

const open = ref(false);
const box = ref<HTMLElement | null>(null);
watch(running, (on) => {
  if (on) open.value = true;
});
watch(log, async () => {
  const el = box.value;
  const atEnd = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  await nextTick();
  if (atEnd && box.value) box.value.scrollTop = box.value.scrollHeight;
});
const openSite = (): void => void toastOnError("Couldn't open the site", () => openInBrowser(props.url));
const label = "text-[12.5px] font-medium text-muted-foreground";
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl px-6 py-6">
        <div class="flex items-start gap-4">
          <div class="min-w-0 flex-1">
            <h2 class="font-display text-xl font-semibold">{{ ended === "well" ? `${site.name} is ready` : running ? `Setting up ${site.name}` : `Set up ${site.name}` }}</h2>
            <p class="mt-1 text-[13.5px] text-muted-foreground">
              <template v-if="ended === 'well'">{{ did }} {{ did === 1 ? "thing" : "things" }} done. Nothing else to do here.</template>
              <template v-else-if="ended === 'badly'">{{ did }} done, {{ failed.length }} left. Put right what is written in red, then try again: what is done stays done.</template>
              <template v-else-if="facts && !todo.length">It is {{ kind }}, and it has everything it needs.</template>
              <template v-else-if="facts">It is {{ kind }}. Keep what you want ticked, and Cipi does it all in one go.</template>
              <template v-else>Cipi looks at its files, its database and its settings.</template>
            </p>
          </div>
          <Button v-if="!running" variant="outline" size="sm" :disabled="looking" @click="look"><RefreshCw :class="looking && 'animate-spin'" />Look again</Button>
        </div>

        <div v-if="ended === 'well'" class="mt-4 flex flex-wrap gap-2">
          <Button size="sm" @click="openSite"><ExternalLink />Open the site</Button>
          <Button size="sm" variant="outline" @click="emit('edit', facts ? settingsFile(facts) : '.env')"><FileCode2 />See its settings</Button>
        </div>
        <InfoBanner v-if="error" variant="destructive" class="mt-4">{{ error }}</InfoBanner>
        <div v-if="!facts && !error" class="flex items-center gap-2.5 py-16 text-[13.5px] text-muted-foreground"><Spinner class="size-4" />Looking at the site</div>
        <EmptyState v-else-if="facts && !steps.length" title="Nothing to set up" description="There is nothing here that Cipi knows how to set up." />

        <ol v-if="todo.length" :class="cn(CARD, 'mt-5 divide-y')" data-testid="setup-steps">
          <li v-for="step in todo" :key="step.id" class="flex gap-3.5 px-4 py-3.5" :data-testid="`setup-${step.id}`" :data-state="outcome(step.id) || step.state">
            <span class="flex h-5 w-5 shrink-0 items-center justify-center">
              <Spinner v-if="outcome(step.id) === 'runs'" class="size-4 text-brand" />
              <CircleAlert v-else-if="outcome(step.id) === 'failed'" class="size-[18px] text-destructive" />
              <MinusCircle v-else-if="outcome(step.id) === 'skipped'" class="size-[18px] text-faint" />
              <span v-else-if="outcome(step.id) === 'done'" class="flex size-[18px] items-center justify-center bg-live text-rail"><Check class="size-3.5" stroke-width="3" /></span>
              <input v-else :id="`setup-${step.id}`" v-model="ticked[step.id]" type="checkbox" class="size-[17px] accent-[hsl(var(--brand))]" :disabled="running || ended !== ''" />
            </span>
            <div class="min-w-0 flex-1">
              <label :for="`setup-${step.id}`" :class="cn('block text-[14px] font-semibold', !outcome(step.id) && !ticked[step.id] && 'text-muted-foreground')">{{ step.name }}</label>
              <p v-if="outcomes[step.id]?.error" class="mt-0.5 text-[13px] text-destructive">{{ outcomes[step.id]?.error }}</p>
              <p v-else-if="outcome(step.id) === 'skipped'" class="mt-0.5 text-[13px] text-muted-foreground">Not done: it needs a step above that did not work.</p>
              <p v-else class="mt-0.5 text-[13px] text-muted-foreground">{{ outcome(step.id) === "done" ? "Done." : step.text }}</p>

              <div v-if="step.id === 'database' && asks('database')" class="mt-3 grid grid-cols-2 gap-3">
                <label class="flex flex-col gap-1.5"><span :class="label">Where</span><Select v-model="choices.engine" :options="engineOptions" aria-label="Where" data-testid="setup-engine" /></label>
                <label v-if="engine?.type !== 'sqlite'" class="flex flex-col gap-1.5"><span :class="label">Name</span><Input v-model="choices.database" class="font-mono" spellcheck="false" data-testid="setup-database-name" /></label>
              </div>
              <label v-if="step.id === 'tables' && asks('tables') && kindOf(site) === 'laravel'" class="mt-2.5 flex items-center gap-2 text-[13px]"><input v-model="choices.seed" type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" />Fill them with the example data of the project too</label>
              <div v-if="step.id === 'wordpress' && asks('wordpress')" class="mt-3 grid grid-cols-2 gap-3">
                <label class="flex flex-col gap-1.5"><span :class="label">Title</span><Input v-model="choices.title" /></label>
                <label class="flex flex-col gap-1.5"><span :class="label">Email</span><Input v-model="choices.email" spellcheck="false" /></label>
                <label class="flex flex-col gap-1.5"><span :class="label">Administrator</span><Input v-model="choices.user" spellcheck="false" data-testid="setup-user" /></label>
                <label class="flex flex-col gap-1.5"><span :class="label">Password</span><Input v-model="choices.password" class="font-mono" spellcheck="false" data-testid="setup-password" /></label>
                <p class="col-span-2 text-[12.5px] text-faint">This login is for this computer, so an easy one is fine.</p>
              </div>
              <div v-if="step.id === 'login' && asks('login') && !ticked.wordpress" class="mt-3 flex flex-col gap-2.5">
                <label class="flex max-w-xs flex-col gap-1.5"><span :class="label">Sign in as</span><Select v-model="choices.admin" :options="admins" aria-label="Sign in as" /></label>
                <label class="flex items-center gap-2 text-[13px]"><input v-model="choices.reset" type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" />Give it a password I know too, here only</label>
                <Input v-if="choices.reset" v-model="choices.password" class="max-w-xs font-mono" spellcheck="false" aria-label="Its new password" />
              </div>
              <div v-if="(step.id === 'queue' || (step.id === 'schedule' && !asks('queue'))) && asks(step.id)" class="mt-3">
                <SegmentedControl :model-value="choices.always ? 'always' : 'used'" :options="[{ value: 'used', label: 'While I use the site' }, { value: 'always', label: 'All the time' }]" aria-label="When it runs" @update:model-value="(v: string) => (choices.always = v === 'always')" />
              </div>
              <div v-if="step.id === 'frontend' && asks('frontend') && facts?.files['package.json']?.includes('&quot;dev&quot;')" class="mt-3">
                <SegmentedControl v-model="choices.frontend" :options="[{ value: 'build', label: 'Build once' }, { value: 'dev', label: 'Keep Vite running' }]" aria-label="How" />
              </div>
            </div>
          </li>
        </ol>

        <section v-if="fine.length" class="mt-5" data-testid="setup-fine">
          <h3 :class="SECTION_LABEL">Already right</h3>
          <ul class="mt-2 flex flex-col gap-1.5">
            <li v-for="step in fine" :key="step.id" class="flex gap-2.5 text-[13px]" :data-testid="`setup-${step.id}`" data-state="done"><Check class="mt-0.5 size-4 shrink-0 text-brand" /><span><b class="font-medium">{{ step.name }}</b><span class="ml-2 text-muted-foreground">{{ step.text }}</span></span></li>
          </ul>
        </section>

        <section v-if="log.length" :class="cn(CARD, 'mt-4')">
          <button type="button" class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-medium" :aria-expanded="open" @click="open = !open"><ChevronDown :class="cn('size-4 text-faint transition-transform', !open && '-rotate-90')" />What is being said</button>
          <pre v-if="open" ref="box" class="scrollbar-slim max-h-72 overflow-auto border-t bg-terminal px-4 py-3 font-mono text-[12px] leading-[1.55] text-terminal-foreground" data-testid="setup-log">{{ log.join("\n") }}</pre>
        </section>
      </div>
    </div>

    <footer v-if="facts && ended !== 'well' && (todo.length || running)" class="flex shrink-0 items-center gap-3 border-t bg-card px-6 py-3">
      <p class="min-w-0 flex-1 text-[13px]" :class="problem ? 'text-destructive' : 'text-muted-foreground'">
        {{ problem || (running ? "You can leave this page: it goes on." : ended ? "" : `${chosen.length} of ${todo.length} ticked`) }}
      </p>
      <Button v-if="running" variant="outline" @click="setup.stop()"><Square />Stop</Button>
      <Button v-else-if="ended === 'badly'" data-testid="setup-again" @click="again"><RotateCcw />Try again what is left</Button>
      <Button v-else :disabled="!chosen.length || !!problem || looking" data-testid="setup-start" @click="setup.start()"><WandSparkles />Set it up</Button>
    </footer>
  </div>
</template>
