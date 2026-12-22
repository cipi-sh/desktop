<script setup lang="ts">
import { ArrowDown, ArrowUp, Ellipsis, Folder, Pencil, Plus, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";

import NavLink from "@/components/NavLink.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { isMac } from "@/lib/shortcuts/platform";

import { vaultOrderProjects, vaultSaveProject, type Project } from "../api";
import { projectToRename } from "../projects";
import { useVault } from "../useVault";
import RemoveProjectDialog from "./RemoveProjectDialog.vue";

/**
 * The projects in the sidebar: made, renamed and ordered in place. A row is
 * dragged to its place, or moved with Alt and the arrows.
 */
const router = useRouter();
const toast = useToast();
const { projects, items, refresh } = useVault();

const counts = computed(() => {
  const out = new Map<string, number>();
  for (const item of items.value) if (item.project_id) out.set(item.project_id, (out.get(item.project_id) ?? 0) + 1);
  return out;
});

/** The project being named: its id, or "" for a new one. */
const naming = ref<string | null>(null);
const name = ref("");
const input = ref<HTMLInputElement[] | HTMLInputElement | null>(null);

async function startNaming(project: Project | null): Promise<void> {
  naming.value = project?.id ?? "";
  name.value = project?.name ?? "";
  await nextTick();
  const el = Array.isArray(input.value) ? input.value[0] : input.value;
  el?.focus();
  el?.select();
}

watch(projectToRename, (id) => {
  const project = projects.value.find((p) => p.id === id);
  projectToRename.value = null;
  if (project) void startNaming(project);
});

async function finishNaming(): Promise<void> {
  const id = naming.value;
  if (id === null) return;
  naming.value = null;
  const next = name.value.trim();
  const project = projects.value.find((p) => p.id === id);
  if (!next || next === project?.name) return;
  try {
    const saved = await vaultSaveProject({ id: id || null, name: next, notes: project?.notes ?? "" });
    await refresh();
    if (!id) await router.push(`/vault/projects/${saved}`);
  } catch (e) {
    toast.error(id ? "Couldn't rename the project" : "Couldn't make the project", (e as IpcError).message);
  }
}

/** The order while a row is dragged, before it is saved. */
const dragged = ref<string[] | null>(null);
const dragging = ref<string | null>(null);
const list = ref<HTMLElement | null>(null);
const ordered = computed(() => {
  if (!dragged.value) return projects.value;
  const byId = new Map(projects.value.map((p) => [p.id, p]));
  return dragged.value.flatMap((id) => byId.get(id) ?? []);
});

async function saveOrder(ids: string[]): Promise<void> {
  try {
    await vaultOrderProjects(ids);
    await refresh();
  } catch (e) {
    toast.error("Couldn't change the order", (e as IpcError).message);
  } finally {
    dragged.value = null;
  }
}

function placed(ids: readonly string[], id: string, at: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(Math.min(rest.length, Math.max(0, at)), 0, id);
  return rest;
}

async function moveBy(id: string, by: number): Promise<void> {
  const ids = projects.value.map((p) => p.id);
  const next = placed(ids, id, ids.indexOf(id) + by);
  if (next.join() === ids.join()) return;
  dragged.value = next;
  await saveOrder(next);
  await nextTick();
  const rows = list.value?.querySelectorAll<HTMLElement>("[data-project]") ?? [];
  [...rows].find((row) => row.dataset.project === id)?.querySelector("a")?.focus();
}

const DRAG_AFTER = 5;
function onPointerDown(event: PointerEvent, id: string): void {
  const row = event.currentTarget as HTMLElement;
  if (event.button !== 0 || (event.target as HTMLElement).closest("button, input")) return;
  const startY = event.clientY;
  const top = list.value?.getBoundingClientRect().top ?? 0;
  const height = row.getBoundingClientRect().height || 34;

  function onMove(moved: PointerEvent): void {
    if (dragging.value === null && Math.abs(moved.clientY - startY) < DRAG_AFTER) return;
    dragging.value = id;
    const ids = dragged.value ?? projects.value.map((p) => p.id);
    dragged.value = placed(ids, id, Math.floor((moved.clientY - top) / height));
  }
  function stop(save: boolean): void {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onEscape, true);
    if (dragging.value === null) return;
    const ids = dragged.value;
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, true));
    dragging.value = null;
    if (save && ids && ids.join() !== projects.value.map((p) => p.id).join()) void saveOrder(ids);
    else dragged.value = null;
  }
  const swallow = (click: Event): void => {
    click.preventDefault();
    click.stopPropagation();
  };
  const onUp = (): void => stop(true);
  const onCancel = (): void => stop(false);
  const onEscape = (key: KeyboardEvent): void => {
    if (key.key !== "Escape") return;
    key.stopPropagation();
    stop(false);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onEscape, true);
}

function onKeydown(event: KeyboardEvent, project: Project): void {
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    event.stopPropagation();
    void moveBy(project.id, event.key === "ArrowUp" ? -1 : 1);
  } else if (event.key === "F2") {
    event.preventDefault();
    void startNaming(project);
  }
}

const alt = isMac() ? "⌥" : "Alt+";
const removing = ref<Project | null>(null);
const removeOpen = ref(false);
function remove(project: Project): void {
  removing.value = project;
  removeOpen.value = true;
}
</script>

<template>
  <div data-testid="projects-nav">
    <div class="flex h-[42px] items-end gap-2 pb-1 pl-5 pr-3">
      <p class="eyebrow min-w-0 flex-1 truncate pb-0.5">Projects</p>
      <button
        type="button"
        class="grid size-6 place-items-center text-muted-foreground hover:text-foreground"
        aria-label="New project"
        title="New project"
        data-testid="new-project"
        @click="startNaming(null)"
      >
        <Plus class="size-4" />
      </button>
    </div>
    <p v-if="!projects.length && naming === null" class="px-5 pb-1 text-xs leading-relaxed text-muted-foreground">
      A project keeps the passwords, servers and databases of one job together.
    </p>
    <ul ref="list">
      <li
        v-for="project in ordered"
        :key="project.id"
        class="group relative"
        :class="dragging === project.id && 'z-10 bg-secondary outline outline-1 outline-input'"
        :data-project="project.id"
        @pointerdown="onPointerDown($event, project.id)"
        @keydown="onKeydown($event, project)"
      >
        <form v-if="naming === project.id" class="px-3 py-0.5" @submit.prevent="finishNaming">
          <input
            ref="input"
            v-model="name"
            class="h-[30px] w-full border border-ring bg-background px-2 text-[13.5px] outline-none"
            aria-label="Name of the project"
            @blur="finishNaming"
            @keydown.esc.stop.prevent="naming = null"
          />
        </form>
        <template v-else>
          <NavLink
            :to="`/vault/projects/${project.id}`"
            :label="project.name"
            :icon="Folder"
            :count="counts.get(project.id)"
            draggable="false"
          />
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                class="absolute right-2 top-[5px] grid size-6 place-items-center text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                :aria-label="`Actions for ${project.name}`"
              >
                <Ellipsis class="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="w-48" @close-auto-focus="naming !== null && $event.preventDefault()">
              <DropdownMenuItem @select="startNaming(project)">
                <Pencil class="size-4 text-muted-foreground" /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem :disabled="projects[0]?.id === project.id" @select="moveBy(project.id, -1)">
                <ArrowUp class="size-4 text-muted-foreground" /> Move up
                <kbd class="ml-auto font-sans text-xs text-faint">{{ alt }}↑</kbd>
              </DropdownMenuItem>
              <DropdownMenuItem
                :disabled="projects[projects.length - 1]?.id === project.id"
                @select="moveBy(project.id, 1)"
              >
                <ArrowDown class="size-4 text-muted-foreground" /> Move down
                <kbd class="ml-auto font-sans text-xs text-faint">{{ alt }}↓</kbd>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem class="text-destructive focus:text-destructive" @select="remove(project)">
                <Trash2 class="size-4" /> Delete…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </template>
      </li>
      <li v-if="naming === ''">
        <form class="px-3 py-0.5" @submit.prevent="finishNaming">
          <input
            ref="input"
            v-model="name"
            class="h-[30px] w-full border border-ring bg-background px-2 text-[13.5px] outline-none placeholder:text-faint"
            placeholder="Name of the project"
            aria-label="Name of the project"
            data-testid="project-name"
            @blur="finishNaming"
            @keydown.esc.stop.prevent="naming = null"
          />
        </form>
      </li>
    </ul>
    <RemoveProjectDialog v-model:open="removeOpen" :project="removing" />
  </div>
</template>

<style scoped>
/* The menu's button takes the place of the count. */
li:is(:hover, :focus-within, :has([data-state="open"])) :deep([data-testid="nav-count"]) {
  visibility: hidden;
}
li:is(:hover, :focus-within, :has([data-state="open"])) :deep(a) {
  padding-right: 36px;
}
</style>
