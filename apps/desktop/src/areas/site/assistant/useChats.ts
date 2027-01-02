import { reactive } from "vue";

import type { IpcError } from "@/ipc/client";

import { keepFiles, keptChanges } from "../api";
import { kept } from "../code/settings";
import { baseName } from "../code/paths";
import {
  attachFile, letGo, listChats, readChat, removeChat, saveChat, startTurn, stopRun, tellRun, type Agent, type Heading, type Mode, type Said,
} from "./api";
import { answerLine, CLAUDE_MODE, controlLine, forNow, messageLine, readClaude, rulesIn } from "./claude";
import { readCodex } from "./codex";
import { readCursor } from "./cursor";
import { useAssistants } from "./useAssistants";
import { isLocal } from "./words";
import { goesWithout, itemId, note, obj, settle, str, type Chat, type Ground, type Json } from "./items";

const READERS = { claude: readClaude, codex: readCodex, cursor: readCursor };

/** What the last conversation was set to, for the next one. */
interface Usual {
  agent: Agent;
  account: string;
  mode: Mode;
  /** By assistant, and by account for those with models of their own. */
  models: Record<string, string | null>;
  effort: string | null;
}
export const usual = kept<Usual>("cipi.assistant.usual", { agent: "claude", account: "claude", mode: "ask", models: {}, effort: null });
/** What Claude Code may do without asking, by site. */
export const allowed = kept<Record<string, string[]>>("cipi.assistant.allowed", {});

/** Where the model chosen for an account is kept: each assistant has its own,
 *  and so do the models of this computer. */
const shelf = (agent: Agent, account: string): string => (isLocal(account) ? account : agent);
/** What an assistant remembers of a conversation is with its sign-in. A key
 *  uses that of the terminal. */
function memoryOf(account: string): string {
  const who = useAssistants().account(account);
  return who && !isLocal(account) && (who.usual || who.pays === "key") ? "" : account;
}
/** Nobody checks what a model of this computer does on its own. */
const modeFor = (agent: Agent, account: string, mode: Mode): Mode => (mode === "auto" && agent === "claude" && isLocal(account) ? "edit" : mode);

/** What a conversation needs to know of its site. */
export interface Place {
  root: Ground;
  context: string;
  everyday: string[];
  /** Of the agent of every project: only these, and whether it runs Cipi. */
  among?: string[];
  cipi?: boolean;
}
export interface Chats {
  list: Heading[];
  open: Record<string, Chat>;
  active: string | null;
  /** The commands `/` can start, as Claude Code listed them. */
  commands: string[];
  error: string;
}
/** How long it may take to stop by itself before it is made to. */
const PATIENCE = 4000;

function create(site: string) {
  const chats = reactive<Chats>({ list: [], open: {}, active: null, commands: [], error: "" }) as Chats;
  const runs = new Map<string, string>();
  const saves = new Map<string, ReturnType<typeof setTimeout>>();
  let place: Place = { root: "", context: "", everyday: [] };

  const current = (): Chat | null => (chats.active ? (chats.open[chats.active] ?? null) : null);

  async function load(): Promise<void> {
    try {
      chats.list = await listChats(site);
      chats.error = "";
    } catch (e) {
      chats.error = (e as IpcError).message;
    }
  }

  function save(chat: Chat, now = false): void {
    clearTimeout(saves.get(chat.id));
    const write = (): void => {
      // A question is for the run that asked it.
      const { ask: _, state, ...rest } = chat;
      void saveChat(site, chat.id, { ...rest, ask: null, state: state === "failed" ? "failed" : "idle" }).catch(() => {});
      const heading: Heading = { id: chat.id, title: chat.title, agent: chat.agent, changed: chat.changed };
      chats.list = [heading, ...chats.list.filter((h) => h.id !== chat.id)].sort((a, b) => b.changed - a.changed);
    };
    if (now) write();
    else saves.set(chat.id, setTimeout(write, 1500));
  }

  function start(): Chat {
    const now = current();
    if (now && now.items.length === 0) return now;
    const { agent, account, mode, models, effort } = usual.value;
    const chat = reactive<Chat>({
      id: crypto.randomUUID(), title: "", agent, account, mode: modeFor(agent, account, mode), model: models[shelf(agent, account)] ?? null, effort,
      session: null, items: [], changed: Date.now(), state: "idle", ask: null, next: null, memory: null, cost: 0,
    }) as Chat;
    chats.open[chat.id] = chat;
    chats.active = chat.id;
    return chat;
  }

  async function show(id: string): Promise<void> {
    if (!chats.open[id]) {
      try {
        chats.open[id] = reactive((await readChat(site, id)) as Chat) as Chat;
      } catch (e) {
        chats.error = (e as IpcError).message;
        return;
      }
    }
    chats.active = id;
  }

  async function remove(id: string): Promise<void> {
    const run = runs.get(id);
    if (run) await stopRun(run).catch(() => {});
    clearTimeout(saves.get(id));
    delete chats.open[id];
    if (chats.active === id) chats.active = null;
    chats.list = chats.list.filter((h) => h.id !== id);
    await removeChat(site, id);
  }

  /** Another assistant starts afresh: what was said stays, its memory does not. */
  function choose(chat: Chat, next: Partial<Pick<Chat, "agent" | "account" | "mode" | "model" | "effort">>): void {
    const [agent, account] = [next.agent ?? chat.agent, next.account ?? chat.account];
    if (agent !== chat.agent || memoryOf(account) !== memoryOf(chat.account)) {
      chat.session = null;
      chat.memory = null;
    }
    if (shelf(agent, account) !== shelf(chat.agent, chat.account)) chat.model = usual.value.models[shelf(agent, account)] ?? null;
    Object.assign(chat, next);
    chat.mode = modeFor(agent, account, chat.mode);
    usual.value = {
      agent: chat.agent, account: chat.account, mode: chat.mode, effort: chat.effort,
      models: { ...usual.value.models, [shelf(chat.agent, chat.account)]: chat.model },
    };
    const run = runs.get(chat.id);
    if (run && next.mode && chat.agent === "claude") {
      void tellRun(run, controlLine({ subtype: "set_permission_mode", mode: CLAUDE_MODE[next.mode] })).catch(() => {});
    }
    if (chat.items.length) save(chat);
  }

  async function send(chat: Chat, text: string, files: string[] = []): Promise<void> {
    if (chat.state === "working" || chat.state === "waiting") {
      chat.next = { text: [chat.next?.text, text].filter(Boolean).join("\n\n"), files: [...(chat.next?.files ?? []), ...files] };
      return;
    }
    const first = chat.session === null && chat.items.length > 0;
    const before = first ? told(chat) : "";
    chat.state = "working";
    chat.ask = null;
    chat.changed = Date.now();
    if (!chat.title) chat.title = (text.split("\n")[0] ?? "").slice(0, 80) || baseName(files[0] ?? "") || "Conversation";
    const moment = chat.mode === "plan" ? null : await keepFiles(site, place.among).catch(() => null);
    chat.items.push({ kind: "user", id: itemId(), text, files, moment });
    save(chat);
    const prompt = [before, text, files.length ? `Files I give you:\n${files.map((f) => `- ${f}`).join("\n")}` : ""].filter(Boolean).join("\n\n");
    let over = false;
    try {
      const run = await startTurn(
        {
          site, account: chat.account, mode: chat.mode, model: chat.model, effort: chat.effort, session: chat.session, prompt,
          context: place.context,
          allowed: chat.mode === "plan" ? [] : [...place.everyday, ...(allowed.value[site] ?? [])],
          among: place.among ?? [], cipi: place.cipi ?? false,
          pictures: files.filter((f) => f.startsWith("/") && /\.(png|jpe?g|webp|gif)$/i.test(f)),
        },
        (said) => {
          over = hear(chat, said) || over;
        },
      );
      if (over) return;
      runs.set(chat.id, run);
      if (chat.agent === "claude") await tellRun(run, messageLine(prompt));
    } catch (e) {
      if (over) return;
      note(chat, "bad", (e as IpcError).message);
      finish(chat, "failed");
    }
  }

  /** What was said so far, for an assistant that was not there. */
  function told(chat: Chat): string {
    const lines = chat.items.flatMap((i) => (i.kind === "user" ? [`Me: ${i.text}`] : i.kind === "text" ? [`Assistant: ${i.text}`] : []));
    const text = lines.join("\n\n");
    return lines.length ? `What was said before you joined:\n\n${text.slice(-12_000)}\n\nNow:` : "";
  }

  /** Returns whether the run is over. */
  function hear(chat: Chat, said: Said): boolean {
    if (said.event === "end") {
      const failed = said.status !== 0 && chat.state !== "failed" && !stopping.has(chat.id) && chat.state !== "idle";
      if (failed) note(chat, "bad", said.complaint.split("\n").filter((l) => !/^warning/i.test(l)).slice(-3).join("\n") || "The assistant stopped before it was done.");
      finish(chat, failed || chat.state === "failed" ? "failed" : "idle");
      return true;
    }
    if (said.event === "without") {
      goesWithout(chat, said.servers);
      return false;
    }
    let event: Json;
    try {
      event = obj(JSON.parse(said.line));
    } catch {
      return false;
    }
    if (chat.agent === "claude" && event.type === "system" && event.subtype === "init") {
      chats.commands = (Array.isArray(event.slash_commands) ? event.slash_commands : []).map(str).filter((c) => c && !c.startsWith("__"));
      const broken = (Array.isArray(event.mcp_servers) ? event.mcp_servers : []).map(obj).filter((m) => m.status === "failed");
      if (broken.length) goesWithout(chat, broken.map((m) => ({ name: str(m.name), why: "It did not start. Try it in the MCP servers to see why." })));
    }
    const done = READERS[chat.agent](chat, event, place.root);
    if (done) {
      const run = runs.get(chat.id);
      if (run) void letGo(run).catch(() => {});
    }
    return false;
  }

  const stopping = new Set<string>();

  function finish(chat: Chat, state: "idle" | "failed"): void {
    runs.delete(chat.id);
    stopping.delete(chat.id);
    settle(chat, state === "failed" ? "failed" : "done");
    chat.state = state;
    chat.changed = Date.now();
    void left(chat).finally(() => save(chat, true));
    const next = chat.next;
    chat.next = null;
    if (next && state === "idle") void send(chat, next.text, next.files);
  }

  /** Says what the turn left different. */
  async function left(chat: Chat): Promise<void> {
    const at = chat.items.map((i) => i.kind).lastIndexOf("user");
    const asked = chat.items[at];
    if (asked?.kind !== "user" || !asked.moment) return;
    const moment = asked.moment;
    const files = await keptChanges(site, moment).catch(() => []);
    if (files.length && !chat.items.some((i) => i.kind === "changes" && i.moment === moment)) {
      const next = chat.items.findIndex((i, n) => n > at && i.kind === "user");
      chat.items.splice(next < 0 ? chat.items.length : next, 0, { kind: "changes", id: itemId(), moment, files, undone: false });
    }
  }

  async function stop(chat: Chat): Promise<void> {
    const run = runs.get(chat.id);
    if (!run) {
      if (chat.state !== "idle") finish(chat, "idle");
      return;
    }
    stopping.add(chat.id);
    note(chat, "info", "Stopped.");
    if (chat.agent !== "claude") {
      await stopRun(run);
      return;
    }
    // Asked to, it keeps what it learned.
    await tellRun(run, controlLine({ subtype: "interrupt" })).catch(() => {});
    setTimeout(() => {
      if (runs.get(chat.id) === run) void stopRun(run).catch(() => {});
    }, PATIENCE);
  }

  /** Sends what waits without waiting: Claude Code reads it at its next step. */
  async function sendNow(chat: Chat): Promise<void> {
    const [run, next] = [runs.get(chat.id), chat.next];
    if (!run || !next) return;
    if (chat.agent !== "claude") {
      await stop(chat);
      return;
    }
    chat.next = null;
    chat.items.push({ kind: "user", id: itemId(), text: next.text, files: next.files, moment: null });
    await tellRun(run, messageLine([next.text, ...next.files.map((f) => `- ${f}`)].join("\n")));
  }

  /** Answers what the assistant asked. `always` stops it from asking again. */
  async function answer(chat: Chat, yes: boolean, more: { always?: boolean; answers?: Record<string, string>; why?: string } = {}): Promise<void> {
    const [run, ask] = [runs.get(chat.id), chat.ask];
    if (!run || !ask) return;
    const input = more.answers ? { ...ask.input, answers: more.answers } : ask.input;
    let response: Json;
    if (yes) {
      response = { behavior: "allow", updatedInput: input };
      if (more.always && ask.rules.length) {
        response.updatedPermissions = forNow(ask.rules);
        const rules = rulesIn(ask.rules);
        if (rules.length) allowed.value = { ...allowed.value, [site]: [...new Set([...(allowed.value[site] ?? []), ...rules])] };
      }
      // A plan that was approved is carried out.
      if (ask.plan !== null) choose(chat, { mode: "edit" });
    } else response = { behavior: "deny", message: more.why?.trim() || "The user declined this. Ask what to do instead, or go on without it." };
    ask.item.state = yes ? "running" : "declined";
    chat.ask = null;
    chat.state = "working";
    await tellRun(run, answerLine(ask.request, response));
  }

  return {
    chats, current, load, start, show, remove, choose, send, sendNow, stop, answer, save,
    settle: (next: Place) => (place = next),
    attach: async (chat: Chat, file: File): Promise<string> => attachFile(site, chat.id, file.name || "picture.png", new Uint8Array(await file.arrayBuffer())),
    isRunning: (id: string): boolean => runs.has(id),
  };
}
export type ChatStore = ReturnType<typeof create>;

const stores = new Map<string, ChatStore>();
export function useChats(site: string): ChatStore {
  let store = stores.get(site);
  if (!store) stores.set(site, (store = create(site)));
  return store;
}
