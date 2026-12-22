<script setup lang="ts">
import { ListTree, Plus } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";

import Section from "../../../../ui/Section.vue";
import RuleEditor from "./RuleEditor.vue";
import { countRules, idsOf, ruleAt, siblings, type Place, type Rule, type Source } from "./rules";
import RuleTree from "./RuleTree.vue";

/** What is changed in the app's pages: the rules on one side, the chosen one on the other. */
const props = defineProps<{ source: Source }>();
const emit = defineEmits<{ edit: [(source: Source) => void]; broken: [boolean] }>();

const chosen = ref<Place | null>(props.source.rules?.length ? [0] : null);
const editor = ref<HTMLElement | null>(null);
const open = computed(() => (chosen.value && ruleAt(props.source.rules, chosen.value) ? chosen.value : null));
const rule = computed(() => (open.value ? ruleAt(props.source.rules, open.value) : null));

const last = (place: Place): number => place[place.length - 1];
async function choose(place: Place | null, focus = false): Promise<void> {
  chosen.value = place;
  emit("broken", false);
  await nextTick();
  if (place && editor.value && window.innerWidth < 1104) editor.value.scrollIntoView?.({ block: "nearest" });
  if (focus) editor.value?.querySelector<HTMLInputElement>("input")?.focus();
}
/** At the end of the list, or inside a rule. */
function add(inside: Place = [], copy: Rule = {}): void {
  let place: Place = [];
  emit("edit", (source) => {
    const list = siblings(source, [...inside, 0]);
    list.push(copy);
    place = [...inside, list.length - 1];
  });
  void choose(place, true);
}
const duplicate = (place: Place): void => add(place.slice(0, -1), JSON.parse(JSON.stringify({ ...ruleAt(props.source.rules, place), id: undefined })) as Rule);
function move(place: Place, by: number): void {
  emit("edit", (source) => {
    const list = siblings(source, place);
    list.splice(last(place) + by, 0, ...list.splice(last(place), 1));
  });
  void choose([...place.slice(0, -1), last(place) + by]);
}
function remove(place: Place): void {
  emit("edit", (source) => void siblings(source, place).splice(last(place), 1));
  void choose(props.source.rules?.length ? [0] : null);
}
const toggle = (place: Place, on: boolean): void =>
  emit("edit", (source) => {
    const one = siblings(source, place)[last(place)];
    if (on) delete one.enabled;
    else one.enabled = false;
  });
const change = (next: Rule): void => {
  const place = open.value;
  if (place) emit("edit", (source) => void siblings(source, place).splice(last(place), 1, next));
};
</script>

<template>
  <Section title="Page rules" description="What nginx changes in a page before a visitor gets it. In order; a later or inner rule wins." :count="countRules(source.rules)" flush>
    <template #actions><Button variant="outline" size="sm" @click="add()"><Plus /> Add rule</Button></template>
    <EmptyState v-if="!source.rules?.length" :icon="ListTree" title="No rule yet" description="The pages are the app's own. A rule sets a title, a header or a text, or changes an element, on the pages you name.">
      <template #action><Button variant="outline" size="sm" @click="add()">Write the first rule</Button></template>
    </EmptyState>
    <div v-else class="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <RuleTree class="min-w-0 max-lg:border-b lg:border-r" :rules="source.rules" :open="open" @open="choose" @add="add" @copy="duplicate" @move="move" @remove="remove" @toggle="toggle" />
      <div ref="editor" class="min-w-0">
        <RuleEditor v-if="rule && open" :key="open.join()" :rule="rule" :ids="idsOf(source.rules)" @change="change" @broken="emit('broken', $event)" />
        <p v-else class="grid h-full place-items-center p-8 text-[13px] text-muted-foreground">Choose a rule to change it.</p>
      </div>
    </div>
  </Section>
</template>
