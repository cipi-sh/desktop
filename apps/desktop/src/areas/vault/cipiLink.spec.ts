import { emit } from "@tauri-apps/api/event";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useOnboarding } from "@/composables/useOnboarding";

import { codeIn, leaveCipiLink, pasteCipiLink } from "./cipiLink";
import CipiLinkDialog from "./components/CipiLinkDialog.vue";
import { called, calls, closePage, dialog, dialogOpen, press, startVault } from "./testVault";

let heard: (() => void) | null = null;
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, then: () => void) => {
    if (name === "cipi-link") heard = then;
    return () => undefined;
  },
  emit: async () => heard?.(),
}));

const LINK = "cipi://link/1/abcdefgh";
const CODE = "1x5fx-x1801-r0hey-0ab0m-wwgmh";

let host: VueWrapper;
async function start(options: Record<string, string> = {}): Promise<void> {
  await startVault(options);
  calls.length = 0;
  host = mount(CipiLinkDialog, { attachTo: document.body });
  await flushPromises();
}
afterEach(() => {
  host.unmount();
  leaveCipiLink();
  closePage();
});

const find = <T extends HTMLElement>(what: string): T => {
  const found = dialog().querySelector<T>(what);
  if (!found) throw new Error(`no ${what}`);
  return found;
};
async function type(what: string, text: string): Promise<void> {
  const field = find<HTMLInputElement>(what);
  field.value = text;
  field.dispatchEvent(new Event("input"));
  await flushPromises();
}
async function open(code = CODE): Promise<void> {
  pasteCipiLink();
  await flushPromises();
  await type("#cipi-link-text", LINK);
  await type("#cipi-link-code", code);
  find("form").dispatchEvent(new Event("submit"));
  await flushPromises();
}

describe("a Cipi link that is pasted", () => {
  it("shows who and where before it saves, and saves what is chosen", async () => {
    await start();
    await open();
    const text = dialog().textContent ?? "";
    expect(text).toContain("The server web1");
    expect(text).toContain("cipi@203.0.113.7");
    expect(text).toContain("root@127.0.0.1, through cipi on web1");
    expect(called("vault_link_apply")).toEqual([]);

    find<HTMLInputElement>('[data-testid="link-login-0"] input').click();
    await flushPromises();
    find<HTMLSelectElement>("#link-environment").value = "production";
    find("#link-environment").dispatchEvent(new Event("change"));
    await press(dialog(), "Save 4 items");
    expect(called("vault_link_apply")[0].args).toEqual({
      choices: { project_id: null, environment: "production", taken: { "login-0": false }, sign_in: {} },
    });
    expect(dialog().textContent).toContain("4 items added");
  });

  it("does not take a database without its way in", async () => {
    await start({ cipiLink: "app" });
    await open();
    expect(dialog().textContent).toContain("Not in the link");
    find<HTMLInputElement>('[data-testid="link-ssh-0"] input').click();
    await flushPromises();
    expect(find('[data-testid="link-database-0"]').textContent).toContain("Needs shop on web1");
    expect(find<HTMLInputElement>('[data-testid="link-database-0"] input').disabled).toBe(true);
    expect(find<HTMLButtonElement>('[data-testid="cipi-link-save"]').disabled).toBe(true);
  });

  it("asks which key, and waits for the file of another one", async () => {
    await start();
    await open();
    const keys = find<HTMLSelectElement>("#key-ssh-0");
    const inVault = [...keys.options].find((o) => o.value.startsWith("key:"));
    expect(keys.value).toBe("agent");
    keys.value = "other";
    keys.dispatchEvent(new Event("change"));
    await flushPromises();
    expect(find<HTMLButtonElement>('[data-testid="cipi-link-save"]').disabled).toBe(true);
    await type('[aria-label="File of the key"]', "~/keys/web1");
    expect(find<HTMLButtonElement>('[data-testid="cipi-link-save"]').disabled).toBe(false);
    keys.value = inVault!.value;
    keys.dispatchEvent(new Event("change"));
    await flushPromises();
    find('[data-testid="cipi-link-save"]').click();
    await flushPromises();
    const { sign_in } = called("vault_link_apply")[0].args.choices as { sign_in: unknown };
    expect(sign_in).toEqual({ "ssh-0": { method: "key", key_id: inVault!.value.slice(4) } });
  });

  it("says what is wrong, and keeps what was typed", async () => {
    await start();
    pasteCipiLink();
    await flushPromises();
    await type("#cipi-link-text", "https://example.com");
    expect(dialog().textContent).toContain("This is not a Cipi link");
    await type("#cipi-link-text", "cipi://link/2/abc");
    expect(dialog().textContent).toContain("Update Cipi for desktop");
    await open("00000-00000-00000-00000-00000");
    expect(dialog().textContent).toContain("does not open this link");
    expect(find<HTMLTextAreaElement>("#cipi-link-text").value).toBe(LINK);
  });

  it("asks for the master password of a locked vault after the code, not before", async () => {
    await start({ vault: "locked" });
    pasteCipiLink();
    await flushPromises();
    expect(called("vault_contents")).toEqual([]);
    await open();
    expect(dialog().querySelector('[data-testid="vault-unlock"]')).not.toBeNull();
    await type("#vault-password", "secret");
    find("[data-testid='vault-unlock']").dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(dialog().textContent).toContain("cipi@203.0.113.7");
  });
});

describe("what is left after a link", () => {
  it("adds the server to Servers only when it is asked to", async () => {
    await start({ linkedServer: "down" });
    await open();
    await press(dialog(), "Save 5 items");
    expect(called("servers_add_linked")).toEqual([]);
    const api = find('[data-testid="cipi-link-api"]');
    expect(api.textContent).toContain("https://panel.web1.example.com");
    expect(api.textContent).toContain("until 31 Jan");
    find("[data-testid='cipi-link-api'] form").dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.textContent).toContain("The server did not answer");
    await press(dialog(), "Save without checking");
    expect(called("servers_add_linked").map((c) => c.args)).toEqual([
      { name: "web1", production: false, unchecked: false },
      { name: "web1", production: false, unchecked: true },
    ]);
    expect(find('[data-testid="cipi-link-api"]').textContent).toContain("web1 is in Servers");
  });

  it("ends the welcome of a new computer when a terminal is opened, and not before", async () => {
    await start();
    const { needsOnboarding } = useOnboarding();
    needsOnboarding.value = true;
    await open();
    await press(dialog(), "Save 5 items");
    expect(needsOnboarding.value).toBe(true);
    await press(dialog(), "Open a terminal");
    expect(needsOnboarding.value).toBe(false);
    expect(dialogOpen()).toBe(false);
  });

  it("offers to empty the clipboard when the link is on it", async () => {
    await start();
    await open();
    await press(dialog(), "Save 5 items");
    expect(called("vault_link_clear_clipboard")).toEqual([]);
    await press(dialog(), "Clear it");
    expect(called("vault_link_clear_clipboard")).toHaveLength(1);
    await press(dialog(), "Done");
    expect(called("vault_link_close")).toHaveLength(1);
    expect(dialogOpen()).toBe(false);
  });

  it("says so when the vault has all of it", async () => {
    await start({ cipiLink: "app", clipboard: "other" });
    await open();
    await press(dialog(), "Save 2 items");
    expect(dialog().querySelector('[data-testid="cipi-link-clipboard"]')).toBeNull();
    await press(dialog(), "Done");
    await open();
    expect(dialog().textContent).toContain("Your vault has all of it.");
    await press(dialog(), "Continue");
    expect(dialog().textContent).toContain("Nothing changed in the vault");
  });
});

describe("a Cipi link that is clicked", () => {
  it("only fills the first field", async () => {
    await start({ cipiLink: "clicked" });
    expect(find<HTMLTextAreaElement>("#cipi-link-text").value).toContain("cipi://link/1/");
    expect(dialog().textContent).toContain("Go on only if you expected it");
    expect(document.activeElement?.id).toBe("cipi-link-code");
    for (const cmd of ["vault_link_open", "vault_status", "vault_contents", "vault_link_apply", "ssh_ways_in"]) expect(called(cmd), cmd).toEqual([]);
  });

  it("waits for the one that is being looked at", async () => {
    await start();
    await open();
    (globalThis as unknown as { __MOCK_AREAS: Record<string, () => unknown> }).__MOCK_AREAS.vault_link_arrived = () => "cipi://link/1/second";
    await emit("cipi-link");
    await flushPromises();
    expect(dialog().textContent).toContain("The server web1");
    await press(dialog(), "Cancel");
    expect(find<HTMLTextAreaElement>("#cipi-link-text").value).toBe("cipi://link/1/second");
  });
});

describe("the code in what was pasted", () => {
  it("is the one after the link", () => {
    expect(codeIn(`${LINK}\n\n  Code        ${CODE}\n`)).toBe(CODE);
    for (const text of [LINK, `${CODE} ${LINK}`, CODE, ""]) expect(codeIn(text), text).toBe("");
  });
});
