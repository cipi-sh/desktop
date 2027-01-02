import type { Docs, Newer } from "../api";

const GUIDE = "Read `.docs/AGENTS.md` first: it says how pages are written.";

/** Writes the docs of a project that has none, or few. */
export function writeAll(docs: Docs | undefined, hasPages: boolean): string {
  const flow = docs?.flow ? ` Read what ${docs.flow === "larapilot" ? "Larapilot" : "Partitura"} keeps in \`.${docs.flow}/docs/\` too: link it where it helps, do not copy it.` : "";
  return `${hasPages ? "Complete the docs of this project" : "Write the docs of this project"}.

${GUIDE} Then look at the code: routes, models, jobs, commands, what talks to other services, the tests, how it is set up and deployed. Read \`README.md\`, \`docs/\` and \`.brief/\` if they are there.${flow}

${hasPages ? "Keep the pages that are right, correct those that are not, and add what is missing." : "Start with `.docs/README.md`: what it is, for whom, and where to go from there."} I want to find:

- how to set it up on a new computer
- how the parts fit together, with one drawing
- a page for each part of the domain that somebody will have to change
- how it is deployed, and what to do when it breaks, if the project says it

Few pages, and short: what the code does not say by itself. Leave out what you could not check. At the end tell me which pages you wrote, and what you would ask me.`;
}
export const update = (page: string, newer: readonly Newer[] = []): string => `Bring \`.docs/${page}\` up to date with the code.

${GUIDE} ${newer.length ? `These files changed after it was written:\n\n${newer.slice(0, 20).map((n) => `- \`${n.path}\`${n.gone ? ", which is not there any more" : ""}`).join("\n")}\n\nLook at what changed in them since the last commit of the page (\`git log -- .docs/${page}\`), and` : "Look at the code it talks about, and"} correct what is not true any more. Keep what is right as it is written. If nothing has to change, only set \`checked:\` at the top with today's date. At the end say what you corrected.`;
export const REVIEW = `Check the docs of this project against the code. Change nothing.

${GUIDE} Then read every page in \`.docs/\` and the code it talks about. Tell me, the most important first: what is wrong, what is missing for somebody who starts today, which pages say the same thing, and which could go.`;
export const LEARN = "I am new to this project. Read `.docs/` first, then the code you need, and explain in one screen: what it does, its main parts, where I would start to change something, and which pages I should read, with links. Change nothing.";
export const about = (page: string): string => `Read \`.docs/${page}\` and the code it talks about. `;
