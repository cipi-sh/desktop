/** The typed client of `api_*`. */
import { call } from "@/ipc/client";

import type { Exchange as Answer } from "@/areas/toolbox/api";

export interface Sent {
  name: string;
  value: string;
  file: string | null;
}
export interface Ask {
  url: string;
  method: string;
  headers: [string, string][];
  body: string | null;
  form: Sent[];
  file: string | null;
  follow: boolean;
  insecure: boolean;
  timeout: number | null;
  binary: boolean;
  /** Keep a very long answer whole. */
  large?: boolean;
}
export interface Exchange extends Answer {
  /** In Base64, when it is not text. */
  binary: string | null;
}

export const send = (id: string, ask: Ask): Promise<Exchange> => call("api_send", { id, ask });
export const stop = (id: string): Promise<void> => call("api_stop", { id });
export const load = (): Promise<{ workspace: unknown; secrets: Record<string, string>; locked: string | null }> => call("api_load");
export const save = (workspace: unknown, secrets: Record<string, string> | null): Promise<void> => call("api_save", { workspace, secrets });
export const readFile = (path: string): Promise<string> => call("api_read_file", { path });
export const writeFile = (path: string, text: string, base64 = false): Promise<void> => call("api_write_file", { path, text, base64 });
