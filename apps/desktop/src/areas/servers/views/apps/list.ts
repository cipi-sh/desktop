import { str } from "../../lib/format";
import { APP_TYPES, appType, envOf, finishedAt, previewOf, typeLabel, type App, type AppType, type LastDeploy } from "./app";

/** An app with the previews of its branches, which show under it. */
export interface AppGroup {
  app: App;
  previews: App[];
}

export type SortKey = "name" | "type" | "deploy" | "status";
export interface Sort {
  by: SortKey;
  down: boolean;
}

const byName = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/** Puts every preview under its app. One whose app is not on the server, or
 *  that says it is a preview of a preview, stands by itself. */
export function groupApps(apps: readonly App[]): AppGroup[] {
  const names = new Set(apps.filter((app) => previewOf(app) === null).map((app) => app.app));
  const under = (app: App): string | null => {
    const of = previewOf(app);
    return of !== null && of !== app.app && names.has(of) ? of : null;
  };
  const groups = new Map(apps.filter((app) => under(app) === null).map((app) => [app.app, { app, previews: [] as App[] }]));
  for (const app of apps) {
    const of = under(app);
    if (of !== null) groups.get(of)?.previews.push(app);
  }
  for (const group of groups.values()) group.previews.sort((a, b) => byName(str(a.branch) || a.app, str(b.branch) || b.app));
  return [...groups.values()];
}

/** The types there are, with how many apps of each. Previews are not counted. */
export function typeCounts(groups: readonly AppGroup[]): { key: AppType; label: string; count: number }[] {
  return (Object.keys(APP_TYPES) as AppType[])
    .map((key) => ({ key, label: APP_TYPES[key], count: groups.filter((group) => appType(group.app) === key).length }))
    .filter(({ count }) => count > 0);
}

function holds(app: App, words: readonly string[]): boolean {
  const text = [app.app, app.domain, ...(app.aliases ?? []), app.repository, envOf(app), app.branch, typeLabel(app)].join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

/** An app that matches keeps all its previews; one that does not stays for the
 *  previews that do. */
export function searchApps(groups: readonly AppGroup[], search: string): AppGroup[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...groups];
  return groups.flatMap((group) => {
    if (holds(group.app, words)) return [group];
    const previews = group.previews.filter((preview) => holds(preview, words));
    return previews.length ? [{ app: group.app, previews }] : [];
  });
}

/** Names first to last; deploys newest first, and never deployed last. */
export function sortApps(groups: readonly AppGroup[], sort: Sort, deploys: Readonly<Record<string, LastDeploy | null>>): AppGroup[] {
  const value: Record<SortKey, (a: App, b: App) => number> = {
    name: () => 0,
    type: (a, b) => byName(typeLabel(a), typeLabel(b)),
    deploy: (a, b) => finishedAt(deploys[b.app]) - finishedAt(deploys[a.app]),
    status: (a, b) => Number(!!b.suspended) - Number(!!a.suspended) || Number(deploys[b.app]?.result === "failed") - Number(deploys[a.app]?.result === "failed"),
  };
  const turn = sort.down ? -1 : 1;
  return [...groups].sort(({ app: a }, { app: b }) => (value[sort.by](a, b) || (sort.by === "name" ? byName(a.app, b.app) : 0)) * turn || byName(a.app, b.app));
}
