<script setup lang="ts">
import { AppWindow } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import { siteHost } from "@/lib/siteUrl";

import SiteView from "./SiteView.vue";

/** The security of one site, from the list of this area. */
const route = useRoute();
const router = useRouter();
const { sites, tld, urlOf, ready } = useSites();
const name = computed(() => String(route.params.name ?? ""));
const site = computed(() => sites.value.find((s) => s.name === name.value) ?? null);
const settled = ref(false);
onMounted(() => void ready.then(() => (settled.value = true)));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="site ? siteHost(site, tld) : name">
      <template v-if="site" #actions><Button variant="outline" size="sm" @click="router.push(`/sites/${name}`)"><AppWindow />Open the site's page</Button></template>
    </PageHeader>
    <SiteView v-if="site" :key="site.name" class="flex-1" :site="site" :url="urlOf(site)" />
    <EmptyState v-else-if="settled" page title="This site is not here any more" description="It was removed, or Cipi is not running."><Button variant="outline" @click="router.push('/security')">All the sites</Button></EmptyState>
  </div>
</template>
