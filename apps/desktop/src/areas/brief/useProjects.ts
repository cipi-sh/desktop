import { computed, onMounted, ref, watch, type ComputedRef, type Ref } from "vue";

import { useSites } from "@/areas/toolbox/lib/useSites";
import { inColumn, tasksOf, type Task } from "@/areas/tasks/lib/task";
import { storiesOf, type Story } from "@/areas/tasks/lib/stories";
import { usePoll } from "@/composables/usePoll";
import type { SiteEntry } from "@/ipc/types";

import type { Brief, Loose } from "./api";
import { nameOf, titled } from "./lib/files";
import { useBriefs } from "./store";

/** A site, or a brief that is not one yet. */
export interface Project {
  /** The name of the site, or `brief:<name>`. */
  id: string;
  name: string;
  loose: boolean;
  site: SiteEntry;
  url: string;
  brief: Brief | undefined;
  tasks: Task[];
  stories: Story[];
  /** What comes next of both, and what is done. */
  work: { status: Task["status"] }[];
}

const titleOf = (brief: Brief | undefined): string => titled(brief?.pieces.find((p) => p.path === "BRIEF.md")?.text ?? "").title;

/** The same object while nothing changed: cards are not drawn again. */
const made = new WeakMap<Brief, Pick<Project, "tasks" | "stories" | "work">>();
function workOf(brief: Brief | undefined): Pick<Project, "tasks" | "stories" | "work"> {
  if (!brief) return { tasks: [], stories: [], work: [] };
  let now = made.get(brief);
  if (!now) {
    const [tasks, stories] = [tasksOf(brief.pieces), storiesOf(brief.flow)];
    made.set(brief, (now = { tasks, stories, work: [...tasks, ...stories] }));
  }
  return now;
}
export const entryOf = (l: Loose): SiteEntry => ({ name: l.site, document_root: l.root, php: "8.4", secure: false, kind: "parked" }) as SiteEntry;

/** Every project of this computer and its brief, looked at now and then. */
export function useProjects(every = 10_000): { projects: ComputedRef<Project[]>; withBrief: ComputedRef<Project[]>; ready: Ref<boolean>; refresh: () => Promise<void> } {
  const { sites, urlOf, ready: sitesReady } = useSites();
  const { briefs, loose, known, look, lookLoose } = useBriefs();
  const ready = ref(known.value && sites.value.length > 0);
  const refresh = async (): Promise<void> => {
    await lookLoose().catch(() => {});
    await look([...sites.value.map((s) => s.name), ...loose.value.map((l) => l.site)]).catch(() => {});
  };
  const projects = computed<Project[]>(() => [
    ...sites.value.map((site): Project => ({ id: site.name, name: site.name, loose: false, site, url: urlOf(site), brief: briefs[site.name], ...workOf(briefs[site.name]) })),
    ...loose.value.map((l): Project => ({ id: l.site, name: titleOf(briefs[l.site]) || nameOf(l.site.slice(6)), loose: true, site: entryOf(l), url: "", brief: briefs[l.site], ...workOf(briefs[l.site]) })),
  ]);
  onMounted(() => void sitesReady.then(refresh).finally(() => (ready.value = true)));
  watch(() => sites.value.map((s) => s.name).join(), () => void refresh());
  usePoll(refresh, every);
  return { projects, ready, refresh, withBrief: computed(() => projects.value.filter((p) => p.brief?.there || p.loose || p.work.length)) };
}

/** One project, followed closely while it is looked at. */
export function useProject(id: () => string, site: () => SiteEntry | null, url: () => string): ComputedRef<Project | null> {
  const { briefs, look, freshen } = useBriefs();
  watch(id, (now) => now && void look([now]).then(() => freshen(now)).catch(() => {}), { immediate: true });
  usePoll(async () => id() && look([id()]), 2500);
  return computed(() => {
    const [entry, name] = [site(), id()];
    if (!entry) return null;
    const loose = name.startsWith("brief:");
    return { id: name, name: loose ? titleOf(briefs[name]) || nameOf(name.slice(6)) : name, loose, site: entry, url: url(), brief: briefs[name], ...workOf(briefs[name]) };
  });
}
export const nextTask = (p: Project): Task | undefined => inColumn(p.tasks, "backlog")[0];
