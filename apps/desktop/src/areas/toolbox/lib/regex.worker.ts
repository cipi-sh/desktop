import { run, type Search } from "./regex";

/** A pattern can take longer than anybody waits: here it can be stopped. */
self.onmessage = (event: MessageEvent<Search>) => {
  try {
    self.postMessage({ found: run(event.data) });
  } catch (error) {
    self.postMessage({ problem: error instanceof Error ? error.message : String(error) });
  }
};
