<script setup lang="ts">
import { BookOpen, Ellipsis, ExternalLink, Play, RefreshCw, ScrollText, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";
import { usePackageJobs } from "@/composables/usePackageJobs";
import { openInBrowser } from "@/ipc/client";
import type { PackageInfo, SitePackage } from "@/ipc/types";
import { packagePage } from "@/lib/suite";

/** A package that a site has: its version, its page, and what can be done with it. */
const props = defineProps<{ site: string; url: string; info: PackageInfo; one: SitePackage }>();
const emit = defineEmits<{ remove: [] }>();

const { runs, isRunning, change, run, show } = usePackageJobs();
const busy = computed(() => isRunning(props.site));
const last = computed(() => (runs.value[props.site]?.package === props.info.id ? runs.value[props.site] : undefined));
const page = computed(() => (props.info.page ? packagePage(props.url, props.info.page) : null));
const commands = computed(() => props.info.commands ?? []);
</script>

<template>
  <div class="flex min-h-14 items-center gap-3 px-4 py-2.5" :data-testid="`package-${info.id}`">
    <div class="min-w-0 flex-1">
      <p class="flex items-baseline gap-2 text-[13px]">
        <span class="truncate font-semibold">{{ info.title }}</span>
        <span class="shrink-0 font-mono text-[12px] text-muted-foreground">{{ one.version }}</span>
        <span v-if="info.dev" class="shrink-0 text-[11px] text-faint">{{ $t("suite.dev") }}</span>
      </p>
      <p v-if="one.unset?.length" class="mt-0.5 text-[11.5px] text-warning" data-testid="package-unset">{{ $t("suite.unset", { names: one.unset.join(", ") }) }}</p>
      <p v-else-if="one.indirect" class="mt-0.5 text-[11.5px] text-faint">{{ $t("suite.indirect") }}</p>
      <p v-else class="mt-0.5 truncate text-[11.5px] text-faint" :title="info.summary">{{ info.summary }}</p>
    </div>
    <Spinner v-if="busy && last" class="size-4 shrink-0 text-brand" />
    <Button v-if="page" variant="outline" size="sm" class="shrink-0" @click="openInBrowser(page)"><ExternalLink /> {{ $t("common.open") }}</Button>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button variant="ghost" size="icon" class="size-8 shrink-0" :aria-label="$t('suite.actions', { package: info.title })" :title="$t('suite.actions', { package: info.title })"><Ellipsis class="size-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" class="min-w-[200px]">
        <DropdownMenuItem v-for="command in commands" :key="command.id" :disabled="busy" @select="run(site, info, command)"><Play class="size-4" /> {{ command.title }}</DropdownMenuItem>
        <DropdownMenuItem :disabled="busy" @select="change(site, info, 'update')"><RefreshCw class="size-4" /> {{ $t("common.update") }}</DropdownMenuItem>
        <DropdownMenuItem v-if="last" @select="show(site)"><ScrollText class="size-4" /> {{ $t("suite.lastOutput") }}</DropdownMenuItem>
        <DropdownMenuItem @select="openInBrowser(info.docs)"><BookOpen class="size-4" /> {{ $t("suite.docs") }}</DropdownMenuItem>
        <template v-if="!one.indirect">
          <DropdownMenuSeparator />
          <DropdownMenuItem :disabled="busy" class="text-destructive" @select="emit('remove')"><Trash2 class="size-4" /> {{ $t("common.remove") }}</DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</template>
