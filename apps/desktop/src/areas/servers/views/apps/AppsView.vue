<script setup lang="ts">
import { ArrowDown, ArrowUp, ArrowUpRight, Ellipsis, GitBranch, KeyRound, LayoutGrid, Lock, Pause, Play, Plus, Rocket, ScrollText, Search, SearchX, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { segment } from "../../api";
import { ago, count, duration, fullDate, str } from "../../lib/format";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServer, useServerData } from "../../useServer";
import { canDeploy, engineLabel, envOf, kindLabel, runtimeLabel, isOctane, siteUrl, triggerLabel, type App, type Engine, type LastDeploy } from "./app";
import AppStatus from "./AppStatus.vue";
import CreateAppDialog from "./create/CreateAppDialog.vue";
import EnvTag from "./EnvTag.vue";
import { groupApps, searchApps, sortApps, typeCounts, type Sort, type SortKey } from "./list";
import { useStored } from "../../useStored";
import { useAppActions } from "./useAppActions";

/** The apps of a server: found by type and by any word of theirs, with their
 *  previews under them. */
const { id, server } = useServer();
const router = useRouter();
const actions = useAppActions();
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"));
const deploys = useServerData<Record<string, LastDeploy | null>>("deploys", (api) => api.get("/deploys/last"));
const engines = useServerData<{ engines?: Engine[] }>("dbs/engines", (api) => api.get("/dbs/engines"));

const search = ref("");
const type = useStored<string>("apps.type", "all");
const sort = useStored<Sort>("apps.sort", { by: "name", down: false });
const creating = ref(false);

const last = computed(() => deploys.data.value ?? {});
const groups = computed(() => groupApps(apps.data.value ?? []));
const chips = computed(() => [{ key: "all", label: "All", count: groups.value.length }, ...typeCounts(groups.value)]);
const chosen = computed(() => (chips.value.some((chip) => chip.key === type.value) ? type.value : "all"));
const shown = computed(() => {
  const ofType = chosen.value === "all" ? groups.value : groups.value.filter((group) => typeCounts([group])[0]?.key === chosen.value);
  return sortApps(searchApps(ofType, search.value), sort.value, last.value);
});
const rows = computed(() => shown.value.flatMap(({ app, previews }) => [{ app, nested: false }, ...previews.map((preview) => ({ app: preview, nested: true }))]));
const nested = computed(() => rows.value.filter((row) => row.nested).length);

/** An older server does not say how the last deploys went. */
const told = computed(() => deploys.data.value !== null || !deploys.error.value);
const heads = computed<{ key: SortKey | null; label: string; class?: string }[]>(() => [
  { key: "name", label: "App" },
  { key: "type", label: "Type", class: "w-[118px] xl:w-[150px]" },
  { key: null, label: "Database", class: "hidden w-[120px] xl:table-cell" },
  { key: null, label: "Branch", class: "hidden w-[130px] xl:table-cell" },
  ...(told.value ? [{ key: "deploy" as const, label: "Last deploy", class: "w-[146px] xl:w-[190px]" }] : []),
  { key: "status", label: "Status", class: "w-[106px] xl:w-[116px]" },
]);

const to = (app: App, section = ""): string => `/servers/${id}/apps/${segment(app.app)}${section ? `/${section}` : ""}`;

function sortBy(key: SortKey): void {
  sort.value = { by: key, down: sort.value.by === key ? !sort.value.down : false };
}

function clear(): void {
  search.value = "";
  type.value = "all";
}

function refresh(): void {
  void apps.refresh();
  void deploys.refresh();
}

function database(app: App): string {
  const own = engineLabel(app.engine, engines.data.value?.engines);
  const linked = app.databases?.length ?? 0;
  if (own) return linked ? `${own} +${linked}` : own;
  return linked ? (app.databases?.[0]?.name ?? "") + (linked > 1 ? ` +${linked - 1}` : "") : "";
}

/** The whole story of the last deploy, for whoever rests the pointer on it. */
function story(deploy: LastDeploy): string {
  return [
    `${deploy.kind === "rollback" ? "Rollback" : "Deploy"} ${deploy.result === "failed" ? "failed" : "finished"}`,
    deploy.release ? `release ${deploy.release}` : "",
    str(deploy.commit).slice(0, 7),
    typeof deploy.duration === "number" ? `took ${duration(deploy.duration)}` : "",
    `started by ${triggerLabel(deploy.trigger)}`,
    fullDate(deploy.finished_at),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Up and down go through the apps, as in any list. */
function move(event: KeyboardEvent, by: number): void {
  const links = [...((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-app-link]") ?? [])];
  const at = links.indexOf(document.activeElement as HTMLElement);
  const next = links[at + by];
  if (at < 0 || !next) return;
  event.preventDefault();
  next.focus();
}
const open = (app: App): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser(siteUrl(app)));
</script>

<template>
  <ServerPage title="Apps" :refreshing="apps.refreshing.value" @refresh="refresh">
    <template #actions>
      <Button @click="creating = true"><Plus /> New app</Button>
    </template>

    <Remote v-slot="{ error }" :from="apps" what="Apps" height="22rem">
      <EmptyState
        v-if="groups.length === 0"
        :icon="LayoutGrid"
        :title="`No apps on ${server?.name ?? 'this server'} yet`"
        description="An app is a site of its own: its domain, its Linux user, its database and its deploys. Cipi sets all of it up from a Git repository, or from files you upload."
      >
        <Button variant="outline" @click="creating = true"><Plus /> Create the first app</Button>
      </EmptyState>

      <div v-else class="space-y-4">
        <InfoBanner v-if="error" variant="warning">Showing what was read before. {{ error.message }}</InfoBanner>
        <div class="flex items-start gap-3">
          <FilterChips class="min-w-0 flex-1" :chips="chips" :model-value="chosen" label="Filter by type" @update:model-value="type = $event" />
          <div class="relative w-60 shrink-0">
            <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
            <Input v-model="search" class="h-7 bg-card pl-8 text-[13px]" placeholder="Name, domain, branch" aria-label="Search the apps" />
          </div>
        </div>

        <EmptyState v-if="rows.length === 0" :icon="SearchX" title="No app matches" :description="search ? `Nothing here holds “${search}”.` : 'There is no app of this type.'">
          <Button variant="outline" @click="clear">Show every app</Button>
        </EmptyState>

        <div v-else class="border bg-card">
          <table class="w-full table-fixed border-collapse text-[13px]">
            <thead>
              <tr class="h-9 border-b text-left text-xs text-muted-foreground">
                <th v-for="head in heads" :key="head.label" scope="col" class="px-3 font-medium first:pl-4" :class="head.class" :aria-sort="head.key === sort.by ? (sort.down ? 'descending' : 'ascending') : undefined">
                  <button v-if="head.key" type="button" class="-mx-1 inline-flex items-center gap-1 px-1 hover:text-foreground" :class="head.key === sort.by ? 'text-foreground' : ''" @click="sortBy(head.key)">
                    {{ head.label }}
                    <component :is="sort.down ? ArrowDown : ArrowUp" v-if="head.key === sort.by" class="size-3" aria-hidden="true" />
                  </button>
                  <template v-else>{{ head.label }}</template>
                </th>
                <th scope="col" class="w-[52px] xl:w-[84px]"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody @keydown.down="move($event, 1)" @keydown.up="move($event, -1)">
              <tr
                v-for="{ app, nested: isNested } in rows"
                :key="app.app"
                class="group h-[54px] cursor-pointer border-b last:border-b-0 focus-within:bg-secondary/60 hover:bg-secondary/60"
                :class="isNested ? 'h-[46px]' : ''"
                @click="router.push(to(app))"
              >
                <td class="py-2 pl-4 pr-3">
                  <div class="flex items-center gap-2.5" :class="isNested ? 'pl-3' : ''">
                    <GitBranch v-if="isNested" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <RouterLink
                          :to="to(app)"
                          data-app-link
                          class="truncate font-semibold focus-visible:outline-none focus-visible:underline"
                          :class="isNested ? 'font-mono text-[12.5px] font-medium' : 'text-sm'"
                          :title="isNested ? `${app.app}, the preview of this branch` : undefined"
                          @click.stop
                          >{{ isNested ? app.branch || app.app : app.app }}</RouterLink
                        >
                        <EnvTag v-if="!isNested" :env="envOf(app)" />
                      </div>
                      <div class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Lock v-if="app.force_https" class="size-3 shrink-0" aria-label="Always on HTTPS" />
                        <span class="truncate font-mono text-[11.5px]">{{ app.domain }}</span>
                        <span v-if="app.aliases?.length" class="shrink-0" :title="app.aliases.join(', ')">+{{ app.aliases.length }}</span>
                        <KeyRound v-if="app.basic_auth" class="size-3 shrink-0" aria-label="Asks for a password" />
                        <span v-if="app.redirect?.enabled" class="inline-flex shrink-0 items-center gap-1" :title="`Redirects to ${app.redirect.to}`"><ArrowUpRight class="size-3 shrink-0" /><span class="hidden xl:inline">Redirects</span></span>
                      </div>
                    </div>
                  </div>
                </td>
                <td class="px-3">
                  <template v-if="!isNested">
                    <span class="block truncate">{{ kindLabel(app) }}</span>
                    <span class="block truncate text-xs text-muted-foreground">{{ runtimeLabel(app) }}<template v-if="isOctane(app)">, Octane</template></span>
                  </template>
                  <span v-else class="text-xs text-muted-foreground">Preview</span>
                </td>
                <td class="hidden truncate px-3 text-muted-foreground xl:table-cell">{{ database(app) || "None" }}</td>
                <td class="hidden truncate px-3 font-mono text-xs text-muted-foreground xl:table-cell">{{ isNested ? "" : app.branch }}</td>
                <td v-if="told" class="px-3">
                  <Spinner v-if="deploys.loading.value" class="size-3.5" />
                  <div v-else-if="last[app.app]" :title="story(last[app.app] as LastDeploy)">
                    <span class="flex items-center gap-2">
                      <span :class="last[app.app]?.result === 'failed' ? 'text-destructive' : ''">
                        <template v-if="last[app.app]?.result === 'failed'">Failed </template><template v-else-if="last[app.app]?.kind === 'rollback'">Rolled back </template>{{ ago(last[app.app]?.finished_at) }}
                      </span>
                    </span>
                    <span class="block truncate text-xs text-muted-foreground">{{ last[app.app]?.subject || (last[app.app]?.release ? `Release ${last[app.app]?.release}` : "") }}</span>
                  </div>
                  <span v-else class="text-faint">{{ deploys.data.value ? (canDeploy(app) ? "Never" : "Uploaded files") : "" }}</span>
                </td>
                <td class="px-3"><AppStatus :app="app" :working="actions.working(app.app)" /></td>
                <td class="pr-2" @click.stop>
                  <div class="flex items-center justify-end">
                    <Button
                      v-if="canDeploy(app)"
                      variant="ghost"
                      size="icon"
                      class="hidden size-8 text-muted-foreground opacity-0 xl:inline-flex focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                      :disabled="actions.isBusy(`deploy/${app.app}`)"
                      :aria-label="`Deploy ${app.app}`"
                      :title="`Deploy ${app.app}`"
                      @click="actions.deploy(app.app)"
                      ><Rocket
                    /></Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger as-child>
                        <Button variant="ghost" size="icon" class="size-8 text-muted-foreground" :aria-label="`More for ${app.app}`"><Ellipsis /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" class="min-w-[180px]">
                        <DropdownMenuItem @select="open(app)"><ArrowUpRight class="size-4" /> Open in the browser</DropdownMenuItem>
                        <DropdownMenuItem v-if="canDeploy(app)" :disabled="actions.isBusy(`deploy/${app.app}`)" @select="actions.deploy(app.app)"><Rocket class="size-4" /> Deploy</DropdownMenuItem>
                        <DropdownMenuItem @select="router.push(to(app, 'logs'))"><ScrollText class="size-4" /> Logs</DropdownMenuItem>
                        <DropdownMenuItem v-if="app.suspended" @select="actions.resume(app)"><Play class="size-4" /> Resume</DropdownMenuItem>
                        <DropdownMenuItem v-else @select="actions.suspend(app)"><Pause class="size-4" /> Suspend</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem class="text-destructive focus:text-destructive" @select="actions.remove(app)"><Trash2 class="size-4" /> Delete app</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs text-muted-foreground">
          {{ shown.length === groups.length ? count(groups.length, "app") : `${shown.length} of ${count(groups.length, "app")}` }}<template v-if="nested"> and {{ count(nested, "preview") }}</template>
        </p>
      </div>
    </Remote>

    <CreateAppDialog v-model:open="creating" :apps="apps.data.value ?? []" />
  </ServerPage>
</template>
