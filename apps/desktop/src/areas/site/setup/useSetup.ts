/** What the setup of a site knows and has done, kept while the app runs: the
 *  user may leave the page while packages are being installed. */
import { effectScope, reactive, ref, shallowRef, type Ref } from "vue";

import { useDaemon } from "@/composables/useDaemon";
import { restartAndAwait } from "@/composables/restartAndAwait";
import { invalidate } from "@/composables/useResource";
import {
  addService, addSiteProcess, addableServiceTypes, createDatabase, installToolStreamed, IpcError, listDatabases, listServices, listSiteProcesses, pollJobToEnd, setMailEnabled, setSecure, setWordpressAutoLogin, startService,
} from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { reverbEnv, reverbPublic } from "@/lib/services";
import { siteUrl } from "@/lib/siteUrl";

import { lookAtFiles, makeFile, readFile, runIn, stopRun, writeFile } from "../api";
import { applyAll, Setup, type Outcome, type Tools } from "./apply";
import { bedrock, choicesFor, kindOf, planOf, settingsFile, wpFolder, type Choices, type Facts, type Step, type StepId } from "./plan";

const LOOKED_AT = ["", "vendor", "app", "database", "database/migrations", "migrations", "bootstrap/cache", "storage/app", "public"];
const READ = [
  ".env", ".env.local", ".env.example", "composer.json", "package.json", "config/database.php", "config/application.php", "routes/console.php", "app/Console/Kernel.php", "bootstrap/app.php",
];

export async function textOf(site: string, path: string): Promise<string | null> {
  try {
    return (await readFile(site, path)).text;
  } catch {
    return null;
  }
}
/** What a program says, or null when it does not work. */
async function said(site: string, command: string[]): Promise<string[] | null> {
  const lines: string[] = [];
  try {
    return (await runIn(site, crypto.randomUUID(), command, (l) => lines.push(l))) === 0 ? lines : null;
  } catch {
    return null;
  }
}

export async function gather(site: SiteEntry, urlWhen: (secure: boolean) => string, mail: Facts["mail"]): Promise<Facts> {
  const name = site.name;
  const kind = kindOf(site);
  const at = wpFolder({ site } as Facts);
  const wp = kind === "wordpress" ? [`${at}wp-config.php`, `${at}wp-config-sample.php`, `${at}wp-content/mu-plugins/cipi-mail.php`, "web/app/mu-plugins/cipi-mail.php"] : [];
  const [seen, texts, services, addable, processes] = await Promise.all([
    lookAtFiles(name, LOOKED_AT, []),
    Promise.all([...READ, ...wp].map(async (path) => [path, await textOf(name, path)] as const)),
    listServices(),
    addableServiceTypes().catch(() => []),
    listSiteProcesses().catch(() => []),
  ]);
  const databases: Record<string, string[]> = {};
  await Promise.all(
    services.filter((s) => s.supports_databases && s.state === "running").map(async (s) => {
      databases[s.service] = await listDatabases(s.service).then((l) => l.map((d) => d.name), () => []);
    }),
  );
  const facts: Facts = {
    site,
    urlWhen,
    folders: Object.fromEntries(Object.entries(seen.folders).map(([path, list]) => [path, (list ?? []).map((f) => f.name)])),
    files: Object.fromEntries(texts.filter((t): t is [string, string] => t[1] !== null)),
    services,
    addable,
    databases,
    mail,
    processes: processes.find((p) => p.site === name)?.processes.map((p) => p.spec) ?? [],
    wordpress: null,
  };
  if (kind === "wordpress" && settingsFile(facts) in facts.files) {
    const folder = at && !bedrock(facts) ? [`--path=${at.replace(/\/$/, "")}`] : [];
    const ask = (...args: string[]): Promise<string[] | null> => said(name, ["wp", ...args, ...folder, "--skip-plugins", "--skip-themes"]);
    const home = await ask("option", "get", "home");
    const admins = home ? await ask("user", "list", "--role=administrator", "--field=user_login") : null;
    facts.wordpress = { installed: home !== null, home: home?.filter(Boolean).pop() ?? "", admins: (admins ?? []).filter(Boolean) };
  }
  return facts;
}

/** What a setup does to this computer. `running` is told which command can be
 *  stopped now. */
export function toolsFor(name: string, site: () => SiteEntry, daemon: ReturnType<typeof useDaemon>, say: (line: string) => void, running: (id: string) => void = () => undefined): Tools {
  return {
    run: async (command) => {
      const id = crypto.randomUUID();
      running(id);
      try {
        return await runIn(name, id, command, say);
      } finally {
        running("");
      }
    },
    read: async (path) => {
      try {
        return await readFile(name, path);
      } catch (e) {
        if (e instanceof IpcError && e.code === "not_found") return null;
        throw e;
      }
    },
    write: async (path, text, stamp) => {
      if (stamp === null) {
        const folder = path.split("/").slice(0, -1).join("/");
        // It is fine when the folder is there already.
        if (folder) await makeFile(name, folder, true).catch(() => undefined);
        await makeFile(name, path);
      }
      await writeFile(name, path, text, stamp);
    },
    startService,
    addService: (type, version, port, forSite) => addService({ type_id: type, site: forSite, version, port, autostart: true }),
    databases: async (service) => {
      // A server that has just started may need a moment before it answers.
      for (let left = 20; ; left--) {
        try {
          return (await listDatabases(service)).map((d) => d.name);
        } catch (e) {
          if (left === 0) throw e;
          await new Promise((done) => setTimeout(done, 500));
        }
      }
    },
    createDatabase,
    setSecure: (on) => setSecure(name, on),
    addProcess: (spec) => addSiteProcess(name, spec),
    setAutoLogin: (user) => setWordpressAutoLogin(name, true, user),
    catchMail: async () => {
      await setMailEnabled(true);
      say("The engine of Cipi starts again, with the mail catcher on.");
      const back = await restartAndAwait(daemon);
      if (!back.ok) throw new Error(back.message ?? "The engine did not come back in time. Look at it in Local, Overview.");
    },
    install: async (tool) => {
      say(`${tool} is not on this computer: it is installed.`);
      const ended = await pollJobToEnd(await installToolStreamed(tool), (lines) => lines.forEach(say));
      if (ended.state !== "succeeded") throw new Error(`${tool} could not be installed. What it said is below.`);
    },
    reverbSettings: async (service, secure) => {
      const port = (await listServices()).find((s) => s.service === service)?.port ?? 8080;
      const env = reverbEnv(port, reverbPublic({ ...site(), secure }, name, daemon.report.value));
      return Object.fromEntries([...env.server, ...env.browser].map(({ text }) => [text.slice(0, text.indexOf("=")), text.slice(text.indexOf("=") + 1).replace(/^"(.*)"$/, "$1")]));
    },
    say,
  };
}

export interface SetupState {
  facts: Ref<Facts | null>;
  steps: Ref<Step[]>;
  choices: Choices;
  ticked: Record<string, boolean>;
  outcomes: Record<string, { outcome: Outcome; error?: string }>;
  log: Ref<string[]>;
  error: Ref<string>;
  running: Ref<boolean>;
  /** The run ended, and nothing was looked at since. */
  ended: Ref<"" | "well" | "badly">;
  look: (site?: SiteEntry) => Promise<void>;
  start: () => Promise<void>;
  stop: () => void;
}

const LINES = 2000;
const kept = new Map<string, SetupState>();

export function useSetup(site: SiteEntry): SetupState {
  const there = kept.get(site.name);
  if (there) return there;
  const made = effectScope(true).run(() => create(site.name, site)) as SetupState;
  kept.set(site.name, made);
  return made;
}

function create(name: string, first: SiteEntry): SetupState {
  const daemon = useDaemon();
  const { report } = daemon;
  const facts = shallowRef<Facts | null>(null);
  const steps = shallowRef<Step[]>([]);
  const choices = reactive({} as Choices);
  const ticked = reactive<Record<string, boolean>>({});
  const outcomes = reactive<Record<string, { outcome: Outcome; error?: string }>>({});
  const log = ref<string[]>([]);
  const error = ref("");
  const running = ref(false);
  const ended = ref<"" | "well" | "badly">("");
  let site = first;
  let run = "";
  let stopped = false;

  const say = (line: string): void => {
    log.value = [...log.value.slice(-LINES), line];
  };

  async function look(next: SiteEntry = site): Promise<void> {
    if (running.value) return;
    site = next;
    error.value = "";
    try {
      const found = await gather(site, (secure) => siteUrl({ ...site, secure }, report.value), report.value?.mail);
      steps.value = planOf(found);
      facts.value = found;
      Object.assign(choices, choicesFor(found));
      for (const key of Object.keys(ticked)) delete ticked[key];
      for (const step of steps.value) ticked[step.id] = step.on;
    } catch (e) {
      error.value = (e as Error).message;
    }
  }

  const tools = toolsFor(name, () => site, daemon, say, (id) => (run = id));

  async function start(): Promise<void> {
    const now = facts.value;
    if (!now || running.value) return;
    const todo = steps.value.filter((s) => ticked[s.id]);
    for (const key of Object.keys(outcomes)) delete outcomes[key];
    for (const step of todo) outcomes[step.id] = { outcome: "waits" };
    log.value = [];
    ended.value = "";
    stopped = false;
    running.value = true;
    const well = await applyAll(
      todo,
      new Setup({ ...now, files: { ...now.files }, folders: { ...now.folders } }, { ...choices }, tools, site.secure),
      (id: StepId, outcome, problem) => {
        outcomes[id] = { outcome, error: problem };
      },
      () => stopped,
    );
    running.value = false;
    ended.value = well ? "well" : "badly";
    void invalidate("sites");
  }

  return {
    facts, steps, choices, ticked, outcomes, log, error, running, ended,
    look,
    start,
    stop: () => {
      stopped = true;
      if (run) void stopRun(run);
    },
  };
}
