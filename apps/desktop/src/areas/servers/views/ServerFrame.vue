<script setup lang="ts">
import { CirclePause, ServerOff } from "lucide-vue-next";
import { computed, onMounted } from "vue";
import { RouterView, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { toastOnError } from "@/lib/toastActions";

import { pauseServer } from "../api";
import { provideServer } from "../useServer";
import { useServers } from "../useServers";

/** Gives the pages below their server, and stands in for them when there is
 *  no server to show. */
const props = defineProps<{ id: string }>();

const router = useRouter();
const { loading, select } = useServers();
const { server } = provideServer(props.id);
const paused = computed(() => server.value?.paused === true);
onMounted(() => select(props.id));

const resume = (): Promise<boolean> => toastOnError("Could not resume the server", () => pauseServer(props.id, false));
</script>

<template>
  <div v-if="!server && loading" class="grid h-full place-items-center"><Spinner class="size-5" /></div>
  <div v-else-if="!server || paused" class="flex h-full flex-col">
    <PageHeader :title="server?.name ?? 'Server'" />
    <EmptyState
      v-if="server"
      page
      :icon="CirclePause"
      :title="`${server.name} is paused`"
      description="The app keeps it in the list and does not call it. Resume it to see and change it."
    >
      <Button @click="resume">Resume {{ server.name }}</Button>
    </EmptyState>
    <EmptyState v-else page :icon="ServerOff" title="This server is not in the app" description="It was removed, or its connection was made again under another name.">
      <Button variant="outline" @click="router.push('/servers')">See all servers</Button>
    </EmptyState>
  </div>
  <RouterView v-else />
</template>
