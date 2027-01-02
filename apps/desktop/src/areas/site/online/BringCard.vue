<script setup lang="ts">
import { ArrowDownToLine, Check, ChevronDown, Database, EyeOff, Square, TriangleAlert } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import Meter from "@/areas/servers/ui/Meter.vue";
import VaultGate from "@/areas/vault/VaultGate.vue";
import type { Mask } from "@/areas/vault/db/api";
import { ENGINES } from "@/areas/vault/db/engines";
import { progressShare, progressText } from "@/areas/vault/db/jobs";
import TestReport from "@/areas/vault/db/TestReport.vue";
import { useVault } from "@/areas/vault/useVault";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { CARD } from "@/components/ui/styles";
import { openPath } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";
import { cn, humaniseBytes } from "@/lib/utils";

import { openDatabaseOf } from "../database/open";
import { isDatabaseName } from "../setup/plan";
import { ruleKey, tableKey, useBring } from "./bring";

/** The online database, here: what leaves the server, and who is in it. */
const props = defineProps<{ site: SiteEntry; app: { server: string; name: string; on: string } | null }>();
const emit = defineEmits<{ setup: [] }>();

const router = useRouter();
const bring = useBring(props.site);
const { stage, doing, problem, report, source, suggested, places, replaces, form, job, saved } = bring;
const { items } = useVault();

const MASKS: { value: Mask; label: string }[] = [
  { value: "email", label: "another email" }, { value: "name", label: "another name" }, { value: "first_name", label: "another first name" }, { value: "last_name", label: "another surname" },
  { value: "phone", label: "another phone" }, { value: "address", label: "another address" }, { value: "city", label: "another city" }, { value: "postcode", label: "another postcode" },
  { value: "company", label: "another company" }, { value: "tax_id", label: "another tax number" }, { value: "ip", label: "another IP" }, { value: "password", label: "a password you know" },
  { value: "token", label: "a random token" }, { value: "text", label: "filler text" }, { value: "birthday", label: "another birthday" }, { value: "null", label: "nothing" }, { value: "empty", label: "empty text" },
];
const connections = computed(() => items.value.filter((i) => i.kind === "database" && i.engine !== "redis" && i.engine !== "sqlite").map((i) => ({ value: i.id, label: i.name })));
const other = ref("");
const tables = computed(() => {
  const by = new Map<string, { name: string; rules: NonNullable<typeof suggested.value>["suggestions"] }>();
  for (const s of suggested.value?.suggestions ?? []) {
    const key = tableKey(s.rule.schema, s.rule.table);
    if (!by.has(key)) by.set(key, { name: s.rule.table, rules: [] });
    by.get(key)?.rules.push(s);
  }
  return [...by].map(([key, t]) => ({ key, ...t }));
});
const chosen = computed(() => (suggested.value?.suggestions ?? []).filter((s) => form.rules[ruleKey(s.rule)]).length);
const total = computed(() => suggested.value?.suggestions.length ?? 0);
/** Columns with people in them that cannot be changed, in tables that come with their rows. */
const risky = computed(() => (suggested.value?.blocked ?? []).filter((b) => !form.empty[tableKey(b.schema, b.table)]));
function leaveOut(): void {
  for (const b of risky.value) form.empty[tableKey(b.schema, b.table)] = true;
}
const passwords = computed(() => form.privacy === "anonymous" && Object.entries(form.rules).some(([key, on]) => on && form.masks[key] === "password"));
const columns = ref(false);
const wrong = computed(() => (!form.place ? "Choose where it goes." : isDatabaseName(form.database) ? "" : "The name takes letters, digits and _, and does not start with a digit."));
const folder = computed(() => saved.value.replace(/[/\\][^/\\]*$/, ""));
const again = (): void => void (props.app && bring.begin({ server: props.app.server, app: props.app.name }));
const label = "text-[12.5px] font-medium text-muted-foreground";
const CHOICES = [
  { value: "anonymous", icon: EyeOff, title: "Without the people in it", text: "Names, emails, phones and the like become invented ones before they reach this computer. The same person stays the same person." },
  { value: "as_is", icon: Database, title: "As it is", text: "Personal data of real people will be on this computer." },
] as const;
</script>

<template>
  <section :class="cn(CARD)" data-testid="bring" :data-stage="stage">
    <div class="flex items-start gap-4 px-5 py-4">
      <div class="min-w-0 flex-1">
        <h3 class="text-[15px] font-semibold">The online database, here</h3>
        <p class="mt-0.5 text-[13px] text-muted-foreground">
          <template v-if="stage === 'choosing' && source">{{ source.database }} is a {{ ENGINES[source.engine].label }} database{{ source.size ? ` of ${humaniseBytes(source.size)}` : "" }}. It is only read: nothing changes online.</template>
          <template v-else>Work on real contents: a copy comes here through SSH, with the people in it made up or as it is. Nothing changes online.</template>
        </p>
      </div>
      <Button v-if="stage === 'idle' || stage === 'refused'" :disabled="!app" data-testid="bring-start" @click="again"><ArrowDownToLine />{{ stage === "idle" ? "Bring it here" : "Try again" }}</Button>
      <Button v-else-if="stage === 'choosing' || stage === 'unreachable' || stage === 'locked'" variant="ghost" size="sm" @click="bring.reset()">Cancel</Button>
      <Button v-else-if="stage === 'running' || stage === 'finding'" variant="outline" size="sm" @click="stage === 'running' ? bring.stop() : bring.reset()"><Square />Stop</Button>
      <Button v-else variant="outline" size="sm" @click="bring.reset()">Close</Button>
    </div>

    <div v-if="stage === 'finding'" class="flex items-center gap-2.5 border-t px-5 py-4 text-[13px] text-muted-foreground" role="status"><Spinner class="size-4" />{{ doing }}</div>

    <div v-else-if="stage === 'locked'" class="border-t px-5 py-4"><p class="mb-3 text-[13px]">The password of the database is kept in the vault, so it has to be open.</p><VaultGate /></div>

    <div v-else-if="stage === 'refused' || stage === 'unreachable'" class="flex flex-col gap-3 border-t px-5 py-4">
      <InfoBanner v-if="stage === 'refused'" variant="destructive">{{ problem }}</InfoBanner>
      <template v-else>
        <p class="text-[13px]">The settings were read, and the database could not be reached through SSH.</p>
        <TestReport :report="report" :busy="false" :ssh-id="source?.sshId" @go-to-ssh="(path) => router.push(path)" />
        <div class="flex gap-2"><Button size="sm" data-testid="bring-retry" @click="source && bring.use(source.connection)">Try again</Button><Button v-if="source?.sshId" size="sm" variant="outline" @click="router.push(`/ssh/${source.sshId}`)">Open its SSH connection</Button></div>
      </template>
      <div v-if="connections.length" class="flex items-end gap-2">
        <label class="flex min-w-0 flex-1 flex-col gap-1.5"><span :class="label">Or use a connection you have</span><Select v-model="other" :options="[{ value: '', label: 'Choose a connection' }, ...connections]" aria-label="A connection you have" /></label>
        <Button variant="outline" :disabled="!other" @click="bring.use(other)">Use it</Button>
      </div>
    </div>

    <template v-else-if="stage === 'choosing'">
      <div class="grid grid-cols-2 gap-3 border-t px-5 py-4" role="radiogroup" aria-label="What of it">
        <button v-for="c in CHOICES" :key="c.value" type="button" role="radio" :aria-checked="form.privacy === c.value" :class="cn('flex gap-3 border p-3.5 text-left transition-colors', form.privacy === c.value ? 'border-brand bg-selected' : 'hover:bg-accent/60')" :data-testid="`bring-${c.value}`" @click="form.privacy = c.value">
          <component :is="c.icon" class="mt-0.5 size-[18px] shrink-0" :class="form.privacy === c.value ? 'text-brand' : 'text-faint'" />
          <span><span class="block text-[13.5px] font-semibold">{{ c.title }}</span><span class="mt-0.5 block text-[12.5px] text-muted-foreground">{{ c.text }}</span></span>
        </button>
      </div>

      <div v-if="form.privacy === 'anonymous'" class="border-t">
        <button type="button" class="flex w-full items-center gap-2 px-5 py-3 text-left text-[13px]" :aria-expanded="columns" data-testid="bring-columns" @click="columns = !columns">
          <ChevronDown :class="cn('size-4 text-faint transition-transform', !columns && '-rotate-90')" />
          <span class="font-medium">{{ total ? `${chosen} of ${total} columns are changed` : "No column seems to hold people" }}</span><span class="text-muted-foreground">{{ tables.slice(0, 4).map((t) => t.name).join(", ") }}{{ tables.length > 4 ? ` and ${tables.length - 4} more` : "" }}</span>
        </button>
        <div v-if="columns" class="scrollbar-slim max-h-80 overflow-y-auto border-t">
          <div v-for="t in tables" :key="t.key" class="border-b px-5 py-2.5 last:border-b-0">
            <p class="mb-1 font-mono text-[12.5px] font-semibold" :class="form.empty[t.key] && 'text-faint line-through'">{{ t.name }}</p>
            <div v-for="s in t.rules" :key="ruleKey(s.rule)" class="flex h-8 items-center gap-3 text-[13px]">
              <label class="flex min-w-0 flex-1 items-center gap-2.5"><input v-model="form.rules[ruleKey(s.rule)]" type="checkbox" class="size-[15px] shrink-0 accent-[hsl(var(--brand))]" /><span class="truncate font-mono text-[12.5px]">{{ s.rule.column }}<span v-if="s.rule.in_values" class="text-faint"> where {{ s.rule.where_column }} is {{ s.rule.in_values.join(", ") }}</span></span><span v-if="s.confidence === 'maybe'" class="shrink-0 text-[12px] text-faint">maybe</span></label>
              <span class="text-[12.5px] text-faint">becomes</span>
              <Select v-model="form.masks[ruleKey(s.rule)]" :options="MASKS" class="h-7 w-44 text-[12.5px]" :aria-label="`What ${s.rule.column} becomes`" />
            </div>
          </div>
        </div>
        <div v-if="risky.length" class="flex items-start gap-3 border-t bg-warning/10 px-5 py-3 text-[13px]" data-testid="bring-risky">
          <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" />
          <div class="min-w-0 flex-1"><p class="font-medium">These may hold people and cannot be changed</p><p v-for="b in risky" :key="`${b.table}.${b.column}`" class="text-muted-foreground"><span class="font-mono text-[12.5px]">{{ b.table }}.{{ b.column }}</span>: {{ b.reason }}</p></div>
          <Button variant="outline" size="sm" @click="leaveOut">Leave their rows out</Button>
        </div>
      </div>

      <div v-if="suggested?.skip.length" class="border-t px-5 py-3">
        <p :class="label">Come empty, as their rows are of no use here</p>
        <div class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5"><label v-for="t in suggested.skip" :key="tableKey(t.schema, t.table)" class="flex items-center gap-2 font-mono text-[12.5px]" :title="t.reason"><input v-model="form.empty[tableKey(t.schema, t.table)]" type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" />{{ t.table }}</label></div>
      </div>

      <div class="border-t px-5 py-4">
        <div v-if="places.length" class="grid grid-cols-2 gap-3">
          <label class="flex flex-col gap-1.5"><span :class="label">Into</span><Select v-model="form.place" :options="places.map((p) => ({ value: p.id, label: p.note ? `${p.name}, ${p.note}` : p.name }))" aria-label="Into" /></label>
          <label class="flex flex-col gap-1.5"><span :class="label">Named</span><Input v-model="form.database" class="font-mono" spellcheck="false" data-testid="bring-name" /></label>
        </div>
        <InfoBanner v-else variant="warning">There is no {{ source ? ENGINES[source.engine].label : "" }} on this computer. Install it in Local, Services.</InfoBanner>
        <p v-if="replaces" class="mt-3 text-[13px]">There is a <b class="font-mono font-semibold">{{ form.database }}</b> here already: its tables of the same name are replaced.</p>
        <label v-if="replaces" class="mt-2 flex items-center gap-2 text-[13px]"><input v-model="form.backup" type="checkbox" class="size-[15px] accent-[hsl(var(--brand))]" data-testid="bring-backup" />Save a copy of it in Downloads first</label>
      </div>
      <div class="flex items-center gap-3 border-t px-5 py-3"><p class="min-w-0 flex-1 text-[13px] text-destructive">{{ places.length ? wrong : "" }}</p><Button :disabled="!!wrong" data-testid="bring-go" @click="bring.start()"><ArrowDownToLine />{{ form.privacy === "anonymous" ? "Bring it without the people" : "Bring it as it is" }}</Button></div>
    </template>

    <div v-else-if="stage === 'running'" class="border-t px-5 py-4" role="status">
      <p class="flex items-center gap-2.5 text-[13px]"><Spinner class="size-4" />{{ doing }}<span v-if="job?.state === 'running'" class="tabular-nums text-muted-foreground">{{ progressText(job) }}</span></p>
      <Meter v-if="job?.state === 'running' && progressShare(job) !== null" class="mt-3" :percent="(progressShare(job) ?? 0) * 100" :warn="101" :bad="101" label="Copied" />
      <p class="mt-3 text-[12.5px] text-faint">You can leave this page: it goes on.</p>
    </div>

    <div v-else-if="stage === 'done' || stage === 'failed'" class="flex flex-col gap-3 border-t px-5 py-4">
      <p v-if="stage === 'done'" class="flex items-center gap-2.5 text-[13.5px] font-medium" data-testid="bring-done"><span class="flex size-[18px] items-center justify-center bg-live text-rail"><Check class="size-3.5" stroke-width="3" /></span>{{ form.database }} is here, and {{ site.name }} uses it</p>
      <InfoBanner v-else variant="destructive">{{ problem }}</InfoBanner>
      <p v-if="stage === 'done' && job?.outcome" class="text-[13px] text-muted-foreground">{{ job.outcome.count.toLocaleString("en-US") }} rows<template v-if="job.outcome.masked">, {{ job.outcome.masked.toLocaleString("en-US") }} values made up</template>.<template v-if="passwords"> Every password is now <code class="font-mono text-[12.5px]">password</code>.</template></p>
      <ul v-if="job?.outcome?.notes?.length" class="list-disc pl-5 text-[13px] text-muted-foreground"><li v-for="note in job.outcome.notes" :key="note">{{ note }}</li></ul>
      <p v-if="saved" class="text-[13px] text-muted-foreground">What was here before is in Downloads. <button type="button" class="text-brand underline-offset-4 hover:underline" @click="toastOnError('Couldn\'t open the folder', () => openPath(folder))">Show it</button></p>
      <div v-if="stage === 'done'" class="flex gap-2"><Button size="sm" variant="outline" data-testid="bring-open" @click="openDatabaseOf(site)"><Database />Look at it</Button><Button v-if="site.framework === 'laravel'" size="sm" variant="ghost" @click="emit('setup')">Run the migrations it lacks</Button></div>
      <div v-if="stage === 'failed'"><Button size="sm" @click="bring.start()">Try again</Button></div>
    </div>
  </section>
</template>
