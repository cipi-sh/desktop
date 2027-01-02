import { FLOWS, pointer } from "@/areas/brief/lib/guide";

export const GUIDE_TURN = 1;
const MARK = /cipi-docs:(\d+)/;

/** `.docs/AGENTS.md`: how pages are written, for every assistant. */
export const GUIDE = `<!-- Written by Cipi for desktop, cipi-docs:${GUIDE_TURN}. Take this line away to keep your own version. -->

# How to write these docs

What this project is and how it works, for people who work on it and for assistants. It is committed with the code.

## Where things are

- \`README.md\` is the home page: what the project is, and where to go from there. Keep it on one screen.
- A page is a file. The pages under \`orders.md\` are in \`orders/\`. Three levels are enough.
- \`.order\` in a folder gives the order of its pages: one name on each line, without \`.md\`. Those it does not name follow, by title.
- Pictures and other files are in \`files/\`.

## Writing a page

- One subject for each page. Start with \`# Title\`, then two lines that say what it is for.
- Write in the language the other pages are in. Short sentences, no introductions.
- Write what the code does not say by itself: why, how the parts fit, what goes wrong. Do not repeat the code.
- Look at the code before you write. What you could not check, leave out, or say that it was not checked.
- Name files in backticks by their path from the root: \`app/Models/Order.php\`. Cipi then knows when a page is older than the code it talks about.
- Link other pages by their relative path: \`[Refunds](../payments/refunds.md)\`. When you move a page, correct the links to it.
- Draw with a Mermaid \`flowchart\` in a fenced block. A line that starts with \`%% cipi\` says where things are drawn: keep it.
- \`> [!NOTE]\`, \`> [!TIP]\` and \`> [!WARNING]\` stand out. Use few.
- No passwords, keys or personal data. Say where they are kept.

## Keeping it true

- When you change something a page describes, change the page in the same commit.
- When a page is still right although its code changed, set \`checked: YYYY-MM-DD\` between two \`---\` at its top.
- Delete what is not true any more. Git remembers it.

## With Larapilot or Partitura

What is in \`.larapilot/docs\` or \`.partitura/docs\` is written by their own commands, and is only to read: never write there, and never copy it here. Link it instead. Requirements, plans and stories stay there; what is useful to who works on the project next year is here.
`;

export function isOldGuide(text: string | null | undefined): boolean {
  return Number(MARK.exec(text ?? "")?.[1] ?? Number.NaN) < GUIDE_TURN;
}

/** What \`AGENTS.md\` and \`CLAUDE.md\` say of the docs. */
export const DOCS_POINTER = pointer("cipi-docs", `## The docs

How this project works is written in \`.docs/\`. Start from \`.docs/README.md\`, and read the pages about what you are going to touch. When you change something a page describes, change the page too, in the same commit: \`.docs/AGENTS.md\` says how pages are written.`);

/** What Larapilot and Partitura read before anything else. */
export const flowPointer = (kind: keyof typeof FLOWS): string => `# The docs of this project

How the project works is written in \`.docs/\`, at the root of the repository, by the people who work on it. Start from \`.docs/README.md\`.

- Before you write a specification or a plan, read the pages about what it touches. Quote them by that path.
- When a story changes something a page describes, its work includes changing that page, in the same commit. \`.docs/AGENTS.md\` says how pages are written.
- \`${FLOWS[kind].folder}/docs/\` stays yours. Do not copy one into the other: link it.
`;
