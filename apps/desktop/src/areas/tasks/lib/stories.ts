import { parse } from "yaml";

import type { Agent } from "@/areas/site/assistant/api";
import type { Flow } from "@/areas/brief/api";
import { FLOWS } from "@/areas/brief/lib/guide";
import { skill } from "@/areas/brief/lib/prompts";

import type { Check, Status } from "./task";

/** A story of Larapilot or Partitura. Only their commands change one: here it
 *  is shown, and its next step is started. */
export interface Story {
  code: string;
  title: string;
  status: Status;
  /** As Larapilot says it. */
  said: string;
  planned: boolean;
  priority: string;
  text: string;
  checks: Check[];
  flow: Flow["kind"];
}

const AT: Record<string, Status> = { TODO: "backlog", PLANNED: "backlog", "IN PROGRESS": "doing", REVIEW: "review", DONE: "done" };
const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

let last: { from: string; kind: string; stories: Story[] } | null = null;

export function storiesOf(flow: Flow | null): Story[] {
  if (!flow?.backlog) return [];
  // A backlog is long, and is asked for each time the board is looked at.
  if (last?.from === flow.backlog && last.kind === flow.kind) return last.stories;
  let specs: unknown;
  try {
    specs = (parse(flow.backlog) as { specs?: unknown } | null)?.specs;
  } catch {
    return [];
  }
  const stories = (Array.isArray(specs) ? specs : []).flatMap((s): Story[] => {
    const spec = (s ?? {}) as Record<string, unknown>;
    const code = text(spec.code);
    if (!code) return [];
    const said = text(spec.status).toUpperCase().replace(/_/g, " ").trim() || "TODO";
    const body = text(spec.body);
    return [{
      code, title: text(spec.title) || code, said, status: AT[said] ?? "backlog", planned: said === "PLANNED", priority: text(spec.priority), text: body, flow: flow.kind,
      checks: [...body.matchAll(/^\s*[-*]\s+\[([ xX])\]\s+(\*\*AC-.*)$/gm)].map((m) => ({ done: m[1] !== " ", text: m[2]!.replace(/\*\*/g, "") })),
    }];
  });
  last = { from: flow.backlog, kind: flow.kind, stories };
  return stories;
}

/** What comes next for a story, in the words of the flow that leads it. */
export function nextStep(story: Story, agent: Agent): { name: string; prompt: string } | null {
  const prefix = FLOWS[story.flow].skill;
  const step = (name: string, what: string) => ({ name, prompt: skill(agent, `${prefix}-${what}`, story.code) });
  if (story.status === "done") return null;
  if (story.status === "review") return step("Check it", "review");
  if (story.status === "doing") return step("Go on", "implement");
  return story.planned ? step("Build it", "implement") : step("Plan it", "plan");
}
/** Something new, for the flow to make a story of. */
export const asStory = (kind: Flow["kind"], agent: Agent, title: string): string => skill(agent, `${FLOWS[kind].skill}-triage`, title);
