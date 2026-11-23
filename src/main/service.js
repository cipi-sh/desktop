'use strict';

const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const { CipiApiClient, CipiApiError, normalizeUrl, normalizeToken } = require('./cipi-api');

/**
 * The work behind every IPC channel that does not need Electron itself:
 * connections, API calls, settings, dump uploads. main.js wires it to
 * ipcMain; dev/preview-server.mjs wires the very same handlers to HTTP so
 * the interface can be tried in a browser against the demo API.
 */
class Service {
  /**
   * @param {import('./store').Store} store
   * @param {{ emit?: (channel: string, payload: any) => void, fetch?: Function }} hooks
   */
  constructor(store, hooks = {}) {
    this.store = store;
    this.emit = hooks.emit || (() => {});
    this.fetch = hooks.fetch;
    this.uploads = new Map();
    this.changedTimer = null;
  }

  /** The handlers, by channel. Each takes one argument object and returns a JSON-able value. */
  handlers() {
    return {
      'servers:list': () => this.store.publicServers(),
      'servers:save': (a) => this.saveServer(a),
      'servers:test': (a) => this.testServer(a.id),
      'servers:toggle': (a) => this.toggleServer(a.id),
      'servers:remove': (a) => this.removeServer(a.id),
      'servers:export': () => this.store.exportConnections(),
      'servers:import': (a) => this.importServers(a.list),
      'api:call': (a) => this.call(a),
      'api:many': (a) => this.many(a),
      'settings:get': () => this.store.settings(),
      'settings:set': (a) => this.store.updateSettings(a),
      'backups:get': (a) => this.store.backups(a.serverId),
      'backups:remember': (a) => this.store.rememberBackup(a.serverId, a.database, a.file),
      'dbupload:start': (a) => this.uploadDump(a),
      'dbupload:cancel': (a) => this.cancelUpload(a.uploadKey),
    };
  }

  client(serverId) {
    const credentials = this.store.credentials(serverId);
    if (!credentials) {
      throw new CipiApiError(
        this.store.server(serverId) ? 'The API token of this server cannot be read from the Keychain. Edit the connection and paste the token again.' : 'No server selected. Add a server first.',
        400,
      );
    }
    const settings = this.store.settings();
    return new CipiApiClient(credentials, {
      timeout: settings.httpTimeout,
      fetch: this.fetch,
      onConnected: () => {
        if (this.store.markConnected(serverId)) this.serversChanged();
      },
      onError: (message) => {
        if (this.store.markError(serverId, message)) this.serversChanged();
      },
    });
  }

  serversChanged() {
    clearTimeout(this.changedTimer);
    this.changedTimer = setTimeout(() => this.emit('servers-changed', this.store.publicServers()), 150);
  }

  // ── API ─────────────────────────────────────────────────────────────

  /**
   * One API call. Never throws across IPC: { ok: true, body } or
   * { ok: false, error: { message, status, details } }.
   */
  async call({ serverId, method = 'get', path: apiPath, query, data, raw, timeout, slow }) {
    try {
      const settings = this.store.settings();
      const t = timeout || (slow ? Math.max(settings.httpDiskTimeout, settings.httpTimeout) : undefined);
      const body = await this.client(serverId).request(method, apiPath, { query, data, raw, timeout: t });
      if (apiPath === '/status' && String(method).toLowerCase() === 'get') this.syncIp(serverId, body && body.data);
      return { ok: true, body };
    } catch (e) {
      return { ok: false, error: toError(e) };
    }
  }

  /**
   * GET the same path on many servers at once (dashboard, fleet-wide lists).
   * @returns {Record<number, { data: any, error: string|null, status: number|null }>}
   */
  async many({ serverIds, path: apiPath, markErrors = true }) {
    const ids = (serverIds || []).map(Number).filter((id) => this.store.server(id));
    const out = {};
    await Promise.all(
      ids.map(async (id) => {
        try {
          const client = this.client(id);
          if (!markErrors) client.onError = () => {};
          const body = await client.request('get', apiPath);
          const data = body && typeof body === 'object' && 'data' in body ? body.data : [];
          if (apiPath === '/status') this.syncIp(id, data);
          out[id] = { data: data ?? [], error: null, status: null };
        } catch (e) {
          const err = toError(e);
          out[id] = { data: null, error: err.message, status: err.status };
        }
      }),
    );
    return out;
  }

  syncIp(serverId, status) {
    const ip = status && status.system ? status.system.ip || status.system.ipv4 : null;
    const server = this.store.server(serverId);
    if (server && typeof ip === 'string' && net.isIP(ip) && server.ip !== ip) {
      this.store.updateServer(serverId, { ip });
      this.serversChanged();
    }
  }

  // ── Connections ─────────────────────────────────────────────────────

  async saveServer({ id, name, url, ip, token }) {
    const errors = {};
    name = String(name || '').trim();
    url = normalizeUrl(url);
    ip = String(ip || '').trim();
    token = normalizeToken(token);

    if (name === '') errors.name = 'The name is required.';
    else if (name.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(name)) errors.name = 'Use letters, numbers, hyphens and underscores only.';
    else if (this.store.nameTaken(name, id)) errors.name = 'A server with this name already exists.';

    if (url === '') errors.url = 'The API URL is required.';
    else {
      try {
        const u = new URL(url);
        if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new Error();
      } catch {
        errors.url = 'Enter a valid URL, e.g. https://vps.example.com';
      }
    }

    if (ip !== '' && !net.isIP(ip)) errors.ip = 'Enter a valid IPv4 or IPv6 address.';
    if (!id && token === '') errors.token = 'Paste the API token.';
    else if (token !== '' && token.length < 10) errors.token = 'The API token looks too short.';

    if (Object.keys(errors).length) return { ok: false, errors };

    if (ip === '') ip = await resolveIp(url);

    let serverId = id;
    if (id) {
      const fields = { name, url, ip: ip || null, last_error: null };
      if (token !== '') fields.token = token;
      this.store.updateServer(id, fields);
    } else {
      serverId = this.store.addServer({ name, url, ip, token });
    }

    const test = await this.testServer(serverId);
    this.serversChanged();
    return { ok: true, id: serverId, test, server: this.store.publicServer(this.store.server(serverId)) };
  }

  /** GET /status, then the API IP whitelist to tell which address this Mac calls from. */
  async testServer(id) {
    let client;
    try {
      client = this.client(id);
      const body = await client.request('get', '/status');
      const status = (body && body.data) || {};
      this.syncIp(id, status);
      const result = { ok: true, message: 'Connected', cipi: (status.system && status.system.cipi) || null, api: (status.system && status.system.api) || null, client_ip: null };
      try {
        const wl = await client.request('get', '/ip-whitelist');
        const list = (wl && wl.data) || {};
        if (typeof list.client_ip === 'string' && net.isIP(list.client_ip)) {
          result.client_ip = list.client_ip;
          result.whitelist_open = !!list.allow_all || (Array.isArray(list.entries) && list.entries.includes('*'));
        }
      } catch {
        // older API, or a token without ip-whitelist-view
      }
      this.serversChanged();
      return result;
    } catch (e) {
      this.serversChanged();
      return { ok: false, message: toError(e).message };
    }
  }

  toggleServer(id) {
    const s = this.store.server(id);
    if (!s) return null;
    this.store.updateServer(id, { is_active: s.is_active === false });
    this.serversChanged();
    return this.store.publicServer(this.store.server(id));
  }

  removeServer(id) {
    this.store.removeServer(id);
    this.serversChanged();
    return true;
  }

  /** Connections exported from another Mac: names and URLs only — each token is pasted again. */
  importServers(list) {
    let added = 0;
    for (const item of Array.isArray(list) ? list : []) {
      const name = String(item && item.name || '').trim();
      const url = normalizeUrl(item && item.url);
      if (!name || !url || this.store.nameTaken(name)) continue;
      // Imported without a token: the connection is kept disabled until one is set.
      const id = this.store.data.nextId++;
      this.store.data.servers.push({ id, name, url, ip: item.ip || null, token: null, is_active: false, last_connected_at: null, last_error: 'No API token yet — edit the connection and paste it.', created_at: new Date().toISOString() });
      added++;
    }
    if (added) {
      this.store.save();
      this.serversChanged();
    }
    return { added };
  }

  // ── Dump upload in chunks (API 1.39+ / Cipi 5.9.0+) ────────────────

  /**
   * Upload a .sql / .sql.gz from this Mac to the server, chunk by chunk, with
   * progress events. Answers { ok, upload_id } — the restore is a separate
   * call (POST /dbs/{name}/restore with upload_id), made by the renderer.
   */
  async uploadDump({ serverId, file, uploadKey }) {
    const key = uploadKey || String(Date.now());
    const state = { cancelled: false, uploadId: null };
    this.uploads.set(key, state);
    let fd;
    try {
      const client = this.client(serverId);
      const stat = fs.statSync(file);
      const filename = path.basename(file);
      if (!/\.sql(\.gz)?$/i.test(filename)) throw new CipiApiError('Choose a .sql or .sql.gz dump.', 422);

      const started = await client.request('post', '/dbs/uploads', { data: { filename, size: stat.size } });
      const info = (started && started.data) || {};
      if (!info.upload_id) throw new CipiApiError('The server did not start the upload.', 502);
      state.uploadId = info.upload_id;
      const chunkSize = Number(info.chunk_size) || 4 * 1024 * 1024;
      const chunks = Number(info.chunks) || Math.ceil(stat.size / chunkSize);

      fd = fs.openSync(file, 'r');
      let sent = 0;
      for (let index = 0; index < chunks; index++) {
        if (state.cancelled) throw new CipiApiError('Upload stopped.', 499);
        const length = Math.min(chunkSize, stat.size - index * chunkSize);
        const buffer = Buffer.alloc(length);
        fs.readSync(fd, buffer, 0, length, index * chunkSize);
        await client.sendChunk(info.upload_id, index, buffer);
        sent += length;
        this.emit('dbupload:progress', { uploadKey: key, sent, size: stat.size });
      }
      return { ok: true, upload_id: info.upload_id };
    } catch (e) {
      if (state.uploadId) {
        try {
          await this.client(serverId).request('delete', '/dbs/uploads/' + encodeURIComponent(state.uploadId));
        } catch {
          // the server drops stale uploads by itself
        }
      }
      return { ok: false, error: toError(e) };
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      this.uploads.delete(key);
    }
  }

  cancelUpload(uploadKey) {
    const state = this.uploads.get(uploadKey);
    if (state) state.cancelled = true;
    return true;
  }
}

function toError(e) {
  if (e instanceof CipiApiError) return e.toJSON();
  return { message: (e && e.message) || String(e), status: 500, details: null };
}

async function resolveIp(url) {
  try {
    const host = new URL(url).hostname;
    if (net.isIP(host)) return host;
    const { address } = await dns.lookup(host);
    return net.isIP(address) ? address : null;
  } catch {
    return null;
  }
}

module.exports = { Service };
