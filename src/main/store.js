'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Everything the app keeps between launches, in one JSON file in the app's
 * user-data folder (~/Library/Application Support/Cipi/cipi-desktop.json):
 * the connections, the settings and a few remembered values.
 *
 * API tokens are stored encrypted by the cipher the main process hands in —
 * Electron's safeStorage, whose key lives in the macOS Keychain. The file on
 * disk never holds a token in clear text.
 */

const DEFAULT_SETTINGS = {
  theme: 'system', // system | light | dark
  timezone: '', // '' = the Mac's own time zone
  fleetView: true, // every server in one list (Apps, Databases)
  serverNav: 'sidebar', // sidebar | picker
  currentServerId: null, // the server in view when fleet view is off
  notifyJobs: true, // a macOS notification when a job ends while the window is in the background
  jobPollMs: 1500,
  jobPollMax: 400,
  httpTimeout: 30,
  httpDiskTimeout: 180,
  presets: { artisan: null, run: null }, // null = the defaults
};

class Store {
  /**
   * @param {string} dir  where the file lives
   * @param {{ encrypt(s: string): string, decrypt(s: string): string, available(): boolean, label?: string }} cipher
   */
  constructor(dir, cipher) {
    this.file = path.join(dir, 'cipi-desktop.json');
    this.cipher = cipher;
    this.data = { version: 1, servers: [], settings: { ...DEFAULT_SETTINGS }, backups: {}, nextId: 1 };
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (raw && typeof raw === 'object') {
        this.data.servers = Array.isArray(raw.servers) ? raw.servers : [];
        this.data.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
        this.data.settings.presets = { ...DEFAULT_SETTINGS.presets, ...((raw.settings || {}).presets || {}) };
        this.data.backups = raw.backups && typeof raw.backups === 'object' ? raw.backups : {};
        this.data.nextId = Number(raw.nextId) || this.data.servers.reduce((max, s) => Math.max(max, s.id), 0) + 1;
      }
    } catch {
      // first launch, or an unreadable file: start empty
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  // ── Servers ─────────────────────────────────────────────────────────

  /** Servers as the renderer sees them: no token, only its last four characters. */
  publicServers() {
    return this.data.servers
      .map((s) => this.publicServer(s))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  publicServer(s) {
    const token = this.token(s.id);
    return {
      id: s.id,
      name: s.name,
      url: s.url,
      host: hostOf(s.url),
      ip: s.ip || null,
      is_active: s.is_active !== false,
      last_connected_at: s.last_connected_at || null,
      last_error: s.last_error || null,
      token_hint: token ? '…' + token.slice(-4) : null,
      created_at: s.created_at || null,
    };
  }

  server(id) {
    return this.data.servers.find((s) => s.id === Number(id)) || null;
  }

  token(id) {
    const s = this.server(id);
    if (!s || !s.token) return null;
    try {
      return this.cipher.decrypt(s.token);
    } catch {
      return null;
    }
  }

  /** @returns {{ url: string, token: string }|null} what the API client needs */
  credentials(id) {
    const s = this.server(id);
    const token = this.token(id);
    return s && token ? { url: s.url, token } : null;
  }

  addServer({ name, url, ip, token }) {
    const id = this.data.nextId++;
    this.data.servers.push({
      id,
      name,
      url,
      ip: ip || null,
      token: this.cipher.encrypt(token),
      is_active: true,
      last_connected_at: null,
      last_error: null,
      created_at: new Date().toISOString(),
    });
    this.save();
    return id;
  }

  updateServer(id, fields) {
    const s = this.server(id);
    if (!s) return false;
    for (const key of ['name', 'url', 'ip', 'is_active', 'last_error', 'last_connected_at']) {
      if (key in fields) s[key] = fields[key];
    }
    if (fields.token) s.token = this.cipher.encrypt(fields.token);
    this.save();
    return true;
  }

  removeServer(id) {
    const before = this.data.servers.length;
    this.data.servers = this.data.servers.filter((s) => s.id !== Number(id));
    delete this.data.backups[id];
    if (this.data.servers.length !== before) this.save();
  }

  nameTaken(name, exceptId = null) {
    return this.data.servers.some((s) => s.name.toLowerCase() === String(name).toLowerCase() && s.id !== Number(exceptId));
  }

  /** Avoid a write on every API call: refresh at most once a minute. Returns true when the visible state changed. */
  markConnected(id) {
    const s = this.server(id);
    if (!s) return false;
    const recent = s.last_connected_at && Date.now() - Date.parse(s.last_connected_at) < 60000;
    if (!s.last_error && recent) return false;
    const changed = !!s.last_error;
    s.last_connected_at = new Date().toISOString();
    s.last_error = null;
    this.save();
    return changed || !recent;
  }

  markError(id, message) {
    const s = this.server(id);
    if (!s || s.last_error === message) return false;
    s.last_error = message;
    this.save();
    return true;
  }

  // ── Settings ────────────────────────────────────────────────────────

  settings() {
    return { ...this.data.settings, encryption: this.cipher.label || 'keychain' };
  }

  updateSettings(patch) {
    const next = { ...this.data.settings };
    for (const [key, value] of Object.entries(patch || {})) {
      if (!(key in DEFAULT_SETTINGS)) continue;
      next[key] = value;
    }
    next.presets = { ...DEFAULT_SETTINGS.presets, ...(next.presets || {}) };
    this.data.settings = next;
    this.save();
    return this.settings();
  }

  // ── Remembered backup files (restore suggests the last one) ────────

  backups(serverId) {
    return { ...(this.data.backups[serverId] || {}) };
  }

  rememberBackup(serverId, database, file) {
    this.data.backups[serverId] = { ...(this.data.backups[serverId] || {}), [database]: file };
    this.save();
  }

  // ── Export / import of connections (tokens stay out) ───────────────

  exportConnections() {
    return this.data.servers.map((s) => ({ name: s.name, url: s.url, ip: s.ip || null }));
  }
}

function hostOf(url) {
  try {
    const u = new URL(url);
    let host = u.hostname;
    if (u.port) host += ':' + u.port;
    if (u.pathname && u.pathname !== '/') host += u.pathname.replace(/\/$/, '');
    return host;
  } catch {
    return String(url || '');
  }
}

module.exports = { Store, DEFAULT_SETTINGS, hostOf };
