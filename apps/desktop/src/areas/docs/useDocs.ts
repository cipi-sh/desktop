import { computed, onMounted, ref, shallowRef, watch, type ComputedRef, type Ref } from "vue";

import type { Piece } from "@/areas/brief/api";
import { nameOf, titled } from "@/areas/brief/lib/files";
import { useSites } from "@/areas/toolbox/lib/useSites";
import { usePoll } from "@/composables/usePoll";
import type { SiteEntry } from "@/ipc/types";

import type { Docs, InGit } from "./api";
import { linkMap } from "./lib/links";
import { flat, front, pagesOf, treeOf, type Leaf } from "./lib/tree";
import { useDocsStore } from "./store";

/** What a dialog was asked for, by the tree or by a page. */
export type Asked = { what: "new"; parent: string } | { what: "rename" | "move" | "delete"; leaf: Leaf } | { what: "commit" } | { what: "history"; leaf: Leaf };
export const asked = shallowRef<Asked | null>(null);
/** The page just made, which opens to be written. */
export const fresh = ref<string | null>(null);

/** Pages kept elsewhere in the project have `~/` before their path. */
export const ELSEWHERE = "~/";
export interface Beside {
  id: string;
  path: string;
  title: string;
  text: string;
}
export interface Group {
  name: string;
  pages: Beside[];
}
const besideOf = (p: Piece): Beside => {
  const name = /(^|\/)README\.md$/i.test(p.path) && !p.path.includes("/") ? "README" : titled(front(p.text ?? "").body).title || nameOf(p.path);
  return { id: ELSEWHERE + p.path, path: p.path, title: name, text: p.text ?? "" };
};

export interface ProjectDocs {
  docs: ComputedRef<Docs | undefined>;
  git: ComputedRef<InGit | null | undefined>;
  home: ComputedRef<Leaf | null>;
  tree: ComputedRef<Leaf[]>;
  byId: ComputedRef<Map<string, Leaf>>;
  /** Every page that has a text, in the order they are read. */
  pages: ComputedRef<(Leaf & { file: string; path: string })[]>;
  links: ComputedRef<ReturnType<typeof linkMap>>;
  groups: ComputedRef<Group[]>;
  /** The paths of the pages that are not committed. */
  open: ComputedRef<Set<string>>;
}
const made = new WeakMap<Docs, { all: ReturnType<typeof treeOf>; links: ReturnType<typeof linkMap> }>();
const NONE = { all: treeOf([]), links: linkMap([]) };
function readIn(docs: Docs | undefined): typeof NONE {
  if (!docs) return NONE;
  let now = made.get(docs);
  if (!now) made.set(docs, (now = { all: treeOf(docs.pages, docs.orders), links: linkMap(pagesOf(docs.pages)) }));
  return now;
}
export const pagesIn = (docs: Docs | undefined): (Leaf & { file: string; path: string })[] => {
  const { home, tree } = readIn(docs).all;
  return [...(home ? [home] : []), ...flat(tree)].filter((l): l is Leaf & { file: string } => !!l.file).map((l) => ({ ...l, path: l.file }));
};

/** The docs of one project, as everything here shows them. */
export function useProjectDocs(site: () => string): ProjectDocs {
  const { docs, git, beside } = useDocsStore();
  const mine = computed(() => docs[site()]);
  const read = computed(() => readIn(mine.value));
  return {
    docs: mine,
    git: computed(() => git[site()]),
    home: computed(() => read.value.all.home),
    tree: computed(() => read.value.all.tree),
    byId: computed(() => read.value.all.byId),
    pages: computed(() => pagesIn(mine.value)),
    links: computed(() => read.value.links),
    groups: computed(() => {
      const all = (beside[site()] ?? []).map(besideOf);
      const from = (folder: string): Beside[] => all.filter((p) => p.path.startsWith(folder));
      return [{ name: "In the project", pages: all.filter((p) => !p.path.startsWith(".")) }, { name: "Larapilot", pages: from(".larapilot/") }, { name: "Partitura", pages: from(".partitura/") }].filter((g) => g.pages.length);
    }),
    open: computed(() => new Set((git[site()]?.changed ?? []).map((c) => c.path.replace(/^\.docs\//, "")))),
  };
}

/** Every site and its docs, looked at now and then. */
export function useAllDocs(): { sites: ComputedRef<SiteEntry[]>; withDocs: ComputedRef<SiteEntry[]>; urlOf: (s: SiteEntry) => string; ready: Ref<boolean> } {
  const { sites, urlOf, ready: known } = useSites();
  const { docs, look, lookGit } = useDocsStore();
  const ready = ref(Object.keys(docs).length > 0);
  const names = (): string[] => sites.value.map((s) => s.name);
  const withDocs = computed(() => sites.value.filter((s) => docs[s.name]?.there));
  const refresh = async (): Promise<void> => void (await look(names()).catch(() => {}));
  const inGit = async (): Promise<void> => void (await lookGit(withDocs.value.map((s) => s.name)).catch(() => {}));
  onMounted(() => void known.then(refresh).then(inGit).finally(() => (ready.value = true)));
  watch(() => names().join(), () => void refresh());
  usePoll(refresh, 10_000);
  usePoll(inGit, 45_000);
  return { sites: computed(() => sites.value), withDocs, urlOf, ready };
}
