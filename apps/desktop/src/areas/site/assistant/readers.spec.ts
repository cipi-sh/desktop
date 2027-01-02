import { beforeEach, describe, expect, it } from "vitest";

import { renderMarkdown } from "@/components/markdown/render";

import { claudeTool, forNow, readClaude, rulesIn } from "./claude";
import { readCodex, sidesOf } from "./codex";
import { readCursor } from "./cursor";
import { cut, type Chat, type Json } from "./items";

const ROOT = "/Users/dev/Sites/shop";
let chat: Chat;
beforeEach(() => {
  chat = {
    id: "c", title: "", agent: "claude", account: "claude", mode: "ask", model: null, effort: null, session: null,
    items: [{ kind: "user", id: "u", text: "hi", files: [], moment: null }],
    changed: 0, state: "working", ask: null, next: null, memory: null, cost: 0,
  };
});
const shown = () => chat.items.slice(1).map((i) => (i.kind === "tool" ? `${i.tool}:${i.title}:${i.state}` : "text" in i ? `${i.kind}:${i.text}` : i.kind));

describe("Claude Code", () => {
  const all = (...events: Json[]) => events.map((e) => readClaude(chat, e, ROOT));
  const delta = (text: string): Json => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } }, parent_tool_use_id: null });
  const says = (...content: Json[]): Json => ({ type: "assistant", message: { content, usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 } }, parent_tool_use_id: null });

  it("writes the text once, as it comes and then whole", () => {
    all(delta("I wr"), delta("ite"), says({ type: "text", text: "I write it." }), delta("Next"));
    expect(shown()).toEqual(["text:I write it.", "text:Next"]);
    expect(chat.memory?.used).toBe(105);
  });

  it("asks before it writes, and shows what it did", () => {
    const input = { file_path: `${ROOT}/a.txt`, content: "new\n" };
    all(says({ type: "tool_use", id: "t1", name: "Write", input }), {
      type: "control_request", request_id: "r1",
      request: { subtype: "can_use_tool", tool_name: "Write", input, tool_use_id: "t1", permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] },
    });
    expect(chat.state).toBe("waiting");
    expect(chat.ask).toMatchObject({ request: "r1", tool: "Write", questions: null });
    expect(shown()).toEqual(["write:a.txt:waiting"]);
    all({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] }, tool_use_result: { originalFile: "old\n" } });
    expect(shown()).toEqual(["write:a.txt:done"]);
    expect(chat.items[1]).toMatchObject({ change: { before: "old\n", after: "new\n" }, output: "ok" });
  });

  it("asks questions with their choices", () => {
    const questions = [{ question: "Which colour?", header: "Colour", multiSelect: false, options: [{ label: "Red", description: "r" }] }];
    all({ type: "control_request", request_id: "r", request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: { questions }, tool_use_id: "t" } });
    expect(chat.ask?.questions).toEqual(questions);
    expect(shown()).toEqual([]);
  });

  it("counts the steps of an assistant it sent, without their words", () => {
    all(
      says({ type: "tool_use", id: "t", name: "Task", input: { description: "Look around", subagent_type: "Explore" } }),
      { type: "assistant", parent_tool_use_id: "t", message: { content: [{ type: "tool_use", id: "x", name: "Read", input: {} }, { type: "text", text: "hm" }] } },
    );
    expect(shown()).toEqual(["agent:Look around:running"]);
    expect(chat.items[1]).toMatchObject({ steps: 1 });
  });

  it("ends, and says why when it did not go well", () => {
    expect(all({ type: "result", is_error: false, session_id: "s", total_cost_usd: 0.5, modelUsage: { m: { contextWindow: 1000 } } })).toEqual([true]);
    expect(chat).toMatchObject({ session: "s", cost: 0.5, state: "working" });
    all(says({ type: "text", text: "Not logged in · Please run /login" }), { type: "result", is_error: true, result: "Not logged in · Please run /login" });
    expect(chat.state).toBe("failed");
    expect(chat.items[chat.items.length - 1]).toMatchObject({ kind: "note", tone: "bad", signIn: true });
    expect(shown()).toHaveLength(1);
  });

  it("keeps its list of things to do in one place", () => {
    const list = (status: string) => says({ type: "tool_use", id: status, name: "TodoWrite", input: { todos: [{ content: "One", status }] } });
    all(list("in_progress"), list("completed"));
    expect(chat.items.slice(1)).toMatchObject([{ kind: "todo", list: [{ text: "One", state: "done" }] }]);
  });

  it("turns what it suggests into rules, for this conversation only", () => {
    const suggestions = [{ type: "addRules", behavior: "allow", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "npm run build:*" }, { toolName: "WebSearch" }] }];
    expect(rulesIn(suggestions)).toEqual(["Bash(npm run build:*)", "WebSearch"]);
    expect(forNow(suggestions)[0]).toMatchObject({ destination: "session" });
  });

  it("names tools it does not know", () => {
    expect(claudeTool("1", "mcp__github__create_issue", { title: "Bug" }, ROOT)).toMatchObject({ tool: "other", title: "github: create_issue", detail: "Bug" });
  });
});

describe("Codex", () => {
  const all = (...events: Json[]) => events.map((e) => readCodex(chat, e, ROOT));

  it("shows commands, changes and the answer", () => {
    const command = { id: "i0", type: "command_execution", command: "/bin/zsh -lc 'npm test'", status: "in_progress" };
    const over = all(
      { type: "thread.started", thread_id: "th" },
      { type: "item.started", item: command },
      { type: "item.completed", item: { ...command, status: "completed", aggregated_output: "ok", exit_code: 0 } },
      { type: "item.completed", item: { id: "i1", type: "file_change", status: "completed", changes: [{ path: `${ROOT}/a.php`, kind: { type: "update" }, diff: "@@ -1 +1 @@\n-a\n+b\n" }] } },
      { type: "item.completed", item: { id: "i2", type: "agent_message", text: "Done." } },
      { type: "turn.completed", usage: { input_tokens: 5, output_tokens: 1 } },
    );
    expect(over[over.length - 1]).toBe(true);
    expect(chat.session).toBe("th");
    expect(shown()).toEqual(["run:npm test:done", "edit:a.php:done", "text:Done."]);
    expect(chat.items[2]).toMatchObject({ change: { before: "a\n", after: "b\n" } });
  });

  it("says what went wrong", () => {
    expect(all({ type: "turn.failed", error: { message: "usage limit" } })).toEqual([true]);
    expect(chat.state).toBe("failed");
  });

  it("reads a diff with more than one piece", () => {
    expect(sidesOf("@@ -1 +1 @@\n a\n-b\n@@ -9 +9 @@\n+c")).toEqual({ before: "a\nb\n⋯", after: "a\n⋯\nc" });
  });
});

describe("Cursor", () => {
  const all = (...events: Json[]) => events.map((e) => readCursor(chat, e, ROOT));
  const says = (text: string, more: Json = {}): Json => ({ type: "assistant", message: { content: [{ type: "text", text }] }, session_id: "s", ...more });

  it("leaves out what it says twice", () => {
    all(
      says("I ", { timestamp_ms: 1 }), says("look", { timestamp_ms: 2 }), says("I look", { timestamp_ms: 3, model_call_id: "m" }),
      { type: "tool_call", subtype: "started", call_id: "c", tool_call: { readToolCall: { args: { path: `${ROOT}/a.php` } } } },
      { type: "tool_call", subtype: "completed", call_id: "c", tool_call: { readToolCall: { args: { path: `${ROOT}/a.php` }, result: { success: { content: "x" } } } } },
      says("Fine.", { timestamp_ms: 4 }), says("I lookFine."),
    );
    expect(all({ type: "result", subtype: "success", is_error: false, result: "Fine." })).toEqual([true]);
    expect(shown()).toEqual(["text:I look", "read:a.php:done", "text:Fine."]);
    expect(chat.session).toBe("s");
  });

  it("shows a command that failed", () => {
    all({ type: "tool_call", subtype: "completed", call_id: "c", tool_call: { shellToolCall: { args: { command: "false" }, result: { success: { exitCode: 1, stderr: "no" } } } } });
    expect(shown()).toEqual(["run:false:failed"]);
    expect(chat.items[1]).toMatchObject({ output: "no" });
  });
});

describe("what is shown of it", () => {
  it("cuts a long output in the middle", () => {
    expect(cut("a".repeat(30_000))).toContain("10,000 characters left out");
  });
  it("keeps Markdown from doing anything", () => {
    const html = renderMarkdown("**b** <img src=x onerror=alert(1)> [a](javascript:alert(1)) <script>1</script>\n\n![p](https://x.test/p.png)");
    expect(html).toContain("<strong>b</strong>");
    expect(html).not.toMatch(/img|script|onerror/);
  });
});
