/** Reads what Claude Code says with `--output-format stream-json`. */
import {
  arr, cut, findTool, inSite, itemId, newTool, note, num, obj, setTodos, settle, str, wrote, write,
  type Ask, type Chat, type Json, type Question, type Todo, type ToolItem, type Ground
} from "./items";

/** A tool of Claude Code as the chat shows it. */
export function claudeTool(id: string, name: string, input: Json, root: Ground): ToolItem {
  const path = str(input.file_path) || str(input.notebook_path) || str(input.path);
  const local = path ? inSite(path, root) : null;
  const detail = str(input.description);
  switch (name) {
    case "Bash":
      return newTool(id, "run", str(input.command), { detail });
    case "Read":
    case "LS":
      return newTool(id, "read", local ?? "", { path: local });
    case "Edit":
      return newTool(id, "edit", local ?? "", { path: local, change: { before: str(input.old_string), after: str(input.new_string) } });
    case "MultiEdit": {
      const edits = arr(input.edits).map(obj);
      const side = (key: string): string => edits.map((e) => str(e[key])).join("\n⋯\n");
      return newTool(id, "edit", local ?? "", { path: local, change: { before: side("old_string"), after: side("new_string") } });
    }
    case "Write":
      return newTool(id, "write", local ?? "", { path: local, change: { before: "", after: str(input.content) } });
    case "NotebookEdit":
      return newTool(id, "edit", local ?? "", { path: local, change: { before: "", after: str(input.new_source) } });
    case "Glob":
    case "Grep":
      return newTool(id, "search", str(input.pattern), { detail: local ?? str(input.glob) });
    case "WebFetch":
      return newTool(id, "web", str(input.url), { detail: str(input.prompt) });
    case "WebSearch":
      return newTool(id, "web", str(input.query));
    case "Task":
    case "Agent":
      return newTool(id, "agent", detail || "Assistant", { detail: str(input.subagent_type) });
    case "ExitPlanMode":
      return newTool(id, "plan", "Plan", { detail: str(input.plan) });
    default:
      return newTool(id, "other", name.replace(/^mcp__/, "").replace(/__/g, ": "), {
        detail: detail || str(input.skill) || str(Object.values(input).find((v) => typeof v === "string")),
      });
  }
}

/** What is not worth a row: it shows in another way. */
const QUIET = new Set(["TodoWrite", "AskUserQuestion", "ToolSearch", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet"]);

function todos(input: Json): Todo[] {
  return arr(input.todos).map(obj).map((t) => ({
    text: str(t.content),
    state: t.status === "completed" ? "done" : t.status === "in_progress" ? "doing" : "pending",
  }));
}

function outputOf(content: unknown): string {
  if (typeof content === "string") return content;
  return arr(content).map(obj).map((c) => (c.type === "text" ? str(c.text) : c.type === "image" ? "(a picture)" : "")).filter(Boolean).join("\n");
}

function memoryOf(chat: Chat, usage: Json, size: number): void {
  const used = num(usage.input_tokens) + num(usage.cache_read_input_tokens) + num(usage.cache_creation_input_tokens) + num(usage.output_tokens);
  if (used) chat.memory = { used, size: size || chat.memory?.size || 200_000 };
}

export function questionsIn(input: Json): Question[] {
  return arr(input.questions).map(obj).map((q) => ({
    question: str(q.question),
    header: str(q.header),
    multiSelect: q.multiSelect === true,
    options: arr(q.options).map(obj).map((o) => ({ label: str(o.label), description: str(o.description) })),
  }));
}

/** Takes one line in. Returns whether the turn is over. */
export function readClaude(chat: Chat, event: Json, root: Ground): boolean {
  const inner = str(event.parent_tool_use_id);
  switch (event.type) {
    case "system":
      if (event.subtype === "init" && str(event.session_id)) chat.session = str(event.session_id);
      if (event.subtype === "compact_boundary") note(chat, "info", "The conversation was long, so it was summarised to go on.");
      return false;
    case "stream_event": {
      if (inner) return false;
      const said = obj(event.event);
      if (said.type !== "content_block_delta") return false;
      const delta = obj(said.delta);
      if (delta.type === "text_delta") write(chat, "text", str(delta.text));
      if (delta.type === "thinking_delta") write(chat, "thinking", str(delta.thinking));
      return false;
    }
    case "assistant": {
      const message = obj(event.message);
      for (const part of arr(message.content).map(obj)) {
        if (inner) {
          const parent = findTool(chat, inner);
          if (parent && part.type === "tool_use") parent.steps += 1;
        } else if (part.type === "text") wrote(chat, "text", str(part.text));
        else if (part.type === "thinking") wrote(chat, "thinking", str(part.thinking));
        else if (part.type === "tool_use") {
          const name = str(part.name);
          if (name === "TodoWrite") setTodos(chat, todos(obj(part.input)));
          if (!QUIET.has(name) && !findTool(chat, part.id)) chat.items.push(claudeTool(str(part.id), name, obj(part.input), root));
        }
      }
      if (!inner) memoryOf(chat, obj(message.usage), 0);
      return false;
    }
    case "user":
      for (const part of arr(obj(event.message).content).map(obj)) {
        const tool = part.type === "tool_result" ? findTool(chat, part.tool_use_id) : undefined;
        if (!tool) continue;
        tool.output = cut(outputOf(part.content));
        if (tool.state !== "declined") tool.state = part.is_error === true ? "failed" : "done";
        const patch = obj(event.tool_use_result);
        // What was there before, to show a file that was written over as a change.
        if (tool.tool === "write" && typeof patch.originalFile === "string" && tool.change) tool.change.before = patch.originalFile;
      }
      return false;
    case "control_request": {
      const request = obj(event.request);
      if (request.subtype !== "can_use_tool") return false;
      const [name, input] = [str(request.tool_name), obj(request.input)];
      const item = findTool(chat, request.tool_use_id) ?? claudeTool(str(request.tool_use_id) || itemId(), name, input, root);
      item.state = "waiting";
      const ask: Ask = {
        request: str(event.request_id),
        tool: name,
        input,
        item,
        reason: str(request.decision_reason),
        questions: name === "AskUserQuestion" ? questionsIn(input) : null,
        plan: name === "ExitPlanMode" ? str(input.plan) : null,
        rules: arr(request.permission_suggestions),
      };
      chat.ask = ask;
      chat.state = "waiting";
      return false;
    }
    case "control_cancel_request":
      if (chat.ask?.request === event.request_id) {
        chat.ask = null;
        chat.state = "working";
      }
      return false;
    case "result": {
      const models = Object.values(obj(event.modelUsage)).map(obj);
      const size = Math.max(0, ...models.map((m) => num(m.contextWindow)));
      if (chat.memory && size) chat.memory.size = size;
      chat.cost += num(event.total_cost_usd);
      if (str(event.session_id)) chat.session = str(event.session_id);
      settle(chat);
      if (event.is_error === true) {
        const why = str(event.result) || arr(event.errors).map(str).join("\n");
        const last = chat.items[chat.items.length - 1];
        // It often says the same as a message first.
        if (last?.kind === "text" && last.text.trim() === why.trim()) chat.items.pop();
        if (event.terminal_reason !== "aborted_streaming" && event.terminal_reason !== "aborted_tools") {
          note(chat, "bad", why || "Claude Code stopped before it was done.");
          chat.state = "failed";
        }
      }
      return true;
    }
    default:
      return false;
  }
}

/** The rules of Claude Code in what it suggests, as `--allowedTools` takes
 *  them: `Bash(npm run build:*)`. */
export function rulesIn(suggestions: readonly unknown[]): string[] {
  return suggestions.map(obj).filter((s) => s.type === "addRules" && s.behavior === "allow").flatMap((s) =>
    arr(s.rules).map(obj).map((r) => (str(r.ruleContent) ? `${str(r.toolName)}(${str(r.ruleContent)})` : str(r.toolName))),
  );
}
/** The same, only for now: the project's own settings are left alone. */
export const forNow = (suggestions: readonly unknown[]): Json[] => suggestions.map((s) => ({ ...obj(s), destination: "session" }));

export const answerLine = (request: string, response: Json): Json => ({
  type: "control_response",
  response: { subtype: "success", request_id: request, response },
});
export const messageLine = (text: string): Json => ({
  type: "user",
  message: { role: "user", content: [{ type: "text", text }] },
});
export const controlLine = (request: Json): Json => ({ type: "control_request", request_id: itemId(), request });
export const CLAUDE_MODE = { plan: "plan", ask: "default", edit: "acceptEdits", auto: "auto" } as const;
