<script setup lang="ts">
import { computed } from "vue";
import { ArrowDown, ArrowUp, CloudUpload, Link, RefreshCw } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { many } from "../lib/words";
import type { Repo } from "../useRepo";

/** Fetch, pull and push, with what waits on each side. */
const props = defineProps<{ repo: Repo }>();
defineEmits<{ addRemote: [] }>();

const status = computed(() => props.repo.snapshot.value?.status ?? null);
const remote = computed(() => props.repo.snapshot.value?.remotes[0]);
const busy = computed(() => props.repo.busy.value);
const publish = computed(() => Boolean(status.value?.branch) && (!status.value?.upstream || status.value.upstream_gone));
const blocked = computed(() => busy.value !== null || Boolean(props.repo.snapshot.value?.operation));
</script>

<template>
  <div v-if="status" class="flex shrink-0 items-center gap-1.5">
    <Button v-if="!remote" variant="outline" size="sm" class="px-2.5" :disabled="blocked" @click="$emit('addRemote')">
      <Link /> Add a remote
    </Button>
    <template v-else>
      <Button
        variant="outline"
        size="sm"
        class="w-8 px-0"
        :disabled="busy !== null"
        aria-label="Fetch"
        :title="`Ask ${remote.name} what is new`"
        data-testid="fetch"
        @click="repo.act({ do: 'fetch' })"
      >
        <RefreshCw :class="busy === 'fetch' && 'animate-spin'" />
      </Button>
      <Button
        v-if="!publish"
        variant="outline"
        size="sm"
        class="gap-1.5 px-2.5"
        :disabled="blocked"
        :title="status.behind ? `Bring ${many(status.behind, 'new commit')} in` : 'Nothing new as of the last fetch'"
        data-testid="pull"
        @click="repo.act({ do: 'pull' })"
      >
        <Spinner v-if="busy === 'pull'" class="text-current" /><ArrowDown v-else />
        <span class="hidden lg:inline">Pull</span>
        <span v-if="status.behind" class="font-mono text-[11.5px] font-semibold tabular-nums">{{ status.behind }}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        class="gap-1.5 px-2.5"
        :disabled="blocked || !status.branch || !status.head"
        :title="
          publish
            ? `Put this branch on ${remote.name}`
            : status.ahead
              ? `Send ${many(status.ahead, 'commit')} to ${status.upstream}`
              : 'Everything is on the remote'
        "
        data-testid="push"
        @click="repo.act({ do: 'push' })"
      >
        <Spinner v-if="busy === 'push'" class="text-current" />
        <component :is="publish ? CloudUpload : ArrowUp" v-else />
        <span :class="!publish && 'hidden lg:inline'">{{ publish ? "Publish" : "Push" }}</span>
        <span v-if="status.ahead" class="font-mono text-[11.5px] font-semibold tabular-nums">{{ status.ahead }}</span>
      </Button>
    </template>
  </div>
</template>
