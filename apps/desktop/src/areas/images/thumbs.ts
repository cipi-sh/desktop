import { read, type Place } from "./backend";
import { baseOf, extensionOf, typeOf } from "./lib/files";
import { open, smaller } from "./render";
import { keyOf } from "./store";

/** Small pictures already made, the last ones that were seen. */
const made = new Map<string, Promise<string>>();
const MOST = 1500;
const SIDE = 320;

/** A few at a time: each one is a whole file to read and to open. */
let free = 4;
const waiting: (() => void)[] = [];
async function turn(): Promise<void> {
  if (free > 0) return void free--;
  await new Promise<void>((go) => waiting.push(go));
}
function done(): void {
  const next = waiting.pop();
  if (next) next();
  else free++;
}

async function make(place: Place): Promise<string> {
  await turn();
  try {
    const bytes = await read(place);
    // A drawing is light as it is, and sharp at any size.
    if (extensionOf(place.path) === "svg" && bytes.length < 200_000) return `data:${typeOf(place.path)};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}`;
    const { canvas } = smaller(await open(bytes, baseOf(place.path)), SIDE);
    return canvas.toDataURL();
  } finally {
    done();
  }
}
export function openThumb(place: Place, at: number): Promise<string> {
  const key = `${keyOf(place)}@${at}`;
  let thumb = made.get(key);
  if (!thumb) {
    thumb = make(place);
    made.set(key, thumb);
    thumb.catch(() => made.delete(key));
    const first = made.keys().next().value;
    if (made.size > MOST && first) made.delete(first);
  }
  return thumb;
}
