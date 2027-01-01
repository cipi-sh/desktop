import { areaOf, beside, boundsOf, grown, middle } from "./geometry";
import { laidOut } from "./layout";
import { PAPER } from "./colours";
import { COLOURS, copyOf, empty, freeId, SIZES, type Arrow, type Colour, type Drawing, type Kind, type Shape } from "./model";

/** A drawing in Mermaid's words, and back. It is what an assistant reads, and
 *  what it changes. */
const BRACKETS: Record<Exclude<Kind, "area">, [string, string]> = {
  box: ["[", "]"], text: ["[", "]"], screen: ["[[", "]]"], person: ["([", "])"], database: ["[(", ")]"], decision: ["{", "}"], note: [">", "]"],
};
const quoted = (text: string): string => `"${text.trim().replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/\n/g, "<br>") || " "}"`;
const plain = (text: string): string => text.trim().replace(/<br\s*\/?>/gi, "\n").replace(/[&#](quot|lt|gt|amp|nbsp);/g, (_, name: string) => ({ quot: '"', lt: "<", gt: ">", amp: "&", nbsp: " " })[name] ?? "").trim();

export function toMermaid(d: Drawing): string {
  if (!d.shapes.length) return "";
  const byId = new Map(d.shapes.map((s) => [s.id, s]));
  const across = d.arrows.reduce((sum, a) => {
    const [from, to] = [byId.get(a.from), byId.get(a.to)];
    return from && to ? sum + Math.abs(middle(to).x - middle(from).x) - Math.abs(middle(to).y - middle(from).y) : sum;
  }, 0);
  const out = [`flowchart ${across > 0 ? "LR" : "TD"}`];
  const home = new Map(d.shapes.map((s) => [s.id, areaOf(d, s)?.id ?? ""]));
  const write = (area: string, indent: string): void => {
    for (const s of d.shapes.filter((o) => home.get(o.id) === area)) {
      if (s.kind === "area") {
        out.push(`${indent}subgraph ${s.id}[${quoted(s.text)}]`);
        write(s.id, `${indent}  `);
        out.push(`${indent}end`);
        continue;
      }
      const [open, close] = BRACKETS[s.kind];
      const dress = s.kind === "text" ? ":::text" : s.colour !== "plain" ? `:::${s.colour}` : "";
      out.push(`${indent}${s.id}${open}${quoted(s.text)}${close}${dress}`);
    }
  };
  write("", "  ");
  for (const a of d.arrows) {
    const line = a.dashed ? { end: "-.->", both: "<-.->", none: "-.-" }[a.heads] : { end: "-->", both: "<-->", none: "---" }[a.heads];
    out.push(`  ${a.from} ${line}${a.text.trim() ? `|${quoted(a.text)}|` : ""} ${a.to}`);
  }
  for (const c of COLOURS) {
    if (c !== "plain" && d.shapes.some((s) => s.colour === c && s.kind !== "text" && s.kind !== "area")) out.push(`  classDef ${c} fill:${PAPER[c].fill},stroke:${PAPER[c].line},color:${PAPER.plain.text}`);
  }
  if (d.shapes.some((s) => s.kind === "text")) out.push("  classDef text fill:none,stroke:none");
  return out.join("\n");
}

// ── reading ──
interface Graph {
  flow: "down" | "right";
  shapes: { id: string; kind: Kind | null; text: string | null; colour: Colour | null }[];
  arrows: Omit<Arrow, "id">[];
  within: Map<string, string>;
}
/** The longest first: `[[` is not a `[` with a `[` in it. */
const OPEN: [string, string, Kind][] = [
  ["(((", ")))", "box"], ["((", "))", "box"], ["([", "])", "person"], ["[[", "]]", "screen"], ["[(", ")]", "database"], ["[/", "]", "box"], ["[\\", "]", "box"],
  ["{{", "}}", "box"], ["{", "}", "decision"], [">", "]", "note"], ["[", "]", "box"], ["(", ")", "box"],
];
const ID = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/u;
const LINK = /^([<xo])?(-{2,}[->]|-{2,}[xo](?=[\s|])|={2,}[=>]|={2,}[xo](?=[\s|])|-\.+-[>xo]?|~{3,})\s*(?:\|([^|]*)\|)?/;
const SAID = /^([<xo])?(--|==|-\.)\s*(".*?"|.+?)\s*(-{2,}[->xo]|={2,}[=>xo]|\.+-[>xo]?)/;
const SKIP = /^(classDef|style|linkStyle|click|direction|accTitle|accDescr|%%)/;
const unquoted = (text: string): string => plain(text.trim().replace(/^(["'`])([\s\S]*)\1$/, "$2").replace(/^`([\s\S]*)`$/, "$1"));

/** The flowchart in a text, or nothing if it is not one. */
export function readMermaid(source: string): Graph | null {
  const lines = source.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("%%"));
  const first = /^(?:flowchart|graph)(?:-elk)?(?:\s+(TB|TD|BT|LR|RL))?\s*;?\s*(.*)$/.exec(lines.shift() ?? "");
  if (!first) return null;
  if (first[2]) lines.unshift(first[2]);
  const graph: Graph = { flow: /LR|RL/.test(first[1] ?? "") ? "right" : "down", shapes: [], arrows: [], within: new Map() };
  const areas: string[] = [];
  const shape = (id: string): Graph["shapes"][number] => {
    let found = graph.shapes.find((s) => s.id === id);
    if (!found) {
      graph.shapes.push((found = { id, kind: null, text: null, colour: null }));
      if (areas.length) graph.within.set(id, areas[areas.length - 1]!);
    }
    return found;
  };
  const dress = (id: string, name: string): void => {
    if (name === "text") shape(id).kind = "text";
    else if (COLOURS.includes(name as Colour)) shape(id).colour = name as Colour;
  };

  for (const line of lines) {
    const area = /^subgraph\s+(.*)$/.exec(line);
    if (area) {
      const named = /^([\p{L}\p{N}_-]+)\s*\[([\s\S]*)\]$/u.exec(area[1]!.trim());
      const title = unquoted(named?.[2] ?? area[1]!);
      const id = named?.[1] ?? (ID.exec(area[1]!)?.[0] === area[1]!.trim() ? area[1]!.trim() : `area${graph.shapes.length + 1}`);
      Object.assign(shape(id), { kind: "area", text: title });
      areas.push(id);
      continue;
    }
    if (/^end\s*;?$/.test(line)) {
      areas.pop();
      continue;
    }
    const given = /^class\s+([\p{L}\p{N}_,\s-]+?)\s+([\w-]+)\s*;?$/u.exec(line);
    if (given) for (const id of given[1]!.split(",")) dress(id.trim(), given[2]!);
    if (given || SKIP.test(line)) continue;

    let rest = line;
    const node = (): string | null => {
      const id = ID.exec(rest)?.[0];
      if (!id) return null;
      rest = rest.slice(id.length);
      const now = shape(id);
      const long = /^@\{([^}]*)\}/.exec(rest);
      if (long) {
        rest = rest.slice(long[0].length);
        now.text = unquoted(/label:\s*("[^"]*"|[^,]*)/.exec(long[1]!)?.[1] ?? id);
        const like = /shape:\s*([\w-]+)/.exec(long[1]!)?.[1] ?? "";
        now.kind = /^(cyl|db|database|cylinder)$/.test(like) ? "database" : /^(diam|decision|diamond|question)$/.test(like) ? "decision" : /^(stadium|pill|terminal)$/.test(like) ? "person" : "box";
      } else {
        const open = OPEN.find(([o]) => rest.startsWith(o));
        if (open) {
          const quote = /^\s*"[^"]*"\s*/.exec(rest.slice(open[0].length));
          const end = rest.indexOf(open[1], open[0].length + (quote?.[0].length ?? 0));
          if (end < 0) return null;
          now.text = unquoted(rest.slice(open[0].length, end).replace(/[/\\]$/, ""));
          now.kind = open[2];
          rest = rest.slice(end + open[1].length);
        }
      }
      for (let name = /^:::([\w-]+)/.exec(rest); name; name = /^:::([\w-]+)/.exec(rest)) {
        dress(id, name[1]!);
        rest = rest.slice(name[0].length);
      }
      rest = rest.trimStart();
      return id;
    };
    const group = (): string[] => {
      const ids: string[] = [];
      for (;;) {
        const id = node();
        if (!id) return ids;
        ids.push(id);
        if (!/^&\s/.test(rest)) return ids;
        rest = rest.slice(1).trimStart();
      }
    };
    let from = group();
    while (from.length && rest) {
      if (rest.startsWith(";")) {
        rest = rest.slice(1).trimStart();
        from = group();
        continue;
      }
      const link = LINK.exec(rest);
      const said = link ? null : SAID.exec(rest);
      if (!link && !said) break;
      rest = rest.slice((link ?? said)![0].length).trimStart();
      const to = group();
      const [start, body, text] = link ? [link[1], link[2]!, link[3]] : [said![1], said![4]!, said![3]];
      if (!body.startsWith("~")) {
        for (const a of from) for (const b of to) graph.arrows.push({ from: a, to: b, text: unquoted(text ?? ""), dashed: body.includes("."), heads: start ? "both" : /[>xo]$/.test(body) ? "end" : "none" });
      }
      from = to;
    }
  }
  return graph;
}

/** What a drawing becomes when its words are changed. What was there stays
 *  where it is, what is new goes beside what it is joined to. */
export function withWords(before: Drawing | null, words: Graph): Drawing {
  const old = before ? copyOf(before) : empty();
  const known = new Map(old.shapes.map((s) => [s.id, s]));
  const shapes = words.shapes.map((w): Shape => {
    const was = known.get(w.id);
    const kind = w.kind ?? was?.kind ?? "box";
    const text = w.text ?? was?.text ?? w.id;
    if (was) return grown({ ...was, kind, text, colour: w.colour ?? (kind === "text" || kind === "area" ? was.colour : "plain") });
    return grown({ id: w.id, kind, x: 0, y: 0, ...SIZES[kind], text, colour: w.colour ?? (kind === "note" ? "amber" : "plain") });
  });
  const ids = new Set(shapes.map((s) => s.id));
  const next: Drawing = { version: 1, shapes, arrows: [], strokes: old.strokes };
  const left = [...old.arrows];
  for (const a of words.arrows.filter((w) => ids.has(w.from) && ids.has(w.to))) {
    const at = left.findIndex((o) => o.from === a.from && o.to === a.to);
    const id = at >= 0 ? left.splice(at, 1)[0]!.id : freeId({ ...next, arrows: [...next.arrows, ...old.arrows] as Arrow[] }, "e");
    next.arrows.push({ id, ...a });
  }
  const fresh = new Set(shapes.filter((s) => !known.has(s.id)).map((s) => s.id));
  if (fresh.size === shapes.length) return { ...next, shapes: laidOut(shapes, next.arrows, words.within, words.flow) };

  const placed: Drawing = { ...next, shapes: shapes.filter((s) => !fresh.has(s.id)) };
  const areas: Shape[] = [];
  for (let round = [...fresh]; round.length;) {
    // Who is joined to something that has its place goes first.
    const near = (id: string): { to: Shape; after: boolean } | null => {
      for (const a of next.arrows) {
        const other = a.from === id ? a.to : a.to === id ? a.from : null;
        const to = other ? placed.shapes.find((s) => s.id === other) : undefined;
        if (to) return { to, after: a.to === id };
      }
      return null;
    };
    const id = round.find((r) => near(r)) ?? round[0]!;
    round = round.filter((r) => r !== id);
    const s = shapes.find((o) => o.id === id)!;
    if (s.kind === "area") {
      areas.push(s);
      continue;
    }
    const by = near(id);
    const all = boundsOf(placed.shapes) ?? { x: 0, y: 0, w: 0, h: 0 };
    const side = words.flow === "right" ? (by?.after === false ? "left" : "right") : by?.after === false ? "top" : "bottom";
    const at = beside(placed, by?.to ?? all, side, s);
    placed.shapes.push({ ...s, x: Math.round(at.x - s.w / 2), y: Math.round(at.y - s.h / 2) });
  }
  for (const area of areas.reverse()) {
    const box = boundsOf(placed.shapes.filter((s) => words.within.get(s.id) === area.id));
    const at = box ?? (() => {
      const all = boundsOf(placed.shapes) ?? { x: 0, y: 0, w: 0, h: 0 };
      return { x: all.x, y: all.y + all.h + 100, w: area.w - 56, h: area.h - 72 };
    })();
    placed.shapes.push({ ...area, x: at.x - 28, y: at.y - 44, w: at.w + 56, h: at.h + 72 });
  }
  return { ...placed, shapes: shapes.map((s) => placed.shapes.find((p) => p.id === s.id)!) };
}

// ── the `.md` of a drawing ──
const BLOCK = /(^|\n)(```|~~~)[ \t]*mermaid[^\n]*\n([\s\S]*?)\n?\2(?=\n|$)/;
export const mermaidIn = (text: string): string | null => BLOCK.exec(text)?.[3] ?? null;
const BY_HAND = "Something is drawn by hand too: see the picture.";

/** Writes the drawing in its text. The words around it are kept. */
export function inText(text: string, d: Drawing): string {
  const code = toMermaid(d);
  const block = code ? `\`\`\`mermaid\n${code}\n\`\`\`` : "";
  const match = BLOCK.exec(text);
  let next = match ? `${text.slice(0, match.index)}${match[1]}${block}${text.slice(match.index + match[0].length)}` : `${text.trimEnd()}\n\n${block}\n`;
  next = next.replace(new RegExp(`\\n*${BY_HAND}`), "");
  if (d.strokes.length) next = `${next.trimEnd()}\n\n${BY_HAND}\n`;
  return `${next.replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

/** The drawing two files describe: what the text says wins on what is there,
 *  the source on where. Nothing when the text holds another kind of diagram. */
export function together(text: string | null, source: Drawing | null): Drawing | null {
  const code = text ? mermaidIn(text) : null;
  if (code === null) return source ?? (text && /```/.test(text) ? null : empty());
  if (source && code.trim() === toMermaid(source).trim()) return source;
  const words = readMermaid(code);
  return words ? withWords(source, words) : null;
}
