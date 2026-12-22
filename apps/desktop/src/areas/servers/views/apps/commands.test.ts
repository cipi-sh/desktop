import { invoke } from "@tauri-apps/api/core";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetResourceCache } from "@/composables/useResource";
import { paletteGroups } from "@/lib/shortcuts/search";

import { SERVER, serve } from "../testing";
import { appCommands } from "./commands";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("the apps in the palette", () => {
  beforeEach(() => resetResourceCache());

  it("reads the apps once, and finds a section by its app", async () => {
    let reads = 0;
    serve(vi.mocked(invoke), {
      "GET /apps": () => {
        reads += 1;
        return [
          { app: "shop", domain: "shop.example.com", type: "laravel", php: "8.5", repository: "git@github.com:acme/shop.git" },
          { app: "docs", domain: "docs.example.com", node: true, node_mode: "static" },
        ];
      },
    });
    expect(appCommands(SERVER)).toEqual([]);
    appCommands(SERVER);
    await flushPromises();
    expect(reads).toBe(1);

    const all = appCommands(SERVER);
    const push = vi.fn();
    const found = paletteGroups(all, "shop deploy", [])[0]?.items[0];
    expect(found?.title).toBe("Deploy");
    found?.run({ push } as never);
    expect(push).toHaveBeenCalledWith(`/servers/${SERVER.id}/apps/shop/deploy`);
    // A Node app has no PHP page to open.
    expect(all.some((command) => command.id.endsWith("apps/docs/php"))).toBe(false);
    expect(paletteGroups(all, "", [])).toEqual([]);
  });
});
