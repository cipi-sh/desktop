import { describe, expect, it } from "vitest";

import { hostingOf } from "./links";

const remote = (url: string, normalized: string) => ({ name: "origin", url, normalized });

describe("hostingOf", () => {
  it("links to GitHub with the capitals of the address", () => {
    const github = hostingOf(remote("git@github.com:Example-Org/Shop.git", "github.com/example-org/shop"))!;
    expect(github.name).toBe("GitHub");
    expect(github.home).toBe("https://github.com/Example-Org/Shop");
    expect(github.commit("abc")).toBe("https://github.com/Example-Org/Shop/commit/abc");
    expect(github.branch("feature/a b")).toBe("https://github.com/Example-Org/Shop/tree/feature/a%20b");
    expect(github.request("feature/x", "main")).toBe(
      "https://github.com/Example-Org/Shop/compare/main...feature/x?expand=1",
    );
  });

  it("knows the addresses of GitLab, on its own servers too, and of Bitbucket", () => {
    const gitlab = hostingOf(remote("https://gitlab.example.com/a/b/shop.git", "gitlab.example.com/a/b/shop"))!;
    expect(gitlab.commit("abc")).toBe("https://gitlab.example.com/a/b/shop/-/commit/abc");
    expect(gitlab.requestName).toBe("merge request");
    const bitbucket = hostingOf(remote("https://bitbucket.org/a/shop", "bitbucket.org/a/shop"))!;
    expect(bitbucket.file("app/Cart.php", "main")).toBe("https://bitbucket.org/a/shop/src/main/app/Cart.php");
  });

  it("does not guess the pages of other hosts", () => {
    expect(hostingOf(undefined)).toBeNull();
    expect(hostingOf(remote("git@git.example.com:shop.git", "git.example.com/shop"))).toBeNull();
    expect(hostingOf(remote("/srv/github.com/shop", "/srv/github.com/shop"))).toBeNull();
  });
});
