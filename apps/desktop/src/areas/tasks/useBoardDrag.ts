import { onBeforeUnmount, reactive } from "vue";

import type { Status } from "./lib/task";

/** Moves a card with the pointer. The drag of the browser is not used: the
 *  window takes it for a file. Columns carry `data-column`, cards `data-card`. */
export interface Dragging {
  path: string | null;
  x: number;
  y: number;
  width: number;
  over: Status | null;
  /** Before which card it would land, from the top. */
  at: number;
}
export function useBoardDrag(drop: (path: string, to: Status, at: number) => void): { drag: Dragging; down: (event: PointerEvent, path: string) => void } {
  const drag = reactive<Dragging>({ path: null, x: 0, y: 0, width: 0, over: null, at: 0 });
  let end: (() => void) | null = null;

  function aim(x: number, y: number): void {
    const column = [...document.querySelectorAll<HTMLElement>("[data-column]")].find((c) => {
      const box = c.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top - 40 && y <= box.bottom + 40;
    });
    drag.over = (column?.dataset.column as Status | undefined) ?? null;
    if (!column) return;
    const cards = [...column.querySelectorAll<HTMLElement>("[data-card]")].filter((c) => c.dataset.card !== drag.path);
    const after = cards.findIndex((c) => {
      const box = c.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    drag.at = after < 0 ? cards.length : after;
    // Near the ends, the list comes along.
    const list = column.querySelector<HTMLElement>("[data-list]");
    const box = list?.getBoundingClientRect();
    if (list && box) list.scrollTop += y < box.top + 30 ? -8 : y > box.bottom - 30 ? 8 : 0;
  }
  function down(event: PointerEvent, path: string): void {
    if (event.button !== 0) return;
    const card = event.currentTarget as HTMLElement;
    const box = card.getBoundingClientRect();
    const [dx, dy] = [event.clientX - box.left, event.clientY - box.top];
    const [fromX, fromY] = [event.clientX, event.clientY];
    const move = (e: PointerEvent): void => {
      if (!drag.path && Math.hypot(e.clientX - fromX, e.clientY - fromY) < 6) return;
      Object.assign(drag, { path, x: e.clientX - dx, y: e.clientY - dy, width: box.width });
      aim(e.clientX, e.clientY);
    };
    const up = (): void => {
      const { path: moved, over, at } = drag;
      end?.();
      if (!moved) return;
      // The click that follows is not one.
      const hush = (e: Event): void => (e.stopPropagation(), e.preventDefault());
      window.addEventListener("click", hush, true);
      setTimeout(() => window.removeEventListener("click", hush, true), 50);
      if (over) drop(moved, over, at);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Escape") end?.();
    };
    end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end!);
      window.removeEventListener("keydown", key, true);
      Object.assign(drag, { path: null, over: null });
      end = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
  }
  onBeforeUnmount(() => end?.());
  return { drag, down };
}
