import { computed, ref, watch, type ComputedRef, type Ref } from "vue";

import { toServerError, type ServerApi, type ServerError } from "../../../api";
import { useActions, useServer, useServerData } from "../../../useServer";
import { useApp } from "../useApp";
import { changesOf, countOf, dump, parse, replay, type Changes, type Parsed } from "./text";

/** The file of an app. `raw` is false on a server that only lists variables:
 *  there the text is made of them, and its comments stay unseen. */
export interface EnvFile {
  text: string;
  raw: boolean;
}

/** Half-made changes outlive a look at another section, but not the app: they
 *  hold secrets, so they are never written to disk. */
const drafts = new Map<string, { base: string; text: string }>();

async function read(api: ServerApi, path: (...parts: string[]) => string): Promise<EnvFile> {
  try {
    return { text: (await api.get<{ text?: string }>(path("env", "raw"))).text ?? "", raw: true };
  } catch (e) {
    const error = toServerError(e);
    if (!error.unsupported && error.status !== 501 && error.status !== 404) throw e;
    return { text: dump((await api.get<{ vars?: Record<string, unknown> }>(path("env"))).vars ?? {}), raw: false };
  }
}

export interface Env {
  file: ReturnType<typeof useServerData<EnvFile>>;
  /** What the editor holds. */
  text: Ref<string>;
  base: Ref<string>;
  parsed: ComputedRef<Parsed>;
  changes: ComputedRef<Changes>;
  count: ComputedRef<number>;
  discard: () => void;
  save: () => Promise<"saved" | "moved" | "failed">;
  problem: Ref<string | null>;
  saving: ComputedRef<boolean>;
}

export function useEnv(): Env {
  const { id, api } = useServer();
  const { name, path, data } = useApp();
  const { run, isBusy } = useActions();
  const at = `${id}/${name}`;
  const file = useServerData<EnvFile>(data("env"), (api) => read(api, path));
  const text = ref("");
  const base = ref("");
  const problem = ref<string | null>(null);

  const kept = drafts.get(at);
  if (kept) {
    base.value = kept.base;
    text.value = kept.text;
  }
  watch(
    () => file.data.value?.text,
    (now) => {
      // A file read again does not take away what is being typed.
      if (now === undefined || text.value !== base.value) return;
      base.value = text.value = now;
    },
    { immediate: true },
  );
  watch([text, base], () => {
    if (text.value === base.value) drafts.delete(at);
    else drafts.set(at, { base: base.value, text: text.value });
  });

  const changes = computed(() => changesOf(base.value, text.value));
  const discard = (): void => {
    base.value = text.value = file.data.value?.text ?? base.value;
    problem.value = null;
  };
  const start = (next: string): void => {
    base.value = text.value = next;
    file.mutate((now) => ({ raw: now?.raw ?? true, text: next }));
  };

  const form = { message: problem, fields: ref({}), set: (error: ServerError) => void (problem.value = Object.values(error.errors).flat()[0] ?? error.message), clear: () => void (problem.value = null) };

  async function save(): Promise<"saved" | "moved" | "failed"> {
    const next = text.value;
    const options = { label: `Save the .env of ${name}`, done: "The .env is saved", form };
    if (file.data.value?.raw) {
      // The whole file is written, so somebody else's change in between would
      // be lost: look first, and bring ours over to what is there now.
      try {
        const there = (await read(api, path)).text;
        if (there !== base.value) {
          const { list } = changes.value;
          base.value = there;
          text.value = replay(there, list);
          return "moved";
        }
      } catch (e) {
        form.set(toServerError(e));
        return "failed";
      }
      return (await run("env", (api) => api.put(path("env", "raw"), { text: next }), { ...options, after: (reply) => start((reply.data as { text?: string } | undefined)?.text ?? next) })) ? "saved" : "failed";
    }
    const { list, order } = changes.value;
    const body: Record<string, unknown> = {
      set: Object.fromEntries(list.filter(({ kind }) => kind !== "removed").map(({ key, to }) => [key, to ?? ""])),
      unset: list.filter(({ kind }) => kind === "removed").map(({ key }) => key),
    };
    if (order) body.order = [...new Set(parse(next).entries.map(({ key }) => key))];
    return (await run("env", (api) => api.put(path("env"), body), { ...options, after: (reply) => start(dump((reply.data as { vars?: Record<string, unknown> } | undefined)?.vars ?? {})) })) ? "saved" : "failed";
  }

  return { file, text, base, parsed: computed(() => parse(text.value)), changes, count: computed(() => countOf(changes.value)), discard, save, problem, saving: computed(() => isBusy("env")) };
}
