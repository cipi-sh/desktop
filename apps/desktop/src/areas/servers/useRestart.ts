import { RotateCw } from "lucide-vue-next";

import { segment } from "./api";
import { useActions } from "./useServer";

/** Restarts a service of the server, after saying what stops meanwhile. */
export function useRestart(): { restart: (name: string) => void; restarting: (name: string) => boolean } {
  const { run, isBusy } = useActions();
  return {
    restarting: (name) => isBusy(`restart/${name}`),
    restart: (name) =>
      void run(`restart/${name}`, (api) => api.post(`/services/${segment(name)}/restart`), {
        label: `Restart ${name}`,
        confirm: {
          title: `Restart ${name}?`,
          body: /^(nginx|php)/.test(name) ? "The sites it serves stop answering for a moment." : "What uses it waits, or fails, for the moment it takes.",
          action: `Restart ${name}`,
          calm: true,
          icon: RotateCw,
        },
        done: `${name} restarted`,
        refresh: ["services", "status"],
      }),
  };
}
