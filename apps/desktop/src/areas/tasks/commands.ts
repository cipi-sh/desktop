import { ListChecks } from "lucide-vue-next";

import { useBriefs } from "@/areas/brief/store";
import type { Command } from "@/lib/shortcuts/registry";

import { tasksOf } from "./lib/task";

/** The tasks that are not done, by what they say. */
export function commands(): Command[] {
  const { briefs } = useBriefs();
  return Object.values(briefs).flatMap((b): Command[] =>
    tasksOf(b?.pieces ?? []).filter((t) => t.status !== "done").map((t) => ({
      group: "Tasks", scopes: ["main"], inPalette: true, onSearch: true, icon: ListChecks, id: `tasks.open.${b!.site}.${t.path}`, title: t.title, detail: b!.site.replace(/^brief:/, ""), keywords: "task todo backlog",
      run: (ctx) => ctx.push(`/tasks/${encodeURIComponent(b!.site)}?task=${encodeURIComponent(t.path)}`),
    })),
  );
}
