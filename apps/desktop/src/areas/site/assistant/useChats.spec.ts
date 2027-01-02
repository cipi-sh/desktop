import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Said, Turn } from "./api";

const api = vi.hoisted(() => ({
  startTurn: vi.fn(), tellRun: vi.fn(), letGo: vi.fn(), stopRun: vi.fn(), saveChat: vi.fn(), listChats: vi.fn(), readChat: vi.fn(), removeChat: vi.fn(), attachFile: vi.fn(),
}));
const files = vi.hoisted(() => ({ keepFiles: vi.fn(), keptChanges: vi.fn() }));
vi.mock("./api", () => api);
vi.mock("../api", () => files);

import { allowed, useChats, usual } from "./useChats";

let say: (said: Said) => void;
const line = (event: unknown): void => say({ event: "line", line: JSON.stringify(event) });
const settled = () => new Promise((r) => setTimeout(r));
let n = 0;

beforeEach(() => {
  for (const mock of [...Object.values(api), ...Object.values(files)]) mock.mockReset().mockResolvedValue(undefined);
  files.keepFiles.mockResolvedValue("a".repeat(40));
  files.keptChanges.mockResolvedValue([]);
  api.startTurn.mockImplementation((_: Turn, on: typeof say) => {
    say = on;
    return Promise.resolve("run");
  });
  allowed.value = {};
  usual.value = { agent: "claude", account: "claude", mode: "ask", models: {}, effort: null };
});
function store() {
  const s = useChats(`site${n++}`);
  s.settle({ root: "/s", context: "CTX", everyday: ["Bash(git status:*)"] });
  return s;
}

describe("a conversation", () => {
  it("goes on with the same session, and says what changed", async () => {
    const s = store();
    const chat = s.start();
    files.keptChanges.mockResolvedValue([{ path: "a", what: "added", added: 1, removed: 0, binary: false }]);
    await s.send(chat, "Write it");
    expect(api.startTurn.mock.calls[0]?.[0]).toMatchObject({ session: null, context: "CTX", mode: "ask", allowed: ["Bash(git status:*)"] });
    expect(api.tellRun).toHaveBeenCalledWith("run", expect.objectContaining({ type: "user" }));
    line({ type: "system", subtype: "init", session_id: "s1", slash_commands: ["compact"] });
    line({ type: "assistant", message: { content: [{ type: "text", text: "Done" }] } });
    line({ type: "result", is_error: false, session_id: "s1" });
    expect(api.letGo).toHaveBeenCalledWith("run");
    say({ event: "end", status: 0, complaint: "" });
    await settled();
    expect(chat).toMatchObject({ state: "idle", session: "s1", title: "Write it" });
    expect(chat.items.map((i) => i.kind)).toEqual(["user", "text", "changes"]);
    expect(s.chats.commands).toEqual(["compact"]);
    await s.send(chat, "And then");
    expect(api.startTurn.mock.calls[1]?.[0]).toMatchObject({ session: "s1", prompt: "And then" });
  });

  it("says once which MCP servers it goes without", async () => {
    const s = store();
    const chat = s.start();
    const turn = async (text: string) => {
      await s.send(chat, text);
      say({ event: "without", servers: [{ id: "1", name: "sentry", why: "Your sign-in to it is over." }] });
      line({ type: "system", subtype: "init", session_id: "s1", mcp_servers: [{ name: "tides", status: "failed" }, { name: "docs", status: "connected" }] });
      line({ type: "result", is_error: false });
      say({ event: "end", status: 0, complaint: "" });
      await settled();
    };
    await turn("One");
    await turn("Two");
    const notes = chat.items.flatMap((i) => (i.kind === "note" ? [i.text] : []));
    expect(notes).toEqual(["Without sentry. Your sign-in to it is over.", "Without tides. It did not start. Try it in the MCP servers to see why."]);
  });

  it("keeps what is written meanwhile for when it is done", async () => {
    const s = store();
    const chat = s.start();
    await s.send(chat, "One");
    await s.send(chat, "Two");
    await s.send(chat, "Three");
    expect(api.startTurn).toHaveBeenCalledTimes(1);
    expect(chat.next?.text).toBe("Two\n\nThree");
    line({ type: "result", is_error: false });
    say({ event: "end", status: 0, complaint: "" });
    await settled();
    expect(api.startTurn).toHaveBeenCalledTimes(2);
    expect(chat.next).toBeNull();
  });

  it("remembers what may always be done", async () => {
    const s = store();
    const chat = s.start();
    await s.send(chat, "Build");
    const rules = [{ type: "addRules", behavior: "allow", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "make:*" }] }];
    line({ type: "control_request", request_id: "r", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "make" }, tool_use_id: "t", permission_suggestions: rules } });
    expect(chat.state).toBe("waiting");
    await s.answer(chat, true, { always: true });
    expect(api.tellRun).toHaveBeenLastCalledWith("run", {
      type: "control_response",
      response: { subtype: "success", request_id: "r", response: { behavior: "allow", updatedInput: { command: "make" }, updatedPermissions: [{ ...rules[0], destination: "session" }] } },
    });
    expect(Object.values(allowed.value)).toEqual([["Bash(make:*)"]]);
    expect(chat.state).toBe("working");
  });

  it("tells another assistant what was said before it joined", async () => {
    const s = store();
    const chat = s.start();
    await s.send(chat, "Hello");
    line({ type: "assistant", message: { content: [{ type: "text", text: "Hi" }] } });
    line({ type: "result", is_error: false, session_id: "s1" });
    say({ event: "end", status: 0, complaint: "" });
    await settled();
    s.choose(chat, { agent: "codex", account: "codex" });
    await s.send(chat, "Go on");
    const turn = api.startTurn.mock.calls[1]?.[0] as Turn;
    expect(turn.session).toBeNull();
    expect(turn.prompt).toContain("Me: Hello\n\nAssistant: Hi");
    expect(turn.prompt.endsWith("Go on")).toBe(true);
  });

  it("says why it did not start, and why it broke", async () => {
    const s = store();
    const chat = s.start();
    api.startTurn.mockRejectedValueOnce({ message: "This assistant is not installed on this computer." });
    await s.send(chat, "Hello");
    await settled();
    expect(chat.state).toBe("failed");
    await s.send(chat, "Again");
    say({ event: "end", status: 1, complaint: "WARNING: x\nboom" });
    expect(chat.items.filter((i) => i.kind === "note").map((i) => "text" in i && i.text)).toEqual(["This assistant is not installed on this computer.", "boom"]);
  });

  it("stops without calling it a failure", async () => {
    const s = store();
    const chat = s.start();
    await s.send(chat, "Hello");
    await s.stop(chat);
    expect(api.tellRun).toHaveBeenLastCalledWith("run", expect.objectContaining({ request: { subtype: "interrupt" } }));
    say({ event: "end", status: 143, complaint: "killed" });
    await settled();
    expect(chat.state).toBe("idle");
  });
});

describe("a model of this computer", () => {
  it("has a model and a memory of its own, and no autopilot", () => {
    const s = store();
    const chat = s.start();
    s.choose(chat, { model: "sonnet", mode: "auto" });
    chat.session = "s1";
    s.choose(chat, { account: "claude-local" });
    // Its session is with the other sign-in, and its model is not here.
    expect(chat).toMatchObject({ account: "claude-local", model: null, session: null, mode: "edit" });
    s.choose(chat, { model: "gpt-oss:20b" });
    s.choose(chat, { account: "claude" });
    expect(chat.model).toBe("sonnet");
    s.choose(chat, { account: "claude-local" });
    expect(chat.model).toBe("gpt-oss:20b");
  });

  it("is where the next conversation starts", () => {
    const s = store();
    s.choose(s.start(), { account: "claude-local", model: "gpt-oss:20b" });
    expect(s.start()).toMatchObject({ account: "claude-local", model: "gpt-oss:20b" });
  });
});
