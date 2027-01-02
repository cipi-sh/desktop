import { describe, expect, it } from "vitest";

import { answer, asked, isBlank, readPage, writePage } from "./brief";
import { drawingsOf, freeName, gist, nameOf, notesOf, slug, titled } from "./files";
import { GUIDE, GUIDE_TURN, isOldGuide, knowsBrief, pointTo } from "./guide";
import { intoWork } from "./prompts";

describe("the page", () => {
  const text = "# Gym bookings\n\nA first line.\n\n## What it is\n\nBookings.\n\n## History\n\n```\n## not a heading\n```\n";
  it("reads and writes back what it does not know", () => {
    const page = readPage(text);
    expect(page.parts.map((p) => p.heading)).toEqual(["What it is", "History"]);
    expect(writePage(page)).toBe(text);
  });
  it("puts an answer among the others, and leaves out the empty ones", () => {
    let page = answer(readPage(text), "What it must do", "- Book");
    expect(page.parts.map((p) => p.heading)).toEqual(["What it is", "What it must do", "History"]);
    page = answer(page, "who it is for", "Members");
    expect(page.parts.map((p) => p.heading)).toEqual(["What it is", "who it is for", "What it must do", "History"]);
    expect(writePage(answer(page, "What it is", " "))).not.toContain("What it is");
    expect(asked(page).map((q) => q.heading)).toEqual(["What it is", "Who it is for", "What it must do", "What it must not do", "How we know it works", "Limits", "History"]);
    expect(isBlank(readPage("# Only a title\n"))).toBe(true);
  });
});

describe("names", () => {
  it("makes names any system takes", () => {
    expect(slug("Sconti per i clienti più fedeli!")).toBe("sconti-per-i-clienti-piu-fedeli");
    expect(slug("x ".repeat(60)).length).toBeLessThanOrEqual(48);
    expect(slug("予約")).toBe("");
    expect(freeName("a", ["a.md", "A-2.md"], ".md")).toBe("a-3.md");
    expect(nameOf("notes/2027-01-08-less-paper.md")).toBe("Less paper");
  });
  it("finds titles and says what a text is about", () => {
    expect(titled("# One #\n\ntwo")).toEqual({ title: "One", body: "two" });
    expect(titled("no title")).toEqual({ title: "", body: "no title" });
    expect(gist("# T\n\n- [ ] **Do** [this](x)\n\n```\ncode\n```\nand that")).toBe("Do this · and that");
    expect(gist("# T\n\nA first line.\n\n- One\n- Two\n\nAnd more")).toBe("A first line. One · Two · And more");
  });
  it("lists notes from the last, and a drawing once", () => {
    const piece = (path: string, text: string | null = null) => ({ path, size: 1, changed: 1, text });
    const all = [piece("notes/2027-01-01-a.md", "# A"), piece("notes/2027-01-02-b.md", ""), piece("drawings/flow.md", "# Flow"), piece("drawings/flow.json"), piece("drawings/flow.png"), piece("drawings/other.json")];
    expect(notesOf(all).map((n) => n.title)).toEqual(["B", "A"]);
    expect(drawingsOf(all).map((d) => [d.path, d.title, d.picture])).toEqual([["drawings/flow", "Flow", "drawings/flow.png"], ["drawings/other", "Other", null]]);
  });
});

describe("what assistants are told", () => {
  it("brings our guide up to date and leaves another alone", () => {
    expect(isOldGuide(GUIDE)).toBe(false);
    expect(isOldGuide(GUIDE.replace(`cipi-brief:${GUIDE_TURN}`, "cipi-brief:0"))).toBe(true);
    expect(isOldGuide("# Mine")).toBe(false);
    expect(isOldGuide(null)).toBe(false);
  });
  it("adds a pointer to their files and takes it back without a trace", () => {
    const own = "# Rules\n\nUse Pest.\n\n<laravel-boost-guidelines>\nx\n</laravel-boost-guidelines>\n";
    const told = pointTo(own, true);
    expect(told.startsWith(own.trimEnd())).toBe(true);
    expect(knowsBrief(told)).toBe(true);
    expect(pointTo(told, true)).toBe(told);
    expect(pointTo(told, false)).toBe(own);
    expect(pointTo(pointTo("", true), false)).toBe("");
  });
  it("makes tasks of a brief, or what Larapilot calls them", () => {
    expect(intoWork(null, "claude", 0)).toContain(".brief/tasks");
    const flow = { kind: "larapilot", backlog: null, prd: false, told: true } as const;
    expect(intoWork(flow, "claude", 0)).toMatch(/^\/larapilot-inception /);
    expect(intoWork({ ...flow, prd: true }, "codex", 0)).toMatch(/^\$larapilot-prd /);
    expect(intoWork({ ...flow, kind: "partitura" }, "cursor", 0)).toMatch(/^\/mate-partitura-inception .*\.partitura/);
  });
});
