import type { Edit } from "../lib/edit";
import { useImages, type Picture } from "../store";

/** Ties the controls of a panel to the picture: a slider moves it, and what it
 *  was before the hand moved is one step back. */
export function useAmounts(picture: () => Picture) {
  const { preview, keep, change } = useImages();
  let from: Edit | null = null;
  return {
    move(more: Partial<Edit>): void {
      from ??= picture().edit;
      preview(picture(), more);
    },
    settle(): void {
      if (from) keep(picture(), from);
      from = null;
    },
    set: (more: Partial<Edit>): void => change(picture(), more),
  };
}
