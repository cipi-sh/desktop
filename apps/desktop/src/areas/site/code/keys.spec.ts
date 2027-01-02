import { describe, expect, it, vi } from "vitest";

import { COMMANDS, keyed, keysOf } from "./commands";
import { keyLabel, listen, pressed, strokes } from "./keys";

const key = (key: string, code: string, held = ""): KeyboardEvent =>
  ({ key, code, metaKey: held.includes("m"), ctrlKey: held.includes("c"), shiftKey: held.includes("s"), altKey: held.includes("a"), isComposing: false }) as KeyboardEvent;
const is = (event: KeyboardEvent, keys: string, mac = true): boolean => {
  const [stroke] = strokes(keys);
  return !!stroke && (pressed(event, stroke, mac, "print") || pressed(event, stroke, mac, "place"));
};

describe("keys", () => {
  it("reads and shows them", () => {
    expect(strokes("Mod-k Mod-c")).toHaveLength(2);
    expect(strokes("Ctrl--")[0]).toMatchObject({ ctrl: true, key: "-" });
    expect(strokes("Ctrl-Shift--")[0]).toMatchObject({ ctrl: true, shift: true, key: "-" });
    expect(keyLabel("Mod-Shift-p", true)).toBe("⇧⌘P");
    expect(keyLabel("Mod-k Mod-c", false)).toBe("Ctrl+K Ctrl+C");
    expect(keyLabel("Alt-ArrowUp", true)).toBe("⌥↑");
    expect(keyLabel("F12", true)).toBe("F12");
  });

  it("answers to what is printed and to where it is", () => {
    expect(is(key("/", "Slash", "m"), "Mod-/")).toBe(true);
    // An Italian keyboard: the slash is over the 7, the bracket is an ⌥ away.
    expect(is(key("/", "Digit7", "ms"), "Mod-/")).toBe(true);
    expect(is(key("[", "BracketLeft", "ma"), "Mod-[")).toBe(true);
    expect(is(key("è", "BracketLeft", "m"), "Mod-[")).toBe(true);
    // ⌥ prints something else on a Mac.
    expect(is(key("Ω", "KeyZ", "a"), "Alt-z")).toBe(true);
    expect(is(key("z", "KeyZ", "m"), "Alt-z")).toBe(false);
    // Ctrl is not ⌘, and ⌘ is Ctrl elsewhere.
    expect(is(key("p", "KeyP", "c"), "Mod-p")).toBe(false);
    expect(is(key("p", "KeyP", "c"), "Mod-p", false)).toBe(true);
    expect(is(key("P", "KeyP", "ms"), "Mod-p")).toBe(false);
  });

  it("waits for the second stroke", () => {
    const run = vi.fn();
    const waiting = vi.fn();
    const all = [{ keys: ["Mod-k Mod-c"], id: 1 }, { keys: ["Mod-s"], id: 2 }, { keys: ["Mod-k s"], id: 3 }];
    const press = listen({ mac: true, among: () => all, run, waiting });
    expect(press(key("k", "KeyK", "m"))).toBe(true);
    expect(waiting).toHaveBeenLastCalledWith("Mod-k");
    expect(press(key("Meta", "MetaLeft", "m"))).toBe(false);
    expect(press(key("c", "KeyC", "m"))).toBe(true);
    expect(run).toHaveBeenLastCalledWith(all[0]);
    expect(waiting).toHaveBeenLastCalledWith(null);
    press(key("k", "KeyK", "m"));
    press(key("s", "KeyS"));
    expect(run).toHaveBeenLastCalledWith(all[2]);
    press(key("s", "KeyS", "m"));
    expect(run).toHaveBeenLastCalledWith(all[1]);
    // Two that are nothing together do nothing.
    press(key("k", "KeyK", "m"));
    expect(press(key("y", "KeyY", "m"))).toBe(true);
    expect(run).toHaveBeenCalledTimes(3);
    expect(press(key("a", "KeyA"))).toBe(false);
  });
});

describe("the commands", () => {
  it("have a name of their own", () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    expect(new Set(COMMANDS.map((c) => c.title)).size).toBe(COMMANDS.length);
  });

  for (const mac of [true, false]) {
    it(`do not want the same key on ${mac ? "a Mac" : "Linux"}`, () => {
      const seen = new Map<string, string>();
      for (const command of COMMANDS) {
        for (const keys of keysOf(command, mac)) {
          const same = strokes(keys).map((s) => [mac ? s.mod : s.mod || s.ctrl, mac && s.ctrl, s.shift, s.alt, s.key].join()).join(" ");
          expect(seen.get(same), `${keys}: ${command.id}`).toBeUndefined();
          seen.set(same, command.id);
        }
      }
      // A stroke that begins two is not one by itself.
      const starts = new Set(keyed(mac).flatMap((k) => k.keys.filter((x) => x.includes(" ")).map((x) => x.split(" ")[0])));
      for (const start of starts) expect(keyed(mac).some((k) => k.keys.includes(start ?? ""))).toBe(false);
    });
  }
});
