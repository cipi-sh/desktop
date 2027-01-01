import { Document, parseDocument } from "yaml";

import type { Piece } from "@/areas/brief/api";
import { fileOf, slug, titled, today } from "@/areas/brief/lib/files";

export type Status = "backlog" | "doing" | "review" | "done";
export const COLUMNS: readonly { status: Status; name: string; hint: string }[] = [
  { status: "backlog", name: "Backlog", hint: "What comes next, the first on top" },
  { status: "doing", name: "In progress", hint: "Being done now" },
  { status: "review", name: "To check", hint: "Done: have a look" },
  { status: "done", name: "Done", hint: "Checked" },
];

export interface Check {
  text: string;
  done: boolean;
}
export interface Task {
  /** From `.brief`: `tasks/012-remind-by-email.md`. */
  path: string;
  number: number;
  title: string;
  status: Status;
  order: number;
  from: string[];
  /** What and why. */
  text: string;
  checks: Check[];
  /** The other parts, as they are written: what was done, what was sent back. */
  rest: string;
  /** The day it was checked. */
  finished: string;
  changed: number;
}

const FENCE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;
const DONE_WHEN = /^done when:?$/i;

/** What people and assistants write for the same thing. */
function statusOf(said: unknown): Status {
  const word = String(said ?? "").toLowerCase().replace(/[\s_-]+/g, " ").trim();
  if (["doing", "in progress", "wip", "started"].includes(word)) return "doing";
  if (["review", "in review", "to check", "to review"].includes(word)) return "review";
  if (["done", "completed", "complete", "closed"].includes(word)) return "done";
  return "backlog";
}

function parts(text: string): { heading: string; lines: string[] }[] {
  const all: { heading: string; lines: string[] }[] = [{ heading: "", lines: [] }];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^##[ \t]+(.+?)[ \t#]*$/.exec(line);
    if (match) all.push({ heading: match[1]!, lines: [] });
    else all[all.length - 1]!.lines.push(line);
  }
  return all;
}

export function readTask(path: string, raw: string, changed = 0): Task {
  const fence = FENCE.exec(raw);
  let facts: Record<string, unknown> = {};
  try {
    const read = fence ? (parseDocument(fence[1]!).toJS() as unknown) : null;
    if (read && typeof read === "object" && !Array.isArray(read)) facts = read as Record<string, unknown>;
  } catch {
    // Written badly: what is under it still counts.
  }
  const number = Number(/^(\d+)/.exec(fileOf(path))?.[1] ?? 0);
  const { title, body } = titled(fence ? raw.slice(fence[0].length) : raw);
  const [first, ...others] = parts(body);
  const checks: Check[] = [];
  const text = [first!.lines.join("\n").trim()];
  const rest: string[] = [];
  for (const part of others) {
    if (!DONE_WHEN.test(part.heading)) {
      rest.push(`## ${part.heading}\n${part.lines.join("\n")}`.trim());
      continue;
    }
    const left: string[] = [];
    for (const line of part.lines) {
      const match = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
      if (match) checks.push({ done: match[1] !== " ", text: match[2]!.trim() });
      else left.push(line);
    }
    if (left.join("").trim()) text.push(left.join("\n").trim());
  }
  const order = Number(facts.order);
  const from = facts.from;
  return {
    path, number, changed, checks,
    title: title || fileOf(path).replace(/\.md$/, "").replace(/^\d+-/, "").replace(/-/g, " "),
    status: statusOf(facts.status),
    order: facts.order !== undefined && Number.isFinite(order) ? order : number * 10,
    from: (Array.isArray(from) ? from : from ? [from] : []).map(String),
    finished: facts.finished instanceof Date ? today(facts.finished) : String(facts.finished ?? ""),
    text: text.filter(Boolean).join("\n\n"),
    rest: rest.join("\n\n"),
  };
}

/** Writes a task again. What the front matter says besides is kept. */
export function writeTask(task: Task, before = ""): string {
  const fence = FENCE.exec(before);
  let facts: Document = parseDocument(fence?.[1] ?? "");
  if (facts.errors.length || !facts.contents || !("items" in facts.contents)) facts = new Document({});
  facts.set("status", task.status);
  facts.set("order", task.order);
  if (task.from.length) facts.set("from", facts.createNode(task.from, { flow: true }));
  else facts.delete("from");
  if (task.finished) facts.set("finished", task.finished);
  else facts.delete("finished");
  const checks = task.checks.filter((c) => c.text.trim()).map((c) => `- [${c.done ? "x" : " "}] ${c.text.trim()}`);
  return [
    `---\n${facts.toString({ flowCollectionPadding: false, lineWidth: 0 }).trim()}\n---`,
    `# ${task.title.replace(/\s+/g, " ").trim() || "Untitled"}`,
    task.text.trim(),
    checks.length ? `## Done when\n\n${checks.join("\n")}` : "",
    task.rest.trim(),
  ].filter(Boolean).join("\n\n") + "\n";
}

export const tasksOf = (pieces: readonly Piece[]): Task[] =>
  pieces.filter((p) => /^tasks\/[^/]+\.md$/.test(p.path) && p.text !== null && !/readme/i.test(p.path)).map((p) => readTask(p.path, p.text!, p.changed));

/** The backlog and what is under way by order, what is done from the last. */
export function inColumn(tasks: readonly Task[], status: Status): Task[] {
  const these = tasks.filter((t) => t.status === status);
  return status === "done"
    ? these.sort((a, b) => b.finished.localeCompare(a.finished) || b.changed - a.changed)
    : these.sort((a, b) => a.order - b.order || a.number - b.number);
}

/** The order that puts a task between two others, without touching them. */
export function between(before: Task | undefined, after: Task | undefined): number {
  if (!before && !after) return 10;
  if (!before) return after!.order - 10;
  if (!after) return before.order + 10;
  const middle = (before.order + after.order) / 2;
  return Number.isInteger(before.order) && Number.isInteger(after.order) && after.order - before.order > 1 ? Math.round(middle) : middle;
}

export function newTask(tasks: readonly Task[], title: string, more: Partial<Task> = {}): Task {
  const number = Math.max(0, ...tasks.map((t) => t.number)) + 1;
  const waiting = inColumn(tasks, more.status ?? "backlog");
  return {
    path: `tasks/${String(number).padStart(3, "0")}-${slug(title) || "task"}.md`,
    number, title: title.trim(), status: "backlog", from: [], text: "", checks: [], rest: "", finished: "", changed: Date.now(),
    order: between(waiting[waiting.length - 1], undefined),
    ...more,
  };
}

/** Why it comes back, for who takes it up again. */
export function sentBack(task: Task, why: string, now = new Date()): Task {
  const note = why.trim() ? `## Sent back\n\n${today(now)}: ${why.trim()}` : "";
  const rest = task.rest.replace(/(^|\n)## Sent back\n[\s\S]*?(?=\n## |$)/, "").trim();
  return { ...task, status: "backlog", finished: "", rest: [note, rest].filter(Boolean).join("\n\n") };
}

export interface Counts extends Record<Status, number> {
  all: number;
}
export function countOf(items: readonly { status: Status }[]): Counts {
  const counts: Counts = { backlog: 0, doing: 0, review: 0, done: 0, all: items.length };
  for (const item of items) counts[item.status] += 1;
  return counts;
}
/** `3 of 12 done, 1 in progress, 2 to check` */
export function saidCounts(c: Counts): string {
  if (!c.all) return "No task yet";
  return [`${c.done} of ${c.all} done`, c.doing && `${c.doing} in progress`, c.review && `${c.review} to check`].filter(Boolean).join(", ");
}
