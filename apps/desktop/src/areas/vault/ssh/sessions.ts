import { computed, effectScope, markRaw, reactive, ref, watch, type ComputedRef, type Ref } from "vue";

import type { Environment } from "@/areas/vault/api";
import { peekVault } from "@/areas/vault/useVault";

import { sshConnect, sshDisconnect, sshDisconnectAll, type ShellEnd, type SshSource } from "./api";
import { useAttempt, type Attempt, type AttemptHandle } from "./attempt";
import { createFiles, type FilesStore } from "./files";
import { address, lineCount, sentence, uid } from "./lib";
import type { Pane } from "./terminal";
import { useSsh } from "./useSsh";

export type SessionView = "terminal" | "files";

/** One server open in a tab: a connection, its terminals and its files. */
export interface Session {
  /** Names the tab in its address. */
  readonly key: string;
  readonly source: SshSource;
  /** The vault's item, if it is one. */
  readonly itemId: string | null;
  name: string;
  address: string;
  environment: Environment;
  state: "connecting" | "open" | "closed";
  attempt: Attempt;
  /** The engine's id while it is open. */
  id: string | null;
  /** Why the connection ended. */
  lost: string;
  view: SessionView;
  /** Terminals side by side, each column with one or more. */
  columns: Pane[][];
  /** The terminal in use. */
  focused: string | null;
  files: FilesStore | null;
}

/** Text waiting for a yes before it goes into a production server. */
export interface PasteAsk {
  session: Session;
  pane: Pane;
  text: string;
  lines: number;
}

export const MAX_PANES = 4;

/** A shell that ends sooner than this did not start well: its words stay. */
const SETTLED_MS = 3000;

const sessions = ref<Session[]>([]) as Ref<Session[]>;
const pasteAsk = ref<PasteAsk | null>(null) as Ref<PasteAsk | null>;
const handles = new Map<string, AttemptHandle<string>>();
let started = false;
/** Loaded with the first connection, before any session is open: the terminal
 *  is too much to bring along for whoever only counts the sessions. */
let createPane!: (typeof import("./terminal"))["createPane"];

const panesOf = (session: Session): Pane[] => session.columns.flat();

export function focusedPane(session: Session): Pane | undefined {
  const panes = panesOf(session);
  return panes.find((p) => p.id === session.focused) ?? panes[0];
}

/** How a session is doing, as a colour and a word. */
export function condition(session: Session): { square: string; word: string } {
  if (session.state === "open") return { square: "bg-live", word: "Connected" };
  if (session.state === "closed") return { square: "bg-destructive", word: "Connection lost" };
  if (session.attempt.state === "failed" && !session.attempt.hostKey) {
    return { square: "bg-destructive", word: "Not connected" };
  }
  const waits = session.attempt.question !== null || session.attempt.hostKey !== null;
  return { square: "bg-warning", word: waits ? "Waiting for you" : "Connecting" };
}

function find(key: string | null): Session | undefined {
  return sessions.value.find((s) => s.key === key);
}

function newPane(session: Session): Pane {
  let since = Date.now();
  const pane: Pane = markRaw(
    createPane({
      mayPaste: (text) => {
        const lines = lineCount(text);
        if (session.environment !== "production" || lines < 2) return true;
        pasteAsk.value = { session, pane, text, lines };
        return false;
      },
      focused: () => (session.focused = pane.id),
      ended: (end) => ended(session, pane, end, Date.now() - since),
      again: () => {
        if (session.state === "closed") void connect(session);
        else if (session.id) {
          since = Date.now();
          void pane.open(session.id);
        }
      },
      split: () => split(session, "right"),
    }),
  );
  return pane;
}

function ended(session: Session, pane: Pane, end: ShellEnd, lived: number): void {
  if (end.event === "lost" || end.status === null || lived < SETTLED_MS) return;
  closePane(session, pane);
}

/** Opens a terminal beside or under the one in use, in the same connection. */
function split(session: Session, where: "right" | "down"): void {
  if (!session.id || panesOf(session).length >= MAX_PANES) return;
  const pane = newPane(session);
  const at = session.columns.findIndex((c) => c.some((p) => p.id === focusedPane(session)?.id));
  if (where === "right" || at < 0) {
    session.columns.splice(at < 0 ? session.columns.length : at + 1, 0, [pane]);
  } else {
    const column = session.columns[at];
    column.splice(column.findIndex((p) => p.id === session.focused) + 1, 0, pane);
  }
  session.focused = pane.id;
  void pane.open(session.id);
}

/** Closes one terminal. The last one takes the tab with it, unless its files
 *  are in use. */
function closePane(session: Session, pane: Pane): void {
  pane.dispose();
  session.columns = session.columns.map((c) => c.filter((p) => p.id !== pane.id)).filter((c) => c.length > 0);
  if (session.focused === pane.id) session.focused = panesOf(session)[0]?.id ?? null;
  if (session.columns.length > 0) return;
  if (session.files) session.view = "files";
  else close(session);
}

/** Shows the terminals or the files, starting them the first time. */
function show(session: Session, view: SessionView): void {
  session.view = view;
  if (!session.id) return;
  if (view === "terminal" && session.columns.length === 0) {
    const pane = newPane(session);
    session.columns = [[pane]];
    session.focused = pane.id;
    void pane.open(session.id);
  }
  if (view === "files" && !session.files) {
    session.files = markRaw(createFiles(session));
    void session.files.go(null);
  }
}

async function connect(session: Session): Promise<void> {
  if (session.state === "connecting" && session.attempt.state === "running") return;
  describe(session);
  session.state = "connecting";
  session.lost = "";
  await settle(session, () => handles.get(session.key)?.start());
}

/** Accepts the key of the host in question, and goes on. */
async function trust(session: Session): Promise<void> {
  await settle(session, () => handles.get(session.key)?.trust());
}

async function loadTerminal(): Promise<void> {
  ({ createPane } = await import("./terminal"));
}

async function settle(session: Session, dial: () => Promise<string | null> | undefined): Promise<void> {
  const [id] = await Promise.all([dial(), loadTerminal()]);
  if (!id) return;
  if (!find(session.key)) {
    void sshDisconnect(id).catch(() => {});
    return;
  }
  session.id = id;
  session.state = "open";
  for (const pane of panesOf(session)) void pane.open(id);
  show(session, session.view);
  if (session.files?.state.path) void session.files.refresh();
}

function closed(session: Session, reason: string): void {
  session.id = null;
  session.lost = sentence(reason);
  session.state = "closed";
}

/** Copies what the vault says now. It may have been read, or renamed, since
 *  the tab opened. The vault's list knows a name before the details come. */
function describe(session: Session): void {
  if (!session.itemId) return;
  const known = useSsh().connection(session.itemId);
  const listed = known ?? peekVault().items.value.find((i) => i.id === session.itemId);
  if (!listed) return;
  session.name = listed.name;
  session.address = known ? address(known) : listed.detail;
  session.environment = listed.environment;
}

/** What each tab is called. Two tabs on one server are told apart. */
export function tabNames(list: readonly Pick<Session, "key" | "name" | "address">[]): Map<string, string> {
  const seen = new Map<string, number>();
  return new Map(
    list.map((s) => {
      const name = s.name || s.address || "Server";
      const nth = (seen.get(name) ?? 0) + 1;
      seen.set(name, nth);
      return [s.key, nth > 1 ? `${name} (${nth})` : name];
    }),
  );
}

function open(source: SshSource, view: SessionView = "terminal"): Session {
  if (!started) {
    started = true;
    void sshDisconnectAll().catch(() => {});
    const { connections } = useSsh();
    const { items } = peekVault();
    effectScope(true).run(() => watch([connections, items], () => sessions.value.forEach(describe)));
  }
  const shown = source.kind === "adhoc" ? address(source) : source.kind === "draft" ? address(source.data) : "";
  const session: Session = reactive({
    key: uid(),
    source,
    itemId: source.kind === "item" ? source.id : null,
    name: source.kind === "adhoc" ? source.host : shown,
    address: shown,
    environment: "none",
    state: "connecting",
    attempt: { state: "idle", hops: [], question: null, hostKey: null, banner: "", problem: null },
    id: null,
    lost: "",
    view,
    columns: [],
    focused: null,
    files: null,
  }) as Session;
  const handle = useAttempt<string>((attempt, onEvent) =>
    sshConnect(source, attempt, (event) => {
      if (event.event === "closed") closed(session, event.reason);
      else onEvent(event);
    }),
  );
  session.attempt = handle.attempt;
  handles.set(session.key, handle);
  describe(session);
  sessions.value.push(session);
  void connect(session);
  return session;
}

/** Closes the tab and all that runs in it. */
function close(session: Session): void {
  handles.get(session.key)?.cancel();
  handles.delete(session.key);
  for (const pane of panesOf(session)) pane.dispose();
  session.files?.dispose();
  if (session.id) void sshDisconnect(session.id).catch(() => {});
  if (pasteAsk.value?.session.key === session.key) pasteAsk.value = null;
  sessions.value = sessions.value.filter((s) => s.key !== session.key);
}

/** The open tab of a connection, newest first. */
function ofItem(id: string): Session | undefined {
  return sessions.value.filter((s) => s.itemId === id).pop();
}

export interface UseSessions {
  sessions: Ref<Session[]>;
  /** Servers connected now. */
  openCount: ComputedRef<number>;
  pasteAsk: Ref<PasteAsk | null>;
  find: typeof find;
  ofItem: typeof ofItem;
  open: typeof open;
  connect: typeof connect;
  trust: typeof trust;
  answer: (session: Session, answers: string[] | null) => void;
  cancel: (session: Session) => void;
  show: typeof show;
  split: typeof split;
  closePane: typeof closePane;
  close: typeof close;
  panesOf: typeof panesOf;
}

/** The servers open in tabs. They stay open wherever the user goes in the app. */
export function useSessions(): UseSessions {
  return {
    sessions,
    openCount: computed(() => sessions.value.filter((s) => s.state === "open").length),
    pasteAsk,
    find,
    ofItem,
    open,
    connect,
    trust,
    answer: (session, answers) => handles.get(session.key)?.answer(answers),
    cancel: (session) => handles.get(session.key)?.cancel(),
    show,
    split,
    closePane,
    close,
    panesOf,
  };
}
