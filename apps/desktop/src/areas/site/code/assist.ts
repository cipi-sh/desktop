/**
 * What the editor shows while the code is read and written: what can be put
 * there, what a name is, where it leads with ⌘ held, and what a call takes.
 * Who knows all this is the engine; here is how CodeMirror asks it.
 */
import { acceptCompletion, autocompletion, completeAnyWord, startCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState, Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, keymap, showTooltip, ViewPlugin, type DecorationSet, type Tooltip, type ViewUpdate } from "@codemirror/view";

import type { About, Offer, OfferItem } from "./engineApi";

export interface Place {
  line: number;
  column: number;
}
export interface Assistant {
  mac: boolean;
  /** Whether Cipi reads the language of this file. */
  reads: () => boolean;
  /** Whether what a value has is after a dot. */
  dots: () => boolean;
  complete: (at: Place, text: string, asked: boolean) => Promise<Offer | null>;
  about: (at: Place, text: string) => Promise<About | null>;
  /** Goes where a name leads, or shows who uses it when it is there already. */
  follow: (at: Place) => void;
}

export const placeAt = (state: EditorState, pos: number): Place => {
  const line = state.doc.lineAt(pos);
  return { line: line.number, column: pos - line.from + 1 };
};
export const offsetOf = (state: EditorState, at: Place): number => {
  const line = state.doc.line(Math.min(Math.max(1, at.line), state.doc.lines));
  return Math.min(line.from + Math.max(0, at.column - 1), line.to);
};

// ── What can be written ─────────────────────────────────────────────────

const ICONS: Record<string, string> = {
  class: "class", interface: "interface", trait: "interface", enum: "enum", struct: "class", type: "type", module: "namespace", function: "function",
  method: "method", property: "property", constant: "constant", case: "constant", variable: "variable", macro: "function", file: "text",
};

function apply(item: OfferItem) {
  return (view: EditorView, _: Completion, from: number, to: number): void => {
    const { state } = view;
    const open = state.sliceDoc(to, to + 1) === "(";
    const brackets = item.call && !open ? "()" : "";
    const put = item.put + brackets;
    const also = item.also && { from: offsetOf(state, item.also), insert: item.also.text };
    const before = also && also.from <= from ? also.insert.length : 0;
    // Inside of the brackets, when something goes there.
    const inside = item.call && item.takes;
    const head = from + before + item.put.length + (brackets ? (inside ? 1 : 2) : inside ? 1 : 0);
    view.dispatch({
      changes: [{ from, to, insert: put }, ...(also ? [also] : [])],
      selection: { anchor: head },
      scrollIntoView: true,
      userEvent: "input.complete",
    });
  };
}

const toCompletion = (item: OfferItem): Completion => ({
  label: item.name,
  type: item.kind ? ICONS[item.kind] : "keyword",
  detail: item.says.length > 90 ? `${item.says.slice(0, 89)}…` : item.says,
  // CodeMirror sorts by how well a name answers, and then by this.
  boost: Math.max(-99, Math.min(99, Math.round((item.rank - 100) / 2))),
  apply: apply(item),
});

function source(assistant: Assistant) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const words = (): CompletionResult | null | Promise<CompletionResult | null> => completeAnyWord(context);
    if (!assistant.reads()) return words();
    const { state, pos, explicit } = context;
    const offer = await assistant.complete(placeAt(state, pos), state.doc.toString(), explicit).catch(() => null);
    if (context.aborted) return null;
    if (!offer?.items.length) {
      // After an arrow or a dot the words of the file would only be noise.
      return /(->|::|\.|\?\.)\w*$/.test(state.sliceDoc(Math.max(0, pos - 80), pos)) && !explicit ? null : words();
    }
    return {
      from: offsetOf(state, { line: offer.line, column: offer.from }),
      to: offsetOf(state, { line: offer.line, column: offer.to }),
      options: offer.items.map(toCompletion),
      validFor: offer.whole ? /^[$\w\-.:/\\]*$/ : undefined,
    };
  };
}

// ── What a name is ──────────────────────────────────────────────────────

const WHAT: Record<string, string> = { class: "Class", interface: "Interface", trait: "Trait", enum: "Enum", struct: "Struct", type: "Type", module: "Module", function: "Function", method: "Method", property: "Property", constant: "Constant", case: "Case", variable: "Variable", macro: "Macro", file: "File" };

function el(name: string, className: string, text = ""): HTMLElement {
  const made = document.createElement(name);
  made.className = className;
  made.textContent = text;
  return made;
}

export function card(about: About): HTMLElement {
  const box = el("div", "cm-about");
  const top = el("div", "cm-about-top", [about.kind ? WHAT[about.kind] : "", about.inside].filter(Boolean).join(" of "));
  if (!about.sure && about.spots.length) top.append(el("span", "cm-about-maybe", "perhaps"));
  if (top.textContent) box.append(top);
  if (about.says) box.append(el("pre", "cm-about-says", about.says));
  if (about.makes) box.append(el("pre", "cm-about-says", about.makes));
  if (about.about) box.append(el("p", "cm-about-text", about.about));
  const [first] = about.spots;
  const from = about.package ? `From ${about.package}` : about.manual ? "Part of PHP" : first ? `${first.path}:${first.line}` : "";
  if (from) box.append(el("div", "cm-about-from", about.spots.length > 1 ? `${from}, and ${about.spots.length - 1} more` : from));
  return box;
}

const hover = (assistant: Assistant): Extension =>
  hoverTooltip(
    async (view, pos) => {
      if (!assistant.reads()) return null;
      const about = await assistant.about(placeAt(view.state, pos), view.state.doc.toString()).catch(() => null);
      if (!about?.at || (!about.says && !about.package && !about.manual)) return null;
      const from = offsetOf(view.state, about.at);
      return { pos: from, end: from + about.at.length, above: true, create: () => ({ dom: card(about) }) };
    },
    { hoverTime: 450, hideOnChange: true },
  );

/** The same card, when it is asked for with the keys. */
const setCard = StateEffect.define<Tooltip | null>();
const cardField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setCard)) return effect.value;
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) => showTooltip.from(field),
});
export async function showCard(view: EditorView, assistant: Assistant): Promise<void> {
  const { head } = view.state.selection.main;
  const about = await assistant.about(placeAt(view.state, head), view.state.doc.toString()).catch(() => null);
  if (about?.at) view.dispatch({ effects: setCard.of({ pos: offsetOf(view.state, about.at), above: true, create: () => ({ dom: card(about) }) }) });
}

// ── ⌘ and a click ───────────────────────────────────────────────────────

const setLink = StateEffect.define<{ from: number; to: number } | null>();
const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setLink)) return effect.value ? Decoration.set(Decoration.mark({ class: "cm-follow" }).range(effect.value.from, effect.value.to)) : Decoration.none;
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function links(assistant: Assistant): Extension {
  const held = (event: MouseEvent | KeyboardEvent): boolean => (assistant.mac ? event.metaKey : event.ctrlKey) && !event.altKey;
  return ViewPlugin.fromClass(
    class {
      /** The word the mouse is on, so that it is asked about once. */
      word = "";
      x = 0;
      y = 0;
      constructor(readonly view: EditorView) {}
      update(update: ViewUpdate): void {
        if (update.docChanged) this.word = "";
      }
      clear(): void {
        this.word = "";
        if (this.view.state.field(linkField).size) this.view.dispatch({ effects: setLink.of(null) });
      }
      async look(): Promise<void> {
        const { view } = this;
        const pos = view.posAtCoords({ x: this.x, y: this.y });
        const word = pos === null ? null : view.state.wordAt(pos);
        if (pos === null || !word) return this.clear();
        const key = `${word.from}-${word.to}`;
        if (key === this.word) return;
        this.clear();
        this.word = key;
        const about = await assistant.about(placeAt(view.state, pos), view.state.doc.toString()).catch(() => null);
        if (this.word !== key || !about?.at || !(about.spots.length || about.manual)) return;
        const from = offsetOf(view.state, about.at);
        view.dispatch({ effects: setLink.of({ from, to: Math.min(from + Math.max(1, about.at.length), view.state.doc.length) }) });
      }
    },
    {
      eventHandlers: {
        mousemove(event) {
          this.x = event.clientX;
          this.y = event.clientY;
          if (held(event) && assistant.reads()) void this.look();
          else this.clear();
        },
        mouseleave() {
          this.clear();
        },
        mousedown(event, view) {
          if (event.button !== 0 || !held(event) || !assistant.reads()) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          event.preventDefault();
          this.clear();
          view.dispatch({ selection: { anchor: pos } });
          assistant.follow(placeAt(view.state, pos));
          return true;
        },
        keyup() {
          this.clear();
        },
        keydown(event) {
          if (held(event) && /^(Meta|Control)$/.test(event.key) && assistant.reads() && this.x) void this.look();
        },
      },
    },
  );
}

// ── What a call takes ───────────────────────────────────────────────────

/** The bracket a place is inside of, and how many commas come before it.
 *  Null when it is not in a call. */
export function callAround(text: string, pos: number): { name: number; comma: number } | null {
  let depth = 0;
  let comma = 0;
  let quote = "";
  const end = Math.max(0, pos - 4000);
  for (let i = pos - 1; i >= end; i -= 1) {
    const c = text[i] ?? "";
    if (quote) {
      if (c === quote && text[i - 1] !== "\\") quote = "";
      continue;
    }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === ")" || c === "]" || c === "}") depth += 1;
    else if (c === "(" || c === "[" || c === "{") {
      if (depth) depth -= 1;
      else if (c !== "(") return null;
      else {
        const before = /([\w$\\]+)\s*$/.exec(text.slice(Math.max(0, i - 200), i));
        const name = before?.[1];
        if (!name || /^(if|for|foreach|while|switch|match|catch|function|fn|array|list|isset|empty|unset|return|and|or|use)$/i.test(name)) return null;
        return { name: i - (before?.[0].length ?? 0) + name.length - 1, comma };
      }
    } else if (!depth && c === ",") comma += 1;
    else if (!depth && (c === ";" || c === "\n" && text[i - 1] === "\n")) return null;
  }
  return null;
}

/** The parts of a first line: before the brackets, each thing it takes, and
 *  what comes after. Null when it takes nothing. */
export function parametersIn(says: string): { before: string; each: string[]; after: string } | null {
  const open = says.indexOf("(");
  if (open < 0) return null;
  const each: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open; i < says.length; i += 1) {
    const c = says[i] ?? "";
    if ("([{<".includes(c)) depth += 1;
    else if (c === ">" && /[-=]/.test(says[i - 1] ?? "")) continue;
    else if (")]}>".includes(c)) {
      depth -= 1;
      if (!depth) {
        const last = says.slice(from, i).trim();
        if (last) each.push(last);
        return each.length ? { before: says.slice(0, open + 1), each, after: says.slice(i) } : null;
      }
    } else if (c === "," && depth === 1) {
      each.push(says.slice(from, i).trim());
      from = i + 1;
    }
  }
  return null;
}

interface Hint {
  /** Where the name of the call is. */
  name: number;
  says: string;
  comma: number;
}
const setHint = StateEffect.define<Hint | null>();
const hintField = StateField.define<Hint | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setHint)) return effect.value;
    return value && tr.docChanged ? { ...value, name: tr.changes.mapPos(value.name, -1) } : value;
  },
  provide: (field) =>
    showTooltip.from(field, (hint) => {
      const parts = hint && parametersIn(hint.says);
      if (!hint || !parts) return null;
      return {
        pos: hint.name,
        above: true,
        create: () => {
          const dom = el("div", "cm-about cm-takes");
          const line = el("pre", "cm-about-says");
          // The last one can stand for many: `...$values`.
          const last = parts.each.length - 1;
          const on = hint.comma > last && /\.\.\./.test(parts.each[last] ?? "") ? last : hint.comma;
          parts.each.forEach((text, i) => {
            if (i) line.append(", ");
            line.append(el("span", i === on ? "cm-takes-now" : "", text));
          });
          dom.append(line);
          return { dom };
        },
      };
    }),
});

function parameters(assistant: Assistant): Extension {
  return [
    hintField,
    keymap.of([{ key: "Escape", run: (view) => (view.state.field(hintField) ? (view.dispatch({ effects: setHint.of(null) }), true) : false) }]),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      const shown = update.state.field(hintField);
      const typed = update.transactions.some((tr) => tr.isUserEvent("input"));
      const { head, empty } = update.state.selection.main;
      const last = update.state.sliceDoc(head - 1, head);
      const completed = update.transactions.some((tr) => tr.isUserEvent("input.complete"));
      if (!shown && !(typed && (last === "(" || last === ",") && (completed || update.docChanged))) return;
      if (empty) void askHint(update.view, assistant, shown);
      else if (shown) queueMicrotask(() => update.view.dispatch({ effects: setHint.of(null) }));
    }),
  ];
}
let asking = 0;
export async function askHint(view: EditorView, assistant: Assistant, shown: Hint | null = null): Promise<void> {
  if (!assistant.reads()) return;
  const turn = (asking += 1);
  const { state } = view;
  const text = state.doc.toString();
  const call = callAround(text, state.selection.main.head);
  await Promise.resolve();
  if (turn !== asking) return;
  const close = (): void => void (view.state.field(hintField, false) && view.dispatch({ effects: setHint.of(null) }));
  if (!call) return close();
  if (shown && Math.abs(shown.name - call.name) < 2) {
    if (shown.comma !== call.comma) view.dispatch({ effects: setHint.of({ ...shown, name: call.name, comma: call.comma }) });
    return;
  }
  const about = await assistant.about(placeAt(state, call.name), text).catch(() => null);
  if (turn !== asking || view.state.doc !== state.doc) return;
  const says = about?.makes || about?.says || "";
  if (!about?.sure || !parametersIn(says)) return close();
  view.dispatch({ effects: setHint.of({ name: call.name, says, comma: call.comma }) });
}

/** An arrow, two colons and a dot are not words, and what comes after them is
 *  what is looked for most. */
function startsAfter(assistant: Assistant): Extension {
  const ARROWS = /(->|::|\$|\b(view|route|config|env|trans|__)\(['"])$/;
  const DOTS = /([\w)\]?]\.|::)$/;
  return EditorView.updateListener.of(({ docChanged, transactions, state, view }) => {
    if (!docChanged || !assistant.reads() || !transactions.some((tr) => tr.isUserEvent("input.type"))) return;
    const { head } = state.selection.main;
    const before = state.sliceDoc(Math.max(0, head - 12), head);
    if ((assistant.dots() ? DOTS : ARROWS).test(before)) queueMicrotask(() => startCompletion(view));
  });
}
function languageSource(assistant: Assistant): Extension {
  const autocomplete = source(assistant);
  return EditorState.languageData.of(() => [{ autocomplete }]);
}

const look = EditorView.theme({
  ".cm-follow": { textDecoration: "underline", textUnderlineOffset: "3px", color: "hsl(var(--brand)) !important", cursor: "pointer" },
  ".cm-follow *": { color: "inherit !important" },
  ".cm-about": { maxWidth: "560px", maxHeight: "300px", overflowY: "auto", padding: "8px 12px", fontSize: "12px", lineHeight: "1.5" },
  ".cm-about-top": { color: "hsl(var(--muted-foreground))", display: "flex", gap: "8px", marginBottom: "2px" },
  ".cm-about-maybe": { border: "1px solid hsl(var(--border))", padding: "0 5px", fontSize: "11px" },
  ".cm-about-says": { fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace', whiteSpace: "pre-wrap", margin: "0", wordBreak: "break-word" },
  ".cm-about-text": { margin: "6px 0 0", whiteSpace: "pre-wrap" },
  ".cm-about-from": { marginTop: "6px", color: "hsl(var(--faint))", fontSize: "11px" },
  ".cm-takes": { padding: "4px 10px" },
  ".cm-takes-now": { color: "hsl(var(--brand))", fontWeight: "700" },
});

export const assist = (assistant: Assistant): Extension => [
  autocompletion({ activateOnTypingDelay: 60, maxRenderedOptions: 80, icons: true }),
  startsAfter(assistant),
  // Before the Tab that moves the line.
  Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
  languageSource(assistant),
  hover(assistant),
  cardField,
  linkField,
  links(assistant),
  parameters(assistant),
  look,
];
