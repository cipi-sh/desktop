import "@xterm/xterm/css/xterm.css";

import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal, type ITheme } from "@xterm/xterm";
import { reactive, watch } from "vue";

import { openInBrowser, type IpcError } from "@/ipc/client";
import { isMac } from "@/lib/shortcuts/platform";

import { sshShellAck, sshShellClose, sshShellOpen, sshShellResize, sshShellWrite, type ShellEnd } from "./api";
import { hslToHex, pasteable, sentence, uid } from "./lib";
import { copyOnSelect, fontSize, zoom } from "./settings";

export interface PaneState {
  state: "opening" | "open" | "ended" | "failed" | "lost";
  /** Why it is not open. */
  message: string;
  /** What the shell calls its window. */
  title: string;
  columns: number;
  rows: number;
  /** Matches of the search, and which one is shown. */
  found: { index: number; count: number };
}

/** Where a terminal's shell is: over SSH, unless told otherwise. */
export interface Wire {
  open: (
    session: string,
    size: { columns: number; rows: number },
    directory: string | null,
    onOutput: (bytes: Uint8Array) => void,
    onEnd: (end: ShellEnd) => void,
  ) => Promise<string>;
  write: (shell: string, text: string) => Promise<void>;
  resize: (shell: string, columns: number, rows: number) => Promise<void>;
  ack: (shell: string, bytes: number) => Promise<void>;
  close: (shell: string) => Promise<void>;
}
const SSH_WIRE: Wire = {
  open: sshShellOpen,
  write: sshShellWrite,
  resize: sshShellResize,
  ack: sshShellAck,
  close: sshShellClose,
};

export interface PaneHooks {
  wire?: Wire;
  /** Text to paste. Returns whether it may go in now. */
  mayPaste: (text: string) => boolean;
  focused: () => void;
  ended: (end: ShellEnd) => void;
  /** Enter in a terminal that is not open any more. */
  again: () => void;
  /** Command+D on a Mac. */
  split: () => void;
}

/** One terminal. It lives outside the components that show it, so it goes on
 *  while the user is elsewhere in the app. */
export interface Pane {
  readonly id: string;
  readonly state: PaneState;
  mount: (host: HTMLElement) => void;
  unmount: () => void;
  /** Starts a shell. What was on the screen stays above it. */
  open: (session: string, directory?: string | null) => Promise<void>;
  /** Types as if from the keyboard; `run` presses Enter after it. */
  type: (text: string, run?: boolean) => void;
  /** Pastes, asking first when that is due unless `sure`. */
  paste: (text: string, sure?: boolean) => void;
  /** Copies the selection. Returns what it was. */
  copy: () => string;
  selectAll: () => void;
  clear: () => void;
  focus: () => void;
  /** Selects a match: from the newest one with "last", then either way. */
  find: (text: string, where: "last" | "up" | "down") => void;
  endFind: () => void;
  dispose: () => void;
}

/** Bytes drawn before saying so. The engine waits with 1 MB on its way. */
const ACK = 128 * 1024;

const ANSI: ITheme = {
  black: "#2b352f",
  red: "#f0756a",
  green: "#9bcf2e",
  yellow: "#f2c14e",
  blue: "#79b8e8",
  magenta: "#c79bea",
  cyan: "#6cccba",
  white: "#d3dcd3",
  brightBlack: "#7d8a81",
  brightRed: "#ff9a90",
  brightGreen: "#bdea5c",
  brightYellow: "#ffd97a",
  brightBlue: "#a5d2f5",
  brightMagenta: "#dcbdf5",
  brightCyan: "#98e3d5",
  brightWhite: "#f5faf5",
};

function theme(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string, fallback: string) => hslToHex(style.getPropertyValue(name)) ?? fallback;
  const background = colour("--terminal", "#0d1310");
  const live = colour("--live", "#82cc16");
  return {
    ...ANSI,
    background,
    foreground: colour("--terminal-foreground", "#e6ede7"),
    cursor: live,
    cursorAccent: background,
    selectionBackground: `${live}59`,
    scrollbarSliderBackground: "#ffffff24",
    scrollbarSliderHoverBackground: "#ffffff3d",
    scrollbarSliderActiveBackground: "#ffffff52",
  };
}

const SEARCH = {
  decorations: {
    matchBackground: "#4a5a1c",
    matchOverviewRuler: "#82cc16",
    activeMatchBackground: "#82cc16",
    activeMatchBorder: "#d6f59a",
    activeMatchColorOverviewRuler: "#f5faf5",
  },
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPane(hooks: PaneHooks): Pane {
  const wire = hooks.wire ?? SSH_WIRE;
  const term = new Terminal({
    allowProposedApi: true,
    cursorBlink: true,
    fontFamily: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: fontSize.value,
    lineHeight: 1.25,
    macOptionIsMeta: false,
    rightClickSelectsWord: true,
    scrollback: 10_000,
    theme: theme(),
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(
    new WebLinksAddon((event, url) => {
      if (isMac() ? event.metaKey : event.ctrlKey) void openInBrowser(url).catch(() => {});
    }),
  );

  const state = reactive<PaneState>({
    state: "opening",
    message: "",
    title: "",
    columns: 80,
    rows: 24,
    found: { index: -1, count: 0 },
  });
  const box = document.createElement("div");
  box.className = "ssh-terminal h-full w-full";
  box.dataset.terminal = "";
  box.style.fontFeatureSettings = '"calt" 0, "liga" 0';

  let shell: string | null = null;
  let mounted: () => void = () => {};
  const firstMount = new Promise<void>((resolve) => (mounted = resolve));
  let drawn = 0;
  let typed = "";
  let sending = false;
  let sizeTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  async function send(text: string): Promise<void> {
    typed += text;
    if (sending || !shell) return;
    sending = true;
    try {
      while (typed && shell) {
        const next = typed;
        typed = "";
        await wire.write(shell, next);
      }
    } catch {
      typed = "";
    } finally {
      sending = false;
    }
  }

  function ack(): void {
    if (!shell || drawn < ACK) return;
    const bytes = drawn;
    drawn = 0;
    void wire.ack(shell, bytes).catch(() => {});
  }

  function refit(): void {
    if (!box.isConnected || box.clientWidth < 20 || box.clientHeight < 20) return;
    fit.fit();
  }

  function paste(raw: string, sure = false): void {
    const text = pasteable(raw);
    if (text && state.state === "open" && (sure || hooks.mayPaste(text))) term.paste(text);
  }

  function copy(): string {
    const text = term.getSelection();
    if (text) void navigator.clipboard.writeText(text).catch(() => {});
    return text;
  }

  term.onData((data) => {
    if (state.state === "open") void send(data);
  });
  term.onTitleChange((title) => (state.title = title));
  term.onResize(({ cols, rows }) => {
    state.columns = cols;
    state.rows = rows;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => {
      if (shell) void wire.resize(shell, cols, rows).catch(() => {});
    }, 60);
  });
  term.onSelectionChange(() => {
    if (copyOnSelect.value) copy();
  });
  search.onDidChangeResults(({ resultIndex, resultCount }) => {
    state.found = { index: resultIndex, count: resultCount };
  });

  /** Keys that belong to the app, not to the shell. False keeps them from it. */
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown") return true;
    const mac = isMac();
    const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && event.shiftKey;
    if (event.key === "Enter" && state.state !== "open" && state.state !== "opening") {
      event.preventDefault();
      hooks.again();
      return false;
    }
    if (!mod) return true;
    const key = event.key.toLowerCase();
    const taken: Record<string, () => void> = {
      c: () => copy(),
      a: () => term.selectAll(),
      ...(mac
        ? {
            d: hooks.split,
            arrowleft: () => void send("\u0001"),
            arrowright: () => void send("\u0005"),
            backspace: () => void send("\u0015"),
          }
        : {}),
    };
    if (key === "v") return false;
    const run =
      event.code === "Equal"
        ? () => zoom(1)
        : event.code === "Minus"
          ? () => zoom(-1)
          : event.code === "Digit0"
            ? () => zoom(0)
            : taken[key];
    if (!run) return true;
    event.preventDefault();
    run();
    return false;
  });
  box.addEventListener(
    "paste",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      paste(event.clipboardData?.getData("text/plain") ?? "");
    },
    { capture: true },
  );
  box.addEventListener("focusin", hooks.focused);

  const resizing = new ResizeObserver(() => requestAnimationFrame(refit));
  resizing.observe(box);
  const themes = new MutationObserver(() => (term.options.theme = theme()));
  themes.observe(document.documentElement, { attributeFilter: ["class"] });
  const stopFont = watch(fontSize, (size) => {
    term.options.fontSize = size;
    refit();
  });

  async function open(session: string, directory: string | null = null): Promise<void> {
    if (state.state !== "opening") term.write("\r\n\r\n");
    state.state = "opening";
    state.message = "";
    typed = "";
    drawn = 0;
    await Promise.race([firstMount, sleep(400)]);
    refit();
    let over = false;
    try {
      const id = await wire.open(
        session,
        { columns: term.cols, rows: term.rows },
        directory,
        (bytes) =>
          term.write(bytes, () => {
            drawn += bytes.length;
            ack();
          }),
        (end) => {
          over = true;
          shell = null;
          state.state = end.event === "lost" ? "lost" : "ended";
          state.message = ending(end);
          hooks.ended(end);
        },
      );
      if (over) return;
      if (disposed) {
        void wire.close(id).catch(() => {});
        return;
      }
      shell = id;
      state.state = "open";
      ack();
    } catch (e) {
      state.state = "failed";
      state.message = (e as IpcError).message;
    }
  }

  return {
    id: uid(),
    state,
    mount: (host) => {
      host.appendChild(box);
      if (!term.element) term.open(box);
      refit();
      mounted();
    },
    unmount: () => box.remove(),
    open,
    type: (text, run = false) => {
      if (state.state === "open") void send(text.replace(/\r?\n/g, "\r") + (run ? "\r" : ""));
    },
    paste,
    copy,
    selectAll: () => term.selectAll(),
    clear: () => term.clear(),
    focus: () => term.focus(),
    find: (text, where) => {
      if (where === "last") term.clearSelection();
      if (!text) {
        search.clearDecorations();
        state.found = { index: -1, count: 0 };
      } else if (where === "down") search.findNext(text, SEARCH);
      else search.findPrevious(text, SEARCH);
    },
    endFind: () => {
      search.clearDecorations();
      state.found = { index: -1, count: 0 };
    },
    dispose: () => {
      disposed = true;
      if (shell) void wire.close(shell).catch(() => {});
      shell = null;
      clearTimeout(sizeTimer);
      stopFont();
      resizing.disconnect();
      themes.disconnect();
      box.remove();
      term.dispose();
    },
  };
}

/** What is said under a terminal that is over. */
export function ending(end: ShellEnd): string {
  if (end.event === "lost") return sentence(end.reason);
  if (end.signal) return `The shell was stopped by ${end.signal}.`;
  if (end.status === null || end.status === 0) return "The shell ended.";
  return `The shell ended with status ${end.status}.`;
}
