import { ref, type Ref } from "vue";

import { availablePhp, installPhpWithProgress } from "@/ipc/client";

import { problemOf } from "./problem";

const OLDEST = [8, 3] as const;

const parts = (version: string): [number, number] => {
  const [major, minor] = version.split(".").map(Number);
  return [major ?? 0, minor ?? 0];
};

/** The newest PHP the connectors run on. It may become the only one here, so a
 *  `partial` one, without Xdebug, coverage or Insights yet, comes last. */
export function newestFor(versions: readonly string[], partial: readonly string[] = []): string | null {
  const order = (a: string, b: string): number => parts(b)[0] - parts(a)[0] || parts(b)[1] - parts(a)[1];
  const fits = versions.filter((v) => {
    const [major, minor] = parts(v);
    return major > OLDEST[0] || (major === OLDEST[0] && minor >= OLDEST[1]);
  });
  const complete = fits.filter((v) => !partial.includes(v));
  return [...(complete.length ? complete : fits)].sort(order)[0] ?? null;
}

const version = ref<string | null>(null);
const installing = ref(false);
const line = ref("");
const problem = ref<string | null>(null);

export interface Php {
  /** The version that can be installed, once known. */
  version: Ref<string | null>;
  installing: Ref<boolean>;
  /** What the installation says now. */
  line: Ref<string>;
  problem: Ref<string | null>;
  look: () => Promise<void>;
  /** Installs it with the local environment. True when it is there. */
  install: () => Promise<boolean>;
}

/** The PHP the connectors need. It goes on being installed while one looks at
 *  something else. */
export function usePhp(): Php {
  return {
    version,
    installing,
    line,
    problem,
    async look() {
      if (installing.value) return;
      problem.value = null;
      try {
        const { available, partial } = await availablePhp();
        version.value = newestFor(available, partial);
        if (!version.value) problem.value = "There is no PHP to install just now. Check the connection and try again.";
      } catch (e) {
        problem.value = problemOf(e).message;
      }
    },
    async install() {
      if (!version.value || installing.value) return false;
      installing.value = true;
      problem.value = null;
      line.value = "";
      try {
        await installPhpWithProgress(version.value, (lines) => (line.value = lines[lines.length - 1] ?? ""));
        return true;
      } catch (e) {
        problem.value = problemOf(e).message;
        return false;
      } finally {
        installing.value = false;
      }
    },
  };
}
