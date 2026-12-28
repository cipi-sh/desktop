import { computed, readonly, ref } from "vue";

import { useOperations } from "@/composables/useOperations";
import { useToast } from "@/composables/useToast";
import { t } from "@/i18n";
import { changePackage, IpcError, jobCancel, pollJobToEnd, runPackageCommand } from "@/ipc/client";
import type { PackageChange, PackageCommand, PackageInfo } from "@/ipc/types";

/**
 * The packages being changed in the sites, and what each change said. Module
 * level, like `useOperations`: Composer goes on when the page is left, and its
 * output is there on return. One run per site, as the service allows.
 */

export type PackagePhase = "running" | "done" | "error" | "cancelled";

export interface PackageRun {
  site: string;
  /** The id of the package. */
  package: string;
  title: string;
  phase: PackagePhase;
  lines: string[];
  /** Why it failed. */
  error?: string;
}

const runs = ref<Record<string, PackageRun>>({});
/** The site whose output is on the screen. */
const shown = ref<string | null>(null);
/** Goes up when the packages of a site may have changed. */
const revision = ref(0);
const jobs = new Map<string, string>();

function patch(site: string, change: Partial<PackageRun>): void {
  const run = runs.value[site];
  if (run) runs.value = { ...runs.value, [site]: { ...run, ...change } };
}

async function follow(site: string, info: PackageInfo, title: string, begin: () => Promise<string>, done?: string): Promise<void> {
  if (runs.value[site]?.phase === "running") return;
  const operations = useOperations();
  const toast = useToast();
  const op = `package:${site}`;
  runs.value = { ...runs.value, [site]: { site, package: info.id, title, phase: "running", lines: [] } };
  shown.value = site;
  operations.begin({ id: op, kind: "package", label: title });
  try {
    const job = await begin();
    jobs.set(site, job);
    const final = await pollJobToEnd(
      job,
      (lines) => {
        patch(site, { lines: [...(runs.value[site]?.lines ?? []), ...lines] });
        operations.update(op, { detail: lines[lines.length - 1] });
      },
      undefined,
      400,
      5,
    );
    if (final.state === "failed") throw new IpcError(final.error || title);
    patch(site, { phase: final.state === "cancelled" ? "cancelled" : "done" });
    if (final.state === "succeeded" && done) toast.success(done);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    patch(site, { phase: "error", error });
    if (shown.value !== site) toast.error(t("suite.failed", { title }), error);
  } finally {
    jobs.delete(site);
    operations.end(op);
    revision.value += 1;
  }
}

/** Installs, updates or removes a package of a site. */
function change(site: string, info: PackageInfo, what: PackageChange): Promise<void> {
  const words = { package: info.title, site };
  const [title, done] = {
    install: [t("suite.installing", words), t("suite.installed", words)],
    update: [t("suite.updating", words), t("suite.updated", words)],
    remove: [t("suite.removing", words), t("suite.removed", words)],
  }[what];
  return follow(site, info, title as string, () => changePackage(site, info.id, what), done);
}

/** Runs a command of a package that a site has. */
function run(site: string, info: PackageInfo, command: PackageCommand): Promise<void> {
  const title = t("suite.running", { command: command.title, package: info.title, site });
  return follow(site, info, title, () => runPackageCommand(site, info.id, command.id));
}

/** Asks the service to stop what runs in a site. */
async function cancel(site: string): Promise<void> {
  const job = jobs.get(site);
  if (job) await jobCancel(job).catch(() => undefined);
}

export function usePackageJobs() {
  return {
    runs: readonly(runs),
    /** The run whose output is on the screen. */
    current: computed(() => (shown.value ? (runs.value[shown.value] ?? null) : null)),
    revision: readonly(revision),
    isRunning: (site: string): boolean => runs.value[site]?.phase === "running",
    show: (site: string | null): void => void (shown.value = site),
    change,
    run,
    cancel,
  };
}
