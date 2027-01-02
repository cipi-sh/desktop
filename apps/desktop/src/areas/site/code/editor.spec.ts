import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";

const files: Record<string, string> = {};
vi.mock("../api", () => ({
  readFile: async (_: string, path: string) => ({ text: files[path] ?? "", stamp: "1" }),
  writeFile: async (_: string, path: string, text: string) => ((files[path] = text), "2"),
  lookAtFiles: async () => ({ folders: {}, files: {} }),
}));

import CodeEditor from "./CodeEditor.vue";
import { createCode, type CodeStore } from "./useCode";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await new Promise((done) => setTimeout(done, 5));
};

describe("an open file", () => {
  let store: CodeStore;
  let mounted: { unmount: () => void }[] = [];
  const show = (path: string) => {
    const file = store.find(path);
    if (!file) throw new Error(path);
    const editor = mount(CodeEditor, { props: { store, file, mistake: null }, attachTo: document.body });
    mounted.push(editor);
    return editor;
  };
  const viewOf = (editor: ReturnType<typeof show>): EditorView => {
    const view = EditorView.findFromDOM(editor.element as HTMLElement);
    if (!view) throw new Error("no editor");
    return view;
  };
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
    expect(second.emitted("move")?.slice(-1)[0]).toMatchObject([{ line: 2, column: 5 }]);
  });
});
