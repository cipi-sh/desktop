import { Lightbulb } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { nameOf, titled } from "./lib/files";
import { useBriefs } from "./store";

export function commands(): Command[] {
  const { briefs } = useBriefs();
  const base = { group: "Brief", scopes: ["main"] as Command["scopes"], inPalette: true, icon: Lightbulb };
  return [
    { ...base, id: "brief.new", title: "New brief", detail: "For something that is not a project yet", keywords: "idea brief project specs", run: (ctx) => ctx.push("/brief?new=1") },
    ...Object.values(briefs).flatMap((b): Command[] => {
      if (!b?.there) return [];
      const name = b.site.startsWith("brief:") ? titled(b.pieces.find((p) => p.path === "BRIEF.md")?.text ?? "").title || nameOf(b.site.slice(6)) : b.site;
      return [{ ...base, id: `brief.open.${b.site}`, title: `Brief of ${name}`, detail: "", keywords: "idea notes drawings specs", onSearch: true, run: (ctx) => ctx.push(`/brief/${encodeURIComponent(b.site)}`) }];
    }),
  ];
}
