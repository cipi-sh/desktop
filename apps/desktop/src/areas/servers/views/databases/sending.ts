import { listen } from "@tauri-apps/api/event";
import { reactive } from "vue";

import { cancelUpload, uploadDump } from "../../api";

/** A dump on its way to a server. It goes on while one is on other pages. */
export interface Sending {
  id: string;
  server: string;
  database: string;
  file: string;
  sent: number;
  total: number;
  stopping: boolean;
}
export const sending = reactive(new Map<string, Sending>());
let listening: Promise<unknown> | null = null;

export async function sendDump(server: string, database: string, dump: { path: string; name: string; size: number }): Promise<string> {
  listening ??= listen<{ upload: string; sent: number; total: number }>("servers-upload-progress", ({ payload }) => {
    const one = sending.get(payload.upload);
    if (one) Object.assign(one, { sent: payload.sent, total: payload.total });
  }).catch(() => null);
  await listening;
  const id = crypto.randomUUID();
  sending.set(id, { id, server, database, file: dump.name, sent: 0, total: dump.size, stopping: false });
  try {
    return await uploadDump(server, dump.path, id);
  } finally {
    sending.delete(id);
  }
}

export async function stopSending(one: Sending): Promise<void> {
  one.stopping = true;
  await cancelUpload(one.id).catch(() => (one.stopping = false));
}
