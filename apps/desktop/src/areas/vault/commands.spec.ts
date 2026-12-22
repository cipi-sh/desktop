import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { itemCommands, vaultCommands } from "./commands";
import { called, calls, id, startVault } from "./testVault";
import { peekVault } from "./useVault";

beforeEach(() => startVault());
afterEach(() => (calls.length = 0));

const find = (command: string) => {
  const { items, projects } = peekVault();
  return itemCommands(items.value, projects.value).find((c) => c.id === command);
};

describe("the vault in the palette", () => {
  it("does not open a vault that was never made", async () => {
    await startVault({ vault: "empty" });
    calls.length = 0;
    vaultCommands();
    await flushPromises();
    expect(vaultCommands().some((c) => c.id.startsWith("vault-open:"))).toBe(false);
    expect(calls.map((c) => c.cmd)).not.toContain("vault_status");
  });

  it("opens an item, and copies its password without reading it", async () => {
    const went: string[] = [];
    find(`vault-open:${id("harbourAdmin")}`)?.run({ push: (path: string) => went.push(path) } as never);
    expect(went).toEqual([`/vault?item=${id("harbourAdmin")}`]);

    const copy = find(`vault-copy:${id("harbourAdmin")}`);
    expect(copy?.title).toBe("Copy password of Shop admin");
    copy?.run({} as never);
    await flushPromises();
    expect(called("vault_copy")[0].args).toMatchObject({ id: id("harbourAdmin"), key: "password" });
    expect(called("vault_reveal")).toHaveLength(0);
  });

  it("connects to servers and databases, each offered once", async () => {
    const went: string[] = [];
    const ctx = { push: (path: string) => went.push(path) } as never;
    find(`vault-connect:${id("harbourDb")}`)?.run(ctx);
    expect(went).toEqual([`/vault/databases/${id("harbourDb")}`]);

    expect(find(`vault-connect:${id("harbourWeb")}`)).toBeUndefined();
    vaultCommands();
    await flushPromises();
    expect(vaultCommands().map((c) => c.id)).toContain("ssh:/vault/ssh");
  });

  it("finds items by project, host and tag", () => {
    const admin = find(`vault-open:${id("harbourAdmin")}`);
    expect(admin?.detail).toContain("Harbour Books");
    expect(admin?.keywords).toContain("2fa");
    expect(find(`vault-open:${id("harbourWeb")}`)?.detail).toContain("web1.harbourbooks.example.com");
  });
});
