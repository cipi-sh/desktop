<script setup lang="ts">
import { computed, ref } from "vue";

import CopyButton from "@/areas/toolbox/ui/CopyButton.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import { useToast } from "@/composables/useToast";
import { pickSaveFile } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { writeFile } from "../backend";
import type { Collection } from "../lib/model";
import { toPostman } from "../lib/postman";
import { toOpenApi, toYaml } from "../lib/spec/write";
import { useApi } from "../store";

/** Gives a collection to others: as a description of the API, or as a
 *  collection for Postman. Secrets never leave. */
const props = defineProps<{ collection: Collection }>();
const emit = defineEmits<{ close: [] }>();
const api = useApi();

const FORMATS = [
  { id: "yaml", name: "OpenAPI 3.1, YAML", note: "For Swagger UI, code generators and documentation.", ending: "openapi.yaml" },
  { id: "json", name: "OpenAPI 3.1, JSON", note: "The same, for tools that want JSON.", ending: "openapi.json" },
  { id: "postman", name: "Postman collection", note: "For Postman, Insomnia, Bruno and Hoppscotch.", ending: "postman_collection.json" },
] as const;
const format = ref<(typeof FORMATS)[number]["id"]>("yaml");

/** What came back while trying it is the best example there is. */
const seen = (id: string): { status: number; body: string; mime: string } | null => {
  const e = api.answers.get(id)?.exchange;
  return e && e.text && !e.cut ? { status: e.status, body: e.body, mime: e.headers.find(([n]) => n.toLowerCase() === "content-type")?.[1].split(";")[0]?.trim() ?? "" } : null;
};
const learnt = computed(() => [...api.answers.keys()].filter((id) => api.collectionOf(id)?.id === props.collection.id && seen(id)).length);
async function write(): Promise<string> {
  if (format.value === "postman") return JSON.stringify(toPostman(props.collection), null, 2);
  const spec = toOpenApi(props.collection, seen);
  return format.value === "yaml" ? toYaml(spec) : JSON.stringify(spec, null, 2);
}
async function save(): Promise<void> {
  const name = props.collection.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "api";
  const path = await pickSaveFile(`${name}.${FORMATS.find((f) => f.id === format.value)?.ending}`);
  if (!path) return;
  if (await toastOnError("The file was not written", async () => writeFile(path, await write()))) {
    useToast().success("Exported", path);
    emit("close");
  }
}
</script>

<template>
  <DialogFrame open :title="`Export ${collection.name}`" @update:open="emit('close')">
    <div role="radiogroup" aria-label="Format" class="divide-y border">
      <label v-for="f in FORMATS" :key="f.id" class="flex cursor-pointer items-center gap-3 px-4 py-3" :class="format === f.id && 'bg-selected'"><input v-model="format" type="radio" name="format" :value="f.id" class="accent-[hsl(var(--brand))]" /><span><span class="block text-[14px] font-medium">{{ f.name }}</span><span class="block text-[13px] text-muted-foreground">{{ f.note }}</span></span></label>
    </div>
    <p class="mt-3 text-[13px] text-muted-foreground">Passwords, tokens and secret variables are left out.<template v-if="format !== 'postman'">{{ " " }}{{ learnt ? `The answers of ${learnt === 1 ? "the request" : `the ${learnt} requests`} sent since the app was opened are described too.` : "Send the requests first, and their answers are described too." }}</template></p>
    <template #footer-start><CopyButton :value="write" big /></template>
    <template #footer><Button variant="outline" @click="emit('close')">Cancel</Button><Button data-testid="export-save" @click="save">Save the file</Button></template>
  </DialogFrame>
</template>
