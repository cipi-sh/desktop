import { BookOpenText } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { useDocsStore } from "./store";
import { pagesIn } from "./useDocs";

export function commands(): Command[] {
  const { docs } = useDocsStore();
  const base = { group: "Docs", scopes: ["main"] as Command["scopes"], inPalette: true, icon: BookOpenText };
  return [
    { ...base, id: "docs.open", title: "Search the docs", detail: "Of every project", keywords: "documentation wiki confluence pages handbook", run: (ctx) => ctx.push("/docs") },
    ...Object.values(docs).flatMap((d): Command[] => (d ? pagesIn(d).map((p) => ({ ...base, id: `docs.${d.site}.${p.id}`, title: p.id ? p.title : `Docs of ${d.site}`, detail: p.id ? d.site : "", onSearch: true, run: (ctx) => ctx.push(`/docs/${encodeURIComponent(d.site)}/${p.id}`) })) : [])),
  ];
}
