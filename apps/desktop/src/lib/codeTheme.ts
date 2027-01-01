import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const color = (name: string): string => `hsl(var(--${name}))`;
/** How code looks in every editor of the app. */
export const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: color("brand"), fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: color("info") },
  { tag: [t.number, t.bool, t.null, t.atom], color: color("warning") },
  { tag: [t.typeName, t.standard(t.name)], color: color("info") },
  { tag: t.propertyName, color: color("brand") },
  { tag: [t.comment, t.lineComment, t.blockComment], color: color("faint"), fontStyle: "italic" },
  { tag: [t.operator, t.punctuation], color: color("muted-foreground") },
  { tag: [t.tagName, t.heading], color: color("brand"), fontWeight: "600" },
  { tag: [t.attributeName, t.labelName], color: color("warning") },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: color("info") },
  { tag: [t.regexp, t.escape, t.link, t.url], color: color("info") },
  { tag: t.invalid, color: color("destructive") },
]);
export const codeTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: color("foreground"), fontSize: "12.5px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace', lineHeight: "1.6" },
  ".cm-content": { padding: "8px 0", caretColor: color("foreground") },
  ".cm-line": { padding: "0 12px 0 10px" },
  ".cm-gutters": { backgroundColor: "transparent", color: color("faint"), border: "none", paddingLeft: "6px" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLineGutter": { color: color("foreground") },
  ".cm-cursor": { borderLeftColor: color("foreground"), borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "hsl(var(--live) / 0.3) !important",
  },
  ".cm-selectionMatch": { backgroundColor: "hsl(var(--live) / 0.18)" },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": { backgroundColor: color("selected"), outline: "none" },
  ".cm-foldPlaceholder": { backgroundColor: color("muted"), border: "none", color: color("faint"), padding: "0 6px" },
  ".cm-foldGutter .cm-gutterElement": { cursor: "pointer", padding: "0 2px" },
  ".cm-diagnostic": { fontFamily: "inherit", fontSize: "12px", padding: "6px 10px" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: `underline wavy ${color("destructive")}`, textUnderlineOffset: "3px" },
  ".cm-statement": { boxShadow: `inset 2px 0 0 ${color("live")}` },
  ".cm-problem": { textDecoration: `underline wavy ${color("destructive")}`, textUnderlineOffset: "3px" },
  ".cm-placeholder": { color: color("faint") },
  ".cm-tooltip": { border: `1px solid ${color("border")}`, backgroundColor: color("popover"), color: color("popover-foreground") },
  ".cm-tooltip-autocomplete > ul": { fontFamily: '"JetBrains Mono", monospace', fontSize: "12px", maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 8px !important" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: color("accent"), color: color("accent-foreground") },
  ".cm-completionMatchedText": { textDecoration: "none", color: color("brand"), fontWeight: "700" },
  ".cm-completionDetail": { color: color("faint"), fontStyle: "normal", marginLeft: "1.5em" },
  ".cm-panels": { backgroundColor: color("background"), color: color("foreground"), borderColor: color("border") },
  ".cm-panel.cm-search": { padding: "6px 10px", fontFamily: "inherit", fontSize: "12px" },
  ".cm-panel.cm-search label": { fontSize: "12px" },
  ".cm-textfield": { border: `1px solid ${color("input")}`, backgroundColor: color("card"), fontSize: "12px", padding: "3px 6px" },
  ".cm-button": {
    backgroundImage: "none",
    border: `1px solid ${color("input")}`,
    backgroundColor: color("card"),
    color: color("foreground"),
    fontSize: "12px",
    padding: "3px 8px",
  },
  ".cm-searchMatch": { backgroundColor: "hsl(var(--warning) / 0.25)" },
  ".cm-searchMatch-selected": { backgroundColor: "hsl(var(--live) / 0.5)" },
});
