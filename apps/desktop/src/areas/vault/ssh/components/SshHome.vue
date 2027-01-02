<script setup lang="ts">
import { FileInput, Link2, Plus, SquareTerminal } from "lucide-vue-next";
import { computed, ref } from "vue";

import { pasteCipiLink } from "@/areas/vault/cipiLink";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { humaniseAgo } from "@/lib/utils";

import { address, parseAddress } from "../lib";
import { recentConnections, savedAs } from "../list";
import { openSsh, openSshAdHoc } from "../open";
import { useSsh } from "../useSsh";
import EnvironmentMark from "./EnvironmentMark.vue";

/** The first page of SSH: a field to connect at once, and the servers used
 *  last one click away. */
defineEmits<{ create: []; import: [] }>();
const { connections } = useSsh();

const typed = ref("");
const at = computed(() => parseAddress(typed.value));
const saved = computed(() => savedAs(connections.value, at.value));
const recent = computed(() => recentConnections(connections.value));

function connect(): void {
  if (saved.value) void openSsh({ itemId: saved.value.id });
  else if (at.value) void openSshAdHoc(at.value);
}
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto max-w-[640px] px-8 py-10">
      <h3 class="font-display text-2xl font-bold tracking-tight">
        {{ connections.length ? "Connect to a server" : "No servers yet" }}
      </h3>
      <p class="mt-1.5 text-[13.5px] text-muted-foreground">
        Type an address to open its terminal. Save it once, and it is one click away from then on.
      </p>
      <form class="mt-5 flex gap-2" @submit.prevent="connect">
        <Input
          v-model="typed"
          class="h-10 flex-1 bg-card font-mono text-[13.5px]"
          placeholder="user@host, or a pasted ssh command"
          aria-label="Address of the server"
          spellcheck="false"
          data-testid="ssh-address"
        />
        <Button type="submit" class="h-10 px-5" :disabled="!at">Connect</Button>
      </form>
      <p v-if="saved" class="mt-2 text-[13px] text-muted-foreground">This is {{ saved.name }}, saved in the vault.</p>

      <div class="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" @click="$emit('create')"><Plus /> New connection</Button>
        <Button variant="outline" @click="$emit('import')"><FileInput /> Import from ~/.ssh/config</Button>
        <Button variant="outline" @click="pasteCipiLink"><Link2 /> Paste a Cipi link</Button>
      </div>

      <section v-if="recent.length" class="mt-9" aria-label="Used last">
        <p class="eyebrow pb-2">Used last</p>
        <ul class="border">
          <li v-for="c in recent" :key="c.id" class="border-b last:border-b-0">
            <button
              type="button"
              class="group flex h-[52px] w-full items-center gap-3 px-4 text-left hover:bg-secondary"
              @click="openSsh({ itemId: c.id })"
            >
              <SquareTerminal class="size-4 shrink-0 text-muted-foreground group-hover:text-brand" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[13.5px] font-semibold leading-tight">{{ c.name }}</span>
                <span class="mt-0.5 block truncate font-mono text-xs leading-tight text-muted-foreground">{{ address(c) }}</span>
              </span>
              <EnvironmentMark :environment="c.environment" />
              <span class="w-24 shrink-0 text-right text-xs text-faint">{{ humaniseAgo(c.last_used_at!) }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
