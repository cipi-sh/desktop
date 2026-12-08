// The renderer's way to the rest of the app. In Cipi for Mac (Tauri) every
// channel is a command: the ones of the window itself (dialogs, clipboard,
// notifications, Dock badge, appearance) are answered by the Rust side, all
// the others by cipid, the daemon that holds the API tokens. Opened in a
// browser (npm run preview), the same channels go over HTTP to cipid.

// Answered by the window (src-tauri/src/commands.rs); everything else is cipid's.
const PLATFORM = new Set([
  'app:info', 'shell:open', 'shell:reveal', 'clipboard:write',
  'dialog:confirm', 'dialog:open-dump', 'dialog:open-folder', 'dialog:export-connections', 'dialog:import-connections',
  'notify', 'badge', 'theme:set', 'update:check', 'update:install',
]);

function tauriBridge(tauri) {
  return {
    platform: 'darwin',
    async invoke(channel, args) {
      const command = PLATFORM.has(channel) ? 'platform' : 'ipc';
      return tauri.core.invoke(command, { channel, args: args ?? {} });
    },
    on(event, cb) {
      let unlisten = null;
      let stopped = false;
      tauri.event.listen(event, (e) => cb(e.payload)).then((fn) => {
        if (stopped) fn();
        else unlisten = fn;
      });
      return () => {
        stopped = true;
        if (unlisten) unlisten();
      };
    },
  };
}

function httpBridge() {
  const listeners = new Map();
  try {
    const source = new EventSource('/__events');
    source.onmessage = (message) => {
      const { event, payload } = JSON.parse(message.data);
      for (const cb of listeners.get(event) || []) cb(payload);
    };
  } catch {
    // no events in this environment
  }
  return {
    platform: 'browser',
    preview: true,
    async invoke(channel, args) {
      const response = await fetch('/__ipc/' + encodeURIComponent(channel), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args ?? {}),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(text || 'IPC failed');
      return text === '' ? undefined : JSON.parse(text);
    },
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
      return () => listeners.get(event).delete(cb);
    },
  };
}

export const bridge = window.__TAURI__ ? tauriBridge(window.__TAURI__) : httpBridge();

export const invoke = (channel, args) => bridge.invoke(channel, args);
export const on = (event, cb) => bridge.on(event, cb);

export class ApiError extends Error {
  constructor({ message, status, details } = {}) {
    super(message || 'Unknown error');
    this.name = 'ApiError';
    this.status = Number(status) || 500;
    this.details = details || null;
  }

  /** The server was not reached at all (the client's own 503). */
  get isConnection() {
    return !!(this.details && this.details.connection);
  }
}

async function call(serverId, method, path, opts = {}) {
  const result = await invoke('api:call', { serverId, method, path, ...opts });
  if (!result || !result.ok) throw new ApiError(result ? result.error : { message: 'No answer from the main process', status: 500 });
  return result.body ?? {};
}

/** API calls to one server. Each returns the decoded body; `.data()` variants return body.data. */
export function api(serverId) {
  const data = async (p) => {
    const body = await p;
    return body && typeof body === 'object' && 'data' in body ? body.data : body;
  };
  return {
    get: (path, query, opts = {}) => data(call(serverId, 'get', path, { query, ...opts })),
    post: (path, payload) => call(serverId, 'post', path, { data: payload }),
    put: (path, payload) => call(serverId, 'put', path, { data: payload }),
    del: (path, payload) => call(serverId, 'delete', path, { data: payload }),
    delQuery: (path, query) => call(serverId, 'delete', path, { query }),
    putRaw: (path, rawBody) => call(serverId, 'putRaw', path, { raw: rawBody }),
    postData: (path, payload) => data(call(serverId, 'post', path, { data: payload })),
    putData: (path, payload) => data(call(serverId, 'put', path, { data: payload })),
    delData: (path, payload) => data(call(serverId, 'delete', path, { data: payload })),
  };
}

/** GET one path on many servers at once → { [id]: { data, error, status } } */
export function many(serverIds, path, markErrors = true) {
  return invoke('api:many', { serverIds, path, markErrors });
}

export const openExternal = (url) => invoke('shell:open', { url });
