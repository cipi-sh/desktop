<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { str } from "../../../lib/format";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import Terminal from "../../../ui/Terminal.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";
import { appType, siteUrl } from "../app";
import ListCard from "../cache/ListCard.vue";
import ObjectCacheCard from "../cache/ObjectCacheCard.vue";
import PageCacheCard from "../cache/PageCacheCard.vue";
import { cookiesProblem, pagesProblem, paramsProblem, parseNames, parsePages, parsePaths, pathsProblem, type PageCache } from "../cache/rules";
import ValkeyCard from "../cache/ValkeyCard.vue";
import { useApp } from "../useApp";

/** Everything that keeps the app from doing the same work twice. */
const { server } = useServer();
const { app, name, path, data } = useApp();
const { run, isBusy } = useActions();
const type = computed(() => appType(app.value));
const cache = useServerData<PageCache>(data("cache"), (api) => api.get(path("cache")));
const now = computed(() => cache.data.value);
const took = (next: unknown): void => cache.mutate((before) => ({ ...before, ...((next ?? {}) as PageCache) }));

const pages = ref("");
const purgeErrors = useFormErrors();
const list = computed(() => parsePages(pages.value));
const wrong = computed(() => pagesProblem(list.value));
const purged = ref<number | null>(null);
async function purge(): Promise<void> {
  if (!list.value.length || wrong.value) return;
  await run("cache/purge", (api) => api.post(path("cache", "purge"), { paths: list.value }), {
    label: "Empty these pages",
    form: purgeErrors,
    refresh: [data("cache")],
    after: (reply) => {
      purged.value = Number(reply.data?.purged ?? 0);
      pages.value = "";
    },
  });
}

const warm = ref("30");
watch(() => now.value?.warm_max, (max) => (warm.value = String(max ?? 30)), { immediate: true });
const warmWrong = computed(() => (/^\d+$/.test(warm.value) && Number(warm.value) >= 1 && Number(warm.value) <= 200 ? null : "Between 1 and 200 pages."));
const setWarm = (enabled: boolean): Promise<boolean> =>
  run("cache/warm", (api) => api.put(path("cache", "warm"), enabled ? { enabled, max: Number(warm.value) } : { enabled }), { label: "Save the warming", done: enabled ? "Pages are fetched after every emptying" : "Warming is off", refresh: [data("cache")] });
const warmNow = (): Promise<boolean> => run("cache/warm/now", (api) => api.post(path("cache", "warm")), { label: `Warm the cache of ${name}`, done: "The cache is warm", refresh: [data("cache")] });

const command = computed(() => (/^sudo \/usr\/local\/bin\/cipi-cache-clear [a-z][a-z0-9]{2,31}$/.test(str(now.value?.clear_command)) ? str(now.value?.clear_command) : `sudo /usr/local/bin/cipi-cache-clear ${name}`));
const how = ref(type.value === "wordpress" || type.value === "custom" ? "wordpress" : "php");
const recipes = computed<Record<string, string>>(() => ({
  wordpress: ["# as the app's user, in the WordPress folder", "cd ~/htdocs", "wp plugin install https://github.com/cipi-sh/cache-wp/releases/latest/download/cipi-cache.zip --activate", "wp cipi-cache status"].join("\n"),
  php: ["composer require cipi/cache", "", "// where the content changes", "CipiCache::purge('/blog/hello-world/', '/blog/*');", "CipiCache::purgeRoute('posts.show', $post);"].join("\n"),
  deploy: ["// deploy.php, once the new release is live", "after('deploy:symlink', function () {", `    run('${command.value}');`, "});", "", "# from a CI job", `ssh ${name}@${server.value?.ip ?? "your-server"} '${command.value}'`].join("\n"),
}));
</script>

<template>
  <Remote v-slot="{ data: found }" :from="cache" what="The page cache" height="14rem">
    <p v-if="found.supported === false" class="border bg-card p-5 text-[13px] text-muted-foreground">There is no page cache for this app: its pages come from a server of its own.</p>
    <template v-else>
      <PageCacheCard :cache="found" @change="took" />
      <InfoBanner v-if="type === 'laravel' && found.enabled">Laravel marks its answers private, so nothing is kept until a route says so. On routes without a session, add <code class="whitespace-nowrap font-mono text-foreground">->middleware('cache.headers:public;max_age=600')</code>.</InfoBanner>

      <Section v-if="found.enabled" title="Empty some pages" description="The rest of the cache stays warm.">
        <form class="space-y-3" @submit.prevent="purge">
          <Field v-slot="{ id }" label="Pages" :error="(pages.trim() && wrong) || purgeErrors.message.value" hint="One per line. With * at the end, all that starts like it.">
            <TextArea :id="id" v-model="pages" mono :rows="3" placeholder="/blog/hello-world/&#10;/category/news/*" @input="purged = null" />
          </Field>
          <div class="flex items-center gap-3">
            <Button type="submit" variant="outline" size="sm" :disabled="!list.length || !!wrong || isBusy('cache/purge')"><Spinner v-if="isBusy('cache/purge')" class="size-3.5" />Empty {{ list.length > 1 ? `these ${list.length}` : "it" }}</Button>
            <Status v-if="purged !== null" :tone="purged ? 'ok' : 'idle'">{{ purged ? `${purged} ${purged === 1 ? "file" : "files"} deleted` : "None of them was in the cache" }}</Status>
          </div>
        </form>
      </Section>

      <Section v-if="'exclude' in found || 'cookies' in found || 'params' in found" title="Exceptions" description="Sessions, logins, carts, forms, wp-admin and searches are never cached. Add what is special to this app.">
        <div class="grid gap-6 sm:grid-cols-2">
          <ListCard v-if="found.exclude" name="cache/exclude" label="Paths never cached" :hint="`One per line, * for anything. ${found.exclude_max ?? 50} at most.`" placeholder="/cart*&#10;/checkout*" :items="found.exclude" :parse="parsePaths" :problem="(items) => pathsProblem(items, found.exclude_max)" :call="(exclude) => (api) => api.put(path('cache', 'exclude'), { exclude })" @saved="took" />
          <ListCard v-if="found.cookies" name="cache/cookies" label="Cookies that skip the cache" hint="A currency or a language chosen by a cookie. pll_* is every name that starts so." placeholder="wmc_current_currency&#10;pll_*" :items="found.cookies" :parse="parseNames" :problem="(items) => cookiesProblem(items, found.cookies_max)" :call="(cookies) => (api) => api.put(path('cache', 'cookies'), { cookies })" @saved="took" />
          <ListCard v-if="found.params" name="cache/params" label="Tracking parameters" hint="Links that differ only in these are one page. utm_*, fbclid and gclid are known already." placeholder="ref&#10;mc_eid" :items="found.params" :parse="parseNames" :problem="(items) => paramsProblem(items, found.params_max)" :call="(params) => (api) => api.put(path('cache', 'params'), { params })" :refresh="[data('cache')]" />
        </div>
      </Section>

      <Section v-if="'warm' in found" title="Warming" description="After a deploy or an emptying, Cipi opens the home page and the first pages of the sitemap, so that no visitor waits for them.">
        <template #actions><Status :tone="found.warm ? 'ok' : 'idle'">{{ found.warm ? "On" : "Off" }}</Status></template>
        <form class="flex flex-wrap items-end gap-2" @submit.prevent="setWarm(true)">
          <Field v-slot="{ id }" class="mr-2 w-44" label="Pages to open" :error="warmWrong"><Input :id="id" v-model="warm" class="font-mono text-[13px]" inputmode="numeric" maxlength="3" /></Field>
          <Button type="submit" variant="outline" class="h-9" :disabled="!!warmWrong || isBusy('cache/warm') || (found.warm && Number(warm) === (found.warm_max ?? 30))">{{ found.warm ? "Save" : "Turn on" }}</Button>
          <Button v-if="found.warm" variant="ghost" class="h-9" :disabled="isBusy('cache/warm')" @click="setWarm(false)">Turn off</Button>
          <Button v-if="found.enabled" variant="ghost" class="h-9" :disabled="isBusy('cache/warm/now')" @click="warmNow"><Spinner v-if="isBusy('cache/warm/now')" class="size-3.5" />Warm it now</Button>
        </form>
      </Section>
    </template>
  </Remote>

  <ObjectCacheCard v-if="type === 'wordpress' || type === 'custom'" />
  <ValkeyCard v-if="type === 'laravel'" />

  <Section v-if="now?.enabled" title="When the content changes" :description="now.clear_on_deploy === false ? 'Neither a deploy nor an edit empties the cache. Let the app do it.' : 'A deploy empties the cache by itself. For an edit without one, let the app do it.'">
    <Details>
      <DetailRow label="Everything" hint="As the app's user"><CopyText :value="command" label="the command" /></DetailRow>
      <DetailRow label="Some pages"><CopyText :value="`${command} /blog/hello-world/ '/blog/*'`" label="the command" /></DetailRow>
      <DetailRow label="Is it cached?" hint="HIT, MISS or BYPASS"><CopyText :value="`curl -sI ${siteUrl(app)} | grep -i x-cache-status`" label="the command" /></DetailRow>
    </Details>
    <div class="mt-5">
      <SegmentedControl :model-value="how" :options="[{ value: 'wordpress', label: 'WordPress plugin' }, { value: 'php', label: 'Laravel and PHP' }, { value: 'deploy', label: 'Your own deploy' }]" variant="plain" size="md" aria-label="How the app empties the cache" @update:model-value="how = $event" />
      <Terminal class="mt-3" :lines="recipes[how] ?? ''" :title="how === 'wordpress' ? 'Empties the pages an edit touches' : how === 'php' ? 'Empties pages from your code' : 'Empties it from a recipe'" />
    </div>
  </Section>
</template>
