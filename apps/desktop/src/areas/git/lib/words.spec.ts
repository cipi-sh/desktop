import { describe, expect, it } from "vitest";

import type { Branch, Operation, Summary } from "../api";
import { problemOf, isLong } from "./problem";
import { finishedBranches, hasUnpushed, needsAttention, percentIn, sideNames, statesOf, tidyPath } from "./words";

const summary = (more: Partial<Summary> = {}): Summary => ({
  branch: "main",
  head: "abc",
  upstream: "origin/main",
  ahead: 0,
  behind: 0,
  changes: 0,
  more: false,
  conflicts: 0,
  operation: null,
  unpublished: 0,
  last: null,
  remotes: [],
  ...more,
});

describe("statesOf", () => {
  it.each([
    [{}, ["Clean"]],
    [{ head: null }, ["No commits yet"]],
    [{ changes: 1, behind: 2 }, ["1 changed file", "2 to pull"]],
    [{ changes: 3000, more: true }, ["Many changes"]],
    [{ conflicts: 2, operation: "merge" as const, changes: 2 }, ["2 conflicts", "Merging", "2 changed files"]],
    [{ upstream: null, unpublished: 4 }, ["4 not on the remote"]],
  ])("says %o as %o", (more, texts) => {
    expect(statesOf(summary(more)).map((s) => s.text)).toEqual(texts);
  });

  it("knows what waits for the user", () => {
    expect(needsAttention(summary({ behind: 3 }))).toBe(false);
    expect(needsAttention(summary({ ahead: 1 }))).toBe(true);
    expect(hasUnpushed(summary({ changes: 2 }))).toBe(false);
    expect(hasUnpushed(summary({ unpublished: 1 }))).toBe(true);
  });
});

describe("sideNames", () => {
  const operation = (kind: Operation["kind"]): Operation => ({
    kind,
    branch: "develop",
    other: "origin/develop",
    step: null,
    message: null,
  });

  it("names the sides so that a rebase does not swap them", () => {
    expect(sideNames(operation("merge"))).toEqual({ ours: "develop", theirs: "origin/develop" });
    expect(sideNames(operation("rebase"))).toEqual({ ours: "origin/develop", theirs: "Your commit on develop" });
    expect(sideNames(null).theirs).toBe("The stash");
  });
});

describe("finishedBranches", () => {
  const branch = (name: string, more: Partial<Branch> = {}): Branch => ({
    name,
    remote: null,
    head: "a",
    upstream: null,
    gone: false,
    ahead: 0,
    behind: 0,
    date: 0,
    author: "",
    subject: "",
    current: false,
    elsewhere: null,
    merged: true,
    ...more,
  });

  it("keeps everything that could lose work or is deployed from", () => {
    const all = [
      branch("done"),
      branch("main"),
      branch("develop"),
      branch("here", { current: true }),
      branch("other", { elsewhere: "/x" }),
      branch("open", { merged: false }),
      branch("unpushed", { ahead: 1 }),
      branch("origin/done", { remote: "origin" }),
    ];
    expect(finishedBranches(all, ["develop", null]).map((b) => b.name)).toEqual(["done"]);
  });
});

describe("problems", () => {
  it("take the message and what git said apart", () => {
    const error = Object.assign(new Error("Files are in the way.\n\na.php\nb.php"), { code: "in_the_way" });
    expect(problemOf(error)).toEqual({ code: "in_the_way", message: "Files are in the way.", detail: "a.php\nb.php" });
    expect(problemOf("odd")).toEqual({ code: "internal", message: "odd", detail: null });
  });

  it("are long when they hold output", () => {
    expect(isLong(problemOf("Pint: 2 files\nFix them"))).toBe(true);
    expect(isLong(problemOf("This stash is gone."))).toBe(false);
  });
});

describe("small things", () => {
  it("shortens home folders and reads progress", () => {
    expect(tidyPath("/Users/dev/Sites/shop")).toBe("~/Sites/shop");
    expect(tidyPath("/srv/shop")).toBe("/srv/shop");
    expect(percentIn("Receiving objects:  45% (90/200)")).toBe(45);
    expect(percentIn("Cloning into 'x'...")).toBeNull();
  });
});
