/** Reads what Cursor says with `--output-format stream-json`. */
import { arr, cut, findTool, inSite, newTool, note, num, obj, setTodos, settle, str, wrote, write, type Chat, type Json, type ToolItem, type ToolKind, type Ground } from "./items";

const KINDS: Record<string, ToolKind> = {
  shell: "run", read: "read", ls: "read", write: "write", edit: "edit", delete: "edit", grep: "search", glob: "search",
  semSearch: "search", webSearch: "web", webFetch: "web", fetch: "web", task: "agent",
};

function toolOf(id: string, call: Json, root: Ground): ToolItem | null {
  const key = Object.keys(call).find((k) => k.endsWith("ToolCall"));
  if (!key) return null;
  const name = key.slice(0, -"ToolCall".length);
  const body = obj(call[key]);
  const args = obj(body.args);
  const result = obj(body.result);
  const success = obj(result.success);
  const path = str(args.path) || str(args.filePath) || str(args.targetFile);
  const local = path ? inSite(path, root) : null;
  const tool = newTool(
    id,
    KINDS[name] ?? "other",
    str(args.command) || str(args.pattern) || str(args.globPattern) || str(args.query) || str(args.url) || str(args.description) || local || name,
    { path: local, detail: name === "delete" ? "Removed" : str(args.explanation) },
  );
  const before = str(args.oldString) || str(args.oldText) || str(success.beforeFullFileContent);
  const after = str(args.newString) || str(args.newText) || str(args.fileText) || str(args.contents) || str(success.afterFullFileContent);
  if ((tool.tool === "edit" || tool.tool === "write") && (before || after)) tool.change = { before, after };
  const problem = str(obj(result.error).errorMessage) || str(obj(result.error).message) || str(obj(result.rejected).reason);
  tool.output = cut(problem || [str(success.stdout), str(success.stderr)].filter(Boolean).join("\n") || str(success.content));
  if (body.result !== undefined) {
    tool.state = result.rejected ? "declined" : result.error || result.failure || num(success.exitCode) ? "failed" : "done";
  }
  return tool;
}

/** Takes one line in. Returns whether the turn is over. */
export function readCursor(chat: Chat, event: Json, root: Ground): boolean {
  if (str(event.session_id)) chat.session = str(event.session_id);
  switch (event.type) {
    case "thinking":
      if (event.subtype === "delta") write(chat, "thinking", str(event.text));
      else wrote(chat, "thinking", "");
      return false;
    case "assistant": {
      const text = arr(obj(event.message).content).map(obj).map((c) => str(c.text)).join("");
      // It says everything again before a tool and at the end: only the pieces
      // have a time and no call.
      if (event.timestamp_ms !== undefined && !event.model_call_id) write(chat, "text", text);
      else if (!chat.items.some((i, at) => i.kind === "text" && at > chat.items.map((x) => x.kind).lastIndexOf("user"))) wrote(chat, "text", text);
      return false;
    }
    case "tool_call": {
      const call = obj(event.tool_call);
      const list = arr(obj(obj(call.updateTodosToolCall ?? call.todoToolCall).args).todos);
      if (list.length) {
        setTodos(chat, list.map(obj).map((t) => ({
          text: str(t.content),
          state: /complete/i.test(str(t.status)) ? "done" : /progress/i.test(str(t.status)) ? "doing" : "pending",
        })));
        return false;
      }
      const next = toolOf(str(event.call_id), call, root);
      if (!next) return false;
      const now = findTool(chat, next.id);
      if (now) Object.assign(now, { ...next, change: next.change ?? now.change, title: next.title || now.title });
      else {
        wrote(chat, "text", "");
        chat.items.push(next);
      }
      return false;
    }
    case "result":
      settle(chat);
      if (event.is_error === true || event.subtype === "error") {
        note(chat, "bad", str(event.result) || "Cursor stopped before it was done.");
        chat.state = "failed";
      }
      return true;
    default:
      return false;
  }
}
