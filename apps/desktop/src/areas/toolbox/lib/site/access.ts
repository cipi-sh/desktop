import { Findings, type Finding } from "../findings";
import { some, type Page } from "./page";

/** What the HTML alone says of how people with a screen reader, or without a
 *  mouse, get by. */
export function access(page: Page): Finding[] {
  const f = new Findings();
  const lang = page.doc.documentElement.getAttribute("lang")?.trim();
  if (lang) f.pass("lang", `The page says its language: ${lang}`, { weight: 2 });
  else f.fail("lang", "The page does not say its language", { why: "Screen readers read it with the wrong voice, and browsers offer to translate it.", fix: "<html lang=\"{{ str_replace('_', '-', app()->getLocale()) }}\">", weight: 2 });

  const pictures = page.all("img");
  const mute = pictures.filter((i) => !i.hasAttribute("alt") && i.getAttribute("role") !== "presentation" && i.getAttribute("aria-hidden") !== "true");
  if (mute.length) f.fail("alt", `${mute.length} of ${pictures.length} pictures have no alternative text`, { why: "A screen reader reads the name of the file.", fix: 'Say what the picture shows, or alt="" when it only decorates.', examples: some(mute.map((i) => i.getAttribute("src"))), weight: 3 });
  else if (pictures.length) f.pass("alt", "Every picture has an alternative text", { weight: 3 });

  const fields = page.all('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea');
  const unlabelled = fields.filter((e) => !named(page, e) && !e.closest("label") && !(e.id && page.all("label").some((l) => l.getAttribute("for") === e.id)));
  if (unlabelled.length) f.fail("labels", unlabelled.length === 1 ? "A field has no label" : `${unlabelled.length} fields have no label`, { why: "A placeholder goes away while one types, and is not always read.", fix: "Add a <label for>, or aria-label.", examples: some(unlabelled.map((e) => e.getAttribute("name") ?? e.id ?? e.tagName.toLowerCase())), weight: 3 });
  else if (fields.length) f.pass("labels", "Every field has a label", { weight: 3 });

  const nameless = page.all('button, a[href], [role="button"]').filter((e) => !named(page, e) && !e.textContent?.trim() && !e.querySelector('img[alt]:not([alt=""]), svg title, [aria-label]') && e.getAttribute("aria-hidden") !== "true");
  if (nameless.length) f.fail("names", nameless.length === 1 ? "A button or a link has no name" : `${nameless.length} buttons or links have no name`, { why: 'A screen reader only says "button".', fix: "Add aria-label to the ones that are only an icon.", examples: some(nameless.map((e) => e.outerHTML.split(">")[0] + ">")), weight: 3 });
  else f.pass("names", "Buttons and links have a name", { weight: 3 });

  const vague = page.all("a[href]").filter((a) => /^(click here|here|read more|more|link|clicca qui|qui|leggi tutto|leggi di più|scopri di più)$/i.test(a.textContent?.trim() ?? "") && !named(page, a));
  if (vague.length) f.warn("link-text", vague.length === 1 ? "A link does not say where it goes" : `${vague.length} links do not say where they go`, { fix: "Put in the link what is on the other side.", examples: some(vague.map((a) => a.textContent?.trim())) });

  const levels = page.all("h1, h2, h3, h4, h5, h6").map((h) => Number(h.tagName[1]));
  const jumps = levels.filter((level, i) => i > 0 && level > (levels[i - 1] ?? 0) + 1).length;
  if (!levels.length) f.warn("headings", "There are no headings", { why: "People with a screen reader go through a page by its headings." });
  else if (jumps) f.warn("headings", "The headings skip a level", { fix: "After an <h2> comes an <h3>: choose the size with CSS." });
  else f.pass("headings", "The headings are in order");

  if (page.one('main, [role="main"]')) f.pass("main", "The main part of the page is marked");
  else f.warn("main", "The main part of the page is not marked", { fix: "Put it in <main>." });

  const viewport = page.meta("viewport");
  if (!viewport) f.fail("viewport", "The page is not made for a phone", { fix: '<meta name="viewport" content="width=device-width, initial-scale=1">', weight: 3 });
  else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\s*(,|$)/i.test(viewport)) f.fail("zoom", "The page cannot be enlarged", { fix: "Take user-scalable=no and maximum-scale out of the viewport.", weight: 2 });
  else f.pass("viewport", "The page fits a phone and can be enlarged", { weight: 2 });

  const frames = page.all("iframe").filter((i) => !i.getAttribute("title")?.trim());
  if (frames.length) f.warn("frames", "A frame does not say what it is", { fix: "Give every <iframe> a title.", examples: some(frames.map((i) => i.getAttribute("src"))) });
  if (page.all("[tabindex]").some((e) => Number(e.getAttribute("tabindex")) > 0)) f.warn("tabindex", "The Tab key does not follow the page", { fix: "Use tabindex 0 or -1 only." });
  if (page.all("video[autoplay], audio[autoplay]").some((e) => !e.hasAttribute("muted"))) f.fail("autoplay", "Something plays with sound by itself", { fix: "Take autoplay out, or add muted." });

  const twice = [...page.all("[id]").reduce((seen, e) => seen.set(e.id, (seen.get(e.id) ?? 0) + 1), new Map<string, number>())].filter(([id, n]) => id && n > 1).map(([id]) => id);
  if (twice.length) f.warn("ids", "Some ids are used more than once", { why: "A label or a link goes to the first one only.", examples: some(twice) });
  f.info("by-hand", "Colours, focus and the keyboard have to be tried by hand", { why: "The HTML does not say how the page looks. Go through it with the Tab key." });
  return f.list;
}

function named(page: Page, element: Element): boolean {
  const by = element.getAttribute("aria-labelledby");
  return !!element.getAttribute("aria-label")?.trim() || !!element.getAttribute("title")?.trim() || (!!by && by.split(/\s+/).some((id) => !!page.doc.getElementById(id)));
}
