/** What other editors do to a text, and CodeMirror has no word for. */
import { deleteTrailingWhitespace, selectParentSyntax } from "@codemirror/commands";
import { openSearchPanel, selectSelectionMatches } from "@codemirror/search";
import { EditorSelection, type ChangeSpec, type SelectionRange, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

/** The lines a selection touches, each once. */
function lines(view: EditorView, range: SelectionRange): { from: number; to: number; text: string }[] {
  const { doc } = view.state;
  const first = doc.lineAt(range.from).number;
  const last = doc.lineAt(range.to);
  // A selection that ends where a line begins does not take it.
  const end = last.number > first && range.to === last.from ? last.number - 1 : last.number;
  return Array.from({ length: end - first + 1 }, (_, i) => doc.line(first + i));
}
const send = (view: EditorView, spec: TransactionSpec): true => (view.dispatch({ scrollIntoView: true, userEvent: "input", ...spec }), true);

export const lineAbove: Command = (view) => {
  const { state } = view;
  return send(view, state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const space = /^\s*/.exec(line.text)?.[0] ?? "";
    return { changes: { from: line.from, insert: `${space}${state.lineBreak}` }, range: EditorSelection.cursor(line.from + space.length) };
  }));
};

/** One cursor at the end of each line that is selected. */
export const cursorsAtEnds: Command = (view) => {
  const ends = view.state.selection.ranges.flatMap((range) => lines(view, range).map((line) => EditorSelection.cursor(line.to)));
  return send(view, { selection: EditorSelection.create(ends), userEvent: "select" });
};

export const joinLines: Command = (view) => {
  const { doc } = view.state;
  const changes: ChangeSpec[] = [];
  for (const range of view.state.selection.ranges) {
    const all = lines(view, range);
    const joined = all.length > 1 ? all.slice(0, -1) : all;
    for (const line of joined) {
      if (line.to === doc.length) continue;
      const next = doc.lineAt(line.to + 1);
      const space = /^\s*/.exec(next.text)?.[0].length ?? 0;
      const gap = /\s$/.test(line.text) || !line.text || space === next.length ? "" : " ";
      changes.push({ from: line.to, to: next.from + space, insert: gap });
    }
  }
  return send(view, { changes });
};

/** The word at a cursor, when nothing is selected. */
const wordOr = (view: EditorView, range: SelectionRange): SelectionRange => (range.empty ? (view.state.wordAt(range.head) ?? range) : range);

const recase = (change: (text: string) => string): Command => (view) => {
  const { state } = view;
  return send(view, state.changeByRange((range) => {
    const { from, to } = wordOr(view, range);
    return { changes: { from, to, insert: change(state.sliceDoc(from, to)) }, range };
  }));
};
export const upperCase = recase((text) => text.toUpperCase());
export const lowerCase = recase((text) => text.toLowerCase());

const sort = (down: boolean): Command => (view) => {
  const { main } = view.state.selection;
  const all = lines(view, main);
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last || all.length < 2) return false;
  const sorted = all.map((l) => l.text).sort((a, b) => a.localeCompare(b) * (down ? -1 : 1));
  const insert = sorted.join(view.state.lineBreak);
  return send(view, { changes: { from: first.from, to: last.to, insert }, selection: { anchor: first.from, head: first.from + insert.length } });
};
export const sortUp = sort(false);
export const sortDown = sort(true);

/** Every place that is the same as the selection, or as the word under the
 *  cursor, all at once. */
export const everyMatch: Command = (view) => {
  const word = wordOr(view, view.state.selection.main);
  if (word.empty) return false;
  if (view.state.selection.main.empty) view.dispatch({ selection: word });
  return selectSelectionMatches(view);
};

/** More of what is selected each time: the word, then what it is in. */
export const expand: Command = (view) => {
  const { main } = view.state.selection;
  const word = main.empty && view.state.wordAt(main.head);
  return word ? send(view, { selection: word, userEvent: "select" }) : selectParentSyntax(view);
};

export const openReplace: Command = (view) => {
  openSearchPanel(view);
  const field = view.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]");
  field?.focus();
  field?.select();
  return true;
};

export const trimLines: Command = (view) => deleteTrailingWhitespace(view);
