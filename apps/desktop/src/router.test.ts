import { describe, expect, it } from "vitest";

import { router } from "./router";

describe("router", () => {
  it.each(["/dumps", "/insights"])("redirects %s to the requests of Observability", (path) => {
    expect(router.resolve(path).matched[0]?.redirect).toBe("/observe/requests");
  });

  it("serves Observability and each of its sections", () => {
    expect(router.resolve("/observe").name).toBe("observe");
    expect(router.resolve("/observe/logs").params.section).toBe("logs");
  });

  it("keeps the pop-out Live feed window route", () => {
    expect(router.resolve("/dumps-window").name).toBe("dumps-window");
  });
});
