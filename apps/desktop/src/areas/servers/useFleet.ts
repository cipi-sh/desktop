import { computed, onMounted, onUnmounted, reactive, readonly, ref, watch, type ComputedRef, type DeepReadonly } from "vue";

import { serverApi, toServerError, type Server } from "./api";
import { newestOf, problemsOf, readChecks, readHealth, readStatus, type HealthCheck, type MonitorCheck, type Problem, type ServerStatus } from "./lib/status";
import { useServers } from "./useServers";

/** How one server is, from its last answers. What it last said stays while it does not answer. */
export interface Pulse {
  status: ServerStatus | null;
  checks: MonitorCheck[];
  health: HealthCheck[];
  error: string | null;
  /** Unix milliseconds of the last answer. */
  at: number | null;
  reading: boolean;
}

const EVERY_MS = 30_000;
/** The checks run every five minutes on the server: no need to ask at each round. */
const CHECKS_EVERY = 4;
const AT_ONCE = 6;

const pulses = reactive(new Map<string, Pulse>());
const checkedAt = ref<number | null>(null);
let watching = 0;
let round = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const blank = (): Pulse => ({ status: null, checks: [], health: [], error: null, at: null, reading: false });
/** A server without the monitor, or a token that may not see it, is no problem of the server. */
const maybe = <T>(call: Promise<T>): Promise<T | null> => call.catch(() => null);

async function read(id: string, withChecks: boolean): Promise<void> {
  if (!pulses.has(id)) pulses.set(id, blank());
  const pulse = pulses.get(id) as Pulse;
  if (pulse.reading) return;
  pulse.reading = true;
  const api = serverApi(id);
  try {
    pulse.status = readStatus(await api.get("/status"));
    pulse.at = Date.now();
    pulse.error = null;
    if (withChecks || !pulse.checks.length) {
      const [monitor, health] = await Promise.all([maybe(api.get("/monitor")), maybe(api.get("/health"))]);
      pulse.checks = readChecks(monitor).checks;
      pulse.health = readHealth(health);
    }
  } catch (e) {
    pulse.error = toServerError(e).message;
  } finally {
    pulse.reading = false;
  }
}

async function readAll(servers: readonly Pick<Server, "id" | "paused">[], withChecks: boolean): Promise<void> {
  const waiting = servers.filter((s) => !s.paused).map((s) => s.id);
  const worker = async (): Promise<void> => {
    for (let id = waiting.shift(); id; id = waiting.shift()) await read(id, withChecks);
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, waiting.length) }, worker));
  checkedAt.value = Date.now();
}

export interface FleetRow {
  server: Server;
  pulse: Pulse;
  problems: Problem[];
  /** The newest Cipi among the servers, when this one runs an older one. */
  behind: string | null;
  /** 0 not answering, 1 broken, 2 wants a look, 3 fine, 4 paused. */
  rank: number;
}

/**
 * How every server is. While a page that uses it is open, each server is asked
 * every half a minute, a few at a time, and never with the window hidden.
 */
export function useFleet(): {
  rows: ComputedRef<FleetRow[]>;
  checkedAt: DeepReadonly<typeof checkedAt>;
  reading: ComputedRef<boolean>;
  newest: ComputedRef<string>;
  refresh: (id?: string) => Promise<void>;
} {
  const { servers } = useServers();
  const list = computed(() => servers.value as Server[]);

  const tick = async (withChecks: boolean): Promise<void> => {
    clearTimeout(timer);
    await readAll(list.value, withChecks);
    schedule();
  };
  const schedule = (): void => {
    clearTimeout(timer);
    if (watching < 1) return;
    timer = setTimeout(() => {
      if (document.visibilityState === "hidden") return;
      round += 1;
      void tick(round % CHECKS_EVERY === 0);
    }, EVERY_MS);
  };
  const seen = (): void => {
    if (document.visibilityState === "visible" && (checkedAt.value === null || Date.now() - checkedAt.value > EVERY_MS)) void tick(false);
    else if (document.visibilityState === "visible") schedule();
  };

  onMounted(() => {
    watching += 1;
    document.addEventListener("visibilitychange", seen);
    void tick(true);
  });
  onUnmounted(() => {
    watching -= 1;
    document.removeEventListener("visibilitychange", seen);
    if (watching < 1) clearTimeout(timer);
  });
  watch(
    () => list.value.map((s) => `${s.id}${s.paused}${s.url}`).join(),
    () => {
      if (watching > 0) void tick(true);
    },
  );

  const newest = computed(() => newestOf([...list.value.map((s) => s.cipi ?? ""), ...[...pulses.values()].map((p) => p.status?.cipi ?? "")]));
  const rows = computed(() =>
    list.value.map((server): FleetRow => {
      const pulse = pulses.get(server.id) ?? blank();
      const problems = pulse.error || server.paused ? [] : problemsOf(pulse.status, pulse.checks, pulse.health);
      const version = pulse.status?.cipi || server.cipi || "";
      const rank = server.paused ? 4 : pulse.error ? 0 : problems.some((p) => p.tone === "bad") ? 1 : problems.length ? 2 : 3;
      return { server, pulse, problems, behind: version && version !== newest.value ? newest.value : null, rank };
    }),
  );

  return {
    rows,
    checkedAt: readonly(checkedAt),
    reading: computed(() => [...pulses.values()].some((p) => p.reading)),
    newest,
    refresh: async (id) => (id ? read(id, true) : tick(true)),
  };
}

/** Test-only. */
export function resetFleet(): void {
  pulses.clear();
  checkedAt.value = null;
  round = 0;
}
