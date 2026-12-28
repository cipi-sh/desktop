import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

import PhpTerminal from "./PhpTerminal.vue";
import { resetResourceCache } from "@/composables/useResource";
import { useToast } from "@/composables/useToast";
import type { TerminalCommand, ToolStatus } from "@/ipc/types";

const command = (name: string, path: string | null, cipi = false): TerminalCommand => ({ name, path, cipi });
const OURS = [command("php", "/data/bin/php", true), command("composer", "/data/bin/composer", true)];
const THEIRS = [command("php", "/opt/other/php"), command("composer", "/data/bin/composer", true)];

const composer = (over: Partial<ToolStatus> = {}): ToolStatus => ({
  id: "composer",
  display_name: "Composer",
  installed: true,
  version: "2.10.3",
  binaries: ["composer"],
  ...over,
});

/** `terminals` and `tools` are the answers in turn; the last one repeats. */
async function mountPane(terminals: TerminalCommand[][], tools: ToolStatus[], installed = ["8.3", "8.4"]) {
  const next = <T>(answers: T[]): T => (answers.length > 1 ? answers.shift()! : answers[0]);
  const asked = [...terminals];
  const listed = [...tools];
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "terminal_commands":
        return Promise.resolve({ type: "terminal_commands", commands: next(asked) });
      case "list_tools":
      case "check_tool_updates":
        return Promise.resolve({ type: "tools", tools: [next(listed)] });
      case "composer_versions":
        return Promise.resolve({
          type: "composer_versions",
          latest: "2.11.4",
          versions: ["2.11.4", "2.10.3", "2.8.12"],
        });
      case "install_tool_streamed":
        return Promise.resolve({ type: "job_started", job_id: "j1" });
      case "job_status":
        return Promise.resolve({
          type: "job_progress",
          state: "succeeded",
          phase: "",
          log: [],
          next_cursor: 0,
          error: null,
        });
      case "install_cli_to_path":
        return Promise.resolve(null);
      default:
        return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    }
  });
  const w = mount(PhpTerminal, { props: { installed, defaultVersion: "8.4", settingDefault: false } });
  await flushPromises();
  return w;
}

beforeEach(() => {
  invokeMock.mockReset();
  resetResourceCache();
});

const state = (w: Awaited<ReturnType<typeof mountPane>>) =>
  w.get('[data-testid="terminal-status"]').attributes("data-state");
const lastToast = () => useToast().toasts.value.slice(-1)[0]?.title;

describe("PhpTerminal", () => {
  it("puts Cipi's php first and asks the shell again", async () => {
    const w = await mountPane([THEIRS, OURS], [composer()]);
    expect(state(w)).toBe("other");
    expect(w.text()).toContain("/opt/other/php");

    await w.get('[data-testid="terminal-fix"]').trigger("click");
    await flushPromises();
    expect(invokeMock).toHaveBeenCalledWith("install_cli_to_path", { first: true });
    expect(invokeMock).toHaveBeenCalledWith("terminal_commands", { refresh: true });
    expect(state(w)).toBe("cipi");
    expect(lastToast()).toBe("Cipi's php now comes first");
  });

  it("says so when another php still comes first", async () => {
    const w = await mountPane([THEIRS], [composer()]);
    await w.get('[data-testid="terminal-fix"]').trigger("click");
    await flushPromises();
    expect(state(w)).toBe("other");
    expect(lastToast()).toBe("php is still /opt/other/php");
  });

  it("offers the fix for composer alone, and a command when the shell can't be asked", async () => {
    const mixed = await mountPane([[OURS[0], command("composer", "/usr/local/bin/composer")]], [composer()]);
    expect(mixed.text()).toContain("php is Cipi's, but composer is /usr/local/bin/composer.");
    expect(mixed.find('[data-testid="terminal-fix"]').exists()).toBe(true);

    resetResourceCache();
    const unknown = await mountPane([[]], [composer()]);
    expect(state(unknown)).toBe("unknown");
    expect(unknown.text()).toContain("cipi-local path install --first");
  });

  it("names another installed version in the commands", async () => {
    const w = await mountPane([OURS], [composer()], ["7.4", "8.2", "8.3", "8.4"]);
    expect(w.text()).toContain("cipi-local use 8.3 --terminal");
    expect(w.text()).toContain("cipi-local use . 8.3");
  });
});

describe("ComposerCard", () => {
  const card = (w: Awaited<ReturnType<typeof mountPane>>) => w.get('[data-testid="composer-card"]');

  it("updates to the latest", async () => {
    const w = await mountPane([OURS], [composer({ update_available: "2.11.4" }), composer({ version: "2.11.4" })]);
    expect(card(w).text()).toContain("2.11.4 is available");
    expect(card(w).find('[data-testid="composer-use"]').exists()).toBe(false);
    await card(w).get('[data-testid="composer-update"]').trigger("click");
    await flushPromises();
    expect(invokeMock).toHaveBeenCalledWith("install_tool_streamed", { tool: "composer", version: undefined });
    expect(card(w).text()).toContain("2.11.4 · up to date");
    expect(lastToast()).toBe("Composer 2.11.4 installed");
  });

  it("stays on a chosen version, and goes back to the latest", async () => {
    const w = await mountPane([OURS], [composer(), composer({ version: "2.8.12", pinned: true }), composer()]);
    const versions = card(w).get('[data-testid="composer-version"]');
    expect(versions.findAll("option").map((o) => o.text())).toEqual([
      "Latest (2.11.4)",
      "2.11.4",
      "2.10.3",
      "2.8.12",
    ]);
    await versions.setValue("2.8.12");
    await card(w).get('[data-testid="composer-use"]').trigger("click");
    await flushPromises();
    expect(invokeMock).toHaveBeenCalledWith("install_tool_streamed", { tool: "composer", version: "2.8.12" });
    expect(card(w).text()).toContain("2.8.12 · stays on this version");

    await versions.setValue("");
    expect(card(w).get('[data-testid="composer-use"]').text()).toBe("Install the latest");
  });

  it("lists a chosen version that isn't the newest of its line", async () => {
    const w = await mountPane([OURS], [composer({ version: "2.8.5", pinned: true })]);
    const versions = card(w).get('[data-testid="composer-version"]').element as HTMLSelectElement;
    expect(versions.value).toBe("2.8.5");
  });

  it("installs a missing Composer once there is a PHP to run it", async () => {
    const missing = composer({ installed: false, version: null });
    const without = await mountPane([OURS], [missing], []);
    expect(card(without).get('[data-testid="composer-install"]').attributes("disabled")).toBeDefined();
    expect(card(without).text()).toContain("Install a PHP version first");

    resetResourceCache();
    const w = await mountPane([OURS], [missing, composer()]);
    await card(w).get('[data-testid="composer-install"]').trigger("click");
    await flushPromises();
    expect(card(w).text()).toContain("2.10.3 · up to date");
  });
});
