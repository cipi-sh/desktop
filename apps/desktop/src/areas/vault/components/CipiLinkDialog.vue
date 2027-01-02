<script setup lang="ts">
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";

import type { SshAuth } from "../api";
import {
  askedForLink,
  codeIn,
  leaveCipiLink,
  linkApply,
  linkArrived,
  linkCheck,
  linkClose,
  linkOpen,
  linkPreview,
  pasteCipiLink,
  type LinkChoices,
  type LinkOutcome,
  type LinkPreview,
} from "../cipiLink";
import { plural } from "../lists";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";
import CipiLinkDone from "./CipiLinkDone.vue";
import CipiLinkPreview from "./CipiLinkPreview.vue";
import EditorField from "./EditorField.vue";

/**
 * A link that a Cipi server printed, pasted here or clicked in a browser. Any
 * web page can have one to click, so a click only fills the first field: the
 * vault is not even looked at before the code, and nothing is saved before the
 * preview is confirmed.
 */
type Step = "link" | "vault" | "preview" | "done";
const step = ref<Step>("link");
const link = ref("");
const code = ref("");
const clicked = ref(false);
const busy = ref(false);
const wrongLink = ref("");
const failure = ref("");

const noChoices = (): LinkChoices => ({ project_id: null, environment: "none", taken: {}, sign_in: {} });
const preview = ref<LinkPreview | null>(null);
const choices = ref<LinkChoices>(noChoices());
const outcome = ref<LinkOutcome | null>(null);

function forget(): void {
  step.value = "link";
  link.value = "";
  code.value = "";
  clicked.value = false;
  wrongLink.value = "";
  failure.value = "";
  preview.value = null;
  choices.value = noChoices();
  outcome.value = null;
}

// ── a clicked link ──
/** One that arrives while another is being looked at waits for its turn. */
let next = "";
const codeField = ref<InstanceType<typeof Input> | null>(null);
async function look(): Promise<void> {
  const arrived = await linkArrived().catch(() => null);
  if (!arrived) return;
  if (askedForLink.value && step.value !== "link") next = arrived;
  else await show(arrived);
}
async function show(arrived: string): Promise<void> {
  forget();
  link.value = arrived;
  clicked.value = true;
  pasteCipiLink();
  await check();
  await nextTick();
  codeField.value?.focus();
}
let stop: UnlistenFn | undefined;
onMounted(async () => {
  stop = await listen("cipi-link", () => void look()).catch(() => undefined);
  await look();
});
onUnmounted(() => stop?.());

function close(): void {
  leaveCipiLink();
  void linkClose().catch(() => {});
  const waiting = next;
  next = "";
  forget();
  if (waiting) void show(waiting);
}

// ── the link and its code ──
async function check(): Promise<void> {
  wrongLink.value = link.value.trim() ? await linkCheck(link.value).then(() => "", (e: IpcError) => e.message) : "";
}
function paste(text: string): void {
  link.value = text;
  failure.value = "";
  code.value ||= codeIn(text);
  void check();
}

async function read(): Promise<void> {
  if (busy.value || !link.value.trim() || !code.value.trim()) return;
  busy.value = true;
  failure.value = "";
  try {
    found(await linkOpen(link.value, code.value));
  } catch (e) {
    const { code: why, message } = e as IpcError;
    if (why === "locked") {
      await useVault().refresh();
      step.value = "vault";
    } else failure.value = message;
  } finally {
    busy.value = false;
  }
}
function found(state: LinkPreview): void {
  choices.value.environment = state.environment;
  preview.value = state;
  step.value = "preview";
  link.value = "";
  code.value = "";
}

/** The vault was locked: the link is open, and waits for it. */
const { open } = useVaultLater();
watch([open, step], async ([now, at]) => {
  if (!now || at !== "vault") return;
  try {
    found(await linkPreview(noChoices()));
  } catch (e) {
    failure.value = (e as IpcError).message;
    step.value = "link";
  }
});
/** The vault is read when a link needs it, not because this dialog exists:
 *  the system may ask for a password to open it. */
function useVaultLater(): { open: { readonly value: boolean } } {
  return { open: computed(() => step.value !== "link" && useVault().open.value) };
}

// ── what it would do ──
async function choose(id: string, taken: boolean): Promise<void> {
  choices.value.taken = { ...choices.value.taken, [id]: taken };
  try {
    preview.value = await linkPreview({ ...choices.value, sign_in: {} });
    failure.value = "";
  } catch (e) {
    failure.value = (e as IpcError).message;
  }
}
const count = computed(() => preview.value?.items.filter((i) => i.taken).length ?? 0);
const known = computed(() => preview.value?.items.every((i) => i.action === "nothing") ?? false);
/** The ways in that are not said to the end: a key file without its file. */
const unsaid = computed(() =>
  Object.values(choices.value.sign_in).some((auth) => (auth.method === "key_file" && !auth.path.trim()) || (auth.method === "key" && !auth.key_id)),
);
const ready = computed(() => !unsaid.value && (count.value > 0 || known.value || Boolean(preview.value?.api)));
function signIn(id: string, auth: SshAuth): void {
  choices.value.sign_in = { ...choices.value.sign_in, [id]: auth };
}

async function save(): Promise<void> {
  if (busy.value || !ready.value) return;
  busy.value = true;
  failure.value = "";
  try {
    outcome.value = await linkApply(choices.value);
    await useVault().refresh();
    step.value = "done";
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

const title = computed(() => {
  const { value } = preview;
  if (step.value === "done") return known.value && !outcome.value?.added && !outcome.value?.updated ? "All of it was here already" : "Saved in the vault";
  if (step.value === "preview" && value) return value.kind === "app" ? `The app ${value.name}` : `The server ${value.name}`;
  return "Paste a Cipi link";
});
</script>

<template>
  <DialogFrame :open="askedForLink" :title="title" :width="step === 'preview' ? 'xl' : 'lg'" :locked="busy" @update:open="$event || close()">
    <form v-if="step === 'link'" id="cipi-link" class="space-y-5" data-testid="cipi-link-form" @submit.prevent="read">
      <InfoBanner v-if="clicked">
        A link was opened from another app. Go on only if you expected it: nothing is read or saved until you enter its code.
      </InfoBanner>
      <p v-else class="text-[13.5px] leading-relaxed text-muted-foreground">
        A Cipi server prints one with <code class="font-mono text-foreground">cipi link server</code>, or
        <code class="font-mono text-foreground">cipi link app</code> and the name of an app. It has the SSH connection, the databases and the passwords,
        encrypted.
      </p>
      <EditorField label="Link" for="cipi-link-text" :error="wrongLink">
        <textarea
          id="cipi-link-text"
          :value="link"
          rows="4"
          class="block w-full resize-none break-all rounded-md border border-input bg-background px-2.5 py-2 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          placeholder="cipi://link/1/…"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :autofocus="!clicked"
          :aria-invalid="wrongLink ? true : undefined"
          @input="paste(($event.target as HTMLTextAreaElement).value)"
        />
      </EditorField>
      <EditorField label="Code" for="cipi-link-code" :error="failure">
        <Input
          id="cipi-link-code"
          ref="codeField"
          v-model="code"
          class="font-mono uppercase tracking-wide placeholder:normal-case"
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          :aria-invalid="failure ? true : undefined"
          @update:model-value="failure = ''"
        />
      </EditorField>
      <p class="text-xs leading-relaxed text-muted-foreground">
        The server prints the code under the link, and it is never in it. A link does not expire: who has both has the passwords until they are changed.
      </p>
    </form>

    <div v-else-if="step === 'vault'" class="min-h-[340px]" data-testid="cipi-link-vault"><VaultGate /></div>

    <template v-else-if="step === 'preview' && preview">
      <CipiLinkPreview
        v-model:project="choices.project_id"
        v-model:environment="choices.environment"
        :preview="preview"
        :sign-in="choices.sign_in"
        @choose="choose"
        @sign-in="signIn"
      />
      <InfoBanner v-if="failure" variant="destructive" class="mt-4">{{ failure }}</InfoBanner>
    </template>

    <CipiLinkDone v-else-if="step === 'done' && preview && outcome" :preview="preview" :outcome="outcome" :production="choices.environment === 'production'" @close="close" />

    <template #footer-start>
      <template v-if="step === 'link'">It is opened on this computer. Nobody is asked anything.</template>
      <template v-else-if="step === 'preview'">{{ known ? "Your vault has all of it." : "Nothing is saved until you say so." }}</template>
    </template>
    <template #footer>
      <template v-if="step === 'link'">
        <Button variant="outline" @click="close">Cancel</Button>
        <Button type="submit" form="cipi-link" :disabled="busy || !link.trim() || !!wrongLink || !code.trim()" data-testid="cipi-link-open">
          <Spinner v-if="busy" class="!size-3.5" /> Open
        </Button>
      </template>
      <Button v-else-if="step === 'vault'" variant="outline" @click="close">Cancel</Button>
      <template v-else-if="step === 'preview'">
        <Button variant="outline" :disabled="busy" @click="close">Cancel</Button>
        <Button :disabled="busy || !ready" data-testid="cipi-link-save" @click="save">
          <Spinner v-if="busy" class="!size-3.5" /> {{ count ? `Save ${plural(count, "item")}` : "Continue" }}
        </Button>
      </template>
      <Button v-else data-testid="cipi-link-close" @click="close">Done</Button>
    </template>
  </DialogFrame>
</template>
