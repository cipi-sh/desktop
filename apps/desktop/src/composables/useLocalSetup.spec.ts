import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const connected = ref<boolean | null>(false);
const pendingApproval = ref(false);
const start = vi.fn();
vi.mock("@/composables/useDaemon", () => ({
  useDaemon: () => ({ connected, refresh: vi.fn(async () => {}) }),
}));
vi.mock("@/composables/useDaemonStart", () => ({
  useDaemonStart: () => ({ activeLabel: ref(null), pendingApproval, diagnostics: ref(null), start }),
}));
vi.mock("@/composables/usePlatform", () => ({ usePlatform: () => ({ supportsPathInstall: ref(true) }) }));

const ipc = vi.hoisted(() => ({
  availablePhp: vi.fn(),
  installPhpWithProgress: vi.fn(),
  cliPathStatus: vi.fn(),
  installCliToPath: vi.fn(),
  getAutostart: vi.fn(),
  openLoginItems: vi.fn(),
  setAutostartDaemon: vi.fn(),
  setAutostartGui: vi.fn(),
  setAutostartGuiMinimized: vi.fn(),
}));
vi.mock("@/ipc/client", () => ipc);

import { useLocalSetup } from "./useLocalSetup";

const states = (setup: ReturnType<typeof useLocalSetup>) => setup.tasks.value.map((t) => `${t.id}:${t.state}`);

beforeEach(() => {
  connected.value = false;
  pendingApproval.value = false;
  Object.values(ipc).forEach((f) => f.mockReset().mockResolvedValue(undefined));
  ipc.availablePhp.mockResolvedValue({ available: ["8.4", "8.5"], installed: [] });
  ipc.cliPathStatus.mockResolvedValue({ installed: false });
  ipc.getAutostart.mockResolvedValue({ daemonSupported: true });
  start.mockReset().mockImplementation(async (o: { beforeProbe: () => Promise<boolean> }) => {
    pendingApproval.value = await o.beforeProbe();
    connected.value = !pendingApproval.value;
  });
});

describe("useLocalSetup", () => {
  it("installs the service, the newest PHP and the commands from one call", async () => {
    const setup = useLocalSetup();
    await setup.install();
    expect(states(setup)).toEqual(["service:done", "php:done", "cli:done"]);
    expect(ipc.installPhpWithProgress).toHaveBeenCalledWith("8.5", expect.any(Function));
    expect(ipc.setAutostartGui).toHaveBeenCalledWith(true, false);
    expect(setup.done.value).toBe(true);
  });

  it("leaves login and the shell alone when asked to", async () => {
    const setup = useLocalSetup();
    setup.startAtLogin.value = false;
    setup.addToPath.value = false;
    await setup.install();
    expect(states(setup)).toEqual(["service:done", "php:done"]);
    expect(ipc.setAutostartGui).not.toHaveBeenCalled();
    expect(ipc.setAutostartDaemon).not.toHaveBeenCalled();
    expect(ipc.installCliToPath).not.toHaveBeenCalled();
  });

  it("leaves out a PHP that Xdebug, coverage and Insights are not out for", async () => {
    ipc.availablePhp.mockResolvedValue({ available: ["8.5", "8.6"], installed: [], partial: ["8.6"] });
    await useLocalSetup().install();
    expect(ipc.installPhpWithProgress).toHaveBeenCalledWith("8.5", expect.any(Function));
  });

  it("does not install a second PHP", async () => {
    ipc.availablePhp.mockResolvedValue({ available: ["8.5"], installed: ["8.3"] });
    const setup = useLocalSetup();
    await setup.install();
    expect(ipc.installPhpWithProgress).not.toHaveBeenCalled();
    expect(setup.tasks.value[1]?.detail).toBe("PHP 8.3 is installed.");
  });

  it("goes on by itself once macOS allows the service", async () => {
    ipc.getAutostart.mockResolvedValue({ daemonSupported: true, daemonPendingApproval: true });
    const setup = useLocalSetup();
    await setup.install();
    expect(states(setup)[0]).toBe("service:running");
    expect(ipc.availablePhp).not.toHaveBeenCalled();
    connected.value = true;
    await flushPromises();
    expect(setup.done.value).toBe(true);
  });

  it("says what failed, and runs only that again", async () => {
    ipc.installPhpWithProgress.mockRejectedValueOnce(new Error("no space left on device"));
    const setup = useLocalSetup();
    await setup.install();
    expect(states(setup)).toEqual(["service:done", "php:failed", "cli:done"]);
    expect(setup.tasks.value[1]?.detail).toBe("no space left on device");
    expect(setup.failed.value).toBe(true);
    await setup.install();
    expect(setup.done.value).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(ipc.installCliToPath).toHaveBeenCalledTimes(1);
  });
});
