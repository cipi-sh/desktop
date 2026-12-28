import type { Command } from "@/lib/shortcuts/registry";

import { TOOLS } from "./tools";

/** Every tool, by any of the words people look for it with. */
export function commands(): Command[] {
  return TOOLS.map((tool) => ({
    id: `toolbox.${tool.id}`,
    title: tool.title,
    detail: tool.hint,
    keywords: tool.keywords,
    group: "Toolbox",
    icon: tool.icon,
    scopes: ["main"],
    inPalette: true,
    onSearch: true,
    run: (ctx) => ctx.push(`/toolbox/${tool.id}`),
  }));
}
