<script setup lang="ts">
import { Copy, Eye, EyeOff, Plus } from "lucide-vue-next";
import { onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { humaniseAgo } from "@/lib/utils";

import { copySecret } from "../actions";
import GeneratorPanel from "../components/GeneratorPanel.vue";
import SecretText from "../components/SecretText.vue";
import { madePasswords, rememberMade, saveNext } from "../made";
import VaultGate from "../VaultGate.vue";

/** Makes a password for something that is not in the vault, or not yet. */
const router = useRouter();
const password = ref("");
const panel = ref<InstanceType<typeof GeneratorPanel> | null>(null);
const shown = ref<string | null>(null);

async function copy(text: string): Promise<void> {
  if (await copySecret(text, "Password")) rememberMade(text);
}

async function save(text: string): Promise<void> {
  saveNext(text);
  await router.push({ path: "/vault/passwords", query: { new: "login" } });
}

onUnmounted(registerViewActions({ refresh: () => void panel.value?.make() }));
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Generator" />
    <VaultGate>
      <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto grid max-w-[1040px] gap-x-12 gap-y-10 px-6 py-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-label="New password">
            <GeneratorPanel ref="panel" @made="password = $event.password" />
            <div class="mt-6 flex gap-2">
              <Button :disabled="!password" data-testid="copy-made" @click="copy(password)"><Copy /> Copy</Button>
              <Button variant="outline" :disabled="!password" @click="save(password)"><Plus /> Save as a new item</Button>
            </div>
          </section>
          <section aria-labelledby="made-title">
            <h3 id="made-title" class="text-[13px] font-semibold">Copied lately</h3>
            <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
              In case you signed up somewhere and forgot to save it. The list goes when you lock the vault or quit Cipi.
            </p>
            <ul v-if="madePasswords.length" class="mt-3 border bg-card" data-testid="made-list">
              <li v-for="made in madePasswords" :key="made.password" class="border-b py-1.5 pl-3 pr-1 last:border-b-0">
                <div class="flex items-center gap-0.5">
                  <div class="min-w-0 flex-1 text-[13px]">
                    <SecretText v-if="shown === made.password" :text="made.password" />
                    <span v-else class="font-mono tracking-[2px] text-muted-foreground" aria-label="Hidden password">••••••••••••</span>
                    <p class="text-xs text-faint">{{ humaniseAgo(made.at) }}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-8 text-muted-foreground"
                    :aria-label="shown === made.password ? 'Hide this password' : 'Show this password'"
                    @click="shown = shown === made.password ? null : made.password"
                    ><EyeOff v-if="shown === made.password" /><Eye v-else
                  /></Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-8 text-muted-foreground"
                    aria-label="Copy this password"
                    title="Copy"
                    @click="copy(made.password)"
                    ><Copy
                  /></Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-8 text-muted-foreground"
                    aria-label="Save this password as a new item"
                    title="Save as a new item"
                    @click="save(made.password)"
                    ><Plus
                  /></Button>
                </div>
              </li>
            </ul>
            <p v-else class="mt-3 border border-dashed px-3 py-5 text-center text-xs text-muted-foreground">Nothing copied yet</p>
          </section>
        </div>
      </div>
    </VaultGate>
  </div>
</template>
