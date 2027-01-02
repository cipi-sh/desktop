import DOMPurify from "isomorphic-dompurify";
import { Marked } from "marked";

import { anchors, front } from "./tree";

const escaped = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NOTES: Record<string, [name: string, tone: string]> = { NOTE: ["Note", "note"], TIP: ["Tip", "tip"], IMPORTANT: ["Important", "note"], WARNING: ["Warning", "warning"], CAUTION: ["Careful", "warning"] };
const TAGS = [
  "p", "br", "hr", "strong", "em", "del", "code", "pre", "blockquote", "ul", "ol", "li", "a", "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tr", "th", "td", "div", "span", "input", "details", "summary", "kbd", "sub", "sup",
];

/** A page as HTML. Pictures and drawings are named, for who shows the page to
 *  put them there: nothing is asked of other servers. */
export function renderPage(text: string): string {
  const anchor = anchors();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text: title }) {
        return `<h${depth} id="doc-${escaped(anchor(title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "")))}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      image: ({ href, text: label }) => `<span class="doc-picture" data-at="${escaped(href)}">${escaped(label)}</span>`,
      code: ({ text: code, lang }) => (lang?.trim() === "mermaid" ? `<div class="doc-drawing" data-code="${encodeURIComponent(code)}"></div>` : `<pre><code data-lang="${escaped(lang ?? "")}">${escaped(code)}</code></pre>\n`),
      blockquote({ tokens, raw }) {
        const kind = NOTES[/^>\s*\[!(\w+)\]/.exec(raw)?.[1]?.toUpperCase() ?? ""];
        const inside = this.parser.parse(tokens);
        return kind ? `<div class="doc-note" data-tone="${kind[1]}"><p class="doc-note-name">${kind[0]}</p>${inside.replace(/\[!\w+\]\s*(<br>)?/, "").replace(/<p>\s*<\/p>/, "")}</div>` : `<blockquote>${inside}</blockquote>`;
      },
      checkbox: ({ checked }) => `<input type="checkbox" disabled${checked ? " checked" : ""}> `,
    },
  });
  // An arrow of Mermaid, `-->`, as it is would make the attribute be dropped.
  return DOMPurify.sanitize(marked.parse(front(text).body, { async: false }), {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ["href", "align", "class", "id", "type", "checked", "disabled", "start", "open", "data-at", "data-code", "data-lang", "data-tone"],
  });
}
