<script setup lang="ts">
import { Check, Download, ExternalLink, X } from "lucide-vue-next";
import { computed } from "vue";

import PortFix from "@/components/onboarding/PortFix.vue";
import DaemonDiagnosticsPanel from "@/components/DaemonDiagnosticsPanel.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { UseLocalSetup } from "@/composables/useLocalSetup";
import { usePlatform } from "@/composables/usePlatform";
import { openLoginItems } from "@/ipc/client";

/** Everything the local environment needs, installed from one button. */
const props = defineProps<{ setup: UseLocalSetup }>();
const { tasks, startAtLogin, addToPath, running, done, failed, pendingApproval, diagnostics, install } = props.setup;
const { supportsPathInstall } = usePlatform();

const started = computed(() => running.value || done.value || failed.value || pendingApproval.value);

function onOpenLoginItems(): void {
  void openLoginItems().catch(() => {});
}
</script>

<template>
  <section>
    <h2 class="font-display text-[26px] font-bold leading-tight tracking-tight">Install the local environment</h2>
    <p class="mt-2 text-sm text-muted-foreground">
      No Docker, no sudo for everyday work. It takes a minute or two on a normal connection.
    </p>

    <ol class="mt-6 border bg-card" aria-live="polite" data-testid="setup-tasks">
      <li v-for="task in tasks" :key="task.id" class="flex items-start gap-3.5 border-b px-4 py-3.5 last:border-b-0">
        <span
          class="mt-0.5 flex size-5 shrink-0 items-center justify-center"
          :class="{
            'bg-live text-[#14201A]': task.state === 'done',
            'border border-destructive bg-destructive/10 text-destructive': task.state === 'failed',
          }"
          :data-state="task.state"
        >
          <Check v-if="task.state === 'done'" class="size-3.5" :stroke-width="3" aria-label="Done" />
          <X v-else-if="task.state === 'failed'" class="size-3.5" aria-label="Failed" />
          <Spinner v-else-if="task.state === 'running'" class="!size-4" />
          <span v-else class="size-2 bg-faint/50" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold">{{ task.title }}</span>
          <span
            class="block truncate text-[13px]"
            :class="task.state === 'failed' ? 'whitespace-normal text-destructive' : 'text-muted-foreground'"
            :title="task.detail"
            >{{ task.detail }}</span
          >
        </span>
      </li>
    </ol>

    <div v-if="!started" class="mt-4 space-y-2.5 text-[13.5px]">
      <label class="flex items-center gap-2.5">
        <input v-model="startAtLogin" type="checkbox" class="size-4 accent-[#84CC16]" />
        Start Cipi when I log in, in the background
      </label>
      <label v-if="supportsPathInstall" class="flex items-center gap-2.5">
        <input v-model="addToPath" type="checkbox" class="size-4 accent-[#84CC16]" />
        Use this PHP and Composer in my terminal
      </label>
    </div>

    <div v-if="pendingApproval" class="mt-4 border border-warning/50 bg-warning/5 p-4 text-[13px]">
      <p class="font-semibold">macOS asks for your permission</p>
      <p class="mt-1 text-muted-foreground">
        In System Settings, under Login Items, turn on Cipi. The setup goes on by itself.
      </p>
      <Button variant="outline" size="sm" class="mt-3" @click="onOpenLoginItems">
        <ExternalLink /> Open Login Items
      </Button>
    </div>
    <DaemonDiagnosticsPanel v-if="!pendingApproval && diagnostics" :diagnostics="diagnostics" class="mt-4" />
    <PortFix class="mt-4" />

    <Button v-if="!done && !pendingApproval" class="mt-6" :disabled="running" data-testid="setup-install" @click="install">
      <Spinner v-if="running" class="!size-4" />
      <Download v-else />
      {{ running ? "Installing…" : failed ? "Try again" : "Install" }}
    </Button>
  </section>
</template>
