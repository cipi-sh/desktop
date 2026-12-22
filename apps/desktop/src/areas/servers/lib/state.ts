import type { Server } from "../api";
import type { Tone } from "../ui/Status.vue";
import { ago } from "./format";

/** How a server is, as far as the app knows without asking it again. */
export function serverState(server: Pick<Server, "paused" | "last_error" | "last_seen">): { tone: Tone; word: string } {
  if (server.paused) return { tone: "idle", word: "Paused" };
  if (server.last_error) return { tone: "bad", word: "Not answering" };
  if (server.last_seen === null) return { tone: "idle", word: "Not checked yet" };
  return { tone: "ok", word: `Answered ${ago(server.last_seen)}` };
}
