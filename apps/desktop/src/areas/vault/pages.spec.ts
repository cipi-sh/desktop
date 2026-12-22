import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { called, calls, closePage, dialog, dialogOpen, field, id, loadPages, openPage, press, startVault } from "./testVault";
import { peekVault } from "./useVault";

beforeAll(loadPages, 60_000);
beforeEach(() => startVault());
afterEach(closePage);

const names = (): string[] => peekVault().items.value.map((i) => i.name);

describe("opening the vault", () => {
  it("asks for the master password, says when it is wrong, then shows the items", async () => {
    await startVault({ vault: "locked" });
    const { page } = await openPage("/vault");
    expect(page.find('[data-testid="items-list"]').exists()).toBe(false);

    const password = field(page, "Master password");
    await password.setValue("wrong");
    await page.get('[data-testid="vault-unlock"]').trigger("submit");
    await flushPromises();
    expect(page.get('[role="alert"]').text()).not.toBe("");

    await password.setValue("correct horse");
    await page.get('[data-testid="vault-unlock"]').trigger("submit");
    await flushPromises();
    expect(page.find('[data-testid="vault-unlock"]').exists()).toBe(false);
    expect(page.findAll('[role="option"]').length).toBe(names().length);
  });

  it("offers a new vault only when the key is gone", async () => {
    await startVault({ vault: "key_missing" });
    const { page } = await openPage("/vault");
    expect(page.get('[data-testid="vault-trouble"]').text()).toContain("Start a new vault");
    closePage();

    await startVault({ vault: "error" });
    const again = await openPage("/vault");
    const trouble = again.page.get('[data-testid="vault-trouble"]').text();
    expect(trouble).toContain("Try again");
    expect(trouble).not.toContain("Start a new vault");
  });
});

describe("making and changing items", () => {
  it("makes a password and opens it", async () => {
    const { page, router } = await openPage("/vault/passwords?new=login");
    await field(page, "Name").setValue("Print shop");
    await field(page, "Username").setValue("dev@studio.example");
    await page.get('[data-testid="item-editor"]').trigger("submit");
    await flushPromises();

    const [save] = called("vault_save_item");
    expect(save.args.draft).toMatchObject({ id: null, name: "Print shop", data: { kind: "login", username: "dev@studio.example" } });
    expect(names()).toContain("Print shop");
    expect(router.currentRoute.value.query.new).toBeUndefined();
    expect(page.get('[data-testid="item-detail"]').text()).toContain("Print shop");
  });

  it("names an item after its site when it has no name, and refuses one with neither", async () => {
    const { page } = await openPage("/vault/passwords?new=login");
    await page.get('[data-testid="item-editor"]').trigger("submit");
    await flushPromises();
    expect(called("vault_save_item")).toHaveLength(0);
    expect(page.text()).toContain("Give it a name");

    await field(page, "Website").setValue("https://www.printshop.example/login");
    await page.get('[data-testid="item-editor"]').trigger("submit");
    await flushPromises();
    expect(called("vault_save_item")[0].args.draft).toMatchObject({ name: "printshop.example" });
  });

  it("changes an item without losing what the form does not show", async () => {
    const { page } = await openPage(`/vault/passwords?item=${id("harbourAdmin")}&edit=1`);
    await field(page, "Username").setValue("owner@studio.example");
    await page.get('[data-testid="item-editor"]').trigger("submit");
    await flushPromises();
    const draft = called("vault_save_item")[0].args.draft as { id: string; favorite: boolean; tags: string[] };
    expect(draft).toMatchObject({ id: id("harbourAdmin"), name: "Shop admin", favorite: true, tags: ["admin", "2fa"] });
    expect(page.find('[data-testid="item-detail"]').exists()).toBe(true);
  });

  it("reads an item with its secrets only to change it", async () => {
    const { page } = await openPage(`/vault/passwords?item=${id("harbourAdmin")}`);
    expect(calls.map((c) => c.cmd)).not.toContain("vault_item");
    expect(called("vault_reveal")).toHaveLength(0);

    await page.get('[data-testid="edit-item"]').trigger("click");
    await flushPromises();
    expect(called("vault_item")).toHaveLength(1);
  });
});

describe("one-time codes", () => {
  const save = async (page: Awaited<ReturnType<typeof openPage>>["page"]): Promise<void> => {
    await page.get('[data-testid="item-editor"]').trigger("submit");
    await flushPromises();
  };
  const saved = (): unknown => (called("vault_save_item")[0].args.draft as { data: { codes: unknown } }).data.codes;

  it("shows one code for each second factor, and copies the one pressed", async () => {
    const { page } = await openPage(`/vault/passwords?item=${id("harbourAdmin")}`);
    const rows = page.findAll('[data-testid="field-totp"]');
    expect(rows.map((row) => row.text().replace(/\s+/g, " "))).toEqual([
      expect.stringContaining("Staff account · one-time code"),
      expect.stringContaining("Owner account · one-time code"),
    ]);
    expect(rows[1].text()).toContain("073 554");
    await page.get('[aria-label="Copy Owner account"]').trigger("click");
    expect(called("vault_copy_code").map((c) => c.args)).toEqual([{ id: id("harbourAdmin"), at: 1 }]);
  });

  it("takes a second key, names it after its link, and drops the line left empty", async () => {
    const { page } = await openPage(`/vault/passwords?item=${id("studioGit")}&edit=1`);
    expect(page.findAll('[data-testid="code-key"]')).toHaveLength(1);
    expect(page.find('[aria-label="Name of code 1"]').exists()).toBe(false);

    await page.get('[data-testid="add-code"]').trigger("click");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Name of code 2");
    const link = "otpauth://totp/Git%20hosting:deploy?secret=MZXW6YTBOJQXGZDG&issuer=Git%20hosting";
    const key = page.findAll('[data-testid="code-key"]')[1].findAll("input")[1];
    for (const typed of [link.slice(0, 16), link.slice(0, 60), link]) await key.setValue(typed);
    await flushPromises();
    expect(page.get<HTMLInputElement>('[aria-label="Name of code 2"]').element.value).toBe("Git hosting");
    expect(page.findAll('[data-testid="totp-preview"]')).toHaveLength(2);

    await page.get('[aria-label="Name of code 1"]').setValue("Mine");
    await page.get('[data-testid="add-code"]').trigger("click");
    await save(page);
    expect(saved()).toEqual([
      { label: "Mine", secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" },
      { label: "Git hosting", secret: link },
    ]);
  });

  it("does not save a key that gives no code until it is put right or taken away", async () => {
    const { page } = await openPage(`/vault/passwords?item=${id("studioGit")}&edit=1`);
    await page.get('[data-testid="add-code"]').trigger("click");
    await page.findAll('[data-testid="code-key"]')[1].findAll("input")[1].setValue("nope");
    await flushPromises();
    await save(page);
    expect(called("vault_save_item")).toHaveLength(0);
    expect(page.findAll('[data-testid="code-key"]')[1].get('[role="alert"]').text()).not.toBe("");

    await page.get('[aria-label="Remove code 2"]').trigger("click");
    await save(page);
    expect(saved()).toEqual([{ label: "", secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" }]);
  });
});

describe("a form with changes", () => {
  it("is not left before asking", async () => {
    const { page, router } = await openPage(`/vault/passwords?item=${id("harbourAdmin")}&edit=1`);
    await field(page, "Name").setValue("Shop admin 2");

    void router.push("/vault/generator");
    await flushPromises();
    expect(dialog().textContent).toContain("Discard your changes?");
    await press(dialog(), "Cancel");
    expect(router.currentRoute.value.path).toBe("/vault/passwords");
    expect(field(page, "Name").element.value).toBe("Shop admin 2");

    void router.push("/vault/generator");
    await flushPromises();
    await press(dialog(), "Discard changes");
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/vault/generator"), 5000);
    expect(called("vault_save_item")).toHaveLength(0);
  });

  it("lets go of a form without changes at once", async () => {
    const { page, router } = await openPage(`/vault/passwords?item=${id("harbourAdmin")}&edit=1`);
    await page.get('[data-testid="cancel-edit"]').trigger("click");
    await flushPromises();
    expect(dialogOpen()).toBe(false);
    expect(router.currentRoute.value.query.edit).toBeUndefined();
  });
});

describe("the list", () => {
  it("finds items by every word typed", async () => {
    const { page } = await openPage("/vault");
    await page.get('[data-testid="search-items"]').setValue("harbour redis");
    await flushPromises();
    expect(page.findAll('[role="option"]').map((o) => o.text())).toEqual([expect.stringContaining("Cache and queues")]);

    await page.get('[data-testid="search-items"]').setValue("nothing like this");
    await flushPromises();
    expect(page.get('[data-testid="no-match"]').text()).toContain("nothing like this");
  });

  it("copies the password of the open item without reading it", async () => {
    await openPage(`/vault/passwords?item=${id("harbourAdmin")}`);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "C", code: "KeyC", ctrlKey: true, shiftKey: true, bubbles: true }));
    await flushPromises();
    expect(called("vault_copy")[0].args).toMatchObject({ id: id("harbourAdmin"), key: "password" });
    expect(called("vault_reveal")).toHaveLength(0);
  });

  it("moves several items at once", async () => {
    const { page } = await openPage("/vault/passwords");
    for (const name of ["CDN", "Newsletter"]) {
      await page.get(`[aria-label="Select ${name}"]`).trigger("click");
    }
    expect(page.get('[data-testid="bulk-panel"]').text()).toContain("2 items selected");
    await page.get('[data-testid="bulk-move"]').trigger("click");
    await flushPromises();

    const home = [...dialog().querySelectorAll("label")].find((l) => l.textContent?.trim() === "Home");
    home?.querySelector("input")?.click();
    await flushPromises();
    dialog().querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await flushPromises();

    const { ids, project_id, projectId } = called("vault_move_items")[0].args;
    expect(ids).toHaveLength(2);
    const homeId = peekVault().projects.value.find((p) => p.name === "Home")?.id;
    expect(project_id ?? projectId).toBe(homeId);
    expect(peekVault().items.value.filter((i) => ["CDN", "Newsletter"].includes(i.name)).map((i) => i.project_id)).toEqual([homeId, homeId]);
    expect(page.find('[data-testid="bulk-panel"]').exists()).toBe(false);
  });
});

describe("importing", () => {
  it("shows what a file would add, and changes nothing until it is told to", async () => {
    await startVault({ vaultImport: "bitwarden", file: "/home/dev/bitwarden.json" });
    const { page } = await openPage("/vault/transfer");
    await page.get('[data-testid="choose-import"]').trigger("click");
    const preview = await vi.waitFor(() => page.get('[data-testid="import-preview"]'), 5000);
    expect(preview.text()).toContain("Already here");
    expect(preview.text()).toContain("Differs from yours");
    expect(called("vault_import_apply")).toHaveLength(0);

    await page.get('[data-testid="apply-import"]').trigger("click");
    await flushPromises();
    expect(called("vault_import_apply")).toHaveLength(1);
    expect(page.find('[data-testid="import-done"]').exists()).toBe(true);
  });

  it("asks for the passphrase of a backup and to be sure before it replaces the vault", async () => {
    await startVault({ vaultImport: "backup", file: "/home/dev/vault.cipi" });
    const { page } = await openPage("/vault/transfer");
    await page.get('[data-testid="choose-import"]').trigger("click");
    const form = await vi.waitFor(() => page.get('[data-testid="import-passphrase"]'), 5000);
    await form.get("input").setValue("a long passphrase");
    await form.trigger("submit");
    await flushPromises();

    const replace = page.findAll("button").find((b) => b.text() === "Is replaced");
    await replace?.trigger("click");
    await flushPromises();
    const apply = page.get<HTMLButtonElement>('[data-testid="apply-import"]');
    expect(apply.element.disabled).toBe(true);
    const sure = page.findAll("label").find((l) => l.text() === "Replace what is in the vault now");
    await sure?.get("input").setValue(true);
    expect(apply.element.disabled).toBe(false);
  });
});
