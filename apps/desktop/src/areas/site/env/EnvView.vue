<script setup lang="ts">
import { ClipboardPaste, FilePlus2, FileText, List, Save, TriangleAlert, Undo2 } from "lucide-vue-next";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";

import PasteDialog from "@/areas/servers/views/apps/env/PasteDialog.vue";
import { changesOf, parse, put } from "@/areas/servers/views/apps/env/text";
import VariableList from "@/areas/servers/views/apps/env/VariableList.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { CARD } from "@/components/ui/styles";
import { useDaemon } from "@/composables/useDaemon";
import { useToast } from "@/composables/useToast";
import { IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { cn } from "@/lib/utils";

import { lookAtFiles, readFile, writeFile } from "../api";
import { useShells } from "../code/useShells";
import { adviceOn, followed, MAIL_PORT, missing, type Advice } from "./advice";
import { constants, define, phpText } from "./wpConfig";

/** The settings of a site: its `.env` files, or the `wp-config.php`. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const emit = defineEmits<{ edit: [path: string]; terminal: [] }>();

const toast = useToast();
const { report } = useDaemon();
const mailPort = computed(() => report.value?.mail?.port ?? MAIL_PORT);
const files = ref<string[] | null>(null);
const path = ref("");
const base = ref("");
const text = ref("");
const stamp = ref<string | null>(null);
const example = ref("");
const cached = ref(false);
const error = ref("");
const view = ref<"list" | "text">("list");
const pasting = ref(false);
const saving = ref(false);
const conflict = ref(false);

const isPhp = computed(() => path.value.endsWith(".php"));
const parsed = computed(() => parse(text.value));
const dirty = computed(() => text.value !== base.value);
const count = computed(() => (isPhp.value ? 0 : changesOf(base.value, text.value).list.length));
const advice = computed(() => (path.value === ".env" && props.site.framework === "laravel" ? adviceOn(text.value, props.url, mailPort.value) : []));
const lacking = computed(() => (path.value === ".env" ? missing(text.value, example.value) : []));
const defines = computed(() => (isPhp.value ? constants(text.value).filter((c) => c.key !== "ABSPATH") : []));

async function look(): Promise<void> {
  error.value = "";
  try {
    const seen = await lookAtFiles(props.site.name, ["", "bootstrap/cache"], []);
    const names = (seen.folders[""] ?? []).filter((f) => f.kind === "file").map((f) => f.name);
    files.value = names.filter((n) => n === "wp-config.php" || /^\.env(\..+)?$/.test(n)).sort((a, b) => Number(b === ".env") - Number(a === ".env") || a.localeCompare(b));
    cached.value = (seen.folders["bootstrap/cache"] ?? []).some((f) => f.name === "config.php");
    example.value = names.includes(".env.example") ? (await readFile(props.site.name, ".env.example")).text : "";
    const usual = files.value.find((f) => !f.endsWith(".example")) ?? files.value[0];
    if (!path.value && usual) await show(usual);
  } catch (e) {
    error.value = (e as IpcError).message;
    files.value ??= [];
  }
}
async function show(file: string): Promise<void> {
  try {
    const read = await readFile(props.site.name, file);
    Object.assign(path, { value: file });
    base.value = text.value = read.text;
    stamp.value = read.stamp;
    conflict.value = false;
  } catch (e) {
    error.value = (e as IpcError).message;
  }
}
const wanted = ref<string | null>(null);
const go = (file: string): void => void (dirty.value ? (wanted.value = file) : show(file));

async function create(): Promise<void> {
  try {
    await writeFile(props.site.name, ".env", example.value, null);
    await look();
    await show(".env");
  } catch (e) {
    toast.error("Couldn't create the .env", (e as IpcError).message);
  }
}
async function save(anyway = false): Promise<void> {
  if (!dirty.value || saving.value) return;
  saving.value = true;
  const [now, file] = [text.value, path.value];
  try {
    stamp.value = await writeFile(props.site.name, file, now, anyway ? null : stamp.value);
    base.value = now;
    conflict.value = false;
    if (cached.value) toast.info("Saved, but not in use yet", "The app reads a cached copy of its settings. Clear it to use the new ones.");
    else toast.success(`${file} saved`);
  } catch (e) {
    if (e instanceof IpcError && e.code === "changed") conflict.value = true;
    else toast.error(`Couldn't save ${file}`, (e as IpcError).message);
  } finally {
    saving.value = false;
  }
}
async function clearCache(): Promise<void> {
  await useShells(props.site.name).open({ run: "php artisan config:clear", title: "php artisan config:clear" });
  emit("terminal");
}
const follow = (a: Advice): void => followed(a, (key, value) => (text.value = put(text.value, key, value)), mailPort.value);
function addLacking(): void {
  for (const { key, value } of lacking.value) text.value = put(text.value, key, value);
}

const SECRET = /PASSWORD|KEY|SALT/;
const shown = ref(new Set<string>());
function setDefine(key: string, kind: string, value: string): void {
  if (kind === "number" && !/^-?\d+$/.test(value)) return;
  text.value = define(text.value, key, kind === "text" ? phpText(value) : value);
}

function onKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void save();
  }
}
onMounted(() => {
  void look();
  window.addEventListener("keydown", onKeydown);
});
onUnmounted(() => window.removeEventListener("keydown", onKeydown));
const leaving = ref<((yes: boolean) => void) | null>(null);
onBeforeRouteLeave(() => !dirty.value || new Promise<boolean>((done) => (leaving.value = done)));
watch(path, () => (view.value = "list"));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="env-view">
    <div class="flex h-12 shrink-0 items-center gap-2 border-b px-6">
      <div role="tablist" aria-label="Files" class="flex min-w-0 gap-1 overflow-x-auto">
        <button v-for="f in files ?? []" :key="f" type="button" role="tab" :aria-selected="f === path" class="h-8 shrink-0 px-3 font-mono text-[12.5px] text-muted-foreground hover:bg-accent aria-selected:bg-selected aria-selected:text-foreground" @click="go(f)">{{ f }}</button>
      </div>
      <span class="flex-1" />
      <template v-if="path">
        <span v-if="dirty" class="text-xs text-muted-foreground">{{ count ? `${count} ${count === 1 ? "change" : "changes"}` : "Not saved" }}</span>
        <Button v-if="!isPhp" size="sm" variant="ghost" @click="pasting = true"><ClipboardPaste />Paste</Button>
        <Button size="sm" variant="ghost" @click="isPhp ? emit('edit', path) : (view = view === 'list' ? 'text' : 'list')"><component :is="view === 'list' ? FileText : List" />{{ view === "list" ? "As text" : "As a list" }}</Button>
        <Button v-if="dirty" size="sm" variant="ghost" @click="text = base"><Undo2 />Undo</Button>
        <Button size="sm" :disabled="!dirty || saving" data-testid="save-env" @click="save()"><Spinner v-if="saving" class="size-4" /><Save v-else />Save</Button>
      </template>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[900px] space-y-4 p-6">
        <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>
        <div v-if="conflict" class="flex items-center gap-3 border border-warning/40 bg-warning/10 px-4 py-2.5 text-[13px]" role="alert">
          <TriangleAlert class="size-4 shrink-0 text-warning" /><span class="flex-1">Something else changed this file after you opened it.</span>
          <Button size="sm" variant="outline" @click="show(path)">Take theirs</Button><Button size="sm" variant="outline" @click="save(true)">Keep mine</Button>
        </div>
        <div v-if="files && !files.includes('.env') && !files.includes('wp-config.php')" :class="cn(CARD, 'p-6')" data-testid="no-env">
          <h3 class="text-[15px] font-semibold">This site has no settings file yet</h3>
          <p class="mt-1.5 text-[13px] text-muted-foreground">{{ example ? "There is a .env.example with what the app needs: a copy of it is where to start." : "A .env holds what changes from one computer to another: the database, the mail, the keys." }}</p>
          <Button size="sm" class="mt-4" @click="create"><FilePlus2 />{{ example ? "Create it from .env.example" : "Create an empty .env" }}</Button>
        </div>
        <template v-if="path">
          <InfoBanner v-if="cached && path === '.env'" variant="warning">The app uses a cached copy of its settings, so what you save here has no effect until you clear it. <button type="button" class="font-semibold underline underline-offset-2" @click="clearCache">Clear it now</button></InfoBanner>
          <ul v-if="advice.length || lacking.length" :class="cn(CARD, 'divide-y')" data-testid="env-advice">
            <li v-for="a in advice" :key="a.key" class="flex items-center gap-3 px-4 py-2.5 text-[13px]">
              <span class="size-2 shrink-0" :class="a.tone === 'bad' ? 'bg-destructive' : 'bg-warning'" aria-hidden="true" /><span class="min-w-0 flex-1"><code class="font-mono text-[12px] font-semibold">{{ a.key }}</code> {{ a.text }}</span>
              <Button v-if="a.value !== null" size="sm" variant="outline" class="h-7" @click="follow(a)">{{ a.key === "APP_KEY" ? "Make one" : `Use ${a.value.length > 24 ? "it" : a.value}` }}</Button>
            </li>
            <li v-if="lacking.length" class="flex items-center gap-3 px-4 py-2.5 text-[13px]">
              <span class="size-2 shrink-0 bg-warning" aria-hidden="true" /><span class="min-w-0 flex-1">.env.example also has <code class="font-mono text-[12px]">{{ lacking.slice(0, 4).map((l) => l.key).join(", ") }}</code>{{ lacking.length > 4 ? ` and ${lacking.length - 4} more` : "" }}.</span>
              <Button size="sm" variant="outline" class="h-7" @click="addLacking">Add {{ lacking.length === 1 ? "it" : "them" }}</Button>
            </li>
          </ul>
          <InfoBanner v-for="p in isPhp ? [] : parsed.problems" :key="p.line" variant="destructive">Line {{ p.line }} {{ p.text }}</InfoBanner>

          <div v-if="isPhp" :class="CARD" data-testid="wp-constants">
            <div v-for="c in defines" :key="c.key" class="flex items-center gap-4 border-b px-5 py-2 last:border-b-0">
              <span class="w-[38%] shrink-0 truncate font-mono text-[12.5px]" :title="c.key">{{ c.key }}</span>
              <Switch v-if="c.kind === 'switch'" :model-value="c.value === 'true'" :aria-label="c.key" @update:model-value="setDefine(c.key, 'switch', $event ? 'true' : 'false')" />
              <code v-else-if="c.kind === 'code'" class="min-w-0 flex-1 truncate font-mono text-[12px] text-muted-foreground" title="Worked out by PHP. Change it as text.">{{ c.raw }}</code>
              <Input v-else class="h-8 min-w-0 flex-1 font-mono text-[12.5px]" :type="SECRET.test(c.key) && !shown.has(c.key) ? 'password' : 'text'" :model-value="c.value" :aria-label="c.key" autocomplete="off" spellcheck="false" @focus="shown.add(c.key)" @blur="shown.delete(c.key)" @update:model-value="setDefine(c.key, c.kind, String($event))" />
            </div>
          </div>
          <div v-else-if="view === 'list'" :class="CARD"><VariableList v-model="text" :base="base" :entries="parsed.entries" /></div>
          <textarea v-else v-model="text" spellcheck="false" class="block h-[62vh] w-full resize-none border bg-card p-4 font-mono text-[12.5px] leading-relaxed outline-none focus:border-brand" aria-label="The file as text" />
        </template>
      </div>
    </div>
    <PasteDialog v-model="text" v-model:open="pasting" />
    <ConfirmDialog :open="wanted !== null || leaving !== null" :title="`Leave ${path} without saving?`" confirm-label="Leave it" tone="danger" :icon="Save" @confirm="wanted ? show(wanted) : leaving?.(true), (leaving = null)" @update:open="!$event && (leaving?.(false), (leaving = null), (wanted = null))">What you changed is lost.</ConfirmDialog>
  </div>
</template>
