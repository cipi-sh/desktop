import { Import, LayoutDashboard, Pencil, Plus, Server as ServerIcon } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { addingServer, editingServer, importingServers } from "./connections/dialogs";
import { pagePath, SERVER_PAGES } from "./pages";
import { providerCommands } from "./providers/commands";
import { useServers } from "./useServers";
import { appCommands } from "./views/apps/commands";

const GROUP = "Servers";

/** The area in the palette: the pages of the server one is on, every server,
 *  and, once something is typed, every page of every server. */
export function commands(): Command[] {
  const { servers, current } = useServers();
  const list: Command[] = [
    { id: "servers:fleet", title: "Fleet", detail: "All servers", keywords: "servers dashboard", group: GROUP, icon: LayoutDashboard, scopes: ["main"], inPalette: true, run: (ctx) => ctx.push("/servers") },
    {
      id: "servers:add",
      title: "Connect a server",
      keywords: "add new cipi token",
      group: GROUP,
      icon: Plus,
      scopes: ["main"],
      inPalette: true,
      run: (ctx) => {
        ctx.push("/servers");
        addingServer.value = true;
      },
    },
    {
      id: "servers:import",
      title: "Import servers from cipi-cli",
      keywords: "profiles cli",
      group: GROUP,
      icon: Import,
      scopes: ["main"],
      inPalette: true,
      onSearch: true,
      run: (ctx) => {
        ctx.push("/servers");
        importingServers.value = true;
      },
    },
  ];
  for (const server of servers.value) {
    const here = server.id === current.value?.id;
    list.push({
      id: `servers:${server.id}`,
      title: server.name,
      detail: server.url.replace(/^https?:\/\//, ""),
      keywords: `server ${server.hostname ?? ""} ${server.ip ?? ""}`,
      group: GROUP,
      icon: ServerIcon,
      scopes: ["main"],
      inPalette: true,
      onSearch: servers.value.length > 5 && !here,
      run: (ctx) => ctx.push(`/servers/${server.id}`),
    });
    if (server.paused) continue;
    for (const page of SERVER_PAGES.filter((p) => p.path !== "")) {
      list.push({
        id: `servers:${server.id}:${page.path}`,
        title: page.label,
        detail: server.name,
        keywords: `${page.group} ${page.keywords ?? ""}`,
        group: GROUP,
        icon: page.icon,
        scopes: ["main"],
        inPalette: true,
        onSearch: true,
        run: (ctx) => ctx.push(pagePath(server.id, page)),
      });
    }
    list.push({
      id: `servers:${server.id}:connection`,
      title: "Edit connection",
      detail: server.name,
      keywords: "token address rename",
      group: GROUP,
      icon: Pencil,
      scopes: ["main"],
      inPalette: true,
      onSearch: true,
      run: (ctx) => {
        ctx.push("/servers");
        editingServer.value = { ...server };
      },
    });
  }
  if (current.value && !current.value.paused) list.push(...appCommands(current.value));
  return [...list, ...providerCommands()];
}
