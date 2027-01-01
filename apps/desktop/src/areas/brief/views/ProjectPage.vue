<script setup lang="ts">
import { AppWindow, FolderInput, ListChecks, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Modal from "@/components/ui/Modal.vue";
import Select from "@/components/ui/Select.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { giveBrief, trashBrief } from "../api";
import { useBriefs } from "../store";
import { entryOf, useProject } from "../useProjects";
import Workspace from "../Workspace.vue";

/** The brief of one project, from the list of this area. */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { sites, urlOf, ready } = useSites();
const { briefs, loose, lookLoose, look, tellAssistants } = useBriefs();
const name = computed(() => String(route.params.name ?? ""));
const item = computed(() => String(route.params.item ?? "") || null);
const entry = computed(() => {
  const free = loose.value.find((l) => l.site === name.value);
  return free ? entryOf(free) : (sites.value.find((s) => s.name === name.value) ?? null);
});
const project = useProject(() => name.value, () => entry.value, () => (entry.value && !name.value.startsWith("brief:") ? urlOf(entry.value) : ""));
const settled = ref(false);
onMounted(() => void Promise.allSettled([ready, lookLoose()]).then(() => (settled.value = true)));

const open = (path: string | null): void => void router.push(`/brief/${encodeURIComponent(name.value)}${path ? `/${path}` : ""}`);
const board = (task?: string): void => void router.push({ path: `/tasks/${encodeURIComponent(name.value)}`, query: task ? { task } : {} });

// ── a brief that became a project ──
const giving = ref(false);
const to = ref("");
const free = computed(() => sites.value.filter((s) => !briefs[s.name]?.there).map((s) => ({ value: s.name, label: s.name })));
function ask(): void {
  to.value = free.value[0]?.value ?? "";
  giving.value = true;
}
async function give(): Promise<void> {
  const from = name.value;
  giving.value = false;
  await toastOnError("Couldn't move it", async () => {
    await giveBrief(from, to.value);
    await Promise.all([lookLoose(), look([to.value])]);
    toast.success(`The brief is in ${to.value} now`);
    await router.replace(`/brief/${to.value}`);
  });
}
const going = ref(false);
async function remove(): Promise<void> {
  const id = name.value;
  await toastOnError("Couldn't delete it", async () => {
    if (!project.value?.loose) await tellAssistants(id, false);
    await trashBrief(id);
    await Promise.all([lookLoose(), look([id])]);
    await router.push("/brief");
  });
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="project?.name ?? ''" docs="/guide/brief">
      <template v-if="project" #actions>
        <template v-if="project.loose"><Button variant="outline" size="sm" data-testid="brief-give" @click="ask"><FolderInput />Move it into a site</Button><Button variant="ghost" size="icon" class="size-8" aria-label="Delete the brief" title="Delete the brief" @click="going = true"><Trash2 /></Button></template>
        <Button v-else variant="outline" size="sm" @click="router.push(`/sites/${name}`)"><AppWindow />Open the site's page</Button>
        <Button v-if="project.brief?.there" size="sm" variant="outline" @click="board()"><ListChecks />Tasks</Button>
      </template>
    </PageHeader>
    <Workspace v-if="project" :key="project.id" class="flex-1" :project="project" :item="item" @open="open" @board="board" @gone="going = true" />
    <EmptyState v-else-if="settled" page title="This project is not here any more" description="It was removed, or Cipi is not running."><Button variant="outline" @click="router.push('/brief')">All the briefs</Button></EmptyState>
    <Modal v-model:open="giving" title="Move it into a site">
      <p class="text-[13.5px] leading-relaxed text-muted-foreground">Everything in this brief goes in the folder of the site, in <code>.brief</code>. What was said with the assistant stays here.</p>
      <Select v-if="free.length" v-model="to" class="mt-4 h-10 w-full" :options="free" aria-label="The site" />
      <p v-else class="mt-4 text-[13.5px]">Every site has a brief already. Make a new site first.</p>
      <template #footer><Button variant="ghost" size="sm" @click="giving = false">Cancel</Button><Button size="sm" :disabled="!to" @click="give">Move it</Button></template>
    </Modal>
    <ConfirmDialog v-model:open="going" title="Delete this brief?" confirm-label="Move to the bin" tone="danger" :icon="Trash2" @confirm="remove">Its notes, drawings, documents and tasks go to the bin of this computer. The code is not touched.</ConfirmDialog>
  </div>
</template>
