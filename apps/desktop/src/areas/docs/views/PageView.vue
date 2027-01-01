<script setup lang="ts">
import { ArrowRight, CornerDownRight, PencilLine, Sparkles, TriangleAlert } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { titled, today } from "@/areas/brief/lib/files";
import ConflictBar from "@/areas/brief/ui/ConflictBar.vue";
import { useCode } from "@/areas/site/code/useCode";
import { useFile } from "@/areas/site/useFile";
import Button from "@/components/ui/Button.vue";
import { humaniseAgo } from "@/lib/utils";

import { FILES, FOLDER } from "../api";
import DocEditor from "../edit/DocEditor.vue";
import type { Drawn } from "../edit/live";
import { front, headings, withCheck } from "../lib/tree";
import { useDocsStore } from "../store";
import DocText from "../ui/DocText.vue";
import DrawingDialog from "../ui/DrawingDialog.vue";
import { asked, useProjectDocs } from "../useDocs";

/** A page: to read, or to write in the same place. */
const props = defineProps<{ site: string; id: string; file: string; editing: boolean; anchor?: string }>();
const emit = defineEmits<{ link: [href: string]; open: [id: string]; write: []; code: [path: string]; update: []; "update:editing": [boolean] }>();

const store = useDocsStore();
const { docs, git, pages, byId, links } = useProjectDocs(() => props.site);
const code = useCode(props.site);
const file = useFile(props.site, `${FOLDER}/${props.file}`, {
  theirs: () => docs.value?.pages.find((p) => p.path === props.file)?.text,
  written: () => void store.after(props.site).catch(() => {}),
});
// What is above the text is not for who writes.
const text = computed({ get: () => front(file.text.value).body, set: (body) => void (file.text.value = front(file.text.value).head + body) });
watch(() => props.editing, (on) => (on ? void code.readPaths() : void file.flush()), { immediate: true });

const leaf = computed(() => byId.value.get(props.id));
const isEmpty = computed(() => !titled(text.value).body.trim());
const newer = computed(() => (props.editing || !file.saved.value ? [] : (git.value?.behind[props.file] ?? [])));
const all = ref(false);
const last = computed(() => git.value?.last[props.file]);
const changed = computed(() => docs.value?.pages.find((p) => p.path === props.file)?.changed ?? 0);
const outline = computed(() => headings(text.value).filter((h) => h.level === 2 || h.level === 3));
const from = computed(() => (links.value.to.get(props.file) ?? []).flatMap((p) => pages.value.find((l) => l.file === p) ?? []));
const lost = computed(() => links.value.lost.get(props.file) ?? []);
const next = computed(() => pages.value[pages.value.findIndex((p) => p.id === props.id) + 1]);
const stillRight = (): void => void (file.text.value = withCheck(file.text.value, today()));

// ── drawings ──
const editor = ref<InstanceType<typeof DocEditor> | null>(null);
const drawing = ref<Drawn | null>(null);
function drawn(code: string): void {
  if (drawing.value) editor.value?.drawn(drawing.value, code);
}

// ── room for what is beside the page ──
const host = ref<HTMLElement | null>(null);
const wide = ref(false);
let watcher: ResizeObserver | undefined;
onMounted(() => {
  watcher = new ResizeObserver(([e]) => void (wide.value = (e?.contentRect.width ?? 0) >= 900));
  if (host.value) watcher.observe(host.value);
});
onBeforeUnmount(() => watcher?.disconnect());
const at = ref("");
watch(() => props.anchor, (now) => void (at.value = now ?? ""), { immediate: true });
defineExpose({ said: computed(() => file.error.value || (file.saved.value ? "Saved" : "Saving…")), flush: file.flush });
const files = computed(() => (docs.value?.pages ?? []).map((p) => p.path).filter((p) => p.startsWith(`${FILES}/`)));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="doc-page">
    <ConflictBar v-if="file.conflict.value" what="page" @theirs="file.takeTheirs" @mine="file.keepMine" />
    <div ref="host" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto bg-card">
      <div class="mx-auto flex gap-12 px-9 pb-20 pt-7" :class="wide ? 'max-w-[1060px]' : 'max-w-[820px]'">
        <article class="min-w-0 flex-1">
          <div v-if="newer.length" class="mb-6 border border-warning/40 bg-warning/10 px-4 py-3 text-[13.5px]" data-testid="doc-behind">
            <p class="flex items-start gap-2.5"><TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" /><span class="min-w-0 flex-1 leading-relaxed"><template v-for="(n, i) in all ? newer : newer.slice(0, 2)" :key="n.path"><template v-if="i">, </template><button v-if="!n.gone" type="button" class="break-all font-mono text-[12.5px] underline underline-offset-2" @click="emit('code', n.path)">{{ n.path }}</button><span v-else class="break-all font-mono text-[12.5px] line-through" title="It is not there any more">{{ n.path }}</span></template><button v-if="!all && newer.length > 2" type="button" class="underline underline-offset-2" @click="all = true"> and {{ newer.length - 2 }} more</button> changed after this page was written.</span></p>
            <p class="mt-2.5 flex gap-2 pl-[26px]"><Button size="sm" variant="outline" class="h-7" data-testid="doc-update" @click="emit('update')"><Sparkles />Bring it up to date</Button><Button size="sm" variant="ghost" class="h-7" data-testid="doc-right" @click="stillRight">It is still right</Button></p>
          </div>
          <template v-if="file.state.value === 'ready'">
            <DocEditor v-if="editing" ref="editor" v-model="text" :site="site" :page="file ? props.file : ''" :pages="pages.map((p) => ({ path: p.file, title: p.title }))" :files="files" :paths="code.code.paths" autofocus @draw="drawing = $event" @added="store.look([site])" />
            <template v-else>
              <DocText :site="site" :page="props.file" :text="file.text.value" :anchor="at" :lost="lost" @link="emit('link', $event)" />
              <div v-if="isEmpty" class="mt-5 border border-dashed p-6"><p class="text-[14px] text-muted-foreground">Nothing written yet.</p><p class="mt-3 flex gap-2"><Button size="sm" @click="emit('update:editing', true)"><PencilLine />Write it</Button><Button size="sm" variant="outline" @click="emit('write')"><Sparkles />Let the assistant write it</Button></p></div>
              <nav v-if="leaf?.children.length && id" class="mt-10 border-t pt-4" aria-label="Under this page"><button v-for="c in leaf.children" :key="c.id" type="button" class="flex h-8 w-full items-center gap-2 text-left text-[14px] hover:text-brand" @click="emit('open', c.id)"><CornerDownRight class="size-3.5 text-faint" />{{ c.title }}</button></nav>
              <p v-else-if="next" class="mt-10 border-t pt-4 text-[14px]"><button type="button" class="flex items-center gap-2 text-muted-foreground hover:text-brand" @click="emit('open', next.id)">Next: {{ next.title }}<ArrowRight class="size-3.5" /></button></p>
            </template>
          </template>
          <p v-else-if="file.state.value === 'gone'" class="py-16 text-center text-[14px] text-muted-foreground">This page is not here any more.</p>
        </article>
        <aside v-if="wide" class="w-[200px] shrink-0 space-y-6 pt-2 text-[13px]" data-testid="doc-aside">
          <div v-if="outline.length > 1"><p class="eyebrow mb-2">On this page</p><button v-for="h in outline" :key="h.anchor" type="button" class="block w-full py-1 text-left leading-snug text-muted-foreground hover:text-foreground" :class="h.level === 3 && 'pl-3'" @click="(at = ''), $nextTick(() => (at = h.anchor))">{{ h.title }}</button></div>
          <div v-if="from.length"><p class="eyebrow mb-2">Linked from</p><button v-for="p in from" :key="p.id" type="button" class="block w-full truncate py-1 text-left text-muted-foreground hover:text-foreground" @click="emit('open', p.id)">{{ p.title }}</button></div>
          <div v-if="lost.length"><p class="eyebrow mb-2 !text-destructive">Leads nowhere</p><p v-for="l in lost" :key="l" class="break-all py-0.5 font-mono text-xs text-muted-foreground">{{ l }}</p></div>
          <div v-if="last || changed"><p class="eyebrow mb-2">Last change</p><p class="leading-snug text-muted-foreground">{{ last ? `${last.who}, ${humaniseAgo(last.when / 1000)}` : humaniseAgo(changed / 1000) }}</p><button v-if="last && leaf" type="button" class="mt-1 text-brand hover:underline" @click="asked = { what: 'history', leaf }">History</button></div>
        </aside>
      </div>
    </div>
    <DrawingDialog :code="drawing ? (drawing.code ?? '') : null" @done="drawn" @close="drawing = null" />
  </div>
</template>
