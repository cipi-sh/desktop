<script setup lang="ts">
import { ArrowRight, Plus, RefreshCw } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import type { Found } from "../lib/discover";
import { unfold } from "../state";
import { useApi } from "../store";

/** An API that was found: one click makes it a collection, and after that
 *  opens it. */
const props = defineProps<{ found: Found }>();
const api = useApi();
const router = useRouter();

const mine = computed(() => api.workspace.collections.find((c) => c.source?.from === props.found.from && (c.source.type !== "routes" || c.name === props.found.make().name)) ?? null);
const newer = computed(() => !!mine.value?.source && props.found.type === "openapi" && mine.value.source.version !== props.found.version);
const updating = ref(false);

function add(): void {
  const made = api.addCollection(props.found.make(), props.found.spec);
  unfold(made.id, true);
  void router.push(`/api/c/${made.id}`);
}
async function update(): Promise<void> {
  const c = mine.value;
  if (!c) return;
  updating.value = true;
  await toastOnError("The collection was not updated", async () => {
    const done = await api.refreshCollection(c);
    useToast().success("The collection is up to date", `${done.added.length} new, ${done.changed.length} changed, ${done.gone.length} no longer in the file.`);
  });
  updating.value = false;
}
</script>

<template>
  <div class="flex items-center gap-4 px-4 py-3" data-testid="found">
    <div class="min-w-0 flex-1">
      <p class="truncate text-[14px] font-medium">{{ found.title }}</p>
      <p class="truncate text-[13px] text-muted-foreground">{{ found.format }}<template v-if="found.version">, version {{ found.version }}</template> · {{ found.count }} {{ found.count === 1 ? "request" : "requests" }} · <span class="font-mono text-[12px]">{{ found.from }}</span></p>
    </div>
    <Button v-if="newer" variant="outline" size="sm" :disabled="updating" @click="update"><RefreshCw :class="updating && 'animate-spin'" />Update to {{ found.version }}</Button>
    <Button v-if="mine" variant="outline" size="sm" @click="router.push(`/api/c/${mine.id}`)">Open<ArrowRight /></Button>
    <Button v-else size="sm" data-testid="add-found" @click="add"><Plus />Make a collection</Button>
  </div>
</template>
