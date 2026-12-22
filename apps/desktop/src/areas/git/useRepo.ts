import { listen } from "@tauri-apps/api/event";
import { computed, reactive, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from "vue";

import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";

import { gitAct, gitCancel, gitSnapshot, type Action, type Outcome, type Snapshot } from "./api";
import { hostingOf, type Hosting } from "./lib/links";
import { isLong, problemOf, type Problem } from "./lib/problem";
import { useRepositories } from "./store";

/** Something that did not work and needs more than a toast. */
export interface Failure {
  action: Action;
  problem: Problem;
}

/** The message being written. It outlives the page, so that a look at the
 *  history does not lose it. */
export interface Draft {
  subject: string;
  body: string;
  amend: boolean;
}

export interface Repo {
  id: string;
  snapshot: ShallowRef<Snapshot | null>;
  /** Why the repository could not be read. */
  problem: ShallowRef<Problem | null>;
  /** Goes up each time the repository was looked at: files can change without
   *  the list of them changing. */
  tick: Ref<number>;
  /** What is being done now, or null. */
  busy: Ref<Action["do"] | null>;
  /** The last line git said about it. */
  progress: Ref<string>;
  failure: ShallowRef<Failure | null>;
  draft: Draft;
  /** Where the repository is on the web. */
  hosting: ComputedRef<Hosting | null>;
  look: () => Promise<void>;
  /** Does something, says how it went, and looks again. Null when it did not
   *  work: then it was said, or is in `failure`. */
  act: (action: Action, quiet?: boolean) => Promise<Outcome | null>;
  cancel: () => void;
}

const repos = new Map<string, Repo>();
const tasks = new Map<string, Ref<string>>();
let listening = false;

/** Follows what git says while it works, for every repository and clone. */
export function followTask(task: string, line: Ref<string>): () => void {
  tasks.set(task, line);
  if (!listening) {
    listening = true;
    listen<{ task: string; line: string }>("git-progress", ({ payload }) => {
      const line = tasks.get(payload.task);
      if (line) line.value = payload.line;
    }).catch(() => {});
  }
  return () => tasks.delete(task);
}

let lastTask = 0;
export const newTask = (): string => `git-${Date.now()}-${++lastTask}`;

/** What is long enough to be followed and given up on. */
const SLOW: ReadonlySet<Action["do"]> = new Set(["fetch", "pull", "push", "commit", "promote", "merge", "continue"]);

function create(id: string): Repo {
  const toast = useToast();
  const { summarise } = useRepositories();
  const snapshot = shallowRef<Snapshot | null>(null);
  const problem = shallowRef<Problem | null>(null);
  const tick = ref(0);
  const busy = ref<Action["do"] | null>(null);
  const progress = ref("");
  const failure = shallowRef<Failure | null>(null);
  let task: string | null = null;
  let latest = 0;

  async function look(): Promise<void> {
    const mine = ++latest;
    try {
      const next = await gitSnapshot(id);
      if (mine !== latest) return;
      // The same answer keeps its identity, so nothing on screen moves.
      if (JSON.stringify(next) !== JSON.stringify(snapshot.value)) snapshot.value = next;
      problem.value = null;
    } catch (e) {
      if (mine === latest) problem.value = problemOf(e);
    } finally {
      if (mine === latest) tick.value += 1;
    }
  }

  async function act(action: Action, quiet = false): Promise<Outcome | null> {
    if (busy.value) return null;
    busy.value = action.do;
    progress.value = "";
    failure.value = null;
    task = SLOW.has(action.do) ? newTask() : null;
    const unfollow = task ? followTask(task, progress) : null;
    let outcome: Outcome | null = null;
    try {
      outcome = await gitAct(id, action, task);
      const link = outcome.link;
      if (outcome.conflicts) toast.info(outcome.message);
      else if (link) {
        toast.success(outcome.message, undefined, 10_000, {
          label: "Open pull request",
          run: () => void openInBrowser(link),
        });
      } else if (!quiet) toast.success(outcome.message);
    } catch (e) {
      const found = problemOf(e);
      if (found.code !== "cancelled") {
        if (HANDLED.has(found.code) || isLong(found)) failure.value = { action, problem: found };
        else toast.error(found.message);
      }
    } finally {
      unfollow?.();
      task = null;
      busy.value = null;
      progress.value = "";
    }
    await look();
    void summarise(id);
    return outcome;
  }

  return {
    id,
    snapshot,
    problem,
    tick,
    busy,
    progress,
    failure,
    draft: reactive({ subject: "", body: "", amend: false }),
    hosting: computed(() => hostingOf(snapshot.value?.remotes[0])),
    look,
    act,
    cancel: () => {
      if (task) void gitCancel(task);
    },
  };
}

/** Problems the repository's page answers with a way out (`FailureDialogs.vue`). */
const HANDLED: ReadonlySet<string> = new Set([
  "in_the_way",
  "behind",
  "not_merged",
  "identity",
  "secret",
  "environment_file",
  "credentials",
  "host_key",
]);

/** The one state of a repository, whoever asks. */
export function useRepo(id: string): Repo {
  let repo = repos.get(id);
  if (!repo) {
    repo = create(id);
    repos.set(id, repo);
  }
  return repo;
}

/** Test-only: forgets every repository. */
export function resetRepos(): void {
  repos.clear();
  tasks.clear();
}
