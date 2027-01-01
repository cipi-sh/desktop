import { BookOpenText, FileText, Hammer, Milestone, Siren, Workflow } from "lucide-vue-next";
import type { Component } from "vue";

import { today } from "@/areas/brief/lib/files";

/** What a page can start from. The questions are for who writes it. */
export interface Template {
  id: string;
  name: string;
  hint: string;
  icon: Component;
  body: () => string;
}
export const TEMPLATES: Template[] = [
  { id: "blank", name: "Empty page", hint: "Only a title", icon: FileText, body: () => "" },
  {
    id: "how", name: "How a part works", hint: "For who has to change it", icon: Workflow,
    body: () => `_What it does, in two lines, for somebody who has never seen it._

## How it goes

1. 
2. 

## Where it is

| What | Where |
| --- | --- |
|  | \`app/\` |

## What to watch out for

- 
`,
  },
  {
    id: "task", name: "How to do something", hint: "The steps, one after the other", icon: Hammer,
    body: () => `_What you have at the end._

## Before you start

- 

## Steps

1. 
2. 
3. 

## How to check it

- 
`,
  },
  {
    id: "decision", name: "A decision", hint: "What was chosen, and why", icon: Milestone,
    body: () => `**Decided on ${today()}.**

## The problem

_What had to be solved, and what could not change._

## What we chose

_In a sentence, then the reasons._

## What else there was

- 

## What follows

- 
`,
  },
  {
    id: "setup", name: "Set it up", hint: "From nothing to the site running", icon: BookOpenText,
    body: () => `_From a computer without the project to the site open in the browser._

## What you need

- 

## Steps

\`\`\`bash
composer install
\`\`\`

## What is in \`.env\`

| Key | What it is for | Where to get it |
| --- | --- | --- |
|  |  |  |
`,
  },
  {
    id: "incident", name: "When it breaks", hint: "What to do, in a hurry", icon: Siren,
    body: () => `## What you see

- 

## First

1. 

## If that is not enough

1. 

## Who to tell

- 
`,
  },
];

/** The first page of a project, when it is written by hand. */
export const HOME = `_What this project is, for whom, and who to ask._

## Start here

- 

## Where things are

- 
`;
