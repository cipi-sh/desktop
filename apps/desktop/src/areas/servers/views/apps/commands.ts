import { GitBranch, LayoutGrid } from "lucide-vue-next";

import { useResource } from "@/composables/useResource";
import type { Command } from "@/lib/shortcuts/registry";

import { segment, serverApi, type Server } from "../../api";
import { dataKey } from "../../useServer";
import { kindLabel, previewOf, type App } from "./app";
import { sectionsOf } from "./sections";

const GROUP = "Apps";
/** Servers asked already, so that one that does not answer is not asked at every key. */
const asked = new Set<string>();

/** The apps of a server in the palette, each with its sections. They are read
 *  when the palette first opens, unless a page has read them already. */
export function appCommands(server: Server): Command[] {
  const apps = useResource<App[]>(dataKey(server.id, "apps"), () => serverApi(server.id).get<App[]>("/apps"), { immediate: false });
  if (apps.data.value === null && !asked.has(server.id)) {
    asked.add(server.id);
    queueMicrotask(() => void apps.refresh());
  }
  const entry = (id: string, more: Pick<Command, "title" | "detail" | "keywords" | "icon">, path: string): Command => ({
    id: `servers:${server.id}:apps/${id}`,
    group: GROUP,
    scopes: ["main"],
    inPalette: true,
    onSearch: true,
    run: (ctx) => ctx.push(`/servers/${server.id}/apps/${path}`),
    ...more,
  });
  return (apps.data.value ?? []).flatMap((app) => {
    const at = segment(app.app);
    return [
      entry(app.app, { title: app.app, detail: previewOf(app) ? `Preview of ${previewOf(app)}` : `${kindLabel(app)} on ${server.name}`, keywords: `app ${app.domain ?? ""} ${(app.aliases ?? []).join(" ")} ${app.branch ?? ""}`, icon: previewOf(app) ? GitBranch : LayoutGrid }, at),
      ...sectionsOf(app)
        .flatMap(({ sections }) => sections)
        .filter((section) => section.name !== "overview")
        .map((section) => entry(`${app.app}/${section.name}`, { title: section.label, detail: app.app, keywords: `${section.group} ${section.keywords}`, icon: section.icon }, `${at}/${section.name}`)),
    ];
  });
}
