<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, ChevronRight, KeyRound, Laptop, Server } from "lucide-vue-next";
import { computed, onMounted, ref, type Component } from "vue";
import { useRouter } from "vue-router";

import CipiMark from "@/components/CipiMark.vue";
import InstallStep from "@/components/onboarding/InstallStep.vue";
import ProjectsStep from "@/components/onboarding/ProjectsStep.vue";
import TrustStep from "@/components/onboarding/TrustStep.vue";
import TitleBar from "@/components/TitleBar.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useLocalSetup } from "@/composables/useLocalSetup";
import { useOnboarding } from "@/composables/useOnboarding";
import { loadPlatform } from "@/composables/usePlatform";

/**
 * The first run. Asks where to begin, because the servers and the vault need
 * nothing installed; the local environment is then three short steps, and only
 * the first is required.
 */
const router = useRouter();
const { finish, startAtLocal } = useOnboarding();
const setup = useLocalSetup();

const STEPS = [
  { id: "install", title: "Install", hint: "The service, PHP and the terminal" },
  { id: "projects", title: "Projects", hint: "The folder you keep them in" },
  { id: "trust", title: "HTTPS and addresses", hint: "Needs your password once" },
] as const;

/** -1 is the opening question. */
const step = ref(startAtLocal.value ? 0 : -1);
const parked = ref(false);
const finishing = ref(false);

const CHOICES: { title: string; body: string; icon: Component; go: () => void }[] = [
  {
    title: "Set up this computer",
    body: "PHP, databases and mail for your projects, each at its own .test address.",
    icon: Laptop,
    go: () => (step.value = 0),
  },
  {
    title: "Connect a Cipi server",
    body: "Deploy apps, read logs and look after your servers. Needs nothing installed.",
    icon: Server,
    go: () => void leave("/servers"),
  },
  {
    title: "Save your servers and passwords",
    body: "SSH, remote databases and passwords, encrypted on this computer.",
    icon: KeyRound,
    go: () => void leave("/vault/passwords"),
  },
];

const nextLabel = computed(() => {
  if (step.value === 2) return "Open Cipi";
  if (step.value === 1 && !parked.value) return "Skip for now";
  return "Continue";
});
const nextDisabled = computed(() => finishing.value || (step.value === 0 && (!setup.daemonUp.value || setup.running.value)));

async function leave(to: string): Promise<void> {
  finishing.value = true;
  await router.push(to);
  await finish();
}

function next(): void {
  if (step.value < STEPS.length - 1) step.value += 1;
  else void leave("/overview");
}

onMounted(() => void loadPlatform());
</script>

<template>
  <div class="flex h-full w-full flex-col bg-background">
    <TitleBar title="Welcome to Cipi" />

    <div class="flex min-h-0 flex-1">
      <aside class="flex w-[340px] shrink-0 flex-col bg-rail px-9 py-10 text-[#E6EDE7]">
        <CipiMark :size="44" class="text-[#F2F4F1]" />
        <h1 class="mt-7 font-display text-[30px] font-bold leading-[1.1] tracking-tight">Welcome to Cipi</h1>
        <p class="mt-3 text-[14.5px] leading-relaxed text-rail-foreground">
          Your projects on this computer, and the servers they go live on.
        </p>

        <ol v-if="step >= 0" class="mt-10 space-y-5" aria-label="Setup steps">
          <li v-for="(s, i) in STEPS" :key="s.id" class="flex gap-3.5" :aria-current="i === step ? 'step' : undefined">
            <span
              class="flex size-6 shrink-0 items-center justify-center border text-xs font-semibold tnum"
              :class="i <= step ? 'border-live bg-live text-[#14201A]' : 'border-[#3A463F] text-rail-foreground'"
            >
              <Check v-if="i < step" class="size-3.5" :stroke-width="3" aria-label="Done" />
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span>
              <span class="block text-sm font-semibold" :class="i > step && 'text-rail-foreground'">{{ s.title }}</span>
              <span class="block text-[12.5px] text-rail-foreground">{{ s.hint }}</span>
            </span>
          </li>
        </ol>
        <p class="mt-auto text-[12.5px] text-rail-foreground">Open source, MIT licence. Nothing you do here is sent to us.</p>
      </aside>

      <main class="flex min-w-0 flex-1 flex-col">
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div class="mx-auto flex min-h-full max-w-[600px] flex-col justify-center px-10 py-10">
            <section v-if="step < 0" data-testid="welcome-choices">
              <h2 class="font-display text-[26px] font-bold leading-tight tracking-tight">Where do you want to start?</h2>
              <p class="mt-2 text-sm text-muted-foreground">The rest is one click away whenever you need it.</p>
              <div class="mt-6 divide-y border bg-card">
                <button
                  v-for="choice in CHOICES"
                  :key="choice.title"
                  type="button"
                  :disabled="finishing"
                  class="group flex w-full items-center gap-4 px-5 py-5 text-left transition-colors hover:bg-selected focus-visible:relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  @click="choice.go"
                >
                  <component :is="choice.icon" class="size-6 shrink-0 text-brand" :stroke-width="1.6" aria-hidden="true" />
                  <span class="min-w-0 flex-1">
                    <span class="block text-[15px] font-semibold">{{ choice.title }}</span>
                    <span class="mt-0.5 block text-[13.5px] text-muted-foreground">{{ choice.body }}</span>
                  </span>
                  <ChevronRight class="size-4 shrink-0 text-faint group-hover:text-foreground" aria-hidden="true" />
                </button>
              </div>
            </section>
            <InstallStep v-else-if="step === 0" :setup="setup" />
            <ProjectsStep v-else-if="step === 1" @parked="parked = true" />
            <TrustStep v-else />
          </div>
        </div>

        <footer v-if="step >= 0" class="flex shrink-0 items-center justify-between border-t bg-card px-6 py-3.5">
          <Button variant="ghost" :disabled="finishing || setup.running.value" @click="step -= 1"><ArrowLeft /> Back</Button>
          <Button
            :variant="step === 0 && !setup.done.value ? 'outline' : step === 1 && !parked ? 'outline' : 'default'"
            :disabled="nextDisabled"
            data-testid="welcome-next"
            @click="next"
          >
            <Spinner v-if="finishing" class="!size-4" />{{ nextLabel }}<ArrowRight v-if="step < 2" />
          </Button>
        </footer>
      </main>
    </div>
  </div>
</template>
