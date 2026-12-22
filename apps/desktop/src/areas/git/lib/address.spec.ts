import { describe, expect, it } from "vitest";

import { completeAddress, nameOf } from "./address";

describe("nameOf", () => {
  it.each([
    ["git@github.com:acme/shop.git", "shop"],
    ["https://github.com/acme/shop/", "shop"],
    ["https://example.com/a/my.app.git?x=1", "my.app"],
    ["/Users/dev/repos/old site", "old-site"],
    ["", ""],
  ])("%s", (url, name) => expect(nameOf(url)).toBe(name));
});

describe("completeAddress", () => {
  it.each([
    ["acme/shop", "https://github.com/acme/shop.git"],
    ["https://github.com/acme/shop/tree/main/app", "https://github.com/acme/shop.git"],
    ["github.com/acme/shop", "https://github.com/acme/shop.git"],
    ["https://github.com/acme/shop.git", "https://github.com/acme/shop.git"],
    ["git@github.com:acme/shop.git", "git@github.com:acme/shop.git"],
    ["https://git.example.com/team/shop", "https://git.example.com/team/shop"],
    ["/srv/git/shop.git", "/srv/git/shop.git"],
  ])("%s", (text, address) => expect(completeAddress(text)).toBe(address));
});
