import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { find } from "@/areas/site/code/fuzzy";

import { relative } from "../lib/links";

/** Puts marks around what is selected, or takes them away. */
export const around = (marks: string): Command => (view) => {
  const n = marks.length;
  view.dispatch(view.state.changeByRange((r) => {
    const { doc } = view.state;
    if (doc.sliceString(r.from - n, r.from) === marks && doc.sliceString(r.to, r.to + n) === marks) {
      return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
    }
    return { changes: [{ from: r.from, insert: marks }, { from: r.to, insert: marks }], range: EditorSelection.range(r.from + n, r.to + n) };
  }));
  return true;
};
const STARTS = /^(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+\. |> )?/;
/** Makes of these lines a heading, a list, a quotation; or plain text again. */
export const starting = (start: string): Command => (view) => {
  const { doc, selection } = view.state;
  const rows = new Map<number, { from: number; text: string }>();
  for (const r of selection.ranges) for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) rows.set(n, doc.line(n));
  const all = [...rows.values()];
  const has = all.every((l) => (STARTS.exec(l.text)?.[0] ?? "").replace(/^\d+/, "1").replace(/\[[xX]\]/, "[ ]") === start);
  view.dispatch({
    changes: all.map((l, i) => ({ from: l.from, to: l.from + (STARTS.exec(l.text)?.[0].length ?? 0), insert: has ? "" : start.replace(/^1/, String(i + 1)) })),
  });
  return true;
};
/** Puts a block where the cursor is, on lines of its own. `|` is where the
 *  cursor goes. */
export function block(view: EditorView, text: string): number {
  const { doc, selection } = view.state;
  const here = doc.lineAt(selection.main.head);
  const empty = !here.text.trim();
  const from = empty ? here.from : here.to;
  const gapBefore = empty ? (here.number > 1 && doc.line(here.number - 1).text.trim() ? "\n" : "") : "\n\n";
  const gapAfter = here.number < doc.lines && doc.line(here.number + 1).text.trim() ? "\n" : "";
  const at = text.indexOf("|");
  const plain = at < 0 ? text : text.slice(0, at) + text.slice(at + 1);
  const start = from + gapBefore.length;
  view.dispatch({
    changes: { from, to: here.to, insert: gapBefore + plain + gapAfter },
    selection: { anchor: start + (at < 0 ? plain.length : at) },
    scrollIntoView: true,
  });
  view.focus();
  return start;
}

export interface Offer {
  page: string;
  pages: () => readonly { path: string; title: string }[];
  paths: () => readonly string[];
  picture: () => void;
  drawing: () => void;
}
const clear = (view: EditorView, from: number, to: number): void => view.dispatch({ changes: { from, to } });

/** `/` at the start of a line: what can go there. */
export function slash(offer: Offer): (context: CompletionContext) => CompletionResult | null {
  const put = (text: string) => (view: EditorView, _: Completion, from: number, to: number): void => {
    clear(view, from, to);
    block(view, text);
  };
  const begin = (start: string) => (view: EditorView, _: Completion, from: number, to: number): void => view.dispatch({ changes: { from, to, insert: start }, selection: { anchor: from + start.length } });
  const call = (run: () => void) => (view: EditorView, _: Completion, from: number, to: number): void => (clear(view, from, to), run());
  const all: Completion[] = ([
    ["Heading", "title section", begin("## ")], ["Smaller heading", "title h3", begin("### ")],
    ["List", "bullet points", begin("- ")], ["Numbered list", "steps", begin("1. ")], ["Checklist", "todo tasks boxes", begin("- [ ] ")],
    ["Table", "columns rows", put("| | |\n| --- | --- |\n| | |".replace("| | |", "| | |"))],
    ["Code", "block snippet", put("```php\n|\n```")],
    ["Drawing", "diagram mermaid schema flow", call(offer.drawing)], ["Picture or file", "image photo screenshot attachment", call(offer.picture)],
    ["Note", "callout info panel", put("> [!NOTE]\n> ")], ["Warning", "callout danger panel", put("> [!WARNING]\n> ")],
    ["Quotation", "quote", begin("> ")], ["Line", "rule separator", put("---\n")],
  ] as const).map(([label, words, apply], i) => ({ label: `/${label}`, displayLabel: label, apply, boost: -i, info: undefined, detail: undefined, section: undefined, type: words }));
  return (context) => {
    const found = context.matchBefore(/^\s*\/[\w ]*/);
    if (!found) return null;
    const from = found.from + found.text.indexOf("/");
    const asked = found.text.slice(found.text.indexOf("/") + 1).toLowerCase();
    const options = all.filter((o) => `${o.label} ${o.type}`.toLowerCase().includes(asked));
    return options.length ? { from, options, filter: false } : null;
  };
}
/** `@`: a page, or a file of the code. */
export function mention(offer: Offer): (context: CompletionContext) => CompletionResult | null {
  return (context) => {
    const found = context.matchBefore(/(?:^|[\s(])@[^\s@`]*/);
    if (!found) return null;
    const from = found.from + found.text.indexOf("@");
    const asked = found.text.slice(found.text.indexOf("@") + 1).toLowerCase();
    const pages = offer.pages().filter((p) => p.path !== offer.page && `${p.title} ${p.path}`.toLowerCase().includes(asked)).slice(0, 8);
    const files = asked ? find(offer.paths(), asked, [], 8) : [];
    const options: Completion[] = [
      ...pages.map((p): Completion => ({ label: p.title, detail: p.path, apply: `[${p.title.replace(/[[\]]/g, "")}](${encodeURI(relative(offer.page, p.path))})` })),
      ...files.map((f): Completion => ({ label: f.slice(f.lastIndexOf("/") + 1), detail: f, apply: `\`${f}\`` })),
    ];
    return options.length ? { from, options, filter: false } : null;
  };
}
