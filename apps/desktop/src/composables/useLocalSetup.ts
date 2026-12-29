import { computed, ref, watch, type ComputedRef, type Ref } from "vue";

import { useDaemon } from "@/composables/useDaemon";
import { useDaemonStart } from "@/composables/useDaemonStart";
import { usePlatform } from "@/composables/usePlatform";
import {
  availablePhp,
  cliPathStatus,
  getAutostart,
  installCliToPath,
  installPhpWithProgress,
  openLoginItems,
  setAutostartDaemon,
  setAutostartGui,
  setAutostartGuiMinimized,
  type IpcError,
} from "@/ipc/client";
import type { AutostartState } from "@/ipc/types";
import { firstVersion } from "@/lib/php";

/**
 * The install step of the first run: the background service, a recent PHP and
 * the terminal commands, one after the other from a single click. Whatever is
 * there already is left alone, so it can be run again after a failure or on a
 * computer that is half set up.
 */
export type TaskId = "service" | "php" | "cli";
export type TaskState = "waiting" | "running" | "done" | "failed";

export interface SetupTask {
  id: TaskId;
  title: string;
  /** What it is, then what it is doing, then what it did or why it failed. */
  detail: string;
  state: TaskState;
}

export interface UseLocalSetup {
  tasks: ComputedRef<SetupTask[]>;
  /** Open Cipi, and keep its service running, when the user logs in. */
  startAtLogin: Ref<boolean>;
  addToPath: Ref<boolean>;
  running: Ref<boolean>;
  done: ComputedRef<boolean>;
  failed: ComputedRef<boolean>;
  daemonUp: ComputedRef<boolean>;
  pendingApproval: ReturnType<typeof useDaemonStart>["pendingApproval"];
  diagnostics: ReturnType<typeof useDaemonStart>["diagnostics"];
  install: () => Promise<void>;
}

const DETAILS: Record<TaskId, string> = {
  service: "Serves your sites and runs PHP and the databases. It never runs as root.",
  php: "The newest version with everything for it. You can add others later and pick one for each site.",
  cli: "php, composer and cipi-local, ready to use in your shell.",
};

export function useLocalSetup(): UseLocalSetup {
  const { connected, refresh } = useDaemon();
  const { activeLabel, pendingApproval, diagnostics, start } = useDaemonStart();
  const { supportsPathInstall } = usePlatform();

  const startAtLogin = ref(true);
  const addToPath = ref(true);
  const running = ref(false);
  const php = ref<{ state: TaskState; detail: string }>({ state: "waiting", detail: DETAILS.php });
  const cli = ref<{ state: TaskState; detail: string }>({ state: "waiting", detail: DETAILS.cli });
  const serviceTried = ref(false);
  const daemonUp = computed(() => connected.value === true);

  const wantsCli = computed(() => supportsPathInstall.value && (addToPath.value || cli.value.state === "done"));

  const service = computed<{ state: TaskState; detail: string }>(() => {
    if (daemonUp.value) return { state: "done", detail: "Running." };
    if (running.value) return { state: "running", detail: activeLabel.value ?? "Starting…" };
    if (pendingApproval.value) return { state: "running", detail: "Waiting for you to allow it." };
    if (serviceTried.value) return { state: "failed", detail: "It did not start. See why below, then try again." };
    return { state: "waiting", detail: DETAILS.service };
  });

  const tasks = computed<SetupTask[]>(() => {
    const list: SetupTask[] = [
      { id: "service", title: "Background service", ...service.value },
      { id: "php", title: "PHP", ...php.value },
    ];
    if (wantsCli.value) list.push({ id: "cli", title: "Terminal commands", ...cli.value });
    return list;
  });
  const done = computed(() => tasks.value.every((task) => task.state === "done"));
  const failed = computed(() => !running.value && tasks.value.some((task) => task.state === "failed"));

  /** Login defaults. None of them is worth failing the setup for: they can all
   *  be changed in Settings. Returns whether macOS wants the user's approval. */
  async function applyLoginDefaults(): Promise<boolean> {
    const state = async (): Promise<AutostartState | null> => getAutostart().catch(() => null);
    const before = await state();
    if (startAtLogin.value) {
      if (before?.daemonSupported) await setAutostartDaemon(true, false).catch(() => {});
      await setAutostartGui(true, false).catch(() => {});
      await setAutostartGuiMinimized(true).catch(() => {});
    }
    const after = await state();
    const pending = (after?.daemonPendingApproval ?? false) || (after?.guiPendingApproval ?? false);
    if (pending) void openLoginItems().catch(() => {});
    return pending;
  }

  async function installPhp(): Promise<void> {
    php.value = { state: "running", detail: "Finding the newest version…" };
    try {
      const { available, installed, partial } = await availablePhp();
      const present = installed[installed.length - 1];
      if (present) {
        php.value = { state: "done", detail: `PHP ${present} is installed.` };
        return;
      }
      const version = firstVersion(available, partial);
      if (!version) {
        php.value = { state: "failed", detail: "No version could be listed. Check your connection, then try again." };
        return;
      }
      php.value.detail = `Installing PHP ${version}…`;
      await installPhpWithProgress(version, (lines) => {
        const line = lines[lines.length - 1];
        if (line) php.value.detail = line;
      });
      php.value = { state: "done", detail: `PHP ${version} is installed.` };
      await refresh();
    } catch (e) {
      php.value = { state: "failed", detail: (e as IpcError).message };
    }
  }

  async function installCli(): Promise<void> {
    cli.value = { state: "running", detail: "Adding them to your shell…" };
    try {
      if (!(await cliPathStatus()).installed) await installCliToPath();
      cli.value = { state: "done", detail: "Open a new terminal window to use them." };
    } catch (e) {
      cli.value = { state: "failed", detail: (e as IpcError).message };
    }
  }

  async function install(): Promise<void> {
    if (running.value) return;
    running.value = true;
    serviceTried.value = true;
    try {
      if (!daemonUp.value) await start({ nudge: false, beforeProbe: applyLoginDefaults });
      if (!daemonUp.value) return;
      if (php.value.state !== "done") await installPhp();
      if (wantsCli.value && cli.value.state !== "done") await installCli();
    } finally {
      running.value = false;
    }
  }

  watch(daemonUp, (up) => {
    if (up && serviceTried.value && !done.value) void install();
  });

  return { tasks, startAtLogin, addToPath, running, done, failed, daemonUp, pendingApproval, diagnostics, install };
}
