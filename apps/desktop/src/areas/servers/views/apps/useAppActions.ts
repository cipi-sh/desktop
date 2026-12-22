import { Pause, RotateCw, Wrench } from "lucide-vue-next";
import { useRouter } from "vue-router";

import { segment } from "../../api";
import { confirm } from "../../ui/confirm";
import { useActions, useServer } from "../../useServer";
import type { App } from "./app";
import { deployData } from "./deploy/data";

/** What can be done to a whole app, from the list and from its page alike. */
export function useAppActions() {
  const { id, server } = useServer();
  const { run, isBusy } = useActions();
  const router = useRouter();
  const at = (name: string, action = ""): string => `/apps/${segment(name)}${action ? `/${action}` : ""}`;
  const names = (name: string): string[] => ["apps", `apps/${name}`];

  const deploy = (name: string, body: Record<string, unknown> = {}): Promise<boolean> =>
    run(`deploy/${name}`, (api) => api.post(at(name, "deploy"), body), { label: `Deploy ${name}`, done: `${name} deployed`, refresh: deployData(name) });

  async function suspend(app: App): Promise<void> {
    const yes = await confirm({
      title: `Take ${app.app} offline?`,
      body: "Visitors get a maintenance page (503) until you resume it. Files, database and workers stay as they are.",
      action: "Suspend app",
      icon: Pause,
    });
    if (yes) await run(`state/${app.app}`, (api) => api.post(at(app.app, "suspend")), { label: `Suspend ${app.app}`, done: `${app.app} is offline`, refresh: names(app.app) });
  }

  const resume = (app: App): Promise<boolean> =>
    run(`state/${app.app}`, (api) => api.post(at(app.app, "unsuspend")), { label: `Resume ${app.app}`, done: `${app.app} is live again`, refresh: names(app.app) });

  async function fixPermissions(app: App): Promise<void> {
    const yes = await confirm({
      title: `Fix the permissions of ${app.app}?`,
      body: `Every file under /home/${app.app} gets back its owner and mode. The site stays up.`,
      action: "Fix permissions",
      icon: Wrench,
      calm: true,
    });
    if (yes) await run(`permissions/${app.app}`, (api) => api.post(at(app.app, "fix-permissions")), { label: `Fix permissions of ${app.app}`, done: "Permissions fixed" });
  }

  async function restart(app: App): Promise<void> {
    const yes = await confirm({
      title: `Restart ${app.app}?`,
      body: "A new process starts beside the one that serves, and takes over once it answers. Visitors notice nothing.",
      action: "Restart",
      icon: RotateCw,
      calm: true,
    });
    if (yes) await run(`restart/${app.app}`, (api) => api.post(at(app.app, "node/restart")), { label: `Restart ${app.app}`, done: `${app.app} restarted` });
  }

  /** Asks for the name first: the files and the database go with the app. */
  async function remove(app: App): Promise<void> {
    const name = app.app;
    const yes = await confirm({
      title: `Delete ${name}?`,
      body: `This removes ${name} from ${server.value?.name ?? "the server"}: its files, its database, its Linux user, its workers and its certificate. It cannot be undone, so take a dump first if you may need the data.`,
      action: "Delete app",
      name,
    });
    if (!yes) return;
    await run(`state/${name}`, (api) => api.delete(at(name)), {
      label: `Delete ${name}`,
      done: `${name} deleted`,
      refresh: ["apps", "dbs"],
      after: () => {
        const route = router.currentRoute.value;
        if (route.params.server === id && route.params.app === name) void router.push(`/servers/${id}/apps`);
      },
    });
  }

  const working = (name: string): string | null =>
    isBusy(`deploy/${name}`) ? "Deploying" : isBusy(`state/${name}`) ? "Changing" : isBusy(`restart/${name}`) ? "Restarting" : null;

  return { deploy, suspend, resume, fixPermissions, restart, remove, isBusy, working };
}

