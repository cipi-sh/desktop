import { expect, it } from "vitest";

import { splitSearch } from "./search";

it.each([
  ["", null, null],
  ["fix cart", "fix cart", null],
  ["author:alex", null, "alex"],
  ['checkout author:"Alex R" fix', "checkout  fix", "Alex R"],
  ["author:", null, null],
  ["coauthor:x", "coauthor:x", null],
])("splitSearch(%s)", (text, search, author) => {
  expect(splitSearch(text)).toEqual({ search, author });
});
