/**
 * The typed client of the servers area: `src-tauri/src/areas/servers.rs`, the
 * list of servers of `crates/cipi-remote`, and the API of each server through
 * one passthrough. No token ever comes here; a server is named by its `id`.
 */
import { invoke } from "@tauri-apps/api/core";

import { IpcError } from "@/ipc/client";

/** A server the app knows. */
export interface Server {
  /** Stable across renames; what routes and calls use. */
  id: string;
  name: string;
  /** `https://host`, without `/api`. */
  url: string;
  production: boolean;
  /** Kept in the list, never called. */
  paused: boolean;
  /** Its profile was already in cipi-cli. */
  from_cli: boolean;
  ip: string | null;
  hostname: string | null;
  /** The Cipi version it last said it runs. */
  cipi: string | null;
  /** The client id of a Cloudflare Access service token, when it needs one. */
  access_client_id: string | null;
  /** Unix seconds of its last good answer. */
  last_seen: number | null;
  /** Why the last call failed, when it was the connection's fault. */
  last_error: string | null;
}

/** What the form of a server holds. An empty secret keeps the stored one. */
export interface Draft {
  name: string;
  url: string;
  token: string;
  production: boolean;
  access_client_id: string;
  access_client_secret: string;
}

/** A cipi-cli profile the app does not have yet. */
export interface Importable {
  name: string;
  url: string;
  /** Why it cannot be imported, when it cannot. */
  problem: string | null;
}

export interface Dump {
  path: string;
  name: string;
  size: number;
}

export type ServerErrorCode =
  | "unreachable"
  | "tls"
  | "timeout"
  | "unauthorized"
  | "forbidden"
  | "ip_not_allowed"
  | "not_found"
  | "conflict"
  | "invalid"
  | "needs_newer_cipi"
  | "rate_limited"
  | "not_cipi"
  | "server"
  | "cancelled"
  | "local";

/**
 * Why a server did not do what it was asked. `message` is ready to show; it is
 * the server's own when it gave one. `errors` holds the refused fields.
 */
export class ServerError extends IpcError {
  /** `unreachable` is about the local daemon, which has no part in this. */
  override readonly unreachable: boolean = false;
  readonly status: number | null;
  readonly errors: Record<string, string[]>;

  constructor(message: string, code: ServerErrorCode | string = "server", status: number | null = null, errors: Record<string, string[]> = {}) {
    super(message, code);
    this.name = "ServerError";
    this.status = status;
    this.errors = errors;
  }

  /** The connection failed rather than the request: worth trying again. */
  get connection(): boolean {
    return ["unreachable", "tls", "timeout"].includes(this.code);
  }

  /** The server cannot do this at all: an older Cipi, or a token without the ability. */
  get unsupported(): boolean {
    return this.code === "needs_newer_cipi" || this.code === "not_found" || this.code === "forbidden";
  }
}

export function toServerError(e: unknown): ServerError {
  if (e instanceof ServerError) return e;
  if (e && typeof e === "object") {
    const wire = e as { message?: unknown; code?: unknown; status?: unknown; errors?: unknown };
    if (typeof wire.message === "string") {
      return new ServerError(
        wire.message,
        typeof wire.code === "string" ? wire.code : "server",
        typeof wire.status === "number" ? wire.status : null,
        wire.errors && typeof wire.errors === "object" ? (wire.errors as Record<string, string[]>) : {},
      );
    }
  }
  return new ServerError(typeof e === "string" ? e : String(e), "local");
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toServerError(e);
  }
}

// The list of servers.

export const listServers = (): Promise<Server[]> => call("servers_list");
export const addServer = (draft: Draft): Promise<Server> => call("servers_add", { draft });
/** Connects the server of the Cipi link that is open. Its token is in the app's
 *  hands, and only its name comes from here. */
export const addLinkedServer = (name: string, production: boolean, unchecked: boolean): Promise<Server> =>
  call("servers_add_linked", { name, production, unchecked });
export const editServer = (id: string, draft: Draft): Promise<Server> => call("servers_edit", { id, draft });
/** `keepProfile` leaves the token and the profile where cipi-cli reads them. */
export const removeServer = (id: string, keepProfile: boolean): Promise<void> => call("servers_remove", { id, keepProfile });
export const reorderServers = (ids: string[]): Promise<void> => call("servers_reorder", { ids });
export const pauseServer = (id: string, paused: boolean): Promise<void> => call("servers_pause", { id, paused });
export const importableServers = (): Promise<Importable[]> => call("servers_importable");
export const importServers = (names: string[]): Promise<Server[]> => call("servers_import", { names });

/** Asks a server how it is before saving it. `id` when it is an edit of one. */
export async function testServer(draft: Draft, id?: string): Promise<StatusReply> {
  const reply = await call<Reply<StatusReply>>("servers_test", { id: id ?? null, draft });
  return reply.data ?? {};
}

/** What `GET /status` says. Everything is optional: older servers say less. */
export interface StatusReply {
  hostname?: string;
  ip?: string;
  system?: Record<string, unknown>;
  [key: string]: unknown;
}

// The API of one server.

/** A change's answer. Work that takes long carries a `job_id` to follow. */
export interface Reply<T = Record<string, unknown>> {
  data?: T;
  message?: string;
  job_id?: string;
  status?: string;
  [key: string]: unknown;
}

export type Query = Record<string, string | number | boolean | null | undefined | string[]>;

export interface CallOptions {
  query?: Query;
  /** Seconds, 1 to 900. The usual time suits the path. */
  timeout?: number;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function request<T>(server: string, method: Method, path: string, body: unknown, options: CallOptions): Promise<T> {
  return call<T>("servers_request", {
    server,
    method,
    path,
    query: options.query ?? null,
    body: body ?? null,
    timeout: options.timeout ?? null,
  });
}

export interface ServerApi {
  readonly server: string;
  /** The `data` of the answer, or the whole of it when it has none. */
  get<T>(path: string, options?: CallOptions): Promise<T>;
  /** The answer as it is, for the ones with something beside `data`. */
  raw<T>(path: string, options?: CallOptions): Promise<T>;
  post<T = Record<string, unknown>>(path: string, body?: unknown, options?: CallOptions): Promise<Reply<T>>;
  put<T = Record<string, unknown>>(path: string, body?: unknown, options?: CallOptions): Promise<Reply<T>>;
  patch<T = Record<string, unknown>>(path: string, body?: unknown, options?: CallOptions): Promise<Reply<T>>;
  delete<T = Record<string, unknown>>(path: string, options?: CallOptions & { body?: unknown }): Promise<Reply<T>>;
}

/** What a change was answered with, in its `data` or as it is. */
export const answerOf = <T>(reply: Reply<unknown>): T => (reply.data ?? reply) as T;

/** The API of one server. Paths are under its `/api`, e.g. `/apps/shop`. */
export function serverApi(server: string): ServerApi {
  const change =
    (method: Method) =>
    <T>(path: string, body?: unknown, options: CallOptions = {}) =>
      request<Reply<T>>(server, method, path, body, options);
  return {
    server,
    async get<T>(path: string, options: CallOptions = {}) {
      const reply = await request<unknown>(server, "GET", path, null, options);
      return (reply && typeof reply === "object" && !Array.isArray(reply) && "data" in reply ? (reply as { data: T }).data : reply) as T;
    },
    raw: (path, options = {}) => request(server, "GET", path, null, options),
    post: change("POST"),
    put: change("PUT"),
    patch: change("PATCH"),
    delete: <T>(path: string, options: CallOptions & { body?: unknown } = {}) =>
      request<Reply<T>>(server, "DELETE", path, options.body, options),
  };
}

/** One segment of a path: what a person named may hold anything. */
export const segment = (value: string | number): string => encodeURIComponent(String(value));

// Files.

export const dumpInfo = (path: string): Promise<Dump> => call("servers_dump_info", { path });
/** Sends a database dump in pieces; the answer is the `upload_id` to restore from. */
export const uploadDump = (server: string, path: string, upload: string): Promise<string> =>
  call("servers_upload_dump", { server, path, upload });
export const cancelUpload = (upload: string): Promise<void> => call("servers_cancel_upload", { upload });
/** Asks where, then saves an answer as a file. Null when the person changed their mind. */
export const downloadFrom = (server: string, path: string, name: string, query?: Query): Promise<string | null> =>
  call("servers_download", { server, path, query: query ?? null, name });
export const saveText = (name: string, text: string): Promise<string | null> => call("servers_save_text", { name, text });
