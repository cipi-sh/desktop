import { ref, type Ref } from "vue";

interface Run {
  key: string;
  command: string;
}
/** What was run on each app since the window opened. A command may hold a
 *  password, so the list is never written down. */
const all = new Map<string, Ref<Run[]>>();

export function runsOf(at: string): Ref<Run[]> {
  const known = all.get(at) ?? ref<Run[]>([]);
  all.set(at, known);
  return known;
}
