import { beforeEach, describe, expect, it, vi } from "vitest";

describe("how the code is laid out", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("starts with Go alone, and keeps what was chosen for everything", async () => {
    const f = await import("./formatting");
    expect(f.isFormattedOnSave("cmd/main.go", "api")).toBe(true);
    expect(f.isFormattedOnSave("app/User.php", "api")).toBe(false);
    expect(f.isFormattedOnSave("notes.txt", "api")).toBe(false);

    vi.resetModules();
    localStorage.clear();
    localStorage.setItem("cipi.code.format", "true");
    const again = await import("./formatting");
    expect(again.isFormattedOnSave("app/User.php", "api")).toBe(true);
    expect(again.isFormattedOnSave("src/a.svelte", "api")).toBe(true);
  });

  it("is turned off for a language, for a site or for all", async () => {
    const f = await import("./formatting");
    f.setOnSave("main.go", "api", false);
    expect(f.isFormattedOnSave("main.go", "api")).toBe(false);
    f.setOnSave("main.go", "api", true);
    f.leftAlone.value = ["api"];
    expect(f.isFormattedOnSave("main.go", "api")).toBe(false);
    expect(f.isFormattedOnSave("main.go", "other")).toBe(true);
    // Asked for from a file of the site, it is on there too.
    f.setOnSave("main.go", "api", true);
    expect(f.isFormattedOnSave("main.go", "api")).toBe(true);
  });

  it("does not turn on the others with one", async () => {
    const f = await import("./formatting");
    f.choose("php", { save: true });
    f.formatOnSave.value = false;
    expect(f.isFormattedOnSave("a.php", "api")).toBe(false);
    f.setOnSave("main.rs", "api", true);
    expect(f.isFormattedOnSave("main.rs", "api")).toBe(true);
    expect(f.isFormattedOnSave("a.php", "api")).toBe(false);
  });

  it("asks a tool only what it was told", async () => {
    const f = await import("./formatting");
    f.choose("script", { tabs: false, size: 2, singleQuotes: true });
    expect(f.howFor("a.ts")).toMatchObject({ tool: "", tabs: false, size: 2, singleQuotes: true, semicolons: null, preset: "" });
    expect(f.howFor("a.css")).toMatchObject({ size: null });
  });
});
