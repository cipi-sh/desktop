import { onMounted, onUnmounted, ref } from "vue";

import { useToast } from "@/composables/useToast";
import { isEditable } from "@/lib/desktop";
import { isMac } from "@/lib/shortcuts/platform";
import { registerViewActions, type ViewActions } from "@/lib/shortcuts/useViewActions";

import { commandOf, keyed, type CodeActions, type CodeCommand } from "./commands";
import { keyLabel, listen } from "./keys";
import { languageOf } from "./languages";

/** Runs the commands of the editor, by their keys and by their names. */
export function useCommands(options: {
  on: CodeActions;
  /** The path of the file in front, when it is text. */
  path: () => string | null;
  reads: () => boolean;
  tabs: () => number;
  /** Beside the keys: what the app asks of any page. */
  also: ViewActions;
}) {
  const mac = isMac();
  const toast = useToast();
  const { on } = options;
  /** The first of two strokes, while the second is waited for. */
  const waiting = ref("");

  /** Whether a command has something to work on. */
  function can(command: CodeCommand): boolean {
    if (command.native) return false;
    if (command.reads && !options.reads()) return false;
    if (command.id === "close" || command.id === "closeOthers" || command.id === "closeAll") return options.tabs() > 0;
    return command.where === "page" || options.path() !== null;
  }
  function run(command: CodeCommand): void {
    const path = options.path();
    if (can(command)) command.run(on);
    else if (command.reads && path) toast.info(`Cipi doesn't follow ${languageOf(path)}.`, "It does PHP, Blade, JavaScript, TypeScript, Vue, Rust, Go, Python, Ruby and Java.");
  }
  const runId = (id: string): void => {
    const command = commandOf(id);
    if (command) run(command);
  };

  const table = keyed(mac);
  type Row = (typeof table)[number];
  /** What the keys do where they are pressed. */
  function among(target: Element | null): Row[] {
    const view = on.view();
    const shell = target?.closest("[data-terminal]");
    const text = !!view && (target === document.body || view.contentDOM.contains(target));
    const panel = !!view && !text && view.dom.contains(target);
    return table.flatMap((row) => {
      const { command } = row;
      if (command.id === "close" && !can(command)) return [];
      if (command.where === "text" && !text && !(panel && command.group === "Finding")) return [];
      const keys = row.keys.filter((k) => {
        // A shell wants its own keys, and only ⌘ is never one of them.
        if (shell) return /`$/.test(k) || (mac && k.includes("Mod-"));
        if (text) return true;
        if (k.includes(" ")) return false;
        return !isEditable(target) || /Mod-|Ctrl-|^F\d/.test(k);
      });
      return keys.length ? [{ ...row, keys }] : [];
    });
  }
  let target: Element | null = null;
  const press = listen<Row>({
    mac,
    among: () => among(target),
    run: (row) => run(row.command),
    waiting: (keys) => (waiting.value = keys ? keyLabel(keys, mac) : ""),
  });
  function keys(event: KeyboardEvent): boolean {
    target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[role=dialog],[role=menu]")) return false;
    return press(event);
  }

  let forget: () => void = () => {};
  onMounted(() => (forget = registerViewActions({ ...options.also, keys })));
  onUnmounted(() => forget());
  return { can, run, runId, waiting, keys };
}
