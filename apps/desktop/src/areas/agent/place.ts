import type { Project } from "@/areas/brief/useProjects";
import { useDocsStore } from "@/areas/docs/store";
import { tasksOf } from "@/areas/tasks/lib/task";
import type { Place } from "@/areas/site/assistant/useChats";
import { FRAMEWORKS } from "@/areas/site/assistant/words";

const { docs } = useDocsStore();

/** The agent of every project where the name of a site is expected. */
export const AGENT = "agent:";

/** A project in a line: what it takes a while to find out. */
function line(p: Project): string {
  const has = (path: string): boolean => p.brief?.pieces.some((f) => f.path === path) ?? false;
  const left = tasksOf(p.brief?.pieces ?? []).filter((t) => t.status !== "done").length;
  const parts = [
    p.loose ? `"${p.name}", a brief whose project does not exist yet` : `${FRAMEWORKS[p.site.framework ?? ""] ?? "a site"}, PHP ${p.site.php}, ${p.url}`,
    has("BRIEF.md") && !p.loose ? "has a brief" : "",
    left ? `${left} ${left === 1 ? "task" : "tasks"} not done` : "",
    docs[p.id]?.there ? "has docs" : "",
    p.brief?.flow ? `uses ${p.brief.flow.kind === "larapilot" ? "Larapilot" : "Partitura"}` : "",
  ];
  return `- \`${p.id}\`: ${p.site.document_root} (${parts.filter(Boolean).join("; ")})`;
}

/** What it is told of the projects it may work in. */
export function placeOfAll(projects: readonly Project[], cipi: boolean, among: string[]): Place {
  const mine = among.length ? projects.filter((p) => among.includes(p.id)) : projects;
  return {
    root: mine.map((p) => ({ name: p.id, root: p.site.document_root })),
    among: mine.length === projects.length ? [] : mine.map((p) => p.id),
    cipi,
    everyday: ["git status", "git diff", "git log", "git show", "git branch"].flatMap((c) => [`Bash(${c}:*)`, `Bash(git -C * ${c.slice(4)}:*)`]),
    context: [
      "You are the assistant of Cipi for desktop for all the projects on the user's own computer. The folder you start in is empty and yours: leave nothing of theirs in it.",
      `The projects you may work in:\n${mine.map(line).join("\n") || "- none yet"}`,
      [
        "Before you change something in a project, read its `AGENTS.md` or `CLAUDE.md`, and its `.brief/README.md` and `.docs/README.md` if they are there.",
        "Run its commands from its own folder: `php`, `composer`, `wp` and `node` on the PATH are then the versions it uses.",
        "Cipi serves every site already, so start no web server.",
        "Name files with the project first: `shop/app/Models/User.php:42`.",
        "When something touches more than one project, say which ones first, then do one at a time.",
        "Work that is not for now can be left as a task: `.brief/README.md` of the project says how.",
      ].join(" "),
      cipi ? "The tools of `cipi` run Cipi itself: sites, domains, PHP, databases, services, logs, caught mail. Use them rather than the files of Cipi." : "",
    ].filter(Boolean).join("\n\n"),
  };
}
