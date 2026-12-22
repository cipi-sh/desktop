<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultSetPassword, vaultStrength, type Strength } from "../api";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import SecretInput from "./SecretInput.vue";
import StrengthMark from "./StrengthMark.vue";

/** Sets, changes or removes the master password, and says what that means. */
const props = defineProps<{ open: boolean; mode: "set" | "change" | "remove" }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const MIN = 8;

const id = useId();
const toast = useToast();
const { refresh } = useVault();

const current = ref("");
const password = ref("");
const again = ref("");
const understood = ref(false);
const strength = ref<Strength | null>(null);
const failure = ref("");
const wrong = ref(false);
const busy = ref(false);

function clear(): void {
  current.value = password.value = again.value = failure.value = "";
  understood.value = wrong.value = false;
}
watch(() => props.open, clear);

let turn = 0;
watch(password, async (typed) => {
  const mine = ++turn;
  const next = typed ? await vaultStrength(typed, []).catch(() => null) : null;
  if (mine === turn) strength.value = next;
});

const short = computed(() => password.value.length > 0 && [...password.value].length < MIN);
const differs = computed(() => again.value.length > 0 && !password.value.startsWith(again.value));
const ready = computed(() => {
  if (props.mode === "remove") return !!current.value;
  const chosen = [...password.value].length >= MIN && password.value === again.value;
  return chosen && (props.mode === "set" ? understood.value : !!current.value);
});

const TEXT = {
  set: { title: "Set a master password", action: "Set the password", done: "Master password set" },
  change: { title: "Change the master password", action: "Change the password", done: "Master password changed" },
  remove: { title: "Remove the master password", action: "Remove the password", done: "Master password removed" },
};

async function submit(): Promise<void> {
  if (!ready.value || busy.value) return;
  busy.value = true;
  failure.value = "";
  wrong.value = false;
  try {
    await vaultSetPassword(
      props.mode === "set" ? null : current.value,
      props.mode === "remove" ? null : password.value,
    );
    await refresh();
    toast.success(TEXT[props.mode].done);
    emit("update:open", false);
  } catch (e) {
    const { code, message } = e as IpcError;
    wrong.value = code === "wrong_password";
    failure.value = wrong.value ? "This is not the current master password." : message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame :open="open" :title="TEXT[mode].title" width="md" :locked="busy" @update:open="emit('update:open', $event)">
    <form :id="`${id}-form`" class="space-y-4" data-testid="master-password" @submit.prevent="submit">
      <p class="text-[13.5px] leading-relaxed text-muted-foreground">
        <template v-if="mode === 'remove'">
          The vault will open by itself for whoever uses your account on this computer, and it will not lock any more.
        </template>
        <template v-else-if="mode === 'change'">
          From now on only the new one opens the vault. Backups keep the passphrase they were made with.
        </template>
        <template v-else>
          Cipi will ask for it when it starts and after the vault locked. Choose a sentence you will not forget: a few
          words are stronger than a short jumble.
        </template>
      </p>
      <EditorField v-if="mode !== 'set'" label="Current master password" :for="`${id}-current`" :error="wrong ? failure : undefined">
        <SecretInput :id="`${id}-current`" v-model="current" label="current password" :invalid="wrong" autofocus />
      </EditorField>
      <template v-if="mode !== 'remove'">
        <EditorField
          label="New master password"
          :for="`${id}-new`"
          :hint="short ? `At least ${MIN} characters.` : undefined"
        >
          <template #aside><StrengthMark v-if="strength" :strength="strength" /></template>
          <SecretInput :id="`${id}-new`" v-model="password" label="new password" />
        </EditorField>
        <EditorField label="Type it again" :for="`${id}-again`" :error="differs ? 'This is not the same.' : undefined">
          <SecretInput :id="`${id}-again`" v-model="again" label="repeated password" :invalid="differs" />
        </EditorField>
      </template>
      <label v-if="mode === 'set'" class="flex cursor-pointer items-start gap-2.5 border border-warning/40 bg-warning/10 px-3 py-2.5">
        <input v-model="understood" type="checkbox" class="mt-0.5 size-4 accent-brand" data-testid="understood" />
        <span class="text-[13px] leading-relaxed">
          If I forget it, <strong class="font-semibold">everything in the vault is lost</strong>. Nobody can reset it, not
          even the people who make Cipi.
        </span>
      </label>
      <InfoBanner v-if="failure && !wrong" variant="destructive">{{ failure }}</InfoBanner>
    </form>
    <template #footer>
      <Button variant="outline" :disabled="busy" @click="emit('update:open', false)">Cancel</Button>
      <Button
        type="submit"
        :form="`${id}-form`"
        :variant="mode === 'remove' ? 'destructive' : 'default'"
        :disabled="!ready || busy"
      >
        <Spinner v-if="busy" class="!size-3.5" /> {{ TEXT[mode].action }}
      </Button>
    </template>
  </DialogFrame>
</template>
