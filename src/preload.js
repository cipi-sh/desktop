'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * The only bridge between the interface and the main process. The renderer
 * never sees an API token: it asks the main process to make each call.
 */
const INVOKE = new Set([
  'servers:list', 'servers:save', 'servers:test', 'servers:toggle', 'servers:remove', 'servers:export', 'servers:import',
  'api:call', 'api:many',
  'settings:get', 'settings:set',
  'backups:get', 'backups:remember',
  'dbupload:start', 'dbupload:cancel',
  'app:info', 'shell:open', 'clipboard:write',
  'dialog:confirm', 'dialog:open-dump', 'dialog:export-connections', 'dialog:import-connections',
  'notify', 'badge', 'theme:set',
]);

const EVENTS = new Set(['servers-changed', 'dbupload:progress', 'navigate', 'command', 'window-focus', 'system-theme']);

contextBridge.exposeInMainWorld('cipi', {
  platform: process.platform,
  invoke(channel, args) {
    if (!INVOKE.has(channel)) return Promise.reject(new Error('Unknown channel ' + channel));
    return ipcRenderer.invoke(channel, args);
  },
  on(event, callback) {
    if (!EVENTS.has(event)) return () => {};
    const listener = (_e, payload) => callback(payload);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  },
});
