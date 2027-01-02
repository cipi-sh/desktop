<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { computed, onMounted, reactive, ref, watch } from "vue";

import CopyText from "@/areas/servers/ui/CopyText.vue";
import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { formattersOf, type Formatter } from "../api";
import { choose, chosen, FORMAT_GROUPS, formatOnSave, leftAlone, OPTIONS, PRESETS, type FormatGroup, type Option } from "./formatting";

/** What lays out each language, and when. With a site, also what its project
 *  has and wants. */
const props = defineProps<{ site?: string; start?: string }>();

const toast = useToast();
const found = ref<Formatter[] | null>(null);
const open = reactive(new Set<string>(props.start ? [props.start] : []));
async function look(): Promise<void> {
  found.value = await formattersOf(props.site ?? null).catch((e: IpcError) => (toast.error("Couldn't look for the tools", e.message), []));
}
onMounted(look);
watch(() => props.site, look);

const toolsOf = (group: FormatGroup): Formatter[] => (found.value ?? []).filter((t) => t.languages.some((l) => group.of.includes(l)));
/** What is used: the one that was chosen, or the first that is there. */
const used = (group: FormatGroup): Formatter | undefined => {
  const all = toolsOf(group);
  const { tool } = chosen(group.id);
  return tool ? all.find((t) => t.id === tool) : all.find((t) => t.place && t.id !== "gofumpt");
};
const EACH = "The one each project has";
const ofProjects = (group: FormatGroup): boolean => toolsOf(group).some((t) => /^(composer|npm|pip) /.test(t.install));
function state(group: FormatGroup): string {
  if (!found.value) return "";
  const tool = used(group);
  if (tool?.place === "project") return `${tool.name}, of this project${tool.config ? `, with ${tool.config}` : ""}`;
  if (tool?.place) return `${tool.name}, on this computer`;
  if (!props.site && !tool?.place && ofProjects(group)) return EACH;
  return tool ? `${tool.name} is missing` : "Nothing found";
}
const missing = (group: FormatGroup): string => {
  if (!found.value || state(group) === EACH) return "";
  const tool = used(group);
  if (tool?.place) return "";
  return (tool ?? toolsOf(group).find((t) => t.install))?.install ?? "";
};
const choices = (group: FormatGroup): { value: string; label: string }[] => [
  { value: "", label: "The first one found" },
  ...toolsOf(group).map((t) => ({ value: t.id, label: t.place || !props.site ? t.name : `${t.name} (missing)` })),
];
const optionsOf = (group: FormatGroup): Option[] => {
  const tool = used(group) ?? toolsOf(group)[0];
  return tool ? (OPTIONS[tool.id] ?? []) : [];
};
const presetsOf = (group: FormatGroup): { value: string; label: string }[] => [{ value: "", label: "The usual of the tool" }, ...(PRESETS[(used(group) ?? toolsOf(group)[0])?.id ?? ""] ?? [])];
const shown = computed(() => FORMAT_GROUPS.map((group) => ({ group, now: chosen(group.id) })));

const INDENTS = [{ value: "", label: "The usual of the tool" }, { value: "tabs", label: "Tabs" }, { value: "2", label: "2 spaces" }, { value: "4", label: "4 spaces" }, { value: "8", label: "8 spaces" }];
const indentOf = (of: { tabs: boolean | null; size: number | null }): string => (of.tabs ? "tabs" : of.size ? String(of.size) : "");
const setIndent = (id: string, value: string): void => choose(id, value === "tabs" ? { tabs: true, size: null } : value ? { tabs: false, size: Number(value) } : { tabs: null, size: null });
const YES = [{ value: "", label: "The usual of the tool" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const yes = (of: boolean | null): string => (of === null ? "" : of ? "yes" : "no");
const asked = (value: string): boolean | null => (value ? value === "yes" : null);
const width = (event: Event): number | null => {
  const wanted = Math.round(Number((event.target as HTMLInputElement).value));
  return wanted >= 40 && wanted <= 400 ? wanted : null;
};
const here = computed({
  get: () => !leftAlone.value.includes(props.site ?? ""),
  set: (on) => (leftAlone.value = on ? leftAlone.value.filter((s) => s !== props.site) : [...leftAlone.value, props.site ?? ""]),
});
const FIELD = "flex items-center justify-between gap-4 text-[13px]";
</script>

<template>
  <div class="space-y-6" data-testid="format-settings">
    <SettingsGroup label="When a file is saved">
      <SettingRow data-setting="format-on-save" label="Lay out the code">
        <template #description>Of the languages that are on below. Undo takes it back.</template>
        <template #control><Switch v-model="formatOnSave" aria-label="Lay out the code when a file is saved" data-testid="format-all" /></template>
      </SettingRow>
      <SettingRow v-if="site" :label="`Also in ${site}`">
        <template #description>Turn it off for a project that is laid out in its own way.</template>
        <template #control><Switch v-model="here" :disabled="!formatOnSave" :aria-label="`Lay out the code of ${site}`" /></template>
      </SettingRow>
    </SettingsGroup>

    <SettingsGroup label="Languages" note="What the project says, in a file like .prettierrc or pint.json, comes first">
      <div v-for="{ group, now } in shown" :key="group.id" :data-testid="`format-${group.id}`">
        <div class="flex min-h-[50px] items-center gap-3 py-1.5 pl-3 pr-[18px]">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" :aria-expanded="open.has(group.id)" @click="open.has(group.id) ? open.delete(group.id) : open.add(group.id)">
            <ChevronRight class="size-3.5 shrink-0 text-faint transition-transform" :class="open.has(group.id) && 'rotate-90'" />
            <span class="min-w-0"><span class="block text-[13.5px] font-semibold">{{ group.title }}</span><span class="block truncate text-[12.5px] text-muted-foreground">{{ state(group) }}</span></span>
          </button>
          <Switch :model-value="now.save && formatOnSave" :disabled="!formatOnSave" :aria-label="`Lay out ${group.title} when it is saved`" @update:model-value="choose(group.id, { save: $event })" />
        </div>
        <div v-if="open.has(group.id)" class="flex flex-col gap-2.5 border-t bg-muted/40 py-3.5 pl-[34px] pr-[18px]">
          <p v-if="missing(group)" class="flex flex-wrap items-center gap-2 text-[13px]"><span class="text-muted-foreground">Add it with</span><CopyText :value="missing(group)" /></p>
          <p v-else-if="group.id === 'go' && found && !used(group)" class="text-[13px] text-muted-foreground">gofmt comes with Go. You can install it from Tools.</p>
          <label v-if="toolsOf(group).length > 1" :class="FIELD">Tool<Select class="w-56" :model-value="now.tool" :options="choices(group)" :aria-label="`Tool for ${group.title}`" @update:model-value="choose(group.id, { tool: $event })" /></label>
          <template v-for="option in optionsOf(group)" :key="option">
            <label v-if="option === 'size'" :class="FIELD">Indent<Select class="w-56" :model-value="indentOf(now)" :options="INDENTS" aria-label="Indent" @update:model-value="setIndent(group.id, $event)" /></label>
            <label v-else-if="option === 'width'" :class="FIELD">Longest line<input type="number" min="40" max="400" class="h-8 w-56 border border-input bg-background px-2.5 text-sm" placeholder="The usual of the tool" :value="now.width ?? ''" @change="choose(group.id, { width: width($event) })" /></label>
            <label v-else-if="option === 'singleQuotes'" :class="FIELD">Single quotes<Select class="w-56" :model-value="yes(now.singleQuotes)" :options="YES" aria-label="Single quotes" @update:model-value="choose(group.id, { singleQuotes: asked($event) })" /></label>
            <label v-else-if="option === 'semicolons'" :class="FIELD">Semicolons<Select class="w-56" :model-value="yes(now.semicolons)" :options="YES" aria-label="Semicolons" @update:model-value="choose(group.id, { semicolons: asked($event) })" /></label>
            <label v-else-if="option === 'preset'" :class="FIELD">Rules<Select class="w-56" :model-value="now.preset" :options="presetsOf(group)" aria-label="Rules" @update:model-value="choose(group.id, { preset: $event })" /></label>
          </template>
          <p v-if="used(group)?.config" class="text-[12.5px] text-muted-foreground">This project has its own in {{ used(group)?.config }}, so these are not used in it.</p>
        </div>
      </div>
    </SettingsGroup>
  </div>
</template>
