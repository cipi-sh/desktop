import { describe, expect, it } from "vitest";

import { nextStep, storiesOf } from "./stories";
import { between, countOf, inColumn, newTask, readTask, saidCounts, sentBack, tasksOf, writeTask, type Task } from "./task";

const TEXT = `---
status: review
order: 30
owner: Sara # the one at the desk
from: [BRIEF.md, notes/2027-01-08-reminders.md]
---

# Remind members by email

Members forget.

## Done when

- [x] Who booked gets one mail
- [ ] Who cancels gets none

## What was done

A mail at 18:00.

\`\`\`
## not a heading
\`\`\`
`;

describe("a task", () => {
  it("reads and writes back, with what it does not know", () => {
    const task = readTask("tasks/012-remind.md", TEXT, 5);
    expect(task).toMatchObject({ number: 12, title: "Remind members by email", status: "review", order: 30, text: "Members forget.", changed: 5, from: ["BRIEF.md", "notes/2027-01-08-reminders.md"] });
    expect(task.checks).toEqual([{ done: true, text: "Who booked gets one mail" }, { done: false, text: "Who cancels gets none" }]);
    expect(task.rest).toContain("## not a heading");
    expect(writeTask(task, TEXT)).toBe(TEXT);
  });
  it("forgives who writes it another way", () => {
    const status = (said: string): string => readTask("tasks/1-x.md", `---\nstatus: ${said}\n---\n# X`).status;
    expect(["In Progress", "in_review", "DONE", "todo", "whatever", '"doing"'].map(status)).toEqual(["doing", "review", "done", "backlog", "backlog", "doing"]);
    expect(readTask("tasks/7-fix-the-menu.md", "Just text")).toMatchObject({ title: "fix the menu", order: 70, text: "Just text", status: "backlog" });
    const bad = readTask("tasks/3-x.md", "---\nstatus: [unclosed\n---\n\n# Still here\n");
    expect(bad.title).toBe("Still here");
    expect(readTask("x.md", writeTask({ ...bad, status: "done" }, "---\nstatus: [unclosed\n---\n")).status).toBe("done");
  });
  it("keeps the day it was done", () => {
    const text = writeTask({ ...readTask("tasks/1-x.md", TEXT), status: "done", finished: "2027-01-09" }, TEXT);
    expect(text).toContain("finished: 2027-01-09");
    expect(readTask("tasks/1-x.md", text).finished).toBe("2027-01-09");
  });
  it("goes back with the reason, and with that one only", () => {
    const now = new Date(2027, 0, 9);
    const task = readTask("tasks/1-x.md", TEXT);
    const once = sentBack(task, "The mail is empty", now);
    expect(once.status).toBe("backlog");
    expect(once.rest.startsWith("## Sent back\n\n2027-01-09: The mail is empty\n\n## What was done")).toBe(true);
    const twice = sentBack(once, "Still empty", now);
    expect(twice.rest.match(/## Sent back/g)).toHaveLength(1);
    expect(twice.rest).toContain("## What was done");
    expect(twice.rest).not.toContain("The mail is empty");
  });
});

describe("a board", () => {
  const tasks = (["backlog", "backlog", "doing", "done"] as const).map((status, i): Task => ({ ...readTask(`tasks/00${i + 1}-t.md`, ""), status, order: (i + 1) * 10 }));
  it("puts a card between two without touching them", () => {
    expect(between(undefined, undefined)).toBe(10);
    expect(between(undefined, tasks[0])).toBe(0);
    expect(between(tasks[1], undefined)).toBe(30);
    expect(between(tasks[0], tasks[1])).toBe(15);
    expect(between({ ...tasks[0]!, order: 10 }, { ...tasks[1]!, order: 11 })).toBe(10.5);
  });
  it("adds at the end of the backlog, with the next number", () => {
    const task = newTask(tasks, "Write the terms");
    expect(task).toMatchObject({ path: "tasks/005-write-the-terms.md", number: 5, order: 30, status: "backlog" });
    expect(newTask([], "予約").path).toBe("tasks/001-task.md");
    expect(inColumn([task, ...tasks], "backlog").map((t) => t.number)).toEqual([1, 2, 5]);
  });
  it("counts in words", () => {
    expect(saidCounts(countOf(tasks))).toBe("1 of 4 done, 1 in progress");
    expect(saidCounts(countOf([]))).toBe("No task yet");
  });
  it("leaves out what is not a task", () => {
    const piece = (path: string, text: string | null = "# X") => ({ path, size: 1, changed: 1, text });
    expect(tasksOf([piece("tasks/001-a.md"), piece("tasks/README.md"), piece("tasks/old/002-b.md"), piece("notes/a.md"), piece("tasks/a.png", null)])).toHaveLength(1);
  });
});

describe("stories of Larapilot", () => {
  const flow = { kind: "larapilot" as const, prd: true, told: true, backlog: `specs:
  - code: US-001
    title: Book a class
    status: DONE
  - code: US-002
    title: Cancel
    status: PLANNED
    priority: P1
    body: |
      As a member…
      - [ ] **AC-1**: it frees the place
      - [ ] not a criterion
  - code: US-003
    status: IN PROGRESS
  - title: no code
` };
  it("go in the same columns, and say their next step", () => {
    const stories = storiesOf(flow);
    expect(stories.map((s) => [s.code, s.status, s.title])).toEqual([["US-001", "done", "Book a class"], ["US-002", "backlog", "Cancel"], ["US-003", "doing", "US-003"]]);
    expect(stories[1]!.checks).toEqual([{ done: false, text: "AC-1: it frees the place" }]);
    expect(nextStep(stories[0]!, "claude")).toBeNull();
    expect(nextStep(stories[1]!, "claude")).toEqual({ name: "Build it", prompt: "/larapilot-implement US-002" });
    expect(nextStep({ ...stories[1]!, planned: false }, "codex")).toEqual({ name: "Plan it", prompt: "$larapilot-plan US-002" });
    expect(nextStep({ ...stories[2]!, flow: "partitura" }, "cursor")?.prompt).toBe("/mate-partitura-implement US-003");
  });
  it("are none when the file cannot be read", () => {
    expect(storiesOf({ ...flow, backlog: "specs: [" })).toEqual([]);
    expect(storiesOf({ ...flow, backlog: "just words" })).toEqual([]);
    expect(storiesOf(null)).toEqual([]);
  });
});
