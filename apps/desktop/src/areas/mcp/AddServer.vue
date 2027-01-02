<script setup lang="ts">
import { ArrowLeft, ChevronRight, FileCode2, FolderOpen, KeyRound, LogIn, Search } from "lucide-vue-next";
import { computed, nextTick, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Modal from "@/components/ui/Modal.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser, type IpcError } from "@/ipc/client";

import { chooseServer, importServers, lookAround, moveServer, readPasted, removeServer, saveServer, type Around, type Draft, type Field, type Origin, type Server, type Site } from "./api";
import { suggested, type Known } from "./catalog";
import FieldRows from "./FieldRows.vue";
import Outcome from "./Outcome.vue";
import ToolList from "./ToolList.vue";
import type { Servers } from "./useServers";
import { commandLine, fieldsOf, plural, splitLine, what } from "./words";

/** Adds a server, or changes `editing`: where it comes from, what it needs,
 *  then whether it works. */
const props = defineProps<{ open: boolean; site: Site; framework?: string; servers: Servers; editing?: Server | null }>();
const emit = defineEmits<{ "update:open": [boolean]; added: [id: string] }>();

const toast = useToast();
const step = ref<"where" | "what" | "done">("where");
const busy = ref(false);
const problem = ref("");

// ── where it comes from ──
const pasted = ref("");
const read = ref<Draft[]>([]);
const reading = ref("");
const query = ref("");
const around = ref<Around | null>(null);
const wanted = reactive(new Set<string>());
const key = (f: { program: string; name: string }): string => `${f.program}/${f.name}`;
const elsewhere = computed(() => around.value?.others.filter((f) => !f.here) ?? []);
const known = computed(() => suggested(query.value, { site: props.site !== null, framework: props.framework }, [...props.servers.servers.value.map((s) => s.name), ...(around.value?.project.map((p) => p.name) ?? [])]));

let waiting: ReturnType<typeof setTimeout> | undefined;
watch(pasted, (text) => {
  clearTimeout(waiting);
  read.value = [];
  reading.value = "";
  if (!text.trim()) return;
  waiting = setTimeout(async () => {
    try {
      const found = await readPasted(text);
      if (text === pasted.value) read.value = found;
    } catch (e) {
      if (text === pasted.value) reading.value = (e as IpcError).message;
    }
  }, 250);
});

// ── what it is ──
const form = reactive({ id: undefined as string | undefined, bundle: null as string | null, name: "", kind: "address" as Draft["kind"], line: "", fields: [] as Field[], free: false, to: "project" as Origin });
const from = ref<Known | null>(null);
const more = ref(false);
const first = ref<HTMLElement | null>(null);
const given = computed(() => props.editing?.given ?? []);
const PLACES = computed(() => [
  { value: "project" as const, name: `Only ${props.site}`, hint: "Kept on this computer" },
  { value: "everywhere" as const, name: "Every project", hint: "The AI Agent has it too" },
  { value: "file" as const, name: "The whole team", hint: "Written in .mcp.json, without its secrets" },
]);

function fill(draft: Draft, other: { id?: string; free?: boolean; bundle?: string | null; known?: Known } = {}): void {
  Object.assign(form, {
    id: other.id, bundle: other.bundle ?? null, name: draft.name, kind: draft.kind,
    line: draft.kind === "address" ? draft.url : commandLine(draft.command, draft.args),
    fields: fieldsOf(draft).map((f) => ({ ...f })), free: other.free ?? false, to: props.site === null ? "everywhere" : "project",
  });
  from.value = other.known ?? null;
  more.value = !other.known;
  problem.value = "";
  step.value = "what";
  void nextTick(() => first.value?.querySelector<HTMLInputElement>("input")?.focus());
}

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    Object.assign(form, { id: undefined, bundle: null });
    pasted.value = query.value = problem.value = "";
    wanted.clear();
    around.value = null;
    if (props.editing) fill(props.editing, { id: props.editing.id, free: props.editing.free });
    else {
      step.value = "where";
      void lookAround(props.site).then((found) => (around.value = found), () => {});
    }
  },
  { immediate: true },
);

/** What was read: one is looked at, many are added as they are. */
async function take(drafts: Draft[], bundle: string | null = null): Promise<void> {
  const [one] = drafts;
  if (!one) return;
  if (drafts.length === 1) return fill(one, { bundle });
  await work(async () => {
    const before = props.servers.servers.value.length;
    for (const draft of drafts) await saveServer(props.site, { ...draft, free: false });
    await props.servers.load();
    toast.success(`${plural(drafts.length, "server")} added`, "Open each one to try it.");
    if (props.servers.servers.value.length > before) emit("update:open", false);
  });
}
async function choose(whole: boolean): Promise<void> {
  await work(async () => {
    const found = await chooseServer(whole);
    if (found) await take(found.servers, found.bundle);
  });
}
async function bring(): Promise<void> {
  const chosen = elsewhere.value.filter((f) => wanted.has(key(f)));
  await work(async () => {
    const count = await importServers(props.site, chosen.map(({ program, name }) => ({ program, name })));
    await props.servers.load();
    toast.success(`${plural(count, "server")} brought here`, "Every assistant can use them now.");
    emit("update:open", false);
  });
}
async function work(what: () => Promise<void>): Promise<void> {
  busy.value = true;
  problem.value = "";
  try {
    await what();
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

// ── whether it works ──
const made = ref("");
const server = computed(() => props.servers.servers.value.find((s) => s.id === made.value));
const needed = computed(() => form.fields.filter((f) => !f.optional && !f.value.trim() && f.label && !given.value.includes(f.name)));

/** A token alone is not a header yet. */
const asHeader = (f: Field): Field => (f.name.toLowerCase() === "authorization" && f.value.trim() && !/\s/.test(f.value.trim()) ? { ...f, value: `Bearer ${f.value.trim()}` } : f);

async function save(): Promise<void> {
  const words = splitLine(form.line.trim());
  if (!words) {
    problem.value = "A quote is left open.";
    return;
  }
  const draft: Draft = form.kind === "address"
    ? { name: form.name, kind: "address", url: form.line, headers: form.fields.map(asHeader) }
    : { name: form.name, kind: "command", command: words[0] ?? "", args: words.slice(1), env: form.fields };
  const place = form.id ? props.site : form.to === "everywhere" ? null : props.site;
  await work(async () => {
    let id = await saveServer(place, { ...draft, id: form.id, free: form.free, bundle: form.bundle });
    if (!form.id && form.to === "file" && props.site) {
      try {
        id = await moveServer(props.site, id, "file");
      } catch (e) {
        await removeServer(props.site, id).catch(() => {});
        throw e;
      }
    }
    made.value = id;
    await props.servers.load();
    emit("added", id);
    step.value = "done";
  });
  if (step.value === "done") void props.servers.tryOut(made.value);
}
/** Back to the form, on what was just added. */
function change(): void {
  const now = server.value;
  if (now) fill(now, { id: now.id, free: now.free });
}
async function drop(): Promise<void> {
  await removeServer(props.site, made.value).catch(() => {});
  await props.servers.load();
  emit("update:open", false);
}
function close(): void {
  if (props.servers.signing.value) props.servers.stop();
  emit("update:open", false);
}

const title = computed(() => {
  if (step.value === "done") return server.value?.name ?? "";
  if (props.editing || form.id) return `Change ${props.editing?.name ?? form.name}`;
  return step.value === "what" && from.value ? `Add ${from.value.name}` : "Add an MCP server";
});
const FIELD = "h-9 w-full border border-input bg-card px-3 text-[13px] outline-none focus:border-brand";
const HEAD = "mb-2 text-[13px] font-semibold";
const ASKS = { "sign-in": "Sign in", token: "Token", nothing: "" };
</script>

<template>
  <Modal :open="open" :title="title" size="lg" @update:open="close">
    <div v-if="step === 'where'" class="space-y-6" data-testid="mcp-add">
      <section>
        <h3 :class="HEAD">Any server, yours too</h3>
        <textarea v-model="pasted" rows="2" autofocus spellcheck="false" class="block w-full resize-y border border-input bg-card px-3 py-2.5 font-mono text-[12.5px] leading-relaxed outline-none focus:border-brand" placeholder="https://mcp.example.com/mcp  or  npx -y some-server" aria-label="Paste an address, a command or JSON" data-testid="mcp-paste" @keydown.enter.exact.prevent="take(read)" />
        <div class="mt-2 flex min-h-9 items-center gap-3">
          <p v-if="reading" class="min-w-0 flex-1 text-[12.5px] text-destructive" role="alert">{{ reading }}</p>
          <p v-else-if="read.length" class="min-w-0 flex-1 truncate text-[12.5px]" data-testid="mcp-read"><strong class="font-semibold">{{ read.length === 1 ? read[0]?.name : plural(read.length, "server") }}</strong> <span class="text-muted-foreground">{{ read.length === 1 && read[0] ? what(read[0]) : read.map((d) => d.name).join(", ") }}</span></p>
          <p v-else class="min-w-0 flex-1 text-[12.5px] text-muted-foreground">Paste its address, its command, or the JSON that its instructions give for another program.</p>
          <Button v-if="read.length" size="sm" :disabled="busy" data-testid="mcp-next" @click="take(read)">{{ read.length === 1 ? "Continue" : `Add all ${read.length}` }}</Button>
        </div>
        <div class="mt-3 grid grid-cols-2 border-l border-t [&>button]:border-b [&>button]:border-r">
          <button type="button" class="flex items-start gap-3 bg-card px-4 py-3 text-left hover:bg-accent/60" :disabled="busy" data-testid="mcp-file" @click="choose(false)">
            <FileCode2 class="mt-0.5 size-4 shrink-0 text-brand" /><span><span class="block text-[13.5px] font-semibold">Choose a file</span><span class="block text-[12.5px] text-muted-foreground">A script of yours, a program, an .mcpb bundle, a settings file</span></span>
          </button>
          <button type="button" class="flex items-start gap-3 bg-card px-4 py-3 text-left hover:bg-accent/60" :disabled="busy" data-testid="mcp-folder" @click="choose(true)">
            <FolderOpen class="mt-0.5 size-4 shrink-0 text-brand" /><span><span class="block text-[13.5px] font-semibold">Choose a folder</span><span class="block text-[12.5px] text-muted-foreground">A server you are writing, in Node, Python or PHP</span></span>
          </button>
        </div>
      </section>
      <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

      <section v-if="around?.project.length">
        <h3 :class="HEAD">In this project</h3>
        <ul class="divide-y border bg-card">
          <li v-for="p in around.project" :key="p.name"><button type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/60" @click="fill(p)"><span class="min-w-0 flex-1"><span class="block text-[13.5px] font-medium">{{ p.name }}</span><span class="block truncate font-mono text-[11.5px] text-muted-foreground">{{ what(p) }}</span></span><span class="text-xs text-faint">{{ p.place }}</span><ChevronRight class="size-4 text-faint" /></button></li>
        </ul>
      </section>

      <section v-if="elsewhere.length">
        <h3 :class="HEAD">Already in your other programs</h3>
        <div class="max-h-52 divide-y overflow-y-auto border bg-card">
          <label v-for="f in elsewhere" :key="key(f)" class="flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-accent/60">
            <input type="checkbox" class="size-4 accent-[hsl(var(--brand))]" :checked="wanted.has(key(f))" @change="wanted.has(key(f)) ? wanted.delete(key(f)) : wanted.add(key(f))" />
            <span class="min-w-0 flex-1"><span class="block text-[13.5px] font-medium">{{ f.name }}</span><span class="block truncate font-mono text-[11.5px] text-muted-foreground">{{ f.what }}</span></span><span class="text-xs text-faint">{{ f.program }}</span>
          </label>
        </div>
        <Button size="sm" variant="outline" class="mt-2.5" :disabled="!wanted.size || busy" data-testid="mcp-bring" @click="bring">Bring {{ wanted.size ? plural(wanted.size, "server") : "them" }} here</Button>
      </section>

      <section>
        <div class="mb-2 flex items-center gap-3"><h3 class="flex-1 text-[13px] font-semibold">Well known</h3>
          <label class="flex h-8 w-52 items-center gap-2 border border-input bg-card px-2.5 focus-within:border-brand"><Search class="size-3.5 text-faint" /><input v-model="query" class="min-w-0 flex-1 bg-transparent text-[13px] outline-none" placeholder="Find one" aria-label="Find a well known server" /></label></div>
        <div class="grid grid-cols-2 border-l border-t [&>button]:border-b [&>button]:border-r">
          <button v-for="k in known" :key="k.id" type="button" class="bg-card px-4 py-3 text-left hover:bg-accent/60" :data-testid="`mcp-known-${k.id}`" @click="fill(k.draft, { known: k })">
            <span class="flex items-center gap-2"><span class="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{{ k.name }}</span><span v-if="ASKS[k.asks]" class="flex items-center gap-1 text-[11.5px] text-faint"><component :is="k.asks === 'token' ? KeyRound : LogIn" class="size-3" />{{ ASKS[k.asks] }}</span></span>
            <span class="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{{ k.does }}</span>
          </button>
        </div>
        <p v-if="!known.length" class="border bg-card px-4 py-3 text-[13px] text-muted-foreground">No one with this name is listed here. Paste its address or its command above: any server works.</p>
      </section>
    </div>

    <form v-else-if="step === 'what'" id="mcp-form" ref="first" class="space-y-5" data-testid="mcp-form" @submit.prevent="save">
      <div v-if="from">
        <p class="text-[13.5px] leading-relaxed text-muted-foreground">{{ from.does }}.</p>
        <p v-if="from.asks === 'sign-in'" class="mt-1 text-[13.5px] text-muted-foreground">You sign in in the browser at the next step.</p>
      </div>
      <FieldRows v-if="from && form.fields.length && !more" v-model="form.fields" :kind="form.kind" fixed />
      <button v-if="from?.at && !more" type="button" class="-mt-3 block text-[13px] font-medium text-brand hover:underline" @click="openInBrowser(from.at)">Make one on {{ from.name }}</button>
      <template v-if="more">
        <label class="block text-[13px]"><span class="mb-1 block font-medium">Name</span><input v-model="form.name" :class="[FIELD, 'font-mono']" required maxlength="40" spellcheck="false" data-testid="mcp-name" /></label>
        <label class="block text-[13px]">
          <span class="mb-1 block font-medium">{{ form.kind === "address" ? "Address" : "Command" }}</span>
          <input v-model="form.line" :class="[FIELD, 'font-mono text-[12.5px]']" required spellcheck="false" data-testid="mcp-line" />
          <span v-if="form.kind === 'command'" class="mt-1 block text-xs text-muted-foreground">It runs on this computer with your rights{{ site ? `, in the folder of ${site}` : ", in the folder of the project at work" }}. Add only what you trust.</span>
        </label>
        <div><span class="mb-1.5 block text-[13px] font-medium">{{ form.kind === "address" ? "Headers" : "Variables" }}</span><FieldRows v-model="form.fields" :kind="form.kind" :given="given" /></div>
      </template>
      <fieldset v-if="!form.id && site">
        <legend class="mb-1.5 text-[13px] font-medium">Who has it</legend>
        <div class="grid grid-cols-3 border-l border-t">
          <label v-for="p in PLACES" :key="p.value" class="cursor-pointer border-b border-r bg-card px-3.5 py-2.5 hover:bg-accent/60 has-[:checked]:bg-selected has-[:checked]:shadow-[inset_0_-2px_0_hsl(var(--live))] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand">
            <input v-model="form.to" type="radio" name="mcp-place" class="sr-only" :value="p.value" /><span class="block text-[13.5px] font-semibold">{{ p.name }}</span><span class="block text-xs leading-snug text-muted-foreground">{{ p.hint }}</span>
          </label>
        </div>
      </fieldset>
      <div class="flex items-start gap-4 border bg-card px-4 py-3">
        <div class="min-w-0 flex-1"><p class="text-[13.5px] font-semibold">Use it without asking me</p><p class="mt-0.5 text-[12.5px] text-muted-foreground">Off, Claude Code asks before each use. Codex and Cursor cannot ask: they get only the tools that read, or none.</p></div>
        <Switch :model-value="form.free" aria-label="Use it without asking me" @update:model-value="form.free = $event" />
      </div>
      <button v-if="!more" type="button" class="text-[13px] text-muted-foreground hover:text-foreground hover:underline" @click="more = true">Name, {{ form.kind === "address" ? "address and headers" : "command and variables" }}</button>
      <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
    </form>

    <div v-else-if="server" class="space-y-4">
      <p class="truncate font-mono text-[12.5px] text-muted-foreground">{{ what(server) }}</p>
      <div class="border bg-card p-4">
        <p v-if="server.missing.length && !servers.trying.has(server.id) && !servers.troubles[server.id]" class="text-[13.5px]">It still needs {{ server.missing.join(", ") }}.</p>
        <Outcome :server="server" :servers="servers">
          <template #works><ToolList v-if="server.offer" class="mt-3" :tools="server.offer.tools" /></template>
          <template #fix><Button v-if="server.from !== 'file'" size="sm" variant="ghost" @click="change">Change it</Button><Button size="sm" variant="ghost" @click="drop">Remove it</Button></template>
        </Outcome>
      </div>
    </div>

    <InfoBanner v-else variant="destructive">{{ servers.error.value || "It is not in the list. Look at it again in a moment." }}</InfoBanner>

    <template v-if="step !== 'where'" #footer>
      <template v-if="step === 'what'">
        <Button v-if="!form.id" variant="ghost" class="mr-auto" @click="(step = 'where'), (problem = '')"><ArrowLeft />Back</Button>
        <Button variant="outline" @click="close">Cancel</Button>
        <Button type="submit" form="mcp-form" :disabled="busy || needed.length > 0" data-testid="mcp-save"><Spinner v-if="busy" class="size-4" />{{ form.id ? "Save and try it" : "Add and try it" }}</Button>
      </template>
      <Button v-else :variant="server?.offer ? 'default' : 'outline'" data-testid="mcp-done" @click="close">{{ server?.offer ? "Done" : "Later" }}</Button>
    </template>
  </Modal>
</template>
