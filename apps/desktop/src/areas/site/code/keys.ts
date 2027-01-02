/**
 * The keys of the editor, and what is pressed.
 *
 * A key is written `Mod-Shift-p`; two strokes one after the other are apart by
 * a space, `Mod-k Mod-c`. `Mod` is ⌘ on a Mac and Ctrl elsewhere, `Alt` is ⌥ on
 * a Mac, and `Ctrl` is Ctrl everywhere.
 */
export interface Stroke {
  mod: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  /** What is printed on the key, in lower case, or its name: `arrowup`, `f12`. */
  key: string;
}

export function strokes(keys: string): Stroke[] {
  return keys.split(" ").map((stroke) => {
    // The key itself can be a dash: `Ctrl--`.
    const parts = stroke.replace(/-$/, "-minus").split("-").filter(Boolean);
    const key = (parts.pop() ?? "").replace(/^minus$/, "-").replace(/^Space$/, " ");
    const has = (name: string): boolean => parts.includes(name);
    return { mod: has("Mod"), ctrl: has("Ctrl"), shift: has("Shift"), alt: has("Alt"), key: key.toLowerCase() };
  });
}

/** What a key is on a keyboard of the United States, where the keys of other
 *  editors were chosen: a place, whatever is printed there. */
const PLACES: Record<string, string> = {
  Slash: "/", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Period: ".", Comma: ",",
  Semicolon: ";", Quote: "'", Backquote: "`", IntlBackslash: "`", Space: " ",
};
const placeOf = (code: string): string => PLACES[code] ?? code.replace(/^(Key|Digit)(?=.$)/, "").toLowerCase();

/** Whether `event` is `stroke`: by what the key prints, or by where it is.
 *
 *  By what it prints, a sign can take a Shift or an ⌥ of its own: on an Italian
 *  keyboard `/` is ⇧7 and `[` is ⌥è. */
export function pressed(event: KeyboardEvent, stroke: Stroke, mac: boolean, by: "print" | "place"): boolean {
  if (event.metaKey !== (mac && stroke.mod)) return false;
  if (event.ctrlKey !== (mac ? stroke.ctrl : stroke.mod || stroke.ctrl)) return false;
  const exact = event.shiftKey === stroke.shift && event.altKey === stroke.alt;
  if (by === "place") return exact && placeOf(event.code) === stroke.key;
  if (event.key.toLowerCase() !== stroke.key) return false;
  const sign = stroke.key.length === 1 && !/[a-z0-9 ]/.test(stroke.key);
  return exact || (sign && !stroke.shift && !stroke.alt && (mac || !event.altKey));
}

const SIGNS: Record<string, [mac: string, other: string]> = {
  arrowup: ["↑", "Up"], arrowdown: ["↓", "Down"], arrowleft: ["←", "Left"], arrowright: ["→", "Right"],
  enter: ["↩", "Enter"], escape: ["⎋", "Esc"], tab: ["⇥", "Tab"], " ": ["Space", "Space"], pageup: ["⇞", "PageUp"], pagedown: ["⇟", "PageDown"],
};

/** How a key is shown: `⇧⌘P` on a Mac, `Ctrl+Shift+P` elsewhere. */
export function keyLabel(keys: string, mac: boolean): string {
  return strokes(keys)
    .map(({ mod, ctrl, shift, alt, key }) => {
      const sign = SIGNS[key]?.[mac ? 0 : 1] ?? (key.length === 1 || /^f\d+$/.test(key) ? key.toUpperCase() : key);
      if (mac) return `${ctrl ? "⌃" : ""}${alt ? "⌥" : ""}${shift ? "⇧" : ""}${mod ? "⌘" : ""}${sign}`;
      return [mod || ctrl ? "Ctrl" : "", alt ? "Alt" : "", shift ? "Shift" : "", sign].filter(Boolean).join("+");
    })
    .join(" ");
}

/** Something that answers to keys. */
export interface Keyed {
  /** All its keys on this computer, the one to show first. */
  keys: string[];
}

const ONLY_HELD = new Set(["Shift", "Control", "Meta", "Alt", "CapsLock", "Dead", "Process"]);

/** Turns what is pressed into what it is for. Gives back a function to call
 *  with every key: whether the key was taken. */
export function listen<T extends Keyed>(options: {
  mac: boolean;
  /** What can be run now. */
  among: () => T[];
  run: (found: T) => void;
  /** The first stroke of two was pressed, or `null` when it is over. */
  waiting: (keys: string | null) => void;
}): (event: KeyboardEvent) => boolean {
  const { mac } = options;
  let first: string | null = null;
  const wait = (keys: string | null): void => options.waiting((first = keys));

  return (event) => {
    if (event.isComposing || ONLY_HELD.has(event.key)) return false;
    const all = options.among().flatMap((of) => of.keys.map((keys) => ({ of, keys, strokes: strokes(keys) })));
    if (first !== null) {
      const before = first;
      wait(null);
      const second = all.filter((k) => k.strokes.length === 2 && k.keys.startsWith(`${before} `));
      for (const by of ["print", "place"] as const) {
        const found = second.find((k) => k.strokes[1] && pressed(event, k.strokes[1], mac, by));
        if (found) return options.run(found.of), true;
      }
      // Two strokes that are nothing: the second one is not left to do something else.
      return true;
    }
    for (const by of ["print", "place"] as const) {
      const found = all.filter((k) => k.strokes[0] && pressed(event, k.strokes[0], mac, by));
      const whole = found.find((k) => k.strokes.length === 1);
      if (whole) return options.run(whole.of), true;
      if (found[0]) return wait(found[0].keys.split(" ")[0] ?? null), true;
    }
    return false;
  };
}
