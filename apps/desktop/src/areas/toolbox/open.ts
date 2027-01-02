import { handOver } from "./lib/handover";
import { toolOf } from "./tools";

/**
 * Opens a tool from anywhere in the app, with a text already in it. For `site`
 * it is an address and for `project` a folder, and both are checked at once.
 * An id that is not there opens the home of the Toolbox.
 */
export async function openTool(id: string, text?: string): Promise<void> {
  const tool = toolOf(id);
  if (tool && text?.trim()) handOver(tool.id, text);
  // The router imports every area, this one too: it is asked for when needed.
  const { router } = await import("@/router");
  await router.push(tool ? `/toolbox/${tool.id}` : "/toolbox");
}
