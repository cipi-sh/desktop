import { describe, expect, it } from "vitest";

import { areaOf, boundsOf, touch } from "./geometry";
import { inText, mermaidIn, readMermaid, together, toMermaid, withWords } from "./mermaid";
import { empty, join, newShape, readDrawing, writeDrawing, type Drawing } from "./model";

function sample(): Drawing {
  const d = empty();
  const add = (kind: Parameters<typeof newShape>[1], text: string, x: number, y: number, more = {}): string => {
    const s = newShape(d, kind, { x, y }, { text, ...more });
    d.shapes.push(s);
    return s.id;
  };
  const area = add("area", "Our server", 0, 300, { w: 500, h: 300 });
  const member = add("person", "Member", 0, 0);
  const site = add("screen", 'The "site"\non a phone', 0, 260, { colour: "blue" });
  const data = add("database", "Bookings", 120, 380);
  add("note", "No payments <yet> & no app", 400, 0);
  join(d, member, site, { text: "books" });
  join(d, site, data, { dashed: true, heads: "both" });
  expect(area).toBe("n1");
  return d;
}

describe("a drawing in words", () => {
  it("says everything that is joined, and where it is", () => {
    const text = toMermaid(sample());
    expect(text).toContain("flowchart TD");
    expect(text).toContain('  subgraph n1["Our server"]\n    n3[["The &quot;site&quot;<br>on a phone"]]:::blue\n    n4[("Bookings")]\n  end');
    expect(text).toContain('n2(["Member"])');
    expect(text).toContain('n2 -->|"books"| n3');
    expect(text).toContain("n3 <-.-> n4");
    expect(text).toContain("classDef blue");
  });

  it("comes back as it was", () => {
    const d = sample();
    const read = readMermaid(toMermaid(d))!;
    expect(read.shapes.map((s) => [s.id, s.kind, s.text]).sort()).toEqual(d.shapes.map((s) => [s.id, s.kind, s.text]).sort());
    expect(read.arrows).toEqual(d.arrows.map(({ id: _, ...a }) => a));
    expect([...read.within]).toEqual([["n3", "n1"], ["n4", "n1"]]);
    expect(toMermaid(withWords(d, read))).toBe(toMermaid(d));
  });

  it("is kept in a file, one thing per line", () => {
    const d = sample();
    d.strokes.push({ id: "s1", colour: "red", points: [[0, 0], [10, 12]] });
    expect(readDrawing(writeDrawing(d))).toEqual(d);
    expect(writeDrawing(d).split("\n").filter((l) => l.includes('"kind"'))).toHaveLength(5);
    expect(readDrawing("{}")).toBeNull();
    expect(readDrawing("not json")).toBeNull();
    const odd = readDrawing('{"shapes":[{"id":"a","kind":"rocket","x":"1"},{"id":"a"},{"id":"<b>"}],"arrows":[{"id":"e1","from":"a","to":"gone"}]}')!;
    expect(odd.shapes).toEqual([{ id: "a", kind: "box", x: 0, y: 0, w: 160, h: 64, text: "", colour: "plain" }]);
    expect(odd.arrows).toEqual([]);
  });
});

describe("reading what others write", () => {
  it("takes the many ways of an arrow", () => {
    const read = readMermaid(`graph LR;
      %% a comment
      A[Visitor] --> B{Logged in?}
      B -->|yes| C & D
      B -- no, not yet --> E((Login))
      E -.->|retry| A; C ==> F
      C --- D
      my-node-->A
      classDef hot fill:#f00
      class C,D blue
      style A fill:#fff`)!;
    expect(read.flow).toBe("right");
    expect(read.arrows.map((a) => `${a.from}>${a.to}:${a.text}${a.dashed ? ":dashed" : ""}${a.heads === "end" ? "" : `:${a.heads}`}`)).toEqual([
      "A>B:", "B>C:yes", "B>D:yes", "B>E:no, not yet", "E>A:retry:dashed", "C>F:", "C>D::none", "my-node>A:",
    ]);
    expect(read.shapes.find((s) => s.id === "B")).toMatchObject({ kind: "decision", text: "Logged in?" });
    expect(read.shapes.find((s) => s.id === "D")).toMatchObject({ colour: "blue", text: null });
  });

  it("takes brackets in a text, and areas in areas", () => {
    const read = readMermaid(`flowchart TD
      subgraph cloud ["The cloud"]
        subgraph Queue
          q["jobs[0] --> first"]
        end
        db@{ shape: cyl, label: "Main data" }
      end
      q --> db --> out>Done]`)!;
    expect(read.shapes.find((s) => s.id === "q")?.text).toBe("jobs[0] --> first");
    expect(read.shapes.find((s) => s.id === "db")).toMatchObject({ kind: "database", text: "Main data" });
    expect(read.shapes.find((s) => s.id === "out")).toMatchObject({ kind: "note", text: "Done" });
    expect(Object.fromEntries(read.within)).toEqual({ Queue: "cloud", q: "Queue", db: "cloud" });
    expect(read.arrows).toHaveLength(2);
  });

  it("leaves other diagrams alone", () => {
    expect(readMermaid("sequenceDiagram\n  A->>B: hi")).toBeNull();
    expect(together("# X\n\n```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n", null)).toBeNull();
  });

  it("never stops on something odd", () => {
    for (const line of ["A[", "A -->", "--> B", "A --> [x]", "A{{{", "subgraph", "end", "A -- x", "&&&", "A@{", "A:::", ";;;"]) {
      expect(readMermaid(`flowchart TD\n${line}\nok --> fine`)!.arrows).toContainEqual({ from: "ok", to: "fine", text: "", dashed: false, heads: "end" });
    }
  });
});

describe("a drawing that came as words", () => {
  const words = "flowchart TD\n  a[One] --> b[Two]\n  a --> c[Three]\n  b --> d[Four]\n  c --> d\n  d --> a\n  subgraph s [Inside]\n    e[Five] --> f[Six]\n  end\n  d --> e";

  it("is laid out with nothing on top of anything", () => {
    const d = withWords(null, readMermaid(words)!);
    const shapes = d.shapes.filter((s) => s.kind !== "area");
    for (const a of shapes) for (const b of shapes) if (a !== b) expect(touch(a, b), `${a.id} on ${b.id}`).toBe(false);
    const y = (id: string): number => d.shapes.find((s) => s.id === id)!.y;
    expect([y("a") < y("b"), y("b") === y("c"), y("b") < y("d"), y("d") < y("e"), y("e") < y("f")]).toEqual([true, true, true, true, true]);
    expect(areaOf(d, d.shapes.find((s) => s.id === "f")!)?.id).toBe("s");
    expect(areaOf(d, d.shapes.find((s) => s.id === "d")!)).toBeNull();
  });

  it("keeps in place what was there when the words change", () => {
    const d = sample();
    const text = inText("# How it works\n\nIn short.\n", d);
    expect(mermaidIn(text)).toBe(toMermaid(d));
    expect(together(text, d)).toBe(d);
    const changed = text.replace('n2(["Member"])', 'n2(["Member of the gym"])\n  mail["Reminder"]').replace("  n3 <-.-> n4", "  n3 <-.-> n4\n  n4 --> mail");
    const next = together(changed, d)!;
    expect(next.shapes.find((s) => s.id === "n2")).toMatchObject({ x: d.shapes[1]!.x, y: d.shapes[1]!.y, text: "Member of the gym" });
    const mail = next.shapes.find((s) => s.id === "mail")!;
    expect(mail.y).toBeGreaterThan(next.shapes.find((s) => s.id === "n4")!.y);
    expect(next.shapes.filter((s) => s.id !== "mail" && s.kind !== "area").some((s) => touch(s, mail))).toBe(false);
    expect(next.arrows.map((a) => a.id)).toEqual(["e1", "e2", "e3"]);
  });

  it("is written among the words that are there", () => {
    const d = sample();
    const text = "# How it works\n\nBefore.\n\n```mermaid\nflowchart TD\n  x --> y\n```\n\nAfter.\n";
    const next = inText(text, d);
    expect(next).toMatch(/^# How it works\n\nBefore\.\n\n```mermaid\nflowchart TD\n {2}subgraph/);
    expect(next.endsWith("```\n\nAfter.\n")).toBe(true);
    d.strokes.push({ id: "s1", colour: "plain", points: [[0, 0]] });
    expect(inText(inText(next, d), d)).toBe(inText(next, d));
    expect(inText(next, d)).toContain("drawn by hand");
    d.strokes = [];
    expect(inText(inText(next, d), d)).not.toContain("drawn by hand");
  });

  it("lays out fifty boxes at once", () => {
    const many = Array.from({ length: 50 }, (_, i) => `  x${i} --> x${Math.floor(i / 3)}`).join("\n");
    const d = withWords(null, readMermaid(`flowchart LR\n${many}`)!);
    expect(d.shapes).toHaveLength(50);
    expect(Number.isFinite(boundsOf(d.shapes)!.w)).toBe(true);
  });
});
