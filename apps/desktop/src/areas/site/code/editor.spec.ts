import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import type { EditorView } from "@codemirror/view";

const files: Record<string, string> = {};
vi.mock("../api", () => ({
  readFile: async (_: string, path: string) => ({ text: files[path] ?? "", stamp: "1" }),
  writeFile: async (_: string, path: string, text: string) => ((files[path] = text), "2"),
  lookAtFiles: async () => ({ folders: {}, files: {} }),
}));

import CodeEditor from "./CodeEditor.vue";
import { createCode, type CodeStore } from "./useCode";

const assistant = { mac: false, reads: () => false, dots: () => false, complete: async () => null, about: async () => null, follow: () => {} };
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await new Promise((done) => setTimeout(done, 5));
};

// jsdom has no layout, and CodeMirror asks where a letter is.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

describe("an open file", () => {
  let store: CodeStore;
  let mounted: { unmount: () => void }[] = [];
  const show = (path: string) => {
    const file = store.find(path);
    if (!file) throw new Error(path);
    const editor = mount(CodeEditor, { props: { store, file, mistake: null, assistant }, attachTo: document.body });
    mounted.push(editor);
    return editor;
  };
  const viewOf = (editor: ReturnType<typeof show>): EditorView => (editor.vm as unknown as { view: () => EditorView }).view();
  const write = (view: EditorView, text: string): void => view.dispatch({ changes: { from: view.state.doc.length, insert: text }, selection: { anchor: view.state.doc.length + text.length } });

  beforeEach(async () => {
    localStorage.clear();
    Object.assign(files, { "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
    store = createCode("shop");
    for (const path of ["a.txt", "b.txt", "c.txt"]) await store.open(path);
  });
  afterEach(() => {
    for (const editor of mounted) editor.unmount();
    mounted = [];
  });

  it("keeps what is written in the file it is written in, whatever was open before", async () => {
    const first = show("a.txt");
    await settle();
    await first.setProps({ file: store.find("b.txt") });
    await settle();
    // Another file is opened and is not there yet: the editor goes away.
    first.unmount();
    mounted = [];
    const second = show("c.txt");
    await settle();
    await second.setProps({ file: store.find("a.txt") });
    await settle();
    write(viewOf(second), "more");
    expect(store.find("a.txt")?.text).toBe("a\nmore");
    expect(store.find("b.txt")?.text).toBe("b\n");
    expect(second.emitted("move")?.slice(-1)[0]).toMatchObject([{ path: "a.txt" }]);
  });

  it("puts in place only what something else changed, and can undo it", async () => {
    const editor = show("a.txt");
    await settle();
    const view = viewOf(editor);
    write(view, "one\ntwo\n");
    view.dispatch({ selection: { anchor: 4 } });
    store.put("a.txt", "zero\na\none\ntwo\n");
    await settle();
    expect(view.state.doc.toString()).toBe("zero\na\none\ntwo\n");
    expect(view.state.selection.main.head).toBe(9);
    const { undo } = await import("@codemirror/commands");
    undo(view);
    expect(view.state.doc.toString()).toBe("a\none\ntwo\n");
    expect(store.find("a.txt")?.text).toBe("a\none\ntwo\n");
  });

  it("follows a file that gets another name", async () => {
    const editor = show("a.txt");
    await settle();
    const view = viewOf(editor);
    write(view, "one");
    store.followMoves([{ from: "a.txt", to: "z.txt" }]);
    await nextTick();
    await settle();
    write(view, "!");
    expect(store.find("z.txt")?.text).toBe("a\none!");
    const { undo } = await import("@codemirror/commands");
    undo(view);
    expect(store.find("z.txt")?.text).not.toBe("a\none!");
  });

  it("takes a suggestion with Tab, and moves the line without one", async () => {
    const full = { ...assistant, reads: () => true, complete: async () => ({ items: [{ name: "send", kind: "method", says: "", put: "send", call: false, takes: false, also: null, rank: 100 }], line: 1, from: 1, to: 3, whole: true }) };
    const file = store.find("a.txt");
    if (!file) throw new Error("a.txt");
    const editor = mount(CodeEditor, { props: { store, file, mistake: null, assistant: full as never }, attachTo: document.body });
    mounted.push(editor);
    await settle();
    const view = viewOf(editor as never);
    const tab = (): boolean => view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", keyCode: 9, bubbles: true, cancelable: true }));
    const { startCompletion, completionStatus } = await import("@codemirror/autocomplete");
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "se" }, selection: { anchor: 2 } });
    view.focus();
    startCompletion(view);
    for (let i = 0; i < 40 && completionStatus(view.state) !== "active"; i += 1) await new Promise((done) => setTimeout(done, 10));
    expect(completionStatus(view.state)).toBe("active");
    // It does not take what was there for less than this.
    await new Promise((done) => setTimeout(done, 100));
    tab();
    expect(view.state.doc.toString()).toBe("send");
    tab();
    expect(view.state.doc.toString()).toMatch(/^\s+send$/);
  });
});
