import { useToast } from "@/composables/useToast";

/** Puts a text in the clipboard. False, and said, when it cannot. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    useToast().error("Could not copy", "The clipboard is not available. Select the text and copy it by hand.");
    return false;
  }
}
