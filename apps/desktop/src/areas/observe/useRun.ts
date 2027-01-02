/** One command in a site, and what it says while it goes. */
import { reactive } from "vue";

import { runIn, stopRun } from "@/areas/site/api";

export interface Run {
  site: string;
  command: string;
  lines: string[];
  state: "running" | "done" | "failed";
  id: string;
}
const MOST = 2000;

export function useRun() {
  const shown = reactive<{ run: Run | null }>({ run: null });
  // eslint-disable-next-line no-control-regex
  const plain = (line: string): string => line.replace(/\u001b\[[\d;]*[A-Za-z]/g, "");

  /** Settles when it ended: whether it went well. */
  async function start(site: string, command: string[]): Promise<boolean> {
    const run: Run = reactive({ site, command: command.join(" "), lines: [], state: "running", id: crypto.randomUUID() });
    shown.run = run;
    try {
      const code = await runIn(site, run.id, command, (line) => {
        run.lines.push(plain(line));
        if (run.lines.length > MOST) run.lines.splice(0, run.lines.length - MOST);
      });
      run.state = code === 0 ? "done" : "failed";
    } catch (e) {
      run.lines.push(e instanceof Error ? e.message : String(e));
      run.state = "failed";
    }
    return run.state === "done";
  }
  const stop = (): void => void (shown.run && stopRun(shown.run.id));
  const close = (): void => void (shown.run = null);
  return { shown, start, stop, close };
}
