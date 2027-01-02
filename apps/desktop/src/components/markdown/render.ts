import DOMPurify from "isomorphic-dompurify";
import { Marked } from "marked";

const marked = new Marked({ gfm: true, breaks: false });

const TAGS = [
  "p", "br", "hr", "strong", "em", "del", "code", "pre", "blockquote", "ul", "ol", "li", "a", "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tr", "th", "td",
];

/** Markdown as HTML. What wrote it is not trusted: no images, which would call
 *  other servers, and nothing that runs. */
export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text, { async: false }), {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ["href", "align", "class"],
  });
}
