<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import type { IpcError } from "@/ipc/client";

import { vaultGenerate, type Generated } from "../api";
import { COUNT, LENGTH, theRecipe, useRecipe } from "../recipe";
import RangeInput from "./RangeInput.vue";
import SecretText from "./SecretText.vue";

/**
 * Makes passwords, in Rust. Every change of the recipe makes a new one; the
 * choices are remembered, the passwords are not.
 */
const props = defineProps<{ compact?: boolean }>();
const emit = defineEmits<{ made: [Generated] }>();

const recipe = useRecipe();
const made = ref<Generated | null>(null);
const problem = ref("");
let turn = 0;

async function make(): Promise<void> {
  const mine = ++turn;
  try {
    const next = await vaultGenerate({ ...theRecipe(recipe) });
    if (mine !== turn) return;
    made.value = next;
    problem.value = "";
    emit("made", next);
  } catch (e) {
    if (mine !== turn) return;
    problem.value = (e as IpcError).message;
  }
}

watch(recipe, () => void make(), { immediate: true });

const SETS = [
  { key: "lowercase", label: "Lowercase", sample: "a–z" },
  { key: "uppercase", label: "Uppercase", sample: "A–Z" },
  { key: "digits", label: "Digits", sample: "0–9" },
  { key: "symbols", label: "Symbols", sample: "!@#$" },
] as const;

/** The last set left on cannot be turned off: there would be nothing to use. */
const last = computed(() => {
  const on = SETS.filter((set) => recipe.characters[set.key]);
  return on.length === 1 ? on[0].key : null;
});

const SEPARATORS = [
  { value: "-", label: "Hyphens" },
  { value: " ", label: "Spaces" },
  { value: ".", label: "Full stops" },
  { value: "_", label: "Underscores" },
] as const;

/** What the strength means. */
const verdict = computed(() => {
  const bits = made.value?.bits ?? 0;
  if (bits < 50) return { text: "Too easy to guess", tone: "text-destructive" };
  if (bits < 70) return { text: "Fine behind a login page", tone: "text-warning" };
  if (bits < 100) return { text: "Out of reach of guessing", tone: "text-success" };
  return { text: "Far out of reach of guessing", tone: "text-success" };
});

defineExpose({ make });
</script>

<template>
  <div data-testid="generator">
    <div class="flex items-center gap-2 border bg-muted px-3.5 py-3" :class="props.compact ? 'min-h-[76px]' : 'min-h-[104px]'">
      <p v-if="problem" role="alert" class="min-w-0 flex-1 text-[13px] text-destructive">{{ problem }}</p>
      <p v-else class="min-w-0 flex-1 leading-relaxed" :class="props.compact ? 'text-[14px]' : 'text-[19px]'" aria-live="polite">
        <SecretText :text="made?.password ?? ''" />
      </p>
      <Button variant="ghost" size="icon" class="size-8" aria-label="Make another one" title="Make another one" @click="make">
        <RefreshCw />
      </Button>
    </div>
    <p class="mt-2 text-xs text-muted-foreground">
      <span :class="verdict.tone" class="font-medium">{{ verdict.text }}</span>
      <span v-if="made"> · {{ Math.floor(made.bits) }} bits</span>
    </p>

    <SegmentedControl
      v-model="recipe.kind"
      class="mt-4 w-full [&>button]:flex-1"
      variant="plain"
      size="md"
      aria-label="Made of"
      :options="[
        { value: 'characters', label: 'Characters' },
        { value: 'words', label: 'Words' },
      ]"
    />

    <template v-if="recipe.kind === 'characters'">
      <label class="mt-4 flex items-center gap-3 text-[13px]">
        <span class="w-20 shrink-0">Length</span>
        <RangeInput v-model="recipe.characters.length" :min="LENGTH.min" :max="LENGTH.max" />
        <span class="w-6 text-right font-mono tabular-nums">{{ recipe.characters.length }}</span>
      </label>
      <ul class="mt-3 grid grid-cols-2 gap-x-6">
        <li v-for="set in SETS" :key="set.key">
          <label class="flex h-9 items-center gap-2 text-[13px]">
            <span class="min-w-0 flex-1"
              >{{ set.label }} <span class="ml-1 font-mono text-xs text-faint">{{ set.sample }}</span></span
            >
            <Switch v-model="recipe.characters[set.key]" :disabled="last === set.key" :aria-label="set.label" />
          </label>
        </li>
      </ul>
      <label class="flex h-9 items-center gap-2 border-t pt-1 text-[13px]">
        <span class="min-w-0 flex-1">Leave out look-alikes <span class="ml-1 font-mono text-xs text-faint">l 1 I O 0</span></span>
        <Switch v-model="recipe.characters.readable" aria-label="Leave out look-alikes" />
      </label>
    </template>

    <template v-else>
      <label class="mt-4 flex items-center gap-3 text-[13px]">
        <span class="w-20 shrink-0">Words</span>
        <RangeInput v-model="recipe.words.count" :min="COUNT.min" :max="COUNT.max" />
        <span class="w-6 text-right font-mono tabular-nums">{{ recipe.words.count }}</span>
      </label>
      <label class="mt-3 flex h-9 items-center gap-2 text-[13px]">
        <span class="min-w-0 flex-1">Between words</span>
        <Select v-model="recipe.words.separator" class="w-36 text-[13px]" aria-label="Between words" :options="SEPARATORS" />
      </label>
      <label class="flex h-9 items-center gap-2 text-[13px]">
        <span class="min-w-0 flex-1">Capital letters</span>
        <Switch v-model="recipe.words.capitalize" aria-label="Capital letters" />
      </label>
      <label class="flex h-9 items-center gap-2 text-[13px]">
        <span class="min-w-0 flex-1">Add a digit</span>
        <Switch v-model="recipe.words.digit" aria-label="Add a digit" />
      </label>
    </template>
  </div>
</template>
