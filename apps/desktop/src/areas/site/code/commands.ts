/**
 * Everything the editor can do, once. The keys that are listened to, the
 * command palette, the page of the shortcuts, the menus and the documentation
 * all read this list, so that none of them says something the others do not.
 *
 * The keys are the ones of VS Code, on a Mac and on Linux.
 */
import {
  addCursorAbove, addCursorBelow, blockComment, blockUncomment, copyLineDown, copyLineUp, cursorMatchingBracket, deleteLine, indentLess, indentMore,
  indentSelection, insertBlankLine, lineComment, lineUncomment, moveLineDown, moveLineUp, redo, selectLine, toggleComment, toggleBlockComment, undo,
  undoSelection,
} from "@codemirror/commands";
import { startCompletion } from "@codemirror/autocomplete";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@codemirror/language";
import { nextDiagnostic, previousDiagnostic } from "@codemirror/lint";
import { findNext, findPrevious, openSearchPanel, selectNextOccurrence } from "@codemirror/search";
import type { Command, EditorView } from "@codemirror/view";

import { cursorsAtEnds, everyMatch, expand, joinLines, lineAbove, lowerCase, openReplace, sortDown, sortUp, trimLines, upperCase } from "./edits";
import { keyLabel, type Keyed } from "./keys";

export type QuickMode = "" | "@" | "#" | ":" | ">";
export type SideTab = "files" | "search" | "changes" | "code";

/** What the page of the editor does for a command. */
export interface CodeActions {
  view: () => EditorView | null;
  quick: (mode: QuickMode) => void;
  definition: () => void;
  usages: () => void;
  implementations: () => void;
  hierarchy: () => void;
  outline: () => void;
  hover: () => void;
  parameters: () => void;
  back: () => void;
  forward: () => void;
  /** Starts a change by its name. */
  change: (id: string) => void;
  /** Lists the changes that can be done here. */
  changes: () => void;
  takeBack: () => void;
  save: () => void;
  saveAll: () => void;
  format: () => void;
  formatting: () => void;
  closeTab: () => void;
  closeOthers: () => void;
  closeAll: () => void;
  reopenTab: () => void;
  keepTab: () => void;
  stepTab: (by: 1 | -1) => void;
  side: (tab: SideTab, replacing?: boolean) => void;
  toggleSide: () => void;
  toggleDock: () => void;
  newTerminal: () => void;
  toggleWrap: () => void;
  copyPath: (whole: boolean) => void;
  outside: (app?: string) => void;
  assistant: () => void;
  keys: () => void;
  cipi: () => void;
}

export const GROUPS = ["Editing", "Selecting", "Finding", "Going around", "Changing the code", "Files and tabs", "View"] as const;

export interface CodeCommand {
  id: string;
  title: string;
  group: (typeof GROUPS)[number];
  /** On a Mac, and on Linux. More than one when more than one does it. */
  mac: string[];
  linux: string[];
  /** `text` works where the text is being written; `page` also beside it. */
  where: "text" | "page";
  /** Only in a language that Cipi reads. */
  reads: boolean;
  /** The system does this one: it is listed, not listened to. */
  native: boolean;
  run: (on: CodeActions) => unknown;
}

type Keys = string | [mac: string, linux: string];
const all = (keys: string): string[] => keys.split(" | ").filter(Boolean);
const make =
  (group: CodeCommand["group"], where: CodeCommand["where"]) =>
  (id: string, title: string, keys: Keys, run: CodeCommand["run"], more: Partial<CodeCommand> = {}): CodeCommand => {
    const [mac, linux] = typeof keys === "string" ? [keys, keys] : keys;
    return { id, title, group, mac: all(mac), linux: all(linux), where, reads: false, native: false, run, ...more };
  };
const edit =
  (command: Command) =>
  (on: CodeActions): void => {
    const view = on.view();
    if (!view) return;
    command(view);
    if (!view.dom.contains(document.activeElement)) view.focus();
  };
const nothing = (): void => {};
const native = { native: true };
const reads = { reads: true };

const editing = make("Editing", "text");
const selecting = make("Selecting", "text");
const finding = make("Finding", "page");
const going = make("Going around", "page");
const changing = make("Changing the code", "text");
const filing = make("Files and tabs", "page");
const viewing = make("View", "page");

export const COMMANDS: CodeCommand[] = [
  editing("cut", "Cut the line, or the selection", "Mod-x", nothing, native),
  editing("copy", "Copy the line, or the selection", "Mod-c", nothing, native),
  editing("undo", "Undo", "Mod-z", edit(undo)),
  editing("redo", "Redo", ["Mod-Shift-z", "Mod-y | Mod-Shift-z"], edit(redo)),
  editing("deleteLine", "Delete the line", "Mod-Shift-k", edit(deleteLine)),
  editing("lineBelow", "New line below", "Mod-Enter", edit(insertBlankLine)),
  editing("lineAbove", "New line above", "Mod-Shift-Enter", edit(lineAbove)),
  editing("moveUp", "Move the line up", "Alt-ArrowUp", edit(moveLineUp)),
  editing("moveDown", "Move the line down", "Alt-ArrowDown", edit(moveLineDown)),
  editing("copyUp", "Copy the line above", ["Shift-Alt-ArrowUp", "Mod-Shift-Alt-ArrowUp"], edit(copyLineUp)),
  editing("copyDown", "Copy the line below", ["Shift-Alt-ArrowDown", "Mod-Shift-Alt-ArrowDown"], edit(copyLineDown)),
  editing("comment", "Comment the lines, or bring them back", "Mod-/", edit(toggleComment)),
  editing("commentBlock", "Comment as a block", ["Shift-Alt-a", "Mod-Shift-a"], edit(toggleBlockComment)),
  editing("commentAdd", "Comment the lines", "Mod-k Mod-c", edit((v) => lineComment(v) || blockComment(v))),
  editing("commentRemove", "Take the comment away", "Mod-k Mod-u", edit((v) => lineUncomment(v) || blockUncomment(v))),
  editing("indent", "Indent more", "Mod-]", edit(indentMore)),
  editing("outdent", "Indent less", "Mod-[", edit(indentLess)),
  editing("reindent", "Put the indentation right", "", edit(indentSelection)),
  editing("join", "Join with the next line", ["Ctrl-j", ""], edit(joinLines)),
  editing("upper", "To upper case", "", edit(upperCase)),
  editing("lower", "To lower case", "", edit(lowerCase)),
  editing("sortUp", "Sort the lines, A to Z", "", edit(sortUp)),
  editing("sortDown", "Sort the lines, Z to A", "", edit(sortDown)),
  editing("trim", "Take away the spaces at the ends of lines", "Mod-k Mod-x", edit(trimLines)),
  editing("complete", "Suggest what to write", ["Ctrl-Space | Mod-i", "Ctrl-Space | Mod-i"], edit(startCompletion)),
  editing("parameters", "What a call takes", "Mod-Shift-Space", (on) => on.parameters(), reads),
  editing("format", "Lay out the file: gofmt, Pint, Prettier", ["Shift-Alt-f", "Mod-Shift-i"], (on) => on.format()),

  make("Editing", "page")("formatting", "How the code is laid out", "", (on) => on.formatting()),

  selecting("line", "Select the line", "Mod-l", edit(selectLine)),
  selecting("next", "Add the next one that is the same", "Mod-d", edit(selectNextOccurrence)),
  selecting("every", "Select every one that is the same", "Mod-Shift-l | Mod-F2", edit(everyMatch)),
  selecting("cursorAbove", "Add a cursor above", ["Mod-Alt-ArrowUp", "Shift-Alt-ArrowUp"], edit(addCursorAbove)),
  selecting("cursorBelow", "Add a cursor below", ["Mod-Alt-ArrowDown", "Shift-Alt-ArrowDown"], edit(addCursorBelow)),
  selecting("cursorsAtEnds", "A cursor at the end of each line selected", "Shift-Alt-i", edit(cursorsAtEnds)),
  selecting("cursorBack", "Take back the last cursor", "Mod-u", edit(undoSelection)),
  selecting("expand", "Select more", ["Mod-Ctrl-Shift-ArrowRight", "Shift-Alt-ArrowRight"], edit(expand)),
  selecting("shrink", "Select less", ["Mod-Ctrl-Shift-ArrowLeft", "Shift-Alt-ArrowLeft"], edit(undoSelection)),

  make("Finding", "text")("find", "Find", "Mod-f", edit(openSearchPanel)),
  make("Finding", "text")("replace", "Replace", ["Mod-Alt-f", "Mod-h"], edit(openReplace)),
  make("Finding", "text")("findNext", "Next one found", ["Mod-g | F3", "F3"], edit(findNext)),
  make("Finding", "text")("findPrevious", "One found before", ["Mod-Shift-g | Shift-F3", "Shift-F3"], edit(findPrevious)),
  finding("findInFiles", "Find in every file", "Mod-Shift-f", (on) => on.side("search")),
  finding("replaceInFiles", "Replace in every file", "Mod-Shift-h", (on) => on.side("search", true)),

  going("file", "Go to a file", "Mod-p", (on) => on.quick("")),
  going("symbol", "Go to a class, a method or a function", "Mod-t", (on) => on.quick("#")),
  going("symbolHere", "Go to something in this file", "Mod-Shift-o", (on) => on.quick("@")),
  going("goToLine", "Go to a line", "Ctrl-g", (on) => on.quick(":")),
  make("Going around", "text")("definition", "Go to where it is defined", "F12", (on) => on.definition(), reads),
  make("Going around", "text")("usages", "Find where it is used", "Shift-F12 | Alt-F12", (on) => on.usages(), reads),
  make("Going around", "text")("implementations", "Go to what implements it", "Mod-F12", (on) => on.implementations(), reads),
  make("Going around", "text")("hierarchy", "What it inherits from, and what inherits from it", "Shift-Alt-h", (on) => on.hierarchy(), reads),
  make("Going around", "text")("hover", "Say what it is", "Mod-k Mod-i", (on) => on.hover(), reads),
  going("back", "Back to where you were", ["Ctrl--", "Mod-Alt--"], (on) => on.back()),
  going("forward", "Forward again", ["Ctrl-Shift--", "Mod-Shift--"], (on) => on.forward()),
  make("Going around", "text")("bracket", "Go to the matching bracket", "Mod-Shift-\\", edit(cursorMatchingBracket)),
  make("Going around", "text")("nextProblem", "Next mistake", "F8", edit(nextDiagnostic)),
  make("Going around", "text")("previousProblem", "Mistake before", "Shift-F8", edit(previousDiagnostic)),

  changing("rename", "Rename it everywhere", "F2", (on) => on.change("rename"), reads),
  changing("changes", "What can be done here", "Mod-. | Ctrl-Shift-r", (on) => on.changes(), reads),
  changing("extractVariable", "Extract a variable", "", (on) => on.change("extract_variable"), reads),
  changing("extractMethod", "Extract a method", "", (on) => on.change("extract_method"), reads),
  changing("inline", "Put the value of the variable in its place", "", (on) => on.change("inline"), reads),
  changing("move", "Move the class to another namespace", "", (on) => on.change("move"), reads),
  changing("implement", "Write the methods the class is missing", "", (on) => on.change("implement"), reads),
  changing("tidyImports", "Put the imports in order", ["Shift-Alt-o", "Shift-Alt-o"], (on) => on.change("tidy"), reads),
  changing("takeBack", "Take back the last change in many files", "", (on) => on.takeBack()),

  filing("save", "Save", "Mod-s", (on) => on.save()),
  filing("saveAll", "Save everything", ["Mod-Alt-s", "Mod-k s"], (on) => on.saveAll()),
  filing("close", "Close the tab", "Mod-w", (on) => on.closeTab()),
  filing("closeOthers", "Close the other tabs", ["Mod-Alt-t", ""], (on) => on.closeOthers()),
  make("Files and tabs", "text")("closeAll", "Close every tab", "Mod-k Mod-w", (on) => on.closeAll()),
  filing("reopen", "Open again the tab closed last", "Mod-Shift-t", (on) => on.reopenTab()),
  make("Files and tabs", "text")("keep", "Keep the tab open", "Mod-k Enter", (on) => on.keepTab()),
  filing("nextTab", "Next tab", ["Ctrl-Tab | Mod-Shift-] | Mod-Alt-ArrowRight", "Ctrl-Tab | Mod-PageDown"], (on) => on.stepTab(1)),
  filing("previousTab", "Tab before", ["Ctrl-Shift-Tab | Mod-Shift-[ | Mod-Alt-ArrowLeft", "Ctrl-Shift-Tab | Mod-PageUp"], (on) => on.stepTab(-1)),
  make("Files and tabs", "text")("copyPath", "Copy the path of the file", "Mod-k p", (on) => on.copyPath(true)),
  filing("copyShortPath", "Copy the path from the folder of the site", ["Mod-Shift-Alt-c", "Mod-Alt-Shift-c"], (on) => on.copyPath(false)),
  make("Files and tabs", "text")("reveal", "Show the file in its folder", "Mod-k r", (on) => on.outside("folder")),
  filing("outside", "Open in your IDE, at this line", ["Mod-Alt-o", "Mod-Alt-o"], (on) => on.outside()),
  filing("outsideText", "Open in the text editor of the computer", "", (on) => on.outside("text")),
  filing("outsideTerminal", "Open the folder in the terminal of the computer", "", (on) => on.outside("terminal")),

  viewing("commands", "All the commands", "Mod-Shift-p | F1", (on) => on.quick(">")),
  make("View", "text")("keys", "Keyboard shortcuts of the editor", "Mod-k Mod-s", (on) => on.keys()),
  viewing("files", "The files", "Mod-Shift-e", (on) => on.side("files")),
  viewing("changesSide", "What changed since the last commit", "Ctrl-Shift-g", (on) => on.side("changes")),
  viewing("outline", "What is in this file", "", (on) => on.outline(), reads),
  viewing("toggleSide", "Show or hide the side column", "Mod-b", (on) => on.toggleSide()),
  viewing("dock", "Show or hide the terminal", "Ctrl-` | Mod-j", (on) => on.toggleDock()),
  viewing("newTerminal", "New terminal", "Ctrl-Shift-`", (on) => on.newTerminal()),
  viewing("wrap", "Wrap long lines", "Alt-z", (on) => on.toggleWrap()),
  make("View", "text")("fold", "Fold", ["Mod-Alt-[", "Mod-Shift-["], edit(foldCode)),
  make("View", "text")("unfold", "Unfold", ["Mod-Alt-]", "Mod-Shift-]"], edit(unfoldCode)),
  make("View", "text")("foldAll", "Fold everything", "Mod-k Mod-0", edit(foldAll)),
  make("View", "text")("unfoldAll", "Unfold everything", "Mod-k Mod-j", edit(unfoldAll)),
  viewing("assistant", "Give what is selected to the assistant", ["Mod-Ctrl-i", "Mod-Alt-i"], (on) => on.assistant()),
  make("View", "text")("cipi", "Search all of Cipi", "Mod-k Mod-k", (on) => on.cipi()),
];

export const commandOf = (id: string): CodeCommand | undefined => COMMANDS.find((c) => c.id === id);
export const keysOf = (command: CodeCommand, mac: boolean): string[] => (mac ? command.mac : command.linux);
/** The key to show beside a command, or nothing. */
export function shown(id: string, mac: boolean): string {
  const command = commandOf(id);
  const [first] = command ? keysOf(command, mac) : [];
  return first ? keyLabel(first, mac) : "";
}
/** The commands as the keys are listened to on this computer. */
export const keyed = (mac: boolean): (Keyed & { command: CodeCommand })[] =>
  COMMANDS.filter((c) => !c.native && keysOf(c, mac).length).map((command) => ({ command, keys: keysOf(command, mac) }));

/** What the mouse does, for the page of the shortcuts. */
export const mouse = (mac: boolean): { title: string; keys: string }[] => [
  { title: "Go to where it is defined", keys: mac ? "⌘ click" : "Ctrl click" },
  { title: "Add a cursor", keys: mac ? "⌥ click" : "Alt click" },
  { title: "Select a column", keys: mac ? "⇧⌥ drag" : "Shift+Alt drag" },
];
