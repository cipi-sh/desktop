import { computed, onMounted, onUnmounted, watch, type ComputedRef } from "vue";

import { useToast } from "@/composables/useToast";

import { segment, toServerError, type ServerError } from "../../../api";
import { date, duration, str } from "../../../lib/format";
import { useActions, useServerData } from "../../../useServer";
import { triggerLabel, type LastDeploy } from "../app";

/** What `GET /apps/:app/deploy/status` says, whoever started the deploy. */
export interface DeployStatus {
  state?: "idle" | "queued" | "running" | "interrupted";
  phase?: "deploy" | "post-deploy" | null;
  locked?: boolean;
  /** The commit whose automatic deploy failed: a push of it is not tried again. */
  paused_commit?: string | null;
  current?: { trigger?: string | null; branch?: string; from_release?: string; started_at?: string; elapsed?: number } | null;
  last?: LastDeploy | null;
  tail?: string[];
}

/** What a deploy changes, by the names it is read with. */
export const deployData = (name: string): string[] => [
  "apps",
  "deploys",
  `apps/${name}`,
  `apps/${name}/deploy/status`,
  `apps/${name}/deploy/runs`,
  `apps/${name}/deploy/audit`,
];

export interface DeployBanner {
  state: "running" | "queued" | "interrupted";
  title: string;
  detail: string;
  branch: string;
  from: string;
  trigger: string | null;
  /** Unix milliseconds. */
  startedAt: number | null;
  tail: string[];
}

export const isActive = (status: DeployStatus | null): boolean => status?.state === "running" || status?.state === "queued";

/** What to say of a deploy that runs, waits, or was cut short. */
export function bannerOf(status: DeployStatus | null, now = Date.now()): DeployBanner | null {
  const state = status?.state;
  if (state !== "running" && state !== "queued" && state !== "interrupted") return null;
  const current = status?.current ?? {};
  const by = triggerLabel(current.trigger);
  const from = str(current.from_release);
  const live = from && from !== "none" ? ` Release ${from} stays live until the new one is ready.` : "";
  const elapsed = typeof current.elapsed === "number" ? current.elapsed : null;
  const say = {
    queued: ["A push is waiting to be deployed", "The server starts it within a minute."],
    interrupted: [`The last deploy, started by ${by}, did not finish`, "Nothing is running it any more: the server restarted, or the process was killed. Look at its last lines. If the next deploy says it is locked, remove the lock."],
    running: [
      `${current.trigger === "rollback" ? "Rolling back" : "Deploying"}, started by ${by}`,
      status?.phase === "post-deploy" ? "The new release is live. The last steps and the healthcheck are running." : `The release is being built.${live}`,
    ],
  }[state] as [string, string];
  return {
    state,
    title: say[0],
    detail: say[1],
    branch: str(current.branch),
    from,
    trigger: current.trigger ?? null,
    startedAt: elapsed !== null && state === "running" ? now - elapsed * 1000 : (date(current.started_at)?.getTime() ?? null),
    tail: (status?.tail ?? []).filter((line) => typeof line === "string"),
  };
}

/** How a deploy that the app did not start ended, for a toast. */
export function endingOf(status: DeployStatus, trigger: string | null): { ok: boolean; title: string; detail?: string } {
  const last = status.last ?? {};
  const by = triggerLabel(trigger ?? last.trigger);
  if (status.state === "interrupted") return { ok: false, title: "The deploy did not finish", detail: `It was started by ${by}, and nothing is running it any more.` };
  const what = last.kind === "rollback" ? "Rollback" : "Deploy";
  const release = str(last.release).replace("?", "");
  const took = typeof last.duration === "number" ? ` in ${duration(last.duration)}` : "";
  const ok = last.result === "ok";
  const detail = release ? `Release ${release} is ${ok ? "live" : "still live"}. Started by ${by}.` : `Started by ${by}.`;
  return { ok, title: `${what} ${ok ? "finished" : "failed"}${took}`, detail };
}

export interface DeployState {
  status: ComputedRef<DeployStatus | null>;
  banner: ComputedRef<DeployBanner | null>;
  /** One is running or about to: another would only meet its lock. */
  active: ComputedRef<boolean>;
  pausedCommit: ComputedRef<string | null>;
  refresh: () => Promise<void>;
}

const statusOf = (name: string) =>
  useServerData<DeployStatus>(`apps/${name}/deploy/status`, (api) => api.get(`/apps/${segment(name)}/deploy/status`, { query: { tail: 15 } }), { immediate: false });

/** The deploy of an app as last asked. The app's page asks, see {@link followDeploys}. */
export function useDeploy(name: string): DeployState {
  const { data, refresh } = statusOf(name);
  return {
    status: computed(() => data.value),
    banner: computed(() => bannerOf(data.value)),
    active: computed(() => isActive(data.value)),
    pausedCommit: computed(() => (/^[0-9a-f]{7,64}$/.test(str(data.value?.paused_commit)) ? str(data.value?.paused_commit) : null)),
    refresh: () => refresh({ force: true }),
  };
}

const ACTIVE_MS = 3000;
const IDLE_MS = 10_000;

/** Asks about the deploys of an app for as long as its page is open: often
 *  while one runs, now and then otherwise. A server too old for the question
 *  is asked once. */
export function followDeploys(name: string): void {
  const { data, error, refresh } = statusOf(name);
  const { isBusy, refresh: reread } = useActions();
  const toast = useToast();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = false;

  const cannot = (e: ServerError | null): boolean => e !== null && (e.unsupported || e.status === 503);
  async function ask(): Promise<void> {
    if (document.visibilityState !== "hidden") await refresh();
    if (left || cannot(error.value ? toServerError(error.value) : null)) return;
    timer = setTimeout(() => void ask(), isActive(data.value) ? ACTIVE_MS : IDLE_MS);
  }
  onMounted(ask);
  onUnmounted(() => {
    left = true;
    clearTimeout(timer);
  });

  watch(data, (now, before) => {
    if (!before || !now || !isActive(before) || isActive(now) || isBusy(`deploy/${name}`)) return;
    const { ok, title, detail } = endingOf(now, before.current?.trigger ?? null);
    if (ok) toast.success(`${name}: ${title}`, detail);
    else toast.error(`${name}: ${title}`, detail);
    void reread(...deployData(name).filter((data) => !data.endsWith("/status")));
  });
}
