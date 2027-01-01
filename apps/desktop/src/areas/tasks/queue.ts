import { reactive, watch } from "vue";

import { ask } from "@/areas/brief/assistant";
import { useBriefs } from "@/areas/brief/store";
import type { Project } from "@/areas/brief/useProjects";
import { useChats } from "@/areas/site/assistant/useChats";
import { kept } from "@/areas/site/code/settings";

import { doTask, goOn } from "./lib/prompts";
import { inColumn, readTask, tasksOf, writeTask, type Task } from "./lib/task";

/** What an assistant is doing of a board, and what it does after. One at a
 *  time in a project: two would change the same files. */
export interface Work {
  /** The task, and its conversation. */
  now: { path: string; chat: string } | null;
  next: string[];
  /** Goes on with the backlog until it is empty. */
  onward: boolean;
  /** Why it did not go on. */
  halted: string;
}
const works = reactive<Record<string, Work>>({});
/** The conversation of each task, to open it again. */
export const talks = kept<Record<string, string>>("cipi.tasks.chats", {});

const workOf = (site: string): Work => (works[site] ??= { now: null, next: [], onward: false, halted: "" });
const followed = new Set<string>();

export function useQueue(project: () => Project): {
  work: (site: string) => Work;
  give: (task: Task) => Promise<void>;
  onward: () => Promise<void>;
  stop: () => Promise<void>;
  drop: (path: string) => void;
  talkOf: (task: Task) => string | undefined;
} {
  const { briefs, patch, look } = useBriefs();
  const key = (site: string, path: string): string => `${site}/${path}`;
  const tasksNow = (site: string): Task[] => tasksOf(briefs[site]?.pieces ?? []);

  async function start(p: Project, path: string): Promise<void> {
    const work = workOf(p.id);
    const task = tasksNow(p.id).find((t) => t.path === path);
    if (!task) return next(p);
    const again = task.status === "doing";
    await patch(p.id, path, (text) => writeTask({ ...readTask(path, text), status: "doing" }, text));
    const chat = await ask(p, again ? goOn(task) : doTask(task));
    // No assistant is ready: its words wait in the panel, and nothing started.
    if (!chat) {
      await patch(p.id, path, (text) => writeTask({ ...readTask(path, text), status: task.status }, text));
      Object.assign(work, { now: null, next: [], onward: false });
      return;
    }
    work.now = { path, chat: chat.id };
    talks.value = { ...talks.value, [key(p.id, path)]: chat.id };
    follow(p);
  }
  async function next(p: Project): Promise<void> {
    const work = workOf(p.id);
    const path = work.next.shift() ?? (work.onward ? inColumn(tasksNow(p.id), "backlog")[0]?.path : undefined);
    if (path) await start(p, path);
    else work.onward = false;
  }
  /** Looks at the conversation of the task, for as long as the app is open. */
  function follow(p: Project): void {
    if (followed.has(p.id)) return;
    followed.add(p.id);
    const { chats } = useChats(p.id);
    watch(
      () => {
        const now = works[p.id]?.now;
        return now ? chats.open[now.chat]?.state : undefined;
      },
      async (state) => {
        const work = workOf(p.id);
        const now = work.now;
        if (!now || state === "working" || state === "waiting") return;
        work.now = null;
        await look([p.id]).catch(() => {});
        const task = tasksNow(p.id).find((t) => t.path === now.path);
        const finished = state === "idle" && (!task || task.status === "review" || task.status === "done");
        if (finished) return next(p);
        // What comes after may need this one.
        if (work.onward || work.next.length) work.halted = `It stopped at task ${task?.number ?? ""}, which is not finished. What comes after waits.`;
        Object.assign(work, { next: [], onward: false });
      },
      { immediate: true },
    );
  }

  return {
    work: workOf,
    talkOf: (task) => talks.value[key(project().id, task.path)],
    give: async (task) => {
      const p = project();
      const work = workOf(p.id);
      work.halted = "";
      if (!work.now) await start(p, task.path);
      else if (work.now.path !== task.path && !work.next.includes(task.path)) work.next.push(task.path);
    },
    onward: async () => {
      const p = project();
      const work = workOf(p.id);
      Object.assign(work, { onward: true, halted: "" });
      if (!work.now) await next(p);
    },
    stop: async () => {
      const p = project();
      const work = workOf(p.id);
      Object.assign(work, { next: [], onward: false, halted: "" });
      const chat = work.now ? useChats(p.id).chats.open[work.now.chat] : undefined;
      if (chat) await useChats(p.id).stop(chat);
    },
    drop: (path) => {
      const work = workOf(project().id);
      work.next = work.next.filter((n) => n !== path);
    },
  };
}
