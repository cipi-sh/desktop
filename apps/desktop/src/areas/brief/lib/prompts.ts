import type { Agent } from "@/areas/site/assistant/api";

import type { Flow } from "../api";
import { FLOWS } from "./guide";

/** How a skill is started: Claude Code and Cursor take a `/`, Codex a `$`. */
export const skill = (agent: Agent, name: string, rest = ""): string => `${agent === "codex" ? "$" : "/"}${name}${rest ? ` ${rest}` : ""}`;

const READ = "Read `.brief/README.md` first, then the whole brief.";

export const INTERVIEW = `Help me finish the brief. ${READ} Then ask me the questions whose answers would change what gets built, a few at a time, each with the answer you would expect. Write what I answer in \`.brief/BRIEF.md\`, under the heading it belongs to, in my words.`;

export const SKETCH = `Draw how it works. ${READ} Look at the code too, if there is any. Then write one drawing in \`.brief/drawings\` with the parts that matter and how they talk to each other. Ten boxes at most.`;

/** Turns the brief into work. With Larapilot or Partitura, into their stories. */
export function intoWork(flow: Flow | null, agent: Agent, tasks: number): string {
  if (flow) {
    const { folder, skill: prefix } = FLOWS[flow.kind];
    return flow.prd
      ? skill(agent, `${prefix}-prd`, `The brief in \`.brief/\` may have changed: \`${folder}/client-materials/brief.md\` says how to read it. Compare it with the PRD, show me what is missing or different, and change the PRD with what I confirm. Then tell me which stories to add.`)
      : skill(agent, `${prefix}-inception`, `Start from the brief: \`${folder}/client-materials/brief.md\` says where it is and how to read it.`);
  }
  return [
    tasks ? "Add the tasks that are missing." : "Write the tasks.",
    `${READ} Look at the code, so that what is there already is not asked again. If something that changes what gets built is missing, ask me before you write, five questions at most and all together.`,
    "Then write in `.brief/tasks` what gets from here to what the brief asks, in the order it has to be done. Do not do any of it yet. At the end tell me in two lines what comes first and why.",
  ].join("\n\n");
}
