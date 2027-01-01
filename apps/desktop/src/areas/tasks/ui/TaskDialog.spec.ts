import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

import { readTask, type Task } from "../lib/task";
import TaskDialog from "./TaskDialog.vue";

const of = (status: string): Task => readTask("tasks/001-mail.md", `---\nstatus: ${status}\norder: 1\n---\n\n# Send a mail\n\nWhen it is paid.\n\n## Done when\n\n- [ ] A mail goes out\n`);
vi.stubGlobal("ResizeObserver", class { observe(): void {} disconnect(): void {} });
let w: VueWrapper | undefined;
const open = (task: Task, more: object = {}): VueWrapper => (w = mount(TaskDialog, { props: { task, busy: false, waiting: false, ...more }, attachTo: document.body }));
const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`[data-testid="${id}"]`)!;
const type = async (area: HTMLTextAreaElement, text: string): Promise<void> => {
  area.value = text;
  area.dispatchEvent(new Event("input"));
  await nextTick();
};
const field = (id: string): HTMLTextAreaElement => { const at = find(id); return (at.matches("textarea") ? at : at.querySelector("textarea")!) as HTMLTextAreaElement; };
const saved = (): Task[] => (w!.emitted("save") ?? []).map(([t]) => t as Task);
afterEach(() => w?.unmount());

describe("a task", () => {
  it("is saved with what was typed when it goes to the assistant", async () => {
    open(of("backlog"));
    await type(field("task-title"), "Send a better mail");
    find("task-give").click();
    await nextTick();
    expect(saved()[0]).toMatchObject({ title: "Send a better mail", text: "When it is paid." });
    expect((w!.emitted("give")![0] as Task[])[0]!.title).toBe("Send a better mail");
  });

  it("is not written again when nothing changed", async () => {
    open(of("backlog"));
    find("add-check").click();
    await nextTick();
    find("task-give").click();
    await nextTick();
    expect(saved()).toEqual([]);
  });

  it("keeps what is being typed when the file changes meanwhile", async () => {
    open(of("doing"));
    await type(field("task-title"), "Mine");
    await w!.setProps({ task: of("review") });
    expect(field("task-title").value).toBe("Mine");
  });

  it("goes back with the reason", async () => {
    open(of("review"));
    find("task-back").click();
    await nextTick();
    await type(field("back-why"), "The mail has no link");
    find("back-send").click();
    await nextTick();
    expect(saved()[0]!.status).toBe("backlog");
    expect(JSON.stringify(saved()[0])).toContain("The mail has no link");
  });

  it("cannot be given twice", () => {
    open(of("backlog"), { waiting: true });
    expect(find<HTMLButtonElement>("task-give").disabled).toBe(true);
  });
});
