import { Radar, ShieldCheck } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { open, problems } from "./lib/summary";
import { useSecurity } from "./store";

/** A look at the sites, and the page of each one. */
export function commands(): Command[] {
  const { state, scan } = useSecurity();
  const base = { group: "Security", scopes: ["main"] as Command["scopes"], inPalette: true };
  return [
    { ...base, id: "security.scan", title: "Look for vulnerabilities now", detail: "All the sites", keywords: "security scan checkpoint audit cve", icon: Radar, run: (ctx) => {
      void scan(Object.keys(state.reports)).catch(() => {});
      ctx.push("/security");
    } },
    ...Object.values(state.reports).map((r): Command => ({ ...base, id: `security.site.${r.site}`, title: `Security of ${r.site}`, detail: problems(open(r).length), keywords: "security vulnerabilities", icon: ShieldCheck, onSearch: true, run: (ctx) => ctx.push(`/security/${r.site}`) })),
  ];
}
