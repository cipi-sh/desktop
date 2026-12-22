<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Archive, ArrowDown, Copy, SquareTerminal, TriangleAlert } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";

import type { Action, Repository } from "../api";
import { copyText, openTerminal } from "../lib/open";
import type { Repo } from "../useRepo";
import IdentityDialog from "./IdentityDialog.vue";

/** What did not work, said in full, with the ways out there are. */
const props = defineProps<{ repo: Repo; repository: Repository }>();

const failure = computed(() => props.repo.failure.value);
const identity = ref(false);
watch(failure, (now) => {
  if (now?.problem.code === "identity") identity.value = true;
});
const open = computed(() => failure.value !== null && failure.value.problem.code !== "identity");

function close(): void {
  props.repo.failure.value = null;
}

const TITLES: Partial<Record<Action["do"], string>> = {
  commit: "The commit was not made",
  push: "The push did not go through",
  pull: "The pull did not go through",
  fetch: "The fetch did not go through",
  switch: "The branch was not switched",
  merge: "The merge did not start",
  promote: "The branch was not promoted",
  delete_branch: "The branch was not deleted",
  continue: "Git cannot go on yet",
};
const title = computed(() => {
  switch (failure.value?.problem.code) {
    case "in_the_way":
      return "Your changes are in the way";
    case "behind":
      return "There are new commits to pull";
    case "not_merged":
      return "This branch has work of its own";
    case "secret":
    case "environment_file":
      return "This looks like a secret";
    case "credentials":
      return "Git is not signed in";
    default:
      return (failure.value && TITLES[failure.value.action.do]) || "Git did not do this";
  }
});

/** The first line is the sentence; more lines are output, shown as such. */
const said = computed(() => {
  const { problem } = failure.value ?? {};
  if (!problem) return { message: "", output: "" };
  if (problem.detail) return { message: problem.message, output: problem.detail };
  return problem.message.includes("\n")
    ? { message: "Git, or one of the hooks of this repository, answered:", output: problem.message }
    : { message: problem.message, output: "" };
});

interface Way {
  label: string;
  icon?: typeof Archive;
  actions: Action[];
  danger?: boolean;
}

/** What gets past the problem. Several steps run one after the other. */
const way = computed((): Way | null => {
  const now = failure.value;
  if (!now) return null;
  const { action, problem } = now;
  if (problem.code === "in_the_way" && action.do === "switch") {
    return { label: "Stash them and switch", icon: Archive, actions: [{ ...action, stash: true }] };
  }
  if (problem.code === "in_the_way" && action.do !== "stash_apply") {
    return { label: "Stash them and try again", icon: Archive, actions: [{ do: "stash", message: "Put aside for later" }, action] };
  }
  if (problem.code === "behind") return { label: "Pull, then push", icon: ArrowDown, actions: [{ do: "pull" }, { do: "push" }] };
  if (problem.code === "not_merged" && action.do === "delete_branch") {
    return { label: "Delete it anyway", actions: [{ ...action, force: true }], danger: true };
  }
  if ((problem.code === "secret" || problem.code === "environment_file") && action.do === "commit") {
    return { label: "Commit it anyway", actions: [{ ...action, anyway: true }], danger: true };
  }
  return null;
});

async function take(): Promise<void> {
  const actions = way.value?.actions ?? [];
  const committed = failure.value?.action.do === "commit";
  close();
  for (const action of actions) {
    const outcome = await props.repo.act(action);
    if (!outcome || outcome.conflicts) return;
  }
  if (committed) Object.assign(props.repo.draft, { subject: "", body: "", amend: false });
}

const needsTerminal = computed(() => ["credentials", "host_key", "locked"].includes(failure.value?.problem.code ?? ""));

async function identified(): Promise<void> {
  const again = failure.value?.action;
  close();
  if (!again || !(await props.repo.act(again))) return;
  if (again.do === "commit") Object.assign(props.repo.draft, { subject: "", body: "", amend: false });
}
</script>

<template>
  <DialogFrame :open="open" :title="title" width="lg" @update:open="close">
    <div class="flex gap-3 text-[13px] leading-relaxed">
      <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <p class="min-w-0 flex-1">{{ said.message }}</p>
    </div>
    <pre
      v-if="said.output"
      class="terminal selectable mt-4 max-h-64 overflow-auto whitespace-pre-wrap p-4 [overflow-wrap:anywhere]"
      data-testid="failure-output"
      >{{ said.output }}</pre
    >
    <template #footer-start>
      <Button v-if="said.output" variant="ghost" size="sm" @click="copyText(said.output, 'Output')"><Copy /> Copy</Button>
    </template>
    <template #footer>
      <Button v-if="needsTerminal" variant="outline" @click="openTerminal(repository)">
        <SquareTerminal /> Open a terminal
      </Button>
      <Button variant="outline" @click="close">{{ way ? "Cancel" : "Close" }}</Button>
      <Button v-if="way" :variant="way.danger ? 'destructive' : 'default'" data-testid="way-out" @click="take">
        <component :is="way.icon" v-if="way.icon" /> {{ way.label }}
      </Button>
    </template>
  </DialogFrame>
  <IdentityDialog v-model:open="identity" :repo="repo" @done="identified" @cancel="close" />
</template>
