<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";

import { keptFile } from "@/areas/site/api";
import ChatPanel from "@/areas/site/assistant/ChatPanel.vue";
import { useChatNews } from "@/areas/site/assistant/useChatNews";
import { useChats } from "@/areas/site/assistant/useChats";
import { placeOf } from "@/areas/site/assistant/words";
import DiffView from "@/areas/site/code/DiffView.vue";
import { chatWidth } from "@/areas/site/code/settings";
import { useCode } from "@/areas/site/code/useCode";
import Splitter from "@/areas/site/components/Splitter.vue";
import Modal from "@/components/ui/Modal.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { FOLDER } from "../api";
import { draft, paneShown } from "../assistant";
import { useBriefs } from "../store";
import type { Project } from "../useProjects";

/** The assistant of the project, beside its brief or its board. */
const props = withDefaults(defineProps<{ project: Project; starters: { name: string; text: string }[]; greeting: string; /** The folder whose files are opened with `open`. */ home?: string }>(), { home: FOLDER });
const emit = defineEmits<{ open: [path: string]; changed: [] }>();

const router = useRouter();
const toast = useToast();
const { look } = useBriefs();
const site = props.project.id;
const [chats, code] = [useChats(site), useCode(site)];
watch(() => [props.project.site, props.project.url] as const, ([entry, url]) => chats.settle(placeOf(entry, url)), { immediate: true });
useChatNews(chats, (id) => paneShown.value && chats.chats.active === id, () => (void look([site]), emit("changed")));

const panel = ref<InstanceType<typeof ChatPanel> | null>(null);
async function take(): Promise<void> {
  if (draft.value?.site !== site) return;
  const { text } = draft.value;
  draft.value = null;
  await nextTick();
  await nextTick();
  panel.value?.write(text);
}
watch(draft, take);
onMounted(take);

const compared = shallowRef<{ path: string; before: string; after: string } | null>(null);
async function compare(moment: string, path: string): Promise<void> {
  try {
    const { before, after } = await keptFile(site, moment, path);
    compared.value = { path, before: before ?? "", after: after ?? "" };
  } catch (e) {
    toast.error("Couldn't compare it", (e as IpcError).message);
  }
}
function file(path: string, line?: number): void {
  const ours = /^\.(brief|docs)\/(.+)$/.exec(path);
  if (path.startsWith(`${props.home}/`)) emit("open", path.slice(props.home.length + 1));
  else if (ours) void router.push(`/${ours[1]}/${encodeURIComponent(site)}/${ours[2]}`);
  else if (!props.project.loose) void router.push({ name: "site", params: { name: site, tab: "code" }, query: { path, ...(line ? { line: String(line) } : {}) } });
}
const entry = computed(() => props.project.site);
</script>

<template>
  <template v-if="paneShown">
    <Splitter v-model="chatWidth" side="right" :min="300" :max="640" label="Width of the assistant" />
    <ChatPanel ref="panel" class="shrink-0" :style="{ width: `${chatWidth}px` }" :site="entry" :store="chats" :code="code" :letters="0" :starters="starters" :greeting="greeting" @hide="paneShown = false" @compare="compare" @file="file" />
    <Modal :open="!!compared" :title="compared?.path ?? ''" size="full" @update:open="compared = null">
      <DiffView v-if="compared" class="h-full border" :path="compared.path" :before="compared.before" :after="compared.after" />
    </Modal>
  </template>
</template>
