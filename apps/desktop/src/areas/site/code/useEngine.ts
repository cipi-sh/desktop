import { computed, reactive, ref, watch } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import {
  aboutCode, actionsAt, applyChange, completeCode, implementationsOf, outlineOf, planChange, readCode, symbolsOf, treeOf, undoChange, usesOf,
  type About, type Action, type Done, type Drafts, type Here, type Plan, type Selected, type Spot, type Tree, type Uses,
} from "./engineApi";
import { isRead } from "./languages";
import { baseName } from "./paths";
import { isDirty, type CodeStore } from "./useCode";

export interface At {
  path: string;
  line: number;
  column: number;
}
/** What the side column shows about a name. */
export type Answer =
  | { kind: "usages"; name: string; loading: boolean; uses: Uses | null }
  | { kind: "hierarchy"; name: string; loading: boolean; tree: Tree | null }
  /** More than one place answers: which one is for the user to say. */
  | { kind: "places"; name: string; title: string; loading: boolean; spots: Spot[] };

/** A change that is being asked for. */
export interface Changing {
  action: Action;
  path: string;
  selected: Selected;
  plan: Plan | null;
  error: string;
  busy: boolean;
}

/** What Cipi knows of the code of a site, as its editor asks it: where things
 *  are, who uses them, and changes in many files. */
export function useEngine(site: string, store: CodeStore, cursor: () => At | null) {
  const toast = useToast();
  const reading = ref(false);
  const answer = ref<Answer | null>(null);
  const changing = ref<Changing | null>(null);
  /** The change that can be taken back. */
  const last = ref<{ id: number; title: string } | null>(null);
  const history = reactive<{ past: At[]; future: At[] }>({ past: [], future: [] });

  /** What is open, not saved, and read. The file in front goes with what its
   *  editor holds. */
  const drafts = (path?: string, text?: string): Drafts => {
    const out: Drafts = {};
    for (const file of store.code.tabs) if (isDirty(file) && isRead(file.path)) out[file.path] = file.text;
    const open = path === undefined ? undefined : store.find(path);
    if (path !== undefined && text !== undefined && text !== open?.saved) out[path] = text;
    return out;
  };
  const here = (at: At, text?: string): Here => ({ ...at, drafts: drafts(at.path, text) });
  const failed = (title: string) => (e: unknown): null => (toast.error(title, (e as IpcError).message), null);

  async function start(): Promise<void> {
    const slow = setTimeout(() => (reading.value = true), 500);
    await readCode(site).catch(() => 0);
    clearTimeout(slow);
    reading.value = false;
  }

  // ── back and forward ──
  let coming = false;
  const same = (a: At | null | undefined, b: At): boolean => !!a && a.path === b.path && Math.abs(a.line - b.line) < 8;
  /** Remembers where the user is before they go somewhere else. */
  function leave(from: At | null = cursor()): void {
    if (!from || coming) return;
    if (!same(history.past[history.past.length - 1], from)) history.past.push({ ...from });
    if (history.past.length > 80) history.past.shift();
    history.future = [];
  }
  async function go(to: { path: string; line?: number; column?: number; length?: number }): Promise<void> {
    leave();
    coming = true;
    await store.open(to.path, { line: to.line, column: to.column, length: to.length });
    coming = false;
  }
  async function travel(from: At[], to: At[]): Promise<void> {
    const now = cursor();
    let next = from.pop();
    // Where the user is already is not somewhere to go.
    while (next && now && same(now, next) && from.length) next = from.pop();
    if (!next) return;
    if (now) to.push({ ...now });
    coming = true;
    await store.open(next.path, { line: next.line, column: next.column });
    coming = false;
  }
  const back = (): Promise<void> => travel(history.past, history.future);
  const forward = (): Promise<void> => travel(history.future, history.past);
  let before: At | null = null;
  watch(cursor, (at) => (before = at ?? before), { flush: "post" });
  watch(
    () => store.code.active,
    (path, old) => old && path && old !== path && before?.path === old && leave(before),
    { flush: "sync" },
  );

  // ── where things are ──
  const about = (at: At, text?: string): Promise<About | null> => aboutCode(site, here(at, text));
  function choose(name: string, title: string, spots: Spot[]): void {
    const [only] = spots;
    if (spots.length === 1 && only) void go(only);
    else answer.value = { kind: "places", name, title, loading: false, spots };
  }
  async function definition(at: At): Promise<void> {
    const found = await about(at).catch(failed("Couldn't look for it"));
    if (!found) return void toast.info("There is nothing to follow here.");
    if (found.here) return usages(at);
    if (found.spots.length) return choose(found.name, "Could be one of these", found.spots);
    if (found.manual) return void outside(found.manual);
    toast.info(found.package ? `${found.name} is of ${found.package}, which is not installed here.` : `Nobody in this site says what ${found.name || "this"} is.`);
  }
  async function outside(address: string): Promise<void> {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(address).catch(failed("Couldn't open the page"));
  }
  async function usages(at: At): Promise<void> {
    answer.value = { kind: "usages", name: "", loading: true, uses: null };
    const uses = await usesOf(site, here(at)).catch(failed("Couldn't look for it"));
    answer.value = { kind: "usages", name: uses?.name ?? "", loading: false, uses };
  }
  async function hierarchy(at: At): Promise<void> {
    answer.value = { kind: "hierarchy", name: "", loading: true, tree: null };
    const tree = await treeOf(site, here(at)).catch(failed("Couldn't look for it"));
    answer.value = { kind: "hierarchy", name: tree?.me.name ?? "", loading: false, tree };
  }
  async function implementations(at: At): Promise<void> {
    const found = await implementationsOf(site, here(at)).catch(failed("Couldn't look for it"));
    if (!found) return;
    if (!found.length) return void toast.info("Nothing in this site implements it, or writes it again.");
    choose(found[0]?.name ?? "", "Who implements it", found);
  }

  // ── changes ──
  const actions = (path: string, selected: Selected): Promise<Action[]> => actionsAt(site, path, selected, drafts());
  /** Whether a change is small enough to do without asking: it is in one
   *  file, in front of the user, and ⌘Z takes it back. */
  const isSmall = (plan: Plan, path: string, id: string): boolean => {
    const [file] = plan.files;
    if (plan.files.length !== 1 || file?.path !== path || plan.moves.length || !file.changes.every((c) => c.sure)) return false;
    // What was taken out of the imports is said after.
    return !plan.notes.length || id === "tidy";
  };

  async function begin(action: Action, path: string, selected: Selected): Promise<void> {
    changing.value = { action, path, selected, plan: null, error: "", busy: false };
    if (!action.asks) await propose("");
  }
  /** Works out what a change does, and does it when it is small. */
  async function propose(value: string): Promise<void> {
    const now = changing.value;
    if (!now || now.busy) return;
    now.busy = true;
    now.error = "";
    try {
      const { action, path, selected } = now;
      const plan = await planChange(site, { path, selected, id: action.id, value, with: action.with }, drafts());
      if (changing.value !== now) return;
      if (isSmall(plan, path, action.id)) await commit(plan, []);
      else now.plan = plan;
    } catch (e) {
      now.error = (e as IpcError).message;
      // There is no window to say it in.
      if (!now.action.asks && !now.plan) {
        toast.info(now.error);
        changing.value = null;
      }
    } finally {
      now.busy = false;
    }
  }
  function settle(done: Done): void {
    for (const [path, text] of Object.entries(done.drafts)) store.put(path, text);
    store.followMoves(done.moves);
  }
  async function commit(plan: Plan, skip: number[]): Promise<void> {
    const now = changing.value;
    if (!now) return;
    const small = isSmall(plan, now.path, now.action.id);
    now.busy = true;
    try {
      // In one file it is an edit like the others, made in the editor.
      const open = store.find(now.path);
      const given = small && open ? { ...drafts(), [now.path]: open.text } : drafts();
      const done = await applyChange(site, plan.id, skip, given);
      settle(done);
      await store.look();
      changing.value = null;
      if (small) return plan.notes.length ? void toast.info(plan.title, plan.notes.join(" ")) : undefined;
      last.value = { id: done.id, title: plan.title };
      toast.success(plan.title, `${done.files} ${done.files === 1 ? "file" : "files"} changed`, 12_000, { label: "Undo", run: () => void takeBack() });
    } catch (e) {
      now.error = (e as IpcError).message;
    } finally {
      now.busy = false;
    }
  }
  async function takeBack(): Promise<void> {
    const change = last.value;
    if (!change) return void toast.info("There is no change to take back.");
    try {
      settle(await undoChange(site, change.id));
      last.value = null;
      await store.look();
      toast.success("Taken back", change.title);
    } catch (e) {
      toast.error("Couldn't take it back", (e as IpcError).message);
    }
  }

  return {
    reading, answer, changing, last, start, drafts, leave, go, back, forward, about, definition, usages, hierarchy, implementations, outside, actions,
    begin, propose, commit, takeBack,
    canBack: computed(() => history.past.length > 0),
    canForward: computed(() => history.future.length > 0),
    complete: (at: At, text: string, asked: boolean) => completeCode(site, here(at, text), asked),
    outline: (path: string) => outlineOf(site, path, drafts()),
    symbols: (query: string) => symbolsOf(site, query, drafts()),
  };
}
export type Engine = ReturnType<typeof useEngine>;

/** Where a file is, in few words: its name when nothing else has it. */
export const shortPlace = (spot: Spot): string => `${baseName(spot.path)}:${spot.line}`;
