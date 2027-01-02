import type { Task } from "./task";

/** The first line is the title of the conversation. */
export const doTask = (task: Task): string =>
  `Task ${task.number}: ${task.title}\n\nDo the task in \`.brief/${task.path}\`, the way \`.brief/README.md\` says.`;
export const goOn = (task: Task): string =>
  `Task ${task.number}: ${task.title}\n\nGo on with the task in \`.brief/${task.path}\`, which was left half way. Look at what is there already, then finish it the way \`.brief/README.md\` says.`;
export const splitTask = (task: Task): string =>
  `Split task ${task.number}: ${task.title}\n\nThe task in \`.brief/${task.path}\` is too big. Split it into smaller ones the way \`.brief/README.md\` says: keep the first in this file, and add the others to the backlog right after it. Do not do any of it yet.`;
