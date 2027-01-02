<script setup lang="ts">
import { Check, CircleDashed, Cpu, KeyRound, LogIn, Plus, Trash2, UserRound } from "lucide-vue-next";
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser, type IpcError } from "@/ipc/client";

import type { ShellAsk } from "../api";
import TerminalBox from "../components/TerminalBox.vue";
import { addAccount, removeAccount, signCommand, type Agent, type ReadyAccount } from "./api";
import { useAssistants } from "./useAssistants";
import { AGENT_IDS, AGENTS } from "./words";

/** Which assistants there are, and who pays for them. `usable` offers to go on
 *  with one of them. */
const props = defineProps<{ agent?: Agent; usable?: boolean }>();
const emit = defineEmits<{ use: [account: ReadyAccount]; leave: [] }>();
const router = useRouter();

const toast = useToast();
const { overview, loading, error, load } = useAssistants();
const agent = ref<Agent>(props.agent ?? "claude");
const words = computed(() => AGENTS[agent.value]);
const program = computed(() => overview.value?.assistants.find((a) => a.agent === agent.value));
const accounts = computed(() => overview.value?.accounts.filter((a) => a.agent === agent.value) ?? []);
const adding = ref<"subscription" | "key" | null>(null);
const form = reactive({ name: "", key: "" });
const problem = ref("");
const busy = ref(false);
/** What runs in the terminal: an installation, or a sign-in. */
const running = ref<{ title: string; ask: ShellAsk } | null>(null);
const going = ref<ReadyAccount | null>(null);

let timer: ReturnType<typeof setInterval> | undefined;
function watchIt(on: boolean): void {
  clearInterval(timer);
  // A sign-in ends in the browser: nothing here says when.
  if (on) timer = setInterval(() => void load(), 3000);
}
watch(running, (now) => watchIt(now !== null));
onUnmounted(() => clearInterval(timer));
onMounted(() => void load());
watch(agent, () => {
  running.value = null;
  adding.value = null;
});

async function sign(account: ReadyAccount, out = false): Promise<void> {
  try {
    running.value = { title: out ? `Sign out of ${account.name}` : `Sign in to ${account.name}`, ask: await signCommand(account.id, out) };
  } catch (e) {
    toast.error("Couldn't start the sign-in", (e as IpcError).message);
  }
}
async function add(): Promise<void> {
  const kind = adding.value;
  if (!kind) return;
  busy.value = true;
  problem.value = "";
  try {
    const made = await addAccount(agent.value, form.name.trim(), kind === "key" ? form.key.trim() : null);
    Object.assign(form, { name: "", key: "" });
    adding.value = null;
    await load();
    const account = overview.value?.accounts.find((a) => a.id === made.id);
    if (kind === "subscription" && account) await sign(account);
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}
async function remove(): Promise<void> {
  const account = going.value;
  if (!account) return;
  try {
    await removeAccount(account.id);
    await load();
  } catch (e) {
    toast.error("Couldn't remove it", (e as IpcError).message);
  }
}
const FIELD = "h-9 w-full border border-input bg-card px-3 text-[13px] outline-none focus:border-brand";
</script>

<template>
  <div class="space-y-5" data-testid="accounts">
    <div role="tablist" aria-label="Assistants" class="grid grid-cols-3 border">
      <button v-for="id in AGENT_IDS" :key="id" type="button" role="tab" :aria-selected="id === agent" class="flex flex-col items-start gap-0.5 border-r px-3 py-2.5 text-left last:border-r-0 hover:bg-accent/60 aria-selected:bg-selected aria-selected:shadow-[inset_0_-2px_0_hsl(var(--live))]" @click="agent = id">
        <span class="text-[13.5px] font-semibold">{{ AGENTS[id].name }}</span>
        <span class="text-xs text-muted-foreground">{{ AGENTS[id].maker }}</span>
      </button>
    </div>
    <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>
    <p v-if="!overview && loading" class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Looking for the assistants of this computer…</p>

    <section v-if="program && !program.installed" class="space-y-3 border bg-muted/40 p-4">
      <p class="text-[13.5px]"><strong class="font-semibold">{{ words.name }} is not installed on this computer.</strong> This is how {{ words.maker }} installs it:</p>
      <pre class="select-text overflow-x-auto border bg-card px-3 py-2 font-mono text-xs">{{ program.install }}</pre>
      <Button size="sm" :disabled="running !== null" data-testid="install-assistant" @click="running = { title: `Install ${words.name}`, ask: { run: program.install } }">Install it here</Button>
    </section>

    <section v-else-if="program">
      <div class="mb-2 flex items-baseline gap-2"><h3 class="text-[13.5px] font-semibold">Who pays</h3><span class="text-xs text-faint">{{ words.name }} {{ program.version }}</span></div>
      <ul class="divide-y border">
        <li v-for="a in accounts" :key="a.id" class="flex items-center gap-3 px-3 py-2.5" :data-testid="`account-${a.id}`">
          <component :is="a.pays === 'key' ? KeyRound : a.pays === 'local' ? Cpu : UserRound" class="size-4 shrink-0 text-muted-foreground" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 text-[13.5px] font-medium"><span class="truncate">{{ a.name }}</span>
              <span v-if="a.ready" class="flex items-center gap-1 text-xs font-normal text-success"><Check class="size-3" />Ready</span>
              <span v-else class="flex items-center gap-1 text-xs font-normal text-muted-foreground"><CircleDashed class="size-3" />{{ a.pays === "local" ? "No model yet" : "Not signed in" }}</span>
            </div>
            <div class="truncate text-xs text-muted-foreground">{{ a.pays === "local" ? `${a.who ? `${a.who} here. ` : ""}Free, and your code stays here` : a.who ?? (a.pays === "key" ? "Billed by use" : a.usual ? "The same as in your terminal" : "Its own sign-in") }}</div>
          </div>
          <Button v-if="a.ready && usable" size="sm" variant="outline" @click="emit('use', a)">Use it here</Button>
          <Button v-if="a.pays === 'local'" size="sm" :variant="a.ready ? 'ghost' : 'outline'" :data-testid="`models-${a.agent}`" @click="emit('leave'), router.push('/general/local-models')">{{ a.ready ? "Models" : "See what it can run" }}</Button>
          <Button v-if="!a.ready && a.pays === 'subscription'" size="sm" @click="sign(a)"><LogIn />Sign in</Button>
          <Button v-if="a.ready && a.pays === 'subscription'" size="sm" variant="ghost" @click="sign(a, true)">Sign out</Button>
          <Button v-if="!a.usual" size="sm" variant="ghost" class="w-8 px-0 text-muted-foreground" :aria-label="`Remove ${a.name}`" :title="`Remove ${a.name}`" @click="going = a"><Trash2 /></Button>
        </li>
      </ul>
      <div v-if="!adding" class="mt-3 flex gap-2">
        <Button size="sm" variant="outline" @click="(adding = 'subscription'), (problem = '')"><Plus />Another {{ words.plan }}</Button>
        <Button size="sm" variant="outline" data-testid="add-key" @click="(adding = 'key'), (problem = '')"><KeyRound />API key</Button>
      </div>
      <form v-else class="mt-3 space-y-3 border p-4" @submit.prevent="add">
        <label class="block text-[13px]"><span class="mb-1 block font-medium">Name</span><input v-model="form.name" :class="FIELD" :placeholder="adding === 'key' ? 'Work key' : 'Work'" required maxlength="60" /></label>
        <label v-if="adding === 'key'" class="block text-[13px]">
          <span class="mb-1 flex items-baseline justify-between font-medium">{{ words.key }}<button type="button" class="text-xs font-normal text-brand hover:underline" @click="openInBrowser(words.keyAt)">Get one</button></span>
          <input v-model="form.key" type="password" autocomplete="off" :class="[FIELD, 'font-mono']" required />
          <span class="mt-1 block text-xs text-muted-foreground">Kept in the keychain of this computer, and given to {{ words.name }} only. {{ words.maker }} bills what it uses.</span>
        </label>
        <p v-else class="text-xs text-muted-foreground">It gets a folder of its own, so it does not take the place of the one in your terminal. The sign-in is {{ words.maker }}'s: Cipi never sees your password or your token.</p>
        <p v-if="problem" class="text-xs text-destructive" role="alert">{{ problem }}</p>
        <div class="flex gap-2"><Button size="sm" type="submit" :disabled="busy || !form.name.trim() || (adding === 'key' && !form.key.trim())">{{ adding === "key" ? "Keep the key" : "Go to the sign-in" }}</Button><Button size="sm" variant="ghost" @click="adding = null">Cancel</Button></div>
      </form>
    </section>

    <section v-if="running" class="border">
      <div class="flex h-9 items-center border-b bg-muted/50 pl-3 pr-1.5 text-[13px] font-medium"><span class="flex-1">{{ running.title }}</span><Button size="sm" variant="ghost" class="h-7" @click="(running = null), load()">Done</Button></div>
      <TerminalBox :ask="running.ask" class="h-64" @ended="load()" />
    </section>
    <ConfirmDialog :open="going !== null" :title="`Remove ${going?.name ?? ''}?`" confirm-label="Remove" tone="danger" :icon="Trash2" @update:open="!$event && (going = null)" @confirm="remove">
      {{ going?.pays === "key" ? "The key is deleted from this computer. It still works: cancel it where you made it if you do not need it." : "This computer forgets its sign-in. The conversations stay." }}
    </ConfirmDialog>
  </div>
</template>
