<script setup lang="ts">
import { Trash2 } from "lucide-vue-next";
import { computed, ref, shallowRef, watch } from "vue";

import { slug, titled } from "@/areas/brief/lib/files";
import { textOf, write } from "@/areas/brief/write";
import DiffView from "@/areas/site/code/DiffView.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Input from "@/components/ui/Input.vue";
import Modal from "@/components/ui/Modal.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { FOLDER, historyOf, versionOf, type Commit } from "../api";
import { TEMPLATES } from "../lib/templates";
import { above, flat, front, lastOf } from "../lib/tree";
import { useDocsStore } from "../store";
import { asked, useProjectDocs } from "../useDocs";

/** What is asked before something happens to a page. */
const props = defineProps<{ site: string; current: string | null }>();
const emit = defineEmits<{ open: [id: string, fresh?: boolean] }>();
const toast = useToast();
const store = useDocsStore();
const { tree, pages, git } = useProjectDocs(() => props.site);

const title = ref("");
const template = ref("blank");
const parent = ref("");
const busy = ref(false);
const is = (what: string): boolean => asked.value?.what === what;
const leaf = computed(() => (asked.value && "leaf" in asked.value ? asked.value.leaf : null));
const close = (): void => void (asked.value = null);
async function doing(failed: string, run: () => Promise<void>): Promise<void> {
  busy.value = true;
  await toastOnError(failed, run);
  busy.value = false;
}
const places = computed(() => [
  { value: "", label: "At the top" },
  ...flat(tree.value).filter((l) => l.id !== leaf.value?.id && !(leaf.value && l.id.startsWith(`${leaf.value.id}/`))).map((l) => ({ value: l.id, label: `${"\u2003".repeat(l.depth)}${l.title}` })),
]);
/** Who reads a page that moved goes along. */
function follow(now: string | null, from: string, to: string): void {
  if (now === from || now?.startsWith(`${from}/`)) emit("open", to + now.slice(from.length));
}

// ── a new page ──
const create = (): Promise<void> => doing("Couldn't make the page", async () => {
  const body = TEMPLATES.find((t) => t.id === template.value)?.body() ?? "";
  const id = await store.create(props.site, { parent: parent.value, title: title.value.trim(), body });
  close();
  emit("open", id, true);
});
// ── another name, another place ──
const rename = (): Promise<void> => doing("Couldn't rename it", async () => {
  const [l, here] = [leaf.value!, props.current];
  const said = title.value.trim();
  if (l.file) {
    const now = await textOf(props.site, `${FOLDER}/${l.file}`);
    const { head, body } = front(now?.text ?? "");
    const old = titled(body);
    await write(props.site, `${FOLDER}/${l.file}`, `${head}# ${said}\n\n${(old.title ? old.body : body).replace(/^\s*\n/, "")}`, now?.stamp ?? null);
  }
  const id = await store.move(props.site, l, above(l.id), slug(said) || lastOf(l.id));
  close();
  follow(here, l.id, id);
});
const move = (): Promise<void> => doing("Couldn't move it", async () => {
  const [l, here] = [leaf.value!, props.current];
  const id = await store.move(props.site, l, parent.value);
  close();
  follow(here, l.id, id);
});
const under = computed(() => (leaf.value ? flat(leaf.value.children).filter((l) => l.file).length : 0));
const remove = (): Promise<void> => doing("Couldn't delete it", async () => {
  const l = leaf.value!;
  const mine = props.current === l.id || props.current?.startsWith(`${l.id}/`);
  await store.trash(props.site, l);
  if (mine) emit("open", above(l.id));
});

// ── what goes in Git ──
const message = ref("");
const left = ref(new Set<string>());
const changes = computed(() => git.value?.changed ?? []);
const chosen = computed(() => changes.value.filter((c) => !left.value.has(c.path)).map((c) => c.path));
const nameOfChange = (path: string): string => pages.value.find((p) => `${FOLDER}/${p.file}` === path)?.title ?? path.replace(`${FOLDER}/`, "");
function suggested(): string {
  const names = changes.value.filter((c) => c.path.endsWith(".md") && !/(AGENTS|CLAUDE)\.md$/.test(c.path)).map((c) => nameOfChange(c.path).replace(/\.md$/, ""));
  if (!names.length) return "Docs: small corrections";
  return `Docs: ${names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`}`;
}
const commit = (): Promise<void> => doing("Couldn't commit", async () => {
  const n = chosen.value.length;
  await store.commit(props.site, message.value.trim(), chosen.value);
  close();
  toast.success(`Committed ${n} ${n === 1 ? "file" : "files"}`, "It goes to the others with your next push.");
});
const LETTERS = { new: ["A", "text-brand"], changed: ["M", "text-info"], removed: ["D", "text-destructive"] } as const;

// ── how a page was ──
const commits = ref<Commit[] | null>(null);
const at = shallowRef<Commit | null>(null);
const [then, now] = [ref(""), ref("")];
async function look(commit: Commit): Promise<void> {
  at.value = commit;
  await toastOnError("Couldn't read it", async () => {
    const text = await versionOf(props.site, commit);
    if (at.value === commit) then.value = text;
  });
}
const bringBack = (): Promise<void> => doing("Couldn't bring it back", async () => {
  await write(props.site, `${FOLDER}/${leaf.value!.file!}`, then.value);
  await store.after(props.site);
  close();
  toast.success("The page is as it was", "It is not committed yet.");
});

watch(asked, (ask) => {
  if (!ask) return;
  if (ask.what === "new") [title.value, template.value, parent.value] = ["", "blank", ask.parent];
  else if (ask.what === "rename") title.value = ask.leaf.title;
  else if (ask.what === "move") parent.value = above(ask.leaf.id);
  else if (ask.what === "commit") [message.value, left.value] = [suggested(), new Set()];
  else if (ask.what === "history") {
    [commits.value, at.value, then.value] = [null, null, ""];
    void toastOnError("Couldn't read the history", async () => {
      now.value = (await textOf(props.site, `${FOLDER}/${ask.leaf.file}`))?.text ?? "";
      commits.value = await historyOf(props.site, ask.leaf.file!);
      if (commits.value[0]) await look(commits.value[0]);
      // What it said before says more than what it says now.
      if (then.value === now.value && commits.value[1]) await look(commits.value[1]);
    });
  }
}, { immediate: true });
watch(() => props.site, close);
</script>

<template>
  <Modal :open="is('new')" title="New page" size="lg" @update:open="close">
    <form id="doc-new" @submit.prevent="create">
      <div class="flex gap-3">
        <div class="min-w-0 flex-1"><label class="text-[13px] font-semibold" for="doc-title">Title</label><Input id="doc-title" v-model="title" autofocus class="mt-1.5 h-10 text-[15px]" placeholder="How refunds work" data-testid="doc-title" /></div>
        <div class="w-52"><label class="text-[13px] font-semibold" for="doc-parent">Under</label><Select id="doc-parent" v-model="parent" class="mt-1.5 h-10 w-full" :options="places" aria-label="Under" /></div>
      </div>
      <p class="mb-2 mt-5 text-[13px] font-semibold">Start from</p>
      <div class="grid grid-cols-2 gap-px border bg-border" role="radiogroup" aria-label="Start from">
        <button v-for="t in TEMPLATES" :key="t.id" type="button" role="radio" :aria-checked="template === t.id" class="flex items-start gap-3 bg-card px-4 py-3 text-left hover:bg-accent aria-checked:bg-selected" @click="template = t.id"><component :is="t.icon" class="mt-0.5 size-4 shrink-0 text-brand" /><span><span class="block text-[13.5px] font-medium">{{ t.name }}</span><span class="block text-[12.5px] text-muted-foreground">{{ t.hint }}</span></span></button>
      </div>
    </form>
    <template #footer><Button variant="ghost" size="sm" @click="close">Cancel</Button><Button size="sm" type="submit" form="doc-new" :disabled="!title.trim() || busy" data-testid="doc-create">Make the page</Button></template>
  </Modal>

  <Modal :open="is('rename')" title="Rename" @update:open="close">
    <form id="doc-rename" @submit.prevent="rename"><label class="text-[13px] font-semibold" for="doc-name">Title</label><Input id="doc-name" v-model="title" autofocus class="mt-1.5 h-10 text-[15px]" /><p class="mt-3 text-[13px] text-muted-foreground">Its file gets the same name, and the links to it are corrected.</p></form>
    <template #footer><Button variant="ghost" size="sm" @click="close">Cancel</Button><Button size="sm" type="submit" form="doc-rename" :disabled="!title.trim() || busy">Rename</Button></template>
  </Modal>

  <Modal :open="is('move')" :title="`Move ${leaf?.title ?? ''}`" @update:open="close">
    <label class="text-[13px] font-semibold" for="doc-to">Under</label><Select id="doc-to" v-model="parent" class="mt-1.5 h-10 w-full" :options="places" aria-label="Under" />
    <p class="mt-3 text-[13px] text-muted-foreground">{{ under ? `The ${under === 1 ? "page" : `${under} pages`} under it come along. ` : "" }}The links to it are corrected.</p>
    <template #footer><Button variant="ghost" size="sm" @click="close">Cancel</Button><Button size="sm" :disabled="busy" @click="move">Move</Button></template>
  </Modal>

  <ConfirmDialog :open="is('delete')" :title="`Delete ${leaf?.title ?? ''}?`" confirm-label="Move to the bin" tone="danger" :icon="Trash2" @update:open="!$event && close()" @confirm="remove">{{ under ? `With the ${under === 1 ? "page" : `${under} pages`} under it, it` : "It" }} goes to the bin of this computer. What was committed stays in the history.</ConfirmDialog>

  <Modal :open="is('commit')" title="Commit the docs" size="lg" @update:open="close">
    <form id="doc-commit" @submit.prevent="commit">
      <label class="text-[13px] font-semibold" for="doc-message">What changed</label><Input id="doc-message" v-model="message" autofocus class="mt-1.5 h-10" data-testid="doc-message" />
      <ul class="scrollbar-slim mt-4 max-h-64 divide-y overflow-y-auto border">
        <li v-for="c in changes" :key="c.path"><label class="flex h-9 cursor-pointer items-center gap-3 px-3 text-[13px] hover:bg-accent"><input type="checkbox" class="size-4 accent-[hsl(var(--brand))]" :checked="!left.has(c.path)" @change="left.has(c.path) ? left.delete(c.path) : left.add(c.path)" /><span class="w-3 font-mono text-xs font-bold" :class="LETTERS[c.what][1]" :title="c.what">{{ LETTERS[c.what][0] }}</span><span class="min-w-0 flex-1 truncate">{{ nameOfChange(c.path) }}</span><span class="truncate font-mono text-[11px] text-faint">{{ c.path }}</span></label></li>
      </ul>
      <p class="mt-3 text-[13px] text-muted-foreground">On <code class="font-mono text-xs">{{ git?.branch || "this branch" }}</code>. Only these files: the rest of your work stays as it is.</p>
    </form>
    <template #footer><Button variant="ghost" size="sm" @click="close">Cancel</Button><Button size="sm" type="submit" form="doc-commit" :disabled="!message.trim() || !chosen.length || busy" data-testid="doc-commit">Commit</Button></template>
  </Modal>

  <Modal :open="is('history')" :title="`History of ${leaf?.title ?? ''}`" size="full" @update:open="close">
    <div class="flex h-full min-h-0 border" data-testid="doc-history">
      <div class="scrollbar-slim w-64 shrink-0 overflow-y-auto border-r">
        <div v-if="!commits" class="flex justify-center p-6"><Spinner class="size-5 text-muted-foreground" /></div>
        <p v-else-if="!commits.length" class="p-4 text-[13px] text-muted-foreground">It was never committed.</p>
        <button v-for="c in commits ?? []" :key="c.hash" type="button" class="block w-full border-b px-4 py-2.5 text-left hover:bg-accent" :class="at === c && 'bg-selected'" @click="look(c)"><span class="line-clamp-2 text-[13px] font-medium leading-snug">{{ c.subject }}</span><span class="mt-1 block truncate text-xs text-muted-foreground">{{ c.who }}, {{ humaniseAgo(c.when / 1000) }}</span></button>
      </div>
      <div class="flex min-w-0 flex-1 flex-col"><p class="border-b px-4 py-2 text-[13px] text-muted-foreground">{{ then === now && at ? "It said the same as now." : "What changed from then to now." }}</p><DiffView v-if="at && then" :key="at.hash" class="min-h-0 flex-1" :path="leaf?.file ?? ''" :before="then" :after="now" /></div>
    </div>
    <template #footer><Button variant="ghost" size="sm" @click="close">Close</Button><Button size="sm" variant="outline" :disabled="!at || then === now || busy" @click="bringBack">Bring this version back</Button></template>
  </Modal>
</template>
