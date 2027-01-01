import { titled } from "./files";

/** What `BRIEF.md` answers. Headings are what an assistant reads, questions are
 *  what the page asks. */
export const QUESTIONS = [
  { heading: "What it is", ask: "What is it, in a sentence or two?", hint: "Online bookings for small gyms, instead of phone calls." },
  { heading: "Who it is for", ask: "Who uses it, and what do they do today instead?", hint: "Members on their phone, and who is at the desk. Today they call, and someone writes on paper." },
  { heading: "What it must do", ask: "What must it do? One thing per line.", hint: "- Book a class in three taps\n- Say who came\n- Remind people the evening before" },
  { heading: "What it must not do", ask: "What stays out, at least for now?", hint: "- Payments\n- An app for the stores" },
  { heading: "How we know it works", ask: "How will you know that it works?", hint: "Half of the bookings come from the site within a month." },
  { heading: "Limits", ask: "What is decided already? Dates, budget, tools, rules.", hint: "Laravel and MariaDB, on our server. Online before the summer." },
] as const;

export interface Part {
  heading: string;
  text: string;
}
export interface Page {
  title: string;
  /** What is before the first heading. */
  intro: string;
  parts: Part[];
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function readPage(text: string): Page {
  const { title, body } = titled(text);
  const parts: Part[] = [];
  const intro: string[] = [];
  let fenced = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^##[ \t]+(.+?)[ \t#]*$/.exec(line);
    if (match) parts.push({ heading: match[1]!, text: "" });
    else if (parts.length) parts[parts.length - 1]!.text += `${line}\n`;
    else intro.push(line);
  }
  return { title, intro: intro.join("\n").trim(), parts: parts.map((p) => ({ ...p, text: p.text.trim() })) };
}

/** Questions without an answer are left out: nobody should read them as one. */
export function writePage(page: Page): string {
  const parts = page.parts.filter((p) => p.text.trim());
  return [`# ${page.title.trim() || "The brief"}`, page.intro.trim(), ...parts.map((p) => `## ${p.heading}\n\n${p.text.trim()}`)].filter(Boolean).join("\n\n") + "\n";
}

/** The questions in their order, then whatever else was written. */
export function asked(page: Page): (Part & { ask: string; hint: string })[] {
  const known = QUESTIONS.map((q) => ({ heading: q.heading as string, ask: q.ask as string, hint: q.hint as string, text: page.parts.find((p) => same(p.heading, q.heading))?.text ?? "" }));
  const others = page.parts.filter((p) => !QUESTIONS.some((q) => same(q.heading, p.heading))).map((p) => ({ ...p, ask: p.heading, hint: "" }));
  return [...known, ...others];
}

export function answer(page: Page, heading: string, text: string): Page {
  const at = page.parts.findIndex((p) => same(p.heading, heading));
  if (at >= 0) return { ...page, parts: page.parts.map((p, i) => (i === at ? { ...p, text } : p)) };
  // In its place among the questions, before what is not one.
  const order = QUESTIONS.findIndex((q) => same(q.heading, heading));
  const before = page.parts.findIndex((p) => {
    const now = QUESTIONS.findIndex((q) => same(q.heading, p.heading));
    return now < 0 || now > order;
  });
  const parts = [...page.parts];
  parts.splice(order < 0 || before < 0 ? parts.length : before, 0, { heading, text });
  return { ...page, parts };
}

export const isBlank = (page: Page): boolean => !page.intro && page.parts.every((p) => !p.text.trim());
