<script setup lang="ts">
import { ArrowUp, FileText, Paperclip, Square, X } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { cn } from "@/lib/utils";

import { find } from "../code/fuzzy";
import { baseName, folderOf } from "../code/paths";
import type { Around, Chat } from "./items";
import { nameOf, useLocalAi } from "./localAi";
import { useAssistants } from "./useAssistants";
import type { ChatStore } from "./useChats";
import { effortsOf, modelsOf, modesOf } from "./words";

const props = defineProps<{ chat: Chat; store: ChatStore; code: Around; page?: boolean }>();

const toast = useToast();
const { modelsFor, account: accountOf } = useAssistants();
const { view: here, load: loadHere } = useLocalAi();
const text = ref("");
const files = ref<string[]>([]);
const field = ref<HTMLTextAreaElement | null>(null);
const picker = ref<HTMLInputElement | null>(null);
const busy = computed(() => props.chat.state === "working" || props.chat.state === "waiting");
/** A model of this computer thinks for it. */
const local = computed(() => accountOf(props.chat.account)?.pays === "local");
const modes = computed(() => modesOf(props.chat.agent, local.value));
const mode = computed(() => modes.value.find((m) => m.id === props.chat.mode) ?? modes.value[0]);

/** What was being written in each conversation. */
const drafts = new Map<string, { text: string; files: string[] }>();
watch(
  () => props.chat.id,
  (id, before) => {
    if (before) drafts.set(before, { text: text.value, files: files.value });
    const draft = drafts.get(id);
    text.value = draft?.text ?? "";
    files.value = draft?.files ?? [];
    earlier = -1;
  },
);

const models = ref(modelsOf(props.chat.agent));
watch(
  () => [props.chat.agent, props.chat.account, local.value] as const,
  async ([agent, account, own]) => {
    models.value = own ? [] : modelsOf(agent);
    if (agent !== "cursor" && !own) return;
    // Their names come with the rest that is known of them.
    const [all] = await Promise.all([modelsFor(account), own && !here.value ? loadHere() : undefined]);
    const found = all.map((m) => ({ value: m, label: own ? nameOf(m) : m }));
    if (props.chat.account !== account) return;
    models.value = own ? found : [...modelsOf(agent), ...found];
    // There is no usual one here: it is the best there is, until one is chosen.
    if (own && !found.some((m) => m.value === props.chat.model)) props.store.choose(props.chat, { model: found[0]?.value ?? null });
  },
  { immediate: true },
);
const efforts = computed(() => (local.value ? [] : effortsOf(props.chat.agent)));

function grow(): void {
  const area = field.value;
  if (!area) return;
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 220)}px`;
}
watch(text, () => void nextTick(grow));

// ── what @ and / offer ──
const at = ref(0);
const caret = ref(0);
const token = computed(() => {
  const before = text.value.slice(0, caret.value);
  const match = /(?:^|\s)([@/])([^\s@]*)$/.exec(before);
  if (!match) return null;
  const sign = match[1];
  if (sign === "/" && before.trimStart() !== `/${match[2]}`) return null;
  return { sign, word: match[2] ?? "", from: caret.value - (match[2]?.length ?? 0) - 1 };
});
const closed = ref(false);
const offers = computed<{ value: string; name: string; hint: string }[]>(() => {
  const now = token.value;
  if (!now || closed.value) return [];
  if (now.sign === "@") {
    return find(props.code.code.paths, now.word, props.code.code.recent, 8).map((p) => ({ value: `@${p} `, name: baseName(p), hint: folderOf(p) }));
  }
  if (props.chat.agent !== "claude") return [];
  return props.store.chats.commands.filter((c) => c.includes(now.word)).slice(0, 8).map((c) => ({ value: `/${c} `, name: `/${c}`, hint: "" }));
});
watch(token, (now, before) => {
  at.value = 0;
  if (now?.from !== before?.from) closed.value = false;
  if (now?.sign === "@" && before?.sign !== "@") void props.code.readPaths().catch(() => {});
});
function take(value: string | undefined): void {
  const now = token.value;
  if (!now || !value) return;
  text.value = text.value.slice(0, now.from) + value + text.value.slice(caret.value);
  const to = now.from + value.length;
  void nextTick(() => {
    field.value?.setSelectionRange(to, to);
    caret.value = to;
    field.value?.focus();
  });
}
const follow = (): void => void (caret.value = field.value?.selectionStart ?? 0);

// ── sending ──
let earlier = -1;
function send(): void {
  const now = text.value.trim();
  if (!now && !files.value.length) return;
  void props.store.send(props.chat, now, files.value);
  text.value = "";
  files.value = [];
  earlier = -1;
}
function nextMode(): void {
  const i = modes.value.findIndex((m) => m.id === props.chat.mode);
  const next = modes.value[(i + 1) % modes.value.length];
  if (next) props.store.choose(props.chat, { mode: next.id });
}
function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const offered = offers.value.length;
  if (offered && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && !event.shiftKey) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") closed.value = true;
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") at.value = (at.value + (event.key === "ArrowDown" ? 1 : offered - 1)) % offered;
    else take(offers.value[at.value]?.value);
    return;
  }
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    const now = (event.metaKey || event.ctrlKey) && busy.value;
    send();
    if (now) void props.store.sendNow(props.chat);
  } else if (event.key === "Tab" && event.shiftKey) {
    event.preventDefault();
    nextMode();
  } else if (event.key === "Escape" && busy.value) {
    event.preventDefault();
    void props.store.stop(props.chat);
  } else if ((event.key === "ArrowUp" && (!text.value || earlier >= 0)) || (event.key === "ArrowDown" && earlier >= 0)) {
    const said = props.chat.items.flatMap((i) => (i.kind === "user" && i.text ? [i.text] : [])).reverse();
    const next = Math.min(said.length - 1, earlier + (event.key === "ArrowUp" ? 1 : -1));
    if (!said.length) return;
    event.preventDefault();
    earlier = next;
    text.value = said[next] ?? "";
  }
}

// ── files from outside ──
const MOST = 32 * 1024 * 1024;
async function attach(given: Iterable<File>): Promise<void> {
  for (const file of given) {
    if (file.size > MOST) {
      toast.error(`${file.name} is too big`, "Files up to 32 MB can go with a message.");
      continue;
    }
    try {
      files.value = [...files.value, await props.store.attach(props.chat, file)];
    } catch (e) {
      toast.error(`Couldn't attach ${file.name}`, (e as IpcError).message);
    }
  }
}
function onPaste(event: ClipboardEvent): void {
  const given = [...(event.clipboardData?.files ?? [])];
  if (!given.length) return;
  event.preventDefault();
  void attach(given);
}
function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  void attach([...(input.files ?? [])]).then(() => (input.value = ""));
}
const over = ref(false);

defineExpose({
  focus: () => field.value?.focus(),
  /** Puts text where the user writes. */
  insert: (more: string) => {
    text.value = `${text.value}${text.value && !/\s$/.test(text.value) ? " " : ""}${more} `;
    void nextTick(() => field.value?.focus());
  },
  write: (whole: string) => {
    text.value = whole;
    void nextTick(() => field.value?.focus());
  },
  attach,
});
const SMALL = "h-7 min-w-0 cursor-pointer appearance-none truncate bg-transparent px-1.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent";
</script>

<template>
  <div class="relative bg-background p-2.5" :class="page ? 'mx-auto w-full max-w-[820px] pb-5' : 'border-t'" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="(over = false), attach([...($event.dataTransfer?.files ?? [])])">
    <div v-if="offers.length" role="listbox" class="absolute inset-x-2.5 bottom-full z-20 mb-1 border bg-popover py-1 shadow-lg">
      <button v-for="(o, i) in offers" :key="o.value" type="button" role="option" :aria-selected="i === at" class="flex h-7 w-full items-center gap-2 px-3 text-left text-[13px] aria-selected:bg-selected" @mousemove="at = i" @mousedown.prevent="take(o.value)">
        <span class="shrink-0">{{ o.name }}</span><span class="truncate text-xs text-faint">{{ o.hint }}</span>
      </button>
    </div>
    <div v-if="chat.next" class="mb-2 flex items-center gap-2 border border-dashed bg-muted/50 px-2.5 py-1.5 text-xs">
      <span class="shrink-0 font-medium">Next</span>
      <span class="min-w-0 flex-1 truncate text-muted-foreground">{{ chat.next.text || chat.next.files.map(baseName).join(", ") }}</span>
      <button type="button" class="shrink-0 text-brand hover:underline" @click="store.sendNow(chat)">Send now</button>
      <button type="button" class="shrink-0 text-faint hover:text-foreground" aria-label="Don't send it" @click="chat.next = null"><X class="size-3.5" /></button>
    </div>
    <div :class="cn('border bg-card focus-within:border-brand', over && 'border-brand bg-selected')">
      <ul v-if="files.length" class="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
        <li v-for="file in files" :key="file" class="flex max-w-full items-center gap-1.5 bg-muted py-1 pl-2 pr-1 text-xs">
          <FileText class="size-3 shrink-0 text-faint" /><span class="truncate">{{ baseName(file) }}</span>
          <button type="button" class="text-faint hover:text-foreground" :aria-label="`Leave out ${baseName(file)}`" @click="files = files.filter((f) => f !== file)"><X class="size-3" /></button>
        </li>
      </ul>
      <textarea
        ref="field"
        v-model="text"
        :rows="page ? 3 : 2"
        class="scrollbar-slim block w-full resize-none bg-transparent px-3 pb-1 pt-2.5 text-[13.5px] leading-relaxed outline-none placeholder:text-faint"
        :placeholder="busy ? 'Write what comes next' : page ? 'Ask, or say what to do. @ for a project' : 'Ask, or say what to change. @ for a file'"
        aria-label="Message to the assistant"
        data-testid="chat-field"
        @keydown="onKeydown"
        @keyup="follow"
        @click="follow"
        @input="follow"
        @paste="onPaste"
      />
      <div class="flex items-center gap-0.5 px-1.5 pb-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <button type="button" :class="cn(SMALL, 'flex items-center gap-1.5', chat.mode === 'auto' && 'text-warning')" :title="`${mode?.hint} Shift+Tab for the next one`" data-testid="chat-mode">
              <component :is="mode?.icon" class="size-3.5" />{{ mode?.name }}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" class="w-72">
            <DropdownMenuItem v-for="m in modes" :key="m.id" :class="cn('items-start', m.id === chat.mode && 'bg-selected')" @select="store.choose(chat, { mode: m.id })">
              <component :is="m.icon" class="mt-0.5 size-4 shrink-0" /><span><span class="block text-[13px] font-medium">{{ m.name }}</span><span class="block text-xs text-muted-foreground">{{ m.hint }}</span></span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <select :class="cn(SMALL, 'max-w-[110px]')" aria-label="Model" title="Model" :value="chat.model ?? ''" @change="store.choose(chat, { model: ($event.target as HTMLSelectElement).value || null })">
          <option v-for="m in models" :key="m.value" :value="m.value">{{ m.label }}</option>
        </select>
        <select v-if="efforts.length" :class="cn(SMALL, 'max-w-[100px]')" aria-label="Effort" title="How long it thinks" :value="chat.effort ?? ''" @change="store.choose(chat, { effort: ($event.target as HTMLSelectElement).value || null })">
          <option v-for="e in efforts" :key="e.value" :value="e.value">{{ e.label }}</option>
        </select>
        <span class="flex-1" />
        <input ref="picker" type="file" multiple class="hidden" @change="onPick" />
        <button type="button" class="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Attach files" title="Attach files" @click="picker?.click()"><Paperclip class="size-3.5" /></button>
        <button v-if="busy && !text.trim()" type="button" class="grid size-7 place-items-center bg-foreground text-background hover:opacity-90" aria-label="Stop" title="Stop (Esc)" data-testid="chat-stop" @click="store.stop(chat)"><Square class="size-3 fill-current" /></button>
        <button v-else type="button" class="grid size-7 place-items-center bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40" :disabled="!text.trim() && !files.length" aria-label="Send" title="Send" data-testid="chat-send" @click="send"><ArrowUp class="size-4" /></button>
      </div>
    </div>
  </div>
</template>
