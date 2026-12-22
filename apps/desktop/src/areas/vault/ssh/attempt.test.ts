import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/ipc/client";

import { sshAnswer, sshCancel, sshTrustHost, type HostKey, type SshEvent } from "./api";
import { useAttempt } from "./attempt";

vi.mock("./api", () => ({
  sshAnswer: vi.fn(async () => {}),
  sshCancel: vi.fn(async () => {}),
  sshTrustHost: vi.fn(async () => {}),
}));

const key: HostKey = { host: "web", port: 22, algorithm: "ssh-ed25519", fingerprint: "SHA256:a" };
const reaching = (host: string): SshEvent => ({ event: "stage", stage: "reaching", host, port: 22, via: null });
const recognised: SshEvent = {
  event: "stage",
  stage: "recognised",
  key,
  known: { algorithm: "ssh-ed25519", fingerprint: "SHA256:a", revoked: false, source: { kind: "cipi" } },
};
const signingIn: SshEvent = { event: "stage", stage: "signing_in", host: "web", username: "cipi", method: "publickey" };

beforeEach(() => vi.clearAllMocks());

describe("useAttempt", () => {
  it("follows every server on the way", async () => {
    const { attempt, start } = useAttempt(async (_id, say) => {
      for (const event of [reaching("gate"), recognised, signingIn]) say(event);
      say({ event: "stage", stage: "signed_in", host: "gate" });
      say(reaching("web"));
      return "session";
    });
    expect(await start()).toBe("session");
    expect(attempt.state).toBe("done");
    expect(attempt.hops.map((h) => h.host)).toEqual(["gate", "web"]);
    expect(attempt.hops[0].steps.map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(attempt.hops[0].steps[2].detail).toBe("as cipi with a key");
    expect(attempt.hops[1].steps.map((s) => s.state)).toEqual(["active", "waiting", "waiting"]);
  });

  it("marks where it stopped", async () => {
    const { attempt, start } = useAttempt(async (_id, say) => {
      say(reaching("web"));
      throw new IpcError("web refuses connections", "refused");
    });
    expect(await start()).toBeNull();
    expect(attempt.state).toBe("failed");
    expect(attempt.problem?.code).toBe("refused");
    expect(attempt.hops[0].steps[0].state).toBe("failed");
  });

  it("asks about an unknown key, saves it, and starts again", async () => {
    let known = false;
    const { attempt, start, trust } = useAttempt(async (_id, say) => {
      say(reaching("web"));
      if (known) return "session";
      say({ event: "host_key", key, known: null, problem: "unknown" });
      throw new IpcError("nobody has accepted this key", "host_key_unknown");
    });
    expect(await start()).toBeNull();
    expect(attempt.hostKey?.problem).toBe("unknown");
    expect(attempt.hops[0].steps[1].state).toBe("active");
    known = true;
    expect(await trust()).toBe("session");
    expect(sshTrustHost).toHaveBeenCalledWith(key);
    expect(attempt.hostKey).toBeNull();
  });

  it("does not start again when the key could not be saved", async () => {
    const work = vi.fn(async (_id: string, say: (event: SshEvent) => void) => {
      say({ event: "host_key", key, known: null, problem: "unknown" });
      throw new IpcError("unknown", "host_key_unknown");
    });
    const { attempt, start, trust } = useAttempt(work);
    await start();
    vi.mocked(sshTrustHost).mockRejectedValueOnce(new IpcError("The vault is locked", "locked"));
    expect(await trust()).toBeNull();
    expect(work).toHaveBeenCalledTimes(1);
    expect(attempt.problem?.code).toBe("locked");
  });

  it("passes answers on under the same id", async () => {
    let id = "";
    let finish: (value: string) => void = () => {};
    const { attempt, start, answer } = useAttempt<string>((attemptId, say) => {
      id = attemptId;
      say({ event: "question", question: { host: "web", title: "", instructions: "", prompts: [] } });
      return new Promise((resolve) => (finish = resolve));
    });
    const result = start();
    expect(attempt.question).not.toBeNull();
    answer(["secret"]);
    expect(attempt.question).toBeNull();
    expect(sshAnswer).toHaveBeenCalledWith(id, ["secret"]);
    finish("session");
    expect(await result).toBe("session");
  });

  it("forgets an attempt overtaken by a new one", async () => {
    const waiting: ((value: string) => void)[] = [];
    const { attempt, start } = useAttempt<string>((_id, say) => {
      say(reaching(`try-${waiting.length}`));
      return new Promise((resolve) => waiting.push(resolve));
    });
    const first = start();
    const second = start();
    expect(sshCancel).toHaveBeenCalledTimes(1);
    waiting[0]("old");
    expect(await first).toBeNull();
    expect(attempt.state).toBe("running");
    waiting[1]("new");
    expect(await second).toBe("new");
    expect(attempt.hops.map((h) => h.host)).toEqual(["try-1"]);
  });
});
