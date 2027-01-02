<script setup lang="ts">
import { ChevronDown, Ellipsis, FolderDot, Globe, LogIn, LogOut, Pencil, RotateCw, Terminal, Trash2, Users } from "lucide-vue-next";
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { allowServer, freeServer, moveServer, removeServer, signOut, turnServer, type Origin, type Server, type Site } from "./api";
import Outcome from "./Outcome.vue";
import ToolList from "./ToolList.vue";
import type { Servers } from "./useServers";
import { ago, stateOf, what, whoUses } from "./words";

/** One server of a list. Open, it says what it can do and who uses it. */
const props = defineProps<{ server: Server; site: Site; servers: Servers; open: boolean }>();
const emit = defineEmits<{ toggle: []; edit: []; file: [path: string] }>();

const toast = useToast();
const state = computed(() => stateOf(props.server));
const trouble = computed(() => props.servers.troubles[props.server.id]);
const trying = computed(() => props.servers.trying.has(props.server.id));
const wantsSign = computed(() => trouble.value?.code === "sign_in");
const inherited = computed(() => props.site !== null && props.server.from === "everywhere");
const busy = ref(false);
const going = ref(false);
const values = reactive<Record<string, string>>({});
const needed = computed(() => props.server.fields.filter((f) => !props.server.given?.includes(f.name)));
const filled = computed(() => needed.value.every((f) => f.optional || values[f.name]?.trim()));

async function act(title: string, what: () => Promise<unknown>): Promise<boolean> {
  busy.value = true;
  try {
    await what();
    await props.servers.load();
    return true;
  } catch (e) {
    toast.error(title, (e as IpcError).message);
    await props.servers.load();
    return false;
  } finally {
    busy.value = false;
  }
}
const turn = (on: boolean) => act(`Couldn't turn ${props.server.name} ${on ? "on" : "off"}`, () => turnServer(props.site, props.server.id, on));
const free = (on: boolean) => act("Couldn't change it", () => freeServer(props.site, props.server.id, on));
async function allow(): Promise<void> {
  const { id, written } = props.server;
  if (!props.site || !written) return;
  const done = await act("Couldn't allow it", () => allowServer(props.site ?? "", id, written, { ...values }));
  for (const name of Object.keys(values)) delete values[name];
  if (done) void props.servers.tryOut(id);
}
const MOVED: Record<Origin, string> = { everywhere: "Every project has it now", project: "Only this project has it now", file: "It is in .mcp.json, without its secrets" };
async function move(to: Origin): Promise<void> {
  const site = props.site;
  if (site && (await act("Couldn't move it", () => moveServer(site, props.server.id, to)))) toast.success(MOVED[to], to === "file" ? "Commit the file to share it with the team." : undefined);
}
const remove = (): Promise<boolean> => act("Couldn't remove it", () => removeServer(props.site, props.server.id));
const DOT = { ok: "bg-live", warn: "bg-warning", bad: "bg-destructive", idle: "bg-faint/50" };
const ITEM = "text-[13px]";
</script>

<template>
  <li class="bg-card" :data-testid="`mcp-${server.name}`">
    <div class="flex items-center gap-3 px-4 py-2.5">
      <span class="grid size-9 shrink-0 place-items-center border bg-background text-muted-foreground"><component :is="server.kind === 'address' ? Globe : Terminal" class="size-4" /></span>
      <button type="button" class="group min-w-0 flex-1 text-left" :aria-expanded="open" @click="emit('toggle')">
        <span class="flex items-center gap-2"><span class="truncate text-[14px] font-semibold" :class="!server.on && server.allowed && 'text-muted-foreground'">{{ server.name }}</span><span v-if="site && !inherited" class="shrink-0 border px-1.5 py-px text-[11px] text-muted-foreground">{{ server.file ?? "On this computer" }}</span><ChevronDown class="size-3.5 shrink-0 text-faint transition-transform group-hover:text-foreground" :class="!open && '-rotate-90'" /></span>
        <span class="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Spinner v-if="trying" class="size-3 shrink-0" /><span v-else class="size-1.5 shrink-0" :class="trouble ? (wantsSign ? 'bg-warning' : 'bg-destructive') : DOT[state.tone]" aria-hidden="true" />
          <span class="shrink-0">{{ trying ? "Trying it" : wantsSign ? "Wants you to sign in" : trouble ? "Doesn't work" : state.text }}</span>
          <span class="truncate font-mono text-[11.5px] text-faint">{{ what(server) }}</span>
        </span>
      </button>
      <Button v-if="wantsSign && !servers.signing.value" size="sm" @click="emit('toggle'), servers.sign(server.id)"><LogIn />Sign in</Button>
      <Button v-else-if="server.missing.length && server.allowed && server.from !== 'file' && !inherited" size="sm" @click="emit('edit')">Give it</Button>
      <Button v-if="!server.allowed && !open" size="sm" variant="outline" @click="emit('toggle')">Look at it</Button>
      <span v-else-if="server.allowed && server.on" class="hidden shrink-0 text-xs text-muted-foreground min-[1100px]:inline">{{ server.free ? "On its own" : "Asks first" }}</span>
      <Switch v-if="server.allowed" :model-value="server.on" :disabled="busy || server.hidden" :aria-label="`${server.name} is on${site ? ` in ${site}` : ''}`" @update:model-value="turn" />
      <DropdownMenu>
        <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground" :aria-label="`More on ${server.name}`" :data-testid="`mcp-more-${server.name}`"><Ellipsis /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-64">
          <DropdownMenuItem v-if="server.allowed" :class="ITEM" @select="servers.tryOut(server.id), !open && emit('toggle')"><RotateCw class="size-3.5" />Try it</DropdownMenuItem>
          <DropdownMenuItem v-if="server.file" :class="ITEM" @select="emit('file', server.file)"><Pencil class="size-3.5" />Open {{ server.file }}</DropdownMenuItem>
          <DropdownMenuItem v-else-if="!inherited" :class="ITEM" @select="emit('edit')"><Pencil class="size-3.5" />Change…</DropdownMenuItem>
          <DropdownMenuItem v-if="server.signed" :class="ITEM" @select="act('Couldn\'t sign out', () => signOut(site, server.id))"><LogOut class="size-3.5" />Sign out</DropdownMenuItem>
          <template v-if="site && server.allowed && !inherited">
            <DropdownMenuSeparator />
            <DropdownMenuItem :class="ITEM" @select="move('everywhere')"><Globe class="size-3.5" />Use it in every project</DropdownMenuItem>
            <DropdownMenuItem v-if="server.from === 'file'" :class="ITEM" @select="move('project')"><FolderDot class="size-3.5" />Keep it on this computer only</DropdownMenuItem>
            <DropdownMenuItem v-else :class="ITEM" :disabled="server.bundle" @select="move('file')"><Users class="size-3.5" />Share it with the team</DropdownMenuItem>
          </template>
          <template v-if="!inherited && server.file !== '.cursor/mcp.json'">
            <DropdownMenuSeparator />
            <DropdownMenuItem :class="[ITEM, 'text-destructive']" @select="going = true"><Trash2 class="size-3.5" />Remove…</DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <div v-if="open" class="space-y-4 border-t bg-background px-4 py-4" data-testid="mcp-details">
      <form v-if="!server.allowed" class="space-y-3" @submit.prevent="allow">
        <p class="max-w-[62ch] text-[13px] leading-relaxed">{{ server.kind === "command" ? "With your yes, the assistants start this command on your computer, with your rights. Be sure you know what it does." : "With your yes, the assistants talk to this address and can send it parts of the project." }} If it changes in {{ server.file }}, you are asked again.</p>
        <pre class="select-text overflow-x-auto whitespace-pre-wrap break-all border bg-card px-3 py-2 font-mono text-xs">{{ what(server) }}</pre>
        <label v-for="f in needed" :key="f.name" class="block max-w-md text-[13px]"><span class="mb-1 block font-mono text-[12.5px] font-medium">{{ f.name }}<span v-if="f.optional" class="font-sans font-normal text-faint"> (optional)</span></span><input v-model="values[f.name]" :type="f.secret ? 'password' : 'text'" autocomplete="off" spellcheck="false" class="h-9 w-full border border-input bg-card px-3 font-mono text-[12.5px] outline-none focus:border-brand" /></label>
        <Button type="submit" size="sm" :disabled="busy || !filled" data-testid="mcp-allow">Allow it and try it</Button>
      </form>
      <template v-else>
        <Outcome :server="server" :servers="servers">
          <template #works><p v-if="server.tried" class="text-[12.5px] text-muted-foreground">Tried {{ ago(server.tried) }}. <button type="button" class="text-brand hover:underline" @click="servers.tryOut(server.id)">Try again</button></p><ToolList v-if="server.offer" class="mt-3" :tools="server.offer.tools" /></template>
          <template #idle><p class="text-[13px] text-muted-foreground">{{ server.missing.length ? `It needs ${server.missing.join(", ")} before it can be tried.` : "Try it to see its tools." }} <button v-if="!server.missing.length" type="button" class="font-medium text-brand hover:underline" @click="servers.tryOut(server.id)">Try it now</button></p></template>
          <template #fix><Button v-if="!server.file && !inherited" size="sm" variant="ghost" @click="emit('edit')">Change it</Button></template>
        </Outcome>
        <div class="grid items-start gap-4 border-t pt-4 md:grid-cols-[minmax(0,1fr)_260px]">
          <dl class="grid grid-cols-[104px_minmax(0,1fr)] gap-y-1.5 text-[12.5px]" aria-label="Who uses it">
            <template v-for="w in whoUses(server)" :key="w.name"><dt class="font-medium" :class="!w.gets && 'text-faint'">{{ w.name }}</dt><dd class="text-muted-foreground">{{ w.how }}</dd></template>
          </dl>
          <div class="flex items-center justify-between gap-3 md:border-l md:pl-4">
            <p class="text-[13px] font-medium">Without asking me<span v-if="inherited" class="block text-xs font-normal text-faint">Set in Settings, for every project</span></p>
            <Switch :model-value="server.free === true" :disabled="busy || inherited" :aria-label="`Use ${server.name} without asking`" @update:model-value="free" />
          </div>
        </div>
      </template>
    </div>

    <ConfirmDialog :open="going" :title="`Remove ${server.name}?`" confirm-label="Remove" tone="danger" :icon="Trash2" @update:open="!$event && (going = false)" @confirm="remove">
      {{ server.file ? `It is taken out of ${server.file}, for everybody who works on this project once you commit it.` : "Its secrets go with it. What it did stays." }}
    </ConfirmDialog>
  </li>
</template>
