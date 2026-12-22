import { cn } from "@/lib/utils";

/** The rows of the Doctor list. */
export const TILE = "flex size-8 shrink-0 items-center justify-center rounded-md border";

const ROW =
  "flex h-[58px] w-full items-center gap-3 rounded-lg border px-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function rowClass(selected: boolean): string {
  return cn(ROW, selected ? "border-brand/45 bg-selected" : "border-transparent hover:bg-accent/60");
}
