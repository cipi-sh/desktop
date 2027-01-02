/** Reads what Codex says with `codex exec --json`. */
import { arr, cut, findTool, inSite, newTool, note, num, obj, setTodos, settle, str, wrote, type Chat, type Json, type ToolItem, type Ground } from "./items";

/** `bash -lc 'npm test'` as `npm test`. */
function bare(command: string): string {
  const inner = /^(?:\/\S+\/)?(?:bash|zsh|sh) -l?c (.+)$/s.exec(command)?.[1];
  return inner ? inner.replace(/^(['"])(.*)\1$/s, "$2").replace(/'\\''/g, "'") : command;
}

/** A unified diff as what was there and what takes its place. */
export function sidesOf(diff: string): { before: string; after: string } {
  const before: string[] = [];
  const after: string[] = [];
  for (const line of diff.split("\n")) {
    if (/^(diff |index |--- |\+\+\+ |\\ )/.test(line)) continue;
    if (line.startsWith("@@")) {
      if (before.length || after.length) {
        before.push("⋯");
        after.push("⋯");
      }
    } else if (line.startsWith("-")) before.push(line.slice(1));
    else if (line.startsWith("+")) after.push(line.slice(1));
    else {
      before.push(line.slice(1));
      after.push(line.slice(1));
    }
  }
  return { before: before.join("\n"), after: after.join("\n") };
}

function toolOf(item: Json, root: Ground): ToolItem[] {
  const id = str(item.id);
  switch (item.type) {
    case "command_execution":
      return [newTool(id, "run", bare(str(item.command)), { output: cut(str(item.aggregated_output)) })];
    case "file_change":
      return arr(item.changes).map(obj).map((change, at) => {
        const kind = str(change.kind) || str(obj(change.kind).type);
        const path = inSite(str(change.path), root);
        return newTool(`${id}:${at}`, kind === "add" ? "write" : "edit", path, {
          path,
          detail: kind === "delete" ? "Removed" : "",
          change: str(change.diff) ? (kind === "add" && !str(change.diff).startsWith("@@") ? { before: "", after: str(change.diff) } : sidesOf(str(change.diff))) : null,
        });
      });
    case "mcp_tool_call":
      return [newTool(id, "other", `${str(item.server)}: ${str(item.tool)}`, { output: str(obj(item.error).message) })];
    case "web_search":
      return [newTool(id, "web", str(item.query))];
    default:
      return [];
  }
}

/** Takes one line in. Returns whether the turn is over. */
export function readCodex(chat: Chat, event: Json, root: Ground): boolean {
  switch (event.type) {
    case "thread.started":
      chat.session = str(event.thread_id) || chat.session;
      return false;
    case "item.started":
    case "item.updated":
    case "item.completed": {
      const item = obj(event.item);
      const over = event.type === "item.completed";
      if (item.type === "agent_message") {
        if (over) wrote(chat, "text", str(item.text));
      } else if (item.type === "reasoning") {
        if (over) wrote(chat, "thinking", str(item.text));
      } else if (item.type === "todo_list") {
        setTodos(chat, arr(item.items).map(obj).map((t) => ({ text: str(t.text), state: t.completed === true ? "done" : "pending" })));
      } else if (item.type === "error") {
        // It says so of every model that is not of OpenAI, and nothing follows.
        if (over && !/^model metadata for/i.test(str(item.message))) note(chat, "info", str(item.message));
      } else {
        for (const next of toolOf(item, root)) {
          next.state = item.status === "failed" ? "failed" : item.status === "declined" ? "declined" : over ? "done" : "running";
          const now = findTool(chat, next.id);
          if (now) Object.assign(now, next);
          else chat.items.push(next);
        }
      }
      return false;
    }
    case "turn.completed": {
      const usage = obj(event.usage);
      chat.memory = { used: num(usage.input_tokens) + num(usage.output_tokens), size: chat.memory?.size ?? 272_000 };
      settle(chat);
      return true;
    }
    case "turn.failed":
      settle(chat, "failed");
      note(chat, "bad", str(obj(event.error).message) || "Codex stopped before it was done.");
      chat.state = "failed";
      return true;
    case "error":
      // It tries again by itself, and says so each time.
      if (!/^reconnecting/i.test(str(event.message))) note(chat, "info", str(event.message));
      return false;
    default:
      return false;
  }
}
