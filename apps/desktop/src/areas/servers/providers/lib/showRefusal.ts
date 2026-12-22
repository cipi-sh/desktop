import { nextTick } from "vue";

/** Brings what is wrong with the open form into sight, as a long one hides it:
 *  the first field that is refused, or the line about the whole. */
export async function showRefusal(): Promise<void> {
  await nextTick();
  const form = document.querySelector("[role=dialog] form");
  const field = form?.querySelector<HTMLElement>("[aria-invalid=true]");
  if (field) field.focus();
  else form?.querySelector("[role=alert]")?.scrollIntoView?.({ block: "nearest" });
}
