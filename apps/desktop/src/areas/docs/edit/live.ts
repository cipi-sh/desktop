import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, Prec, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";

/** Markdown that looks like the page it will be. The marks are there where the
 *  cursor is, and hidden elsewhere: the text itself never changes. */
export interface LiveHooks {
  picture: (href: string) => Promise<string | null>;
  drawn: (code: string) => Promise<string | null>;
  /** The block between these two places is to be drawn again. */
  draw: (from: number, to: number) => void;
}

/** A drawing of the page, and the place of its text. A new one has none. */
export interface Drawn {
  from: number;
  to: number;
  code: string | null;
}

const focused = StateEffect.define<boolean>();

class Shown extends WidgetType {
  constructor(readonly kind: "picture" | "drawing", readonly what: string, readonly label: string, readonly hooks: LiveHooks) {
    super();
  }
  override eq(other: Shown): boolean {
    return other.kind === this.kind && other.what === this.what && other.label === this.label;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = Object.assign(document.createElement("div"), { className: `doc-shown doc-${this.kind}` });
    const place = (): number => view.posAtDOM(box);
    const write = (): void => {
      const from = place();
      view.dispatch({ selection: { anchor: from } });
      view.focus();
    };
    const load = this.kind === "picture" ? this.hooks.picture(this.what) : this.hooks.drawn(this.what);
    void load.then((url) => {
      if (!url) {
        box.textContent = this.kind === "picture" ? `Picture: ${this.label || this.what}` : "A diagram that GitHub draws, and Cipi does not.";
        box.classList.add("doc-lost");
      } else box.prepend(Object.assign(document.createElement("img"), { src: url, alt: this.label, draggable: false, onload: () => view.requestMeasure() }));
    });
    if (this.kind === "drawing") {
      const buttons = Object.assign(document.createElement("div"), { className: "doc-tools" });
      for (const [name, run] of [["Edit the drawing", () => this.hooks.draw(place(), place() + this.what.length)], ["As text", write]] as const) {
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: name });
        button.addEventListener("mousedown", (e) => e.preventDefault());
        button.addEventListener("click", run);
        buttons.append(button);
      }
      box.append(buttons);
      box.addEventListener("dblclick", () => this.hooks.draw(place(), place() + this.what.length));
    } else {
      box.addEventListener("mousedown", (e) => (e.preventDefault(), write()));
    }
    return box;
  }
  override get estimatedHeight(): number {
    return this.kind === "drawing" ? 320 : 220;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}
class Tick extends WidgetType {
  constructor(readonly on: boolean) {
    super();
  }
  override eq(other: Tick): boolean {
    return other.on === this.on;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: this.on, className: "doc-tick" });
    box.setAttribute("aria-label", this.on ? "Done" : "To do");
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const from = view.posAtDOM(box);
      view.dispatch({ changes: { from: from + 1, to: from + 2, insert: this.on ? " " : "x" } });
    });
    return box;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}
class Dot extends WidgetType {
  override eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    return Object.assign(document.createElement("span"), { className: "doc-dot", textContent: "■" });
  }
}
const NOTES: Record<string, string> = { NOTE: "note", TIP: "tip", IMPORTANT: "note", WARNING: "warning", CAUTION: "warning" };
const hide = Decoration.replace({});
const line = (name: string): Decoration => Decoration.line({ class: name });
const mark = (name: string): Decoration => Decoration.mark({ class: name });

function decorate(state: EditorState, active: boolean, hooks: LiveHooks): DecorationSet {
  const out: Range<Decoration>[] = [];
  const { doc, selection } = state;
  const touched = (from: number, to: number): boolean => active && selection.ranges.some((r) => r.from <= to && r.to >= from);
  const inLine = (at: number): boolean => {
    const l = doc.lineAt(at);
    return touched(l.from, l.to);
  };
  const lines = (from: number, to: number, name: (n: number, last: boolean) => string): void => {
    const [first, last] = [doc.lineAt(from).number, doc.lineAt(to).number];
    for (let n = first; n <= last; n++) out.push(line(name(n - first, n === last)).range(doc.line(n).from));
  };
  syntaxTree(state).iterate({
    enter: ({ name, from, to, node }) => {
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        out.push(line(`doc-h doc-h${heading[1]}`).range(doc.lineAt(from).from));
        return;
      }
      switch (name) {
        case "HeaderMark":
          if (!inLine(from)) out.push(hide.range(from, Math.min(to + (doc.sliceString(to, to + 1) === " " ? 1 : 0), doc.lineAt(from).to)));
          break;
        case "StrongEmphasis":
          out.push(mark("doc-strong").range(from, to));
          break;
        case "Emphasis":
          out.push(mark("doc-em").range(from, to));
          break;
        case "Strikethrough":
          out.push(mark("doc-strike").range(from, to));
          break;
        case "InlineCode":
          out.push(mark("doc-code").range(from, to));
          break;
        case "EmphasisMark":
        case "StrikethroughMark":
        case "CodeMark": {
          const whole = node.parent;
          if (whole && whole.name !== "FencedCode" && !touched(whole.from, whole.to)) out.push(hide.range(from, to));
          break;
        }
        case "Link": {
          const close = node.getChildren("LinkMark")[1];
          if (!close || !node.getChild("URL")) break;
          out.push(mark("doc-link").range(from, to));
          if (!touched(from, to)) out.push(hide.range(from, from + 1), hide.range(close.from, to));
          break;
        }
        case "Image": {
          const l = doc.lineAt(from);
          const url = node.getChild("URL");
          if (!url || touched(l.from, l.to) || l.text.trim() !== doc.sliceString(from, to)) break;
          const label = /^!\[([^\]]*)\]/.exec(doc.sliceString(from, to))?.[1] ?? "";
          out.push(Decoration.replace({ widget: new Shown("picture", doc.sliceString(url.from, url.to), label, hooks), block: true }).range(l.from, l.to));
          return false;
        }
        case "FencedCode": {
          const info = node.getChild("CodeInfo");
          const text = node.getChild("CodeText");
          const [a, b] = [doc.lineAt(from), doc.lineAt(to)];
          if (info && doc.sliceString(info.from, info.to).trim() === "mermaid" && text && a.number < b.number && !touched(a.from, b.to)) {
            out.push(Decoration.replace({ widget: new Shown("drawing", doc.sliceString(text.from, text.to), "Drawing", hooks), block: true }).range(a.from, b.to));
            return false;
          }
          lines(from, to, (n, last) => `doc-pre${n ? "" : " doc-pre-top"}${last ? " doc-pre-end" : ""}`);
          break;
        }
        case "Blockquote": {
          const kind = NOTES[/^>\s*\[!(\w+)\]\s*$/.exec(doc.lineAt(from).text)?.[1]?.toUpperCase() ?? ""];
          lines(from, to, (n) => `doc-quote${kind ? ` doc-${kind}` : ""}${kind && !n ? " doc-note-name" : ""}`);
          break;
        }
        case "QuoteMark":
          if (!inLine(from)) out.push(hide.range(from, to));
          break;
        case "ListMark":
          if (/^[-*+]$/.test(doc.sliceString(from, to)) && !inLine(from) && !node.nextSibling?.name.startsWith("Task")) out.push(Decoration.replace({ widget: new Dot() }).range(from, to));
          else if (node.nextSibling?.name === "Task" && !inLine(from)) out.push(hide.range(from, to + 1));
          else out.push(mark("doc-mark").range(from, to));
          break;
        case "TaskMarker":
          if (!inLine(from)) out.push(Decoration.replace({ widget: new Tick(/x/i.test(doc.sliceString(from, to))) }).range(from, to));
          break;
        case "HorizontalRule":
          out.push(line("doc-rule").range(doc.lineAt(from).from));
          break;
        case "Table":
          lines(from, to, () => "doc-table");
          break;
        case "URL":
        case "HTMLBlock":
        case "Comment":
        case "CommentBlock":
          if (node.parent?.name !== "Link") out.push(mark("doc-mark").range(from, to));
          break;
      }
      return undefined;
    },
  });
  return Decoration.set(out.filter((r) => r.from < r.to || r.value.spec.class || r.value.spec.widget), true);
}

export function live(hooks: LiveHooks): Extension {
  const field = StateField.define<{ shown: DecorationSet; active: boolean }>({
    create: (state) => ({ shown: decorate(state, false, hooks), active: false }),
    update(value, tr) {
      let { active } = value;
      for (const e of tr.effects) if (e.is(focused)) active = e.value;
      if (!tr.docChanged && !tr.selection && active === value.active && syntaxTree(tr.state) === syntaxTree(tr.startState)) return value;
      return { shown: decorate(tr.state, active, hooks), active };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.shown),
  });
  return [field, EditorView.focusChangeEffect.of((_, on) => focused.of(on)), Prec.highest(look)];
}

const color = (name: string, alpha = ""): string => `hsl(var(--${name})${alpha})`;
const MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';
const look = EditorView.theme({
  "&": { fontSize: "15px", backgroundColor: "transparent", height: "auto" },
  ".cm-scroller": { fontFamily: '"Schibsted Grotesk", -apple-system, "Segoe UI", sans-serif', lineHeight: "1.7", overflow: "visible" },
  ".cm-content": { padding: "0 0 40vh", caretColor: color("foreground") },
  ".cm-line": { padding: "0" },
  ".doc-h": { fontWeight: "700", lineHeight: "1.35" },
  ".doc-h > span:not(.doc-mark, .doc-code, .doc-link)": { color: "inherit" },
  ".doc-h1": { fontSize: "28px", letterSpacing: "-0.01em", paddingBottom: "6px" },
  ".doc-h2": { fontSize: "20px", paddingTop: "18px" },
  ".doc-h3": { fontSize: "16.5px", paddingTop: "10px" },
  ".doc-h4, .doc-h5, .doc-h6": { fontSize: "15px", paddingTop: "6px" },
  ".doc-strong": { fontWeight: "700" },
  ".doc-em": { fontStyle: "italic" },
  ".doc-strike": { textDecoration: "line-through" },
  ".doc-code": { fontFamily: MONO, fontSize: "0.86em", backgroundColor: color("muted"), padding: "0.12em 0.3em" },
  ".doc-link": { color: color("brand"), textDecoration: "underline", textUnderlineOffset: "3px" },
  ".doc-pre": { fontFamily: MONO, fontSize: "12.5px", lineHeight: "1.65", backgroundColor: color("muted"), padding: "0 14px !important" },
  ".doc-pre-top": { paddingTop: "8px !important", color: color("faint") },
  ".doc-pre-end": { paddingBottom: "8px !important", color: color("faint") },
  ".doc-quote": { borderLeft: `3px solid ${color("input")}`, paddingLeft: "14px !important", color: color("muted-foreground") },
  ".doc-note, .doc-tip": { borderLeftColor: color("live"), backgroundColor: color("selected"), color: color("foreground") },
  ".doc-warning": { borderLeftColor: color("warning"), backgroundColor: color("warning", " / 0.1"), color: color("foreground") },
  ".doc-note-name": { fontWeight: "700", fontSize: "12px" },
  ".doc-mark": { color: color("faint") },
  ".doc-dot": { color: color("faint"), fontSize: "7px", verticalAlign: "3px", display: "inline-block", width: "9px" },
  ".doc-rule": { color: color("faint"), borderBottom: `1px solid ${color("border")}` },
  ".doc-table": { fontFamily: MONO, fontSize: "12.5px", whiteSpace: "pre", lineHeight: "1.75" },
  ".doc-tick": { accentColor: color("brand"), width: "15px", height: "15px", verticalAlign: "-2px", marginRight: "4px" },
  ".doc-shown": { position: "relative", margin: "0", padding: "10px 0" },
  ".doc-shown img": { maxWidth: "100%", maxHeight: "520px", display: "block", border: `1px solid ${color("border")}` },
  ".doc-drawing img": { margin: "0 auto" },
  ".doc-lost": { color: color("faint"), fontSize: "13px" },
  ".doc-tools": { position: "absolute", right: "8px", top: "18px", display: "flex", gap: "1px", opacity: "0", fontSize: "12.5px" },
  ".doc-shown:hover .doc-tools, .doc-tools:focus-within": { opacity: "1" },
  ".doc-lost .doc-tools": { position: "static", opacity: "1", marginTop: "6px" },
  ".doc-tools button": { backgroundColor: color("card"), border: `1px solid ${color("border")}`, padding: "3px 9px", color: color("foreground") },
  ".doc-tools button:hover": { backgroundColor: color("accent") },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "inherit !important", fontSize: "13px !important", minWidth: "240px", maxHeight: "22em !important" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "5px 10px !important" },
});
