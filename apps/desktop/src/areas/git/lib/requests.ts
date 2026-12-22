/**
 * What the palette asks of a page that may not be on screen yet: the request
 * waits until the page is there to take it.
 */
export type Request = "commit" | "switch" | "clone" | "add";

const handlers = new Map<Request, () => void>();
const waiting = new Set<Request>();

export function ask(request: Request): void {
  const handler = handlers.get(request);
  if (handler) handler();
  else waiting.add(request);
}

/** Takes requests until the returned function is called. */
export function onAsk(request: Request, handler: () => void): () => void {
  handlers.set(request, handler);
  if (waiting.delete(request)) handler();
  return () => {
    if (handlers.get(request) === handler) handlers.delete(request);
  };
}
