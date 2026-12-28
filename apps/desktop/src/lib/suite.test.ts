import { describe, expect, it } from "vitest";

import en from "@/i18n/locales/en.json";
import type { PackageInfo } from "@/ipc/types";

import { byPackage, installedFirst, packagePage, SUITE_APPS } from "./suite";

const info = (id: string): PackageInfo => ({ id, composer: `a/${id}`, title: id, summary: "", docs: "", kind: "laravel", php: "8.2" });

describe("the suites", () => {
  it("says what every app does", () => {
    for (const app of SUITE_APPS) {
      expect(en.suite.apps).toHaveProperty(app.id);
      expect(app.summaryKey).toBe(`suite.apps.${app.id}`);
    }
  });

  it("puts what a site has before what it can take", () => {
    const { installed, available } = installedFirst([{ id: "a" }, { id: "b", version: "1.0" }]);
    expect(installed.map((p) => p.id)).toEqual(["b"]);
    expect(available.map((p) => p.id)).toEqual(["a"]);
  });

  it("turns the sites' packages into the packages' sites", () => {
    const [a, b] = byPackage([info("a"), info("b")], [
      { site: "blog", packages: [{ id: "a", version: "1.0" }] },
      { site: "shop", packages: [{ id: "a", blocked: "old PHP" }] },
    ]);
    expect(a).toMatchObject({ has: [{ site: "blog", version: "1.0" }], takes: [{ site: "shop", blocked: "old PHP" }] });
    expect(b).toMatchObject({ has: [], takes: [] });
  });

  it("opens a page under the site's address", () => {
    expect(packagePage("https://blog.test/", "/larapilot")).toBe("https://blog.test/larapilot");
    expect(packagePage("http://localhost:8080/~blog.test", "/larapilot")).toBe("http://localhost:8080/~blog.test/larapilot");
  });
});
