import { computed, inject, provide, reactive, ref, type ComputedRef, type InjectionKey, type Ref } from "vue";

import { invalidate, useResource, type ResourceHandle } from "@/composables/useResource";
import { useToast } from "@/composables/useToast";

import { serverApi, toServerError, type Reply, type Server, type ServerApi, type ServerError } from "./api";
import { useJobs, type Job } from "./jobs/useJobs";
import { confirm, type Question } from "./ui/confirm";
import { useServers } from "./useServers";

/** The server a page is about. `ServerView` provides it to every page below. */
export interface ServerContext {
  readonly id: string;
  server: ComputedRef<Server | null>;
  api: ServerApi;
}

const KEY: InjectionKey<ServerContext> = Symbol("server");

export function provideServer(id: string): ServerContext {
  const { byId } = useServers();
  const context: ServerContext = { id, server: computed(() => byId(id)), api: serverApi(id) };
  provide(KEY, context);
  return context;
}

export function useServer(): ServerContext {
  const context = inject(KEY, null);
  if (!context) throw new Error("useServer() outside a server's page");
  return context;
}

/** The cache key of something read from a server. */
export const dataKey = (server: string, name: string): string => `servers/${server}/${name}`;

/**
 * Something read from the server, kept between visits: a page opens on what
 * it last showed and asks again behind it. `name` identifies what is read,
 * e.g. `apps` or `apps/shop/env`, and is what `refresh` in {@link useActions}
 * names. The error is always a {@link ServerError}.
 */
export function useServerData<T>(
  name: string,
  fetcher: (api: ServerApi) => Promise<T>,
  options: { immediate?: boolean } = {},
): ResourceHandle<T> {
  const { id, api } = useServer();
  return useResource(
    dataKey(id, name),
    async () => {
      try {
        return await fetcher(api);
      } catch (e) {
        throw toServerError(e);
      }
    },
    options,
  );
}

/** The refusals of a form: one line for the whole, and one per field. */
export interface FormErrors {
  message: Ref<string | null>;
  fields: Ref<Record<string, string>>;
  set: (error: ServerError) => void;
  clear: () => void;
}

/** `known` are the fields the form shows; what is refused about any other goes
 *  in the line above the buttons, so that nothing is refused in silence. */
export function useFormErrors(known: readonly string[] = []): FormErrors {
  const message = ref<string | null>(null);
  const fields = ref<Record<string, string>>({});
  return {
    message,
    fields,
    set(error) {
      const entries = Object.entries(error.errors)
        .map(([name, lines]) => [name.replace(/\.\d+$/, ""), Array.isArray(lines) ? (lines[0] ?? "") : String(lines)] as const)
        .filter(([, line]) => line !== "");
      fields.value = Object.fromEntries(entries.filter(([name]) => known.includes(name)));
      const others = entries.filter(([name]) => !known.includes(name)).map(([, line]) => line);
      message.value = others.length ? others.join(" ") : Object.keys(fields.value).length ? null : error.message;
    },
    clear() {
      message.value = null;
      fields.value = {};
    },
  };
}

export interface ActionOptions {
  /** What it does, for the job's name and for the error: "Restart nginx". */
  label: string;
  /** Asked first, when it is worth a question. */
  confirm?: Question;
  /** The toast of a good end. Without one, the change on the page is enough. */
  done?: string;
  /** What to read again when it ends; the names given to {@link useServerData}. */
  refresh?: readonly string[];
  /** Open the job's window at once. */
  show?: boolean;
  /** Where to write a refusal; a toast without it. */
  form?: FormErrors;
  /** Runs once the server accepted it, before a job ends: close the dialog. */
  accepted?: (reply: Reply) => void;
  /** Runs at a good end, after the job when there is one. */
  after?: (reply: Reply, job: Job | null) => void;
}

const busy = reactive(new Map<string, number>());

export interface Actions {
  /**
   * Makes a change: marks `key` as busy until it ends (the job included),
   * follows the job if there is one, says how it went and reads again what it
   * changed. Resolves when the server has accepted it: true, or false when it
   * refused, with the reason already shown.
   */
  run: (key: string, call: (api: ServerApi) => Promise<Reply<unknown>>, options: ActionOptions) => Promise<boolean>;
  isBusy: (key: string) => boolean;
  /** Reads again, now. */
  refresh: (...names: string[]) => Promise<void>;
}

export function useActions(context: { id: string; api: ServerApi } = useServer()): Actions {
  const { id, api } = context;
  const toast = useToast();
  const jobs = useJobs();
  const at = (key: string): string => `${id}/${key}`;
  const mark = (key: string, by: number): void => {
    const next = (busy.get(at(key)) ?? 0) + by;
    if (next > 0) busy.set(at(key), next);
    else busy.delete(at(key));
  };
  const refresh = async (...names: string[]): Promise<void> => {
    await Promise.all(names.map((name) => invalidate(dataKey(id, name))));
  };

  async function run(key: string, call: (api: ServerApi) => Promise<Reply<unknown>>, options: ActionOptions): Promise<boolean> {
    if (options.confirm && !(await confirm(options.confirm))) return false;
    mark(key, 1);
    options.form?.clear();
    let reply: Reply;
    try {
      reply = ((await call(api)) ?? {}) as Reply;
    } catch (e) {
      mark(key, -1);
      const error = toServerError(e);
      if (options.form) options.form.set(error);
      else toast.error(`${options.label}: failed`, error.message);
      return false;
    }
    options.accepted?.(reply);
    const settle = async (job: Job | null): Promise<void> => {
      await refresh(...(options.refresh ?? []));
      mark(key, -1);
      if (job && job.state !== "done") return;
      if (!job && options.done) toast.success(options.done);
      options.after?.(reply, job);
    };
    const following = jobs.follow(id, reply, { label: options.label, done: options.done, show: options.show });
    if (reply.job_id) void following.then(settle);
    else await following.then(settle);
    return true;
  }

  return { run, isBusy: (key) => busy.has(at(key)), refresh };
}
