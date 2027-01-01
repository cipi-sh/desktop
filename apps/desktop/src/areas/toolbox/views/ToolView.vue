<script setup lang="ts">
import { ClipboardPaste, Eraser, FlaskConical, Globe, Lock } from "lucide-vue-next";
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { FRAME, type ToolFrame } from "../lib/frame";
import { focusFilter } from "../lib/navFilter";
import { used } from "../lib/shelf";
import { TOOLS, toolOf } from "../tools";
import PinButton from "../ui/PinButton.vue";

/** The page around a tool: what it is for, what leaves this computer, and what
 *  every tool can do with its fields. */
const route = useRoute();
const router = useRouter();
const views = new Map(TOOLS.map((t) => [t.id, defineAsyncComponent(t.view)]));

const tool = computed(() => toolOf(String(route.params.tool)));
watch(tool, (found) => {
  if (found) used(found.id);
  else if (route.name === "toolbox-tool") void router.replace("/toolbox");
}, { immediate: true });

const frame = shallowRef<ToolFrame | null>(null);
provide(FRAME, frame);
const empty = computed(() => frame.value?.empty?.() ?? false);

const body = ref<HTMLElement | null>(null);
/** Filling or clearing a tool leaves one where one writes. */
function focusField(): void {
  void nextTick(() => body.value?.querySelector<HTMLElement>("textarea, input:not([type=checkbox])")?.focus());
}

const canPaste = typeof navigator !== "undefined" && typeof navigator.clipboard?.readText === "function";

async function paste(): Promise<void> {
  const take = frame.value?.take;
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // The system asks before an app may read the clipboard, and may say no.
    focusField();
    useToast().info("Paste it with the keyboard", `The clipboard cannot be read from here. Press ${formatChord({ mod: true, key: "v" }, isMac())}.`);
    return;
  }
  if (!text.trim()) return void useToast().info("The clipboard has no text");
  take?.(text);
}

function clear(): void {
  frame.value?.clear?.();
  focusField();
}

/** Pasting with no field in focus goes to the tool all the same. */
function pasted(event: ClipboardEvent): void {
  const at = event.target as HTMLElement | null;
  if (!frame.value?.take || at?.closest?.("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
  const text = event.clipboardData?.getData("text/plain");
  if (!text?.trim()) return;
  event.preventDefault();
  frame.value.take(text);
}

const dispose = registerViewActions({ find: focusFilter, refresh: () => frame.value?.again?.() });
onMounted(() => window.addEventListener("paste", pasted));
onUnmounted(() => {
  window.removeEventListener("paste", pasted);
  dispose();
});
</script>

<template>
  <div v-if="tool" class="flex h-full flex-col">
    <PageHeader :title="tool.title" docs="/guide/toolbox">
      <template #actions><PinButton :tool="tool" label /></template>
    </PageHeader>
    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-7xl px-6 pb-6 pt-5">
        <header class="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div class="min-w-0 flex-1 basis-80">
            <p class="text-[13px] leading-relaxed">{{ tool.hint }}.</p>
            <p class="mt-0.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground" data-testid="tool-sends">
              <component :is="tool.sends ? Globe : Lock" class="mt-[3px] size-3 shrink-0" aria-hidden="true" />
              {{ tool.sends ?? "Nothing leaves this computer." }}
            </p>
          </div>
          <div v-if="frame" class="flex shrink-0 items-center gap-2">
            <Button v-if="frame.example" variant="outline" size="sm" data-testid="tool-example" title="Fill it with made-up data, to see what it does" @click="frame.example()"><FlaskConical class="!size-3.5" /> Example</Button>
            <Button v-if="frame.take && canPaste" variant="outline" size="sm" data-testid="tool-paste" title="Use what is in the clipboard" @click="paste"><ClipboardPaste class="!size-3.5" /> Paste</Button>
            <Button v-if="frame.clear" variant="outline" size="sm" data-testid="tool-clear" :disabled="empty" title="Empty the fields and the result" @click="clear"><Eraser class="!size-3.5" /> Clear</Button>
          </div>
        </header>
        <div ref="body"><component :is="views.get(tool.id)" :key="tool.id" /></div>
      </div>
    </main>
  </div>
</template>
