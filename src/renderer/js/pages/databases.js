import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { api, many, invoke, on } from '../bridge.js';
import { icon, pageHeader, empty, alert, modal, fieldError, segmented, skeleton, notify } from '../ui.js';
import { engineLabel, friendlyError, isUnsupported } from '../lib/cipi.js';
import { bytes, plural } from '../lib/format.js';

/** MariaDB and PostgreSQL databases of every server: create, back up, restore (from a server file or a dump on this Mac), rotate passwords, link to apps. */
export class DatabasesPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = {
      dbs: [], enginesBy: {}, defaultEngineBy: {}, serverErrors: {}, enginesUnsupported: {}, loading: true,
      scope: Number(query.server) || 0, engine: query.engine || 'all', search: query.q || '',
      backups: {}, features: {}, appsBy: {},
      create: null, link: null, restore: null, errors: {},
    };
    if (!app.fleet) this.state.scope = app.currentServer() ? app.currentServer().id : 0;
    this.pendingBackup = null;
    this.offProgress = on('dbupload:progress', (p) => {
      const r = this.state.restore;
      if (r && r.uploadKey === p.uploadKey) this.setState({ restore: { ...r, sent: p.sent, size: p.size } });
    });
  }

  onDestroy() {
    this.offProgress();
  }

  title() {
    const s = this.app.server(this.state.scope);
    return s ? 'Databases · ' + s.name : 'Databases';
  }

  servers() {
    if (this.app.fleet) return this.app.activeServers();
    const c = this.app.currentServer();
    return c ? [c] : [];
  }

  init() {
    this.load();
  }

  refresh() {
    return this.load();
  }

  onServersChanged() {
    this.queueRender();
  }

  async load(quiet = false) {
    const servers = this.servers();
    if (!quiet) this.setState({ loading: true });
    if (!servers.length) return this.setState({ loading: false, dbs: [] });
    const ids = servers.map((s) => s.id);
    const [engines, lists] = await Promise.all([many(ids, '/dbs/engines'), many(ids, '/dbs')]);
    const backups = {};
    await Promise.all(ids.map(async (id) => (backups[id] = await invoke('backups:get', { serverId: id }))));
    const dbs = [];
    const enginesBy = {};
    const defaultEngineBy = {};
    const serverErrors = {};
    const enginesUnsupported = {};
    for (const s of servers) {
      const er = engines[s.id];
      if (er && er.data && typeof er.data === 'object') {
        const installed = (Array.isArray(er.data.engines) ? er.data.engines : []).filter((e) => e && typeof e.engine === 'string' && ['installed', 'running'].includes(e.status));
        enginesBy[s.id] = installed;
        let def = er.data.default;
        if (typeof def !== 'string') def = (installed.find((e) => e.default) || {}).engine;
        defaultEngineBy[s.id] = def || (installed[0] && installed[0].engine) || '';
      } else if (er && [403, 404, 405, 501].includes(Number(er.status))) {
        enginesUnsupported[s.id] = true;
        enginesBy[s.id] = [];
      }
      const lr = lists[s.id];
      let data = lr && lr.data;
      if (data && !Array.isArray(data) && Array.isArray(data.databases)) data = data.databases;
      if (!Array.isArray(data)) {
        serverErrors[s.id] = friendlyError({ message: (lr && lr.error) || 'No response', status: lr && lr.status });
        continue;
      }
      for (const db of data) {
        const item = typeof db === 'string' ? { name: db } : db;
        if (!item || !item.name || ['databases', 'name', 'database', 'size', 'engine', 'user'].includes(String(item.name).toLowerCase())) continue;
        dbs.push({
          name: String(item.name),
          size: item.size !== undefined && item.size !== null ? String(item.size) : null,
          engine: typeof item.engine === 'string' && item.engine ? item.engine : null,
          user: item.user ? String(item.user) : null,
          app: typeof item.app === 'string' && item.app ? item.app : null,
          link: typeof item.link === 'string' && item.link ? item.link : null,
          linkable: 'link' in item,
          server_id: s.id,
          server_name: s.name,
        });
      }
    }
    dbs.sort((a, b) => a.name.localeCompare(b.name) || a.server_name.localeCompare(b.server_name));
    this.setState({ dbs, enginesBy, defaultEngineBy, serverErrors, enginesUnsupported, backups, loading: false });
  }

  setScope(id) {
    this.setState({ scope: Number(id) });
    this.app.setQuery({ server: Number(id) || null });
  }

  setEngine(engine) {
    this.setState({ engine });
    this.app.setQuery({ engine: engine === 'all' ? null : engine });
  }

  onModel(path, value) {
    if (path === 'search') this.app.setQuery({ q: value || null });
  }

  suffix(serverId) {
    return this.app.fleet && this.app.activeServers().length > 1 ? ' on ' + this.app.serverName(serverId) : '';
  }

  async featuresOf(serverId) {
    if (this.state.features[serverId]) return this.state.features[serverId];
    let uploads = null;
    try {
      const d = await api(serverId).get('/dbs/uploads/limits');
      if (d && d.max_size && d.chunk_size) uploads = { max_size: Number(d.max_size), chunk_size: Number(d.chunk_size), extensions: d.extensions || [] };
    } catch {
      // API before 1.39, Cipi before 5.9.0, or a token without dbs-manage
    }
    const f = { uploads };
    this.setState({ features: { ...this.state.features, [serverId]: f } });
    return f;
  }

  linksSupported(serverId) {
    return this.state.dbs.some((d) => d.server_id === serverId && d.linkable) || !!(this.state.features[serverId] && this.state.features[serverId].uploads);
  }

  async appsOf(serverId) {
    if (this.state.appsBy[serverId]) return this.state.appsBy[serverId];
    let names = [];
    try {
      const list = await api(serverId).get('/apps');
      names = (Array.isArray(list) ? list : Object.values(list || {})).map((a) => (a && a.app) || '').filter(Boolean).sort();
    } catch {
      // the dialog works without the select
    }
    this.setState({ appsBy: { ...this.state.appsBy, [serverId]: names } });
    return names;
  }

  // ── Create ──────────────────────────────────────────────────────────

  async openCreate() {
    const servers = this.app.activeServers();
    if (!servers.length) return notify.info('Connect a server first.');
    const target = this.state.scope || (this.app.currentServer() || servers[0]).id;
    this.setState({ create: { serverId: target, name: '', engine: '', app: '' }, errors: {} });
    await this.selectCreateServer(target);
  }

  async selectCreateServer(id) {
    id = Number(id);
    const c = this.state.create;
    if (!c) return;
    c.serverId = id;
    if (!(id in this.state.enginesBy) && !this.state.enginesUnsupported[id]) {
      try {
        const d = (await api(id).get('/dbs/engines')) || {};
        const installed = (Array.isArray(d.engines) ? d.engines : []).filter((e) => e && typeof e.engine === 'string' && ['installed', 'running'].includes(e.status));
        this.state.enginesBy[id] = installed;
        this.state.defaultEngineBy[id] = (typeof d.default === 'string' && d.default) || (installed[0] && installed[0].engine) || '';
      } catch (e) {
        if (isUnsupported(e)) this.state.enginesBy[id] = [];
        else notify.error(friendlyError(e));
      }
    }
    const engines = (this.state.enginesBy[id] || []).map((e) => e.engine);
    if (!engines.includes(c.engine)) c.engine = this.state.defaultEngineBy[id] || engines[0] || '';
    this.queueRender();
    await this.featuresOf(id);
    if (this.linksSupported(id)) await this.appsOf(id);
    if (c.app && !(this.state.appsBy[id] || []).includes(c.app)) c.app = '';
    this.queueRender();
  }

  closeCreate() {
    this.setState({ create: null });
  }

  async createDatabase() {
    const c = this.state.create;
    const engines = (this.state.enginesBy[c.serverId] || []).map((e) => e.engine);
    const e = {};
    if (!/^[a-z][a-z0-9]{2,31}$/.test(c.name)) e.name = 'Use 3–32 lowercase letters or digits, starting with a letter (same rule as app names).';
    if (engines.length && !engines.includes(c.engine)) e.engine = 'Choose an engine.';
    if (c.app && !(this.state.appsBy[c.serverId] || []).includes(c.app)) e.app = 'Choose one of the apps of this server.';
    if (Object.keys(e).length) return this.setState({ errors: e });
    const payload = { name: c.name };
    if (c.engine) payload.engine = c.engine;
    if (c.app) payload.app = c.app;
    const job = await this.app.jobs.start({ serverId: c.serverId, label: `Create database ${c.name}${c.app ? ' for ' + c.app : ''}` + this.suffix(c.serverId), request: (a) => a.post('/dbs', payload), owner: this });
    if (job) this.setState({ create: null });
  }

  // ── Link ────────────────────────────────────────────────────────────

  async openLink(name, engine, serverId) {
    serverId = Number(serverId);
    const row = this.state.dbs.find((d) => d.name === name && d.server_id === serverId && (d.engine || '') === engine);
    this.setState({ link: { name, engine, serverId, app: row && row.link === 'linked' ? row.app : '', linked: !!(row && row.link === 'linked') }, errors: {} });
    await this.appsOf(serverId);
  }

  closeLink() {
    this.setState({ link: null });
  }

  async saveLink() {
    const l = this.state.link;
    if (!(this.state.appsBy[l.serverId] || []).includes(l.app)) return this.setState({ errors: { linkApp: 'Choose one of the apps of this server.' } });
    try {
      const payload = { app: l.app };
      if (l.engine) payload.engine = l.engine;
      await api(l.serverId).post(`/dbs/${l.name}/link`, payload);
      notify.success(`${l.name} is now shown as a database of ${l.app}.`);
      this.setState({ link: null });
      this.load(true);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async unlink() {
    const l = this.state.link;
    try {
      await api(l.serverId).delQuery(`/dbs/${l.name}/link`, l.engine ? { engine: l.engine } : undefined);
      notify.success(`${l.name} is no longer linked to an app. The database itself is untouched.`);
      this.setState({ link: null });
      this.load(true);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── Row actions ─────────────────────────────────────────────────────

  backup(name, engine, serverId) {
    serverId = Number(serverId);
    this.pendingBackup = { name, serverId };
    return this.app.jobs.start({ serverId, label: `Back up ${name}` + this.suffix(serverId), request: (a) => a.post(`/dbs/${name}/backup`, engine ? { engine } : {}), owner: this });
  }

  regeneratePassword(name, engine, serverId) {
    serverId = Number(serverId);
    return this.app.jobs.start({ serverId, label: `New password for ${name}` + this.suffix(serverId), request: (a) => a.post(`/dbs/${name}/password`, engine ? { engine } : {}), owner: this });
  }

  async onJobCompleted(job) {
    const file = job.result && job.result.file;
    if (this.pendingBackup && typeof file === 'string' && file) {
      await invoke('backups:remember', { serverId: this.pendingBackup.serverId, database: this.pendingBackup.name, file });
    }
    this.pendingBackup = null;
    this.load(true);
  }

  onJobFailed() {
    this.pendingBackup = null;
    this.load(true);
  }

  // ── Restore ─────────────────────────────────────────────────────────

  async openRestore(name, engine, serverId) {
    serverId = Number(serverId);
    const remembered = (this.state.backups[serverId] || {})[name];
    this.setState({ restore: { name, engine, serverId, mode: 'file', file: remembered || '/home/cipi/backups/', confirmation: '', dump: null, state: 'idle', sent: 0, size: 0, uploadKey: null }, errors: {} });
    await this.featuresOf(serverId);
  }

  setRestoreMode(mode) {
    const r = this.state.restore;
    const uploads = this.state.features[r.serverId] && this.state.features[r.serverId].uploads;
    this.setState({ restore: { ...r, mode: mode === 'upload' && uploads ? 'upload' : 'file' }, errors: {} });
  }

  closeRestore() {
    const r = this.state.restore;
    if (r && r.state === 'uploading') return;
    this.setState({ restore: null });
  }

  async chooseDump() {
    const r = this.state.restore;
    const file = await invoke('dialog:open-dump');
    if (!file) return;
    const limits = this.state.features[r.serverId].uploads;
    const errors = {};
    if (!/\.sql(\.gz)?$/i.test(file.name)) errors.dump = 'Only .sql and .sql.gz files can be restored.';
    else if (file.size > limits.max_size) errors.dump = `This file is ${bytes(file.size)}: over the server's limit of ${bytes(limits.max_size)}.`;
    this.setState({ restore: { ...r, dump: errors.dump ? null : file }, errors });
  }

  async restore() {
    const r = this.state.restore;
    const e = {};
    if (r.confirmation !== r.name) e.confirmation = 'Type the database name to confirm.';
    if (r.mode === 'file' && !/^\/[\w./-]+\.sql\.gz$/.test(r.file)) e.file = 'Use an absolute path to a .sql.gz dump on the server.';
    if (r.mode === 'upload' && !r.dump) e.dump = 'Choose a dump on this Mac.';
    if (Object.keys(e).length) return this.setState({ errors: e });

    if (r.mode === 'file') {
      const payload = { file: r.file };
      if (r.engine) payload.engine = r.engine;
      const job = await this.app.jobs.start({ serverId: r.serverId, label: `Restore ${r.name}` + this.suffix(r.serverId), request: (a) => a.post(`/dbs/${r.name}/restore`, payload), owner: this });
      if (job) this.setState({ restore: null });
      return;
    }

    const uploadKey = 'u' + Date.now();
    this.setState({ restore: { ...r, state: 'uploading', uploadKey, sent: 0, size: r.dump.size }, errors: {} });
    const result = await invoke('dbupload:start', { serverId: r.serverId, file: r.dump.path, uploadKey });
    const current = this.state.restore;
    if (!result.ok) {
      if (current) this.setState({ restore: { ...current, state: 'idle' }, errors: { dump: result.error && result.error.status === 499 ? 'Upload stopped.' : friendlyError(result.error) } });
      return;
    }
    if (current) this.setState({ restore: { ...current, state: 'restoring' } });
    const payload = { upload_id: result.upload_id };
    if (r.engine) payload.engine = r.engine;
    const job = await this.app.jobs.start({ serverId: r.serverId, label: `Restore ${r.name} from ${r.dump.name}` + this.suffix(r.serverId), request: (a) => a.post(`/dbs/${r.name}/restore`, payload), owner: this });
    this.setState({ restore: job ? null : { ...this.state.restore, state: 'idle' } });
  }

  stopUpload() {
    const r = this.state.restore;
    if (r && r.uploadKey) invoke('dbupload:cancel', { uploadKey: r.uploadKey });
  }

  // ── View ────────────────────────────────────────────────────────────

  view() {
    const s = this.state;
    const servers = this.servers();
    const multi = this.app.fleet && servers.length > 1;
    const scopeServer = this.app.server(s.scope);
    const scoped = s.scope ? s.dbs.filter((d) => d.server_id === s.scope) : s.dbs;

    const cards = {};
    for (const sv of servers) {
      if (s.scope && sv.id !== s.scope) continue;
      for (const e of s.enginesBy[sv.id] || []) {
        cards[e.engine] = cards[e.engine] || { engine: e.engine, servers: 0, port: null, default: false };
        cards[e.engine].servers++;
        cards[e.engine].port = e.port || cards[e.engine].port;
        if (s.scope && s.defaultEngineBy[sv.id] === e.engine) cards[e.engine].default = true;
      }
    }
    const counts = { all: scoped.length };
    for (const d of scoped) {
      const e = d.engine || 'mariadb';
      counts[e] = (counts[e] || 0) + 1;
      cards[e] = cards[e] || { engine: e, servers: 0, port: null, default: false };
    }
    const engineCards = Object.values(cards).sort((a, b) => a.engine.localeCompare(b.engine));
    const needle = s.search.trim().toLowerCase();
    const visible = scoped.filter((d) => (s.engine === 'all' || (d.engine || 'mariadb') === s.engine) && (!needle || (d.name + ' ' + (d.user || '') + ' ' + d.server_name).toLowerCase().includes(needle)));
    const errors = s.scope ? (s.serverErrors[s.scope] ? { [s.scope]: s.serverErrors[s.scope] } : {}) : s.serverErrors;
    const showApp = scoped.some((d) => d.linkable);
    const serverCounts = {};
    for (const d of s.dbs) serverCounts[d.server_id] = (serverCounts[d.server_id] || 0) + 1;

    let body;
    if (!servers.length) body = html`<div class="card">${empty('servers', 'No server connected', 'Connect a Cipi server first.', html`<a href="#/connections?add=1" class="btn btn-primary">Connect a server</a>`)}</div>`;
    else if (s.loading) body = html`<div class="card card-flush">${[1, 2, 3].map(() => html`<div class="flex items-center gap-4 px-5 py-4 border-b">${skeleton('w-32')}${skeleton('w-24')}${skeleton('w-20', 'h-4', 'ml-auto')}</div>`)}</div>`;
    else if (!scoped.length && (s.scope ? s.serverErrors[s.scope] : !s.dbs.length && Object.keys(s.serverErrors).length)) body = html`<div class="card">${empty('warning', scopeServer ? `Databases on ${scopeServer.name} could not be loaded` : 'Databases could not be loaded', 'The server did not answer — the reason is above.', html`<button type="button" data-action="refresh" class="btn btn-primary">Try again</button>`)}</div>`;
    else if (!scoped.length) body = html`<div class="card">${empty('database', scopeServer ? `No databases on ${scopeServer.name} yet` : 'No databases yet', 'Laravel apps get their own database automatically. Create extra ones here — credentials are shown once.', html`<button type="button" data-action="openCreate" class="btn btn-primary">${icon('plus')} Create database</button>`)}</div>`;
    else if (!visible.length) body = html`<div class="card">${empty('search', 'No databases match your filters')}</div>`;
    else {
      body = html`<div class="card card-flush"><div class="table-scroll"><table>
        <thead><tr><th>Database</th>${multi && !s.scope ? html`<th>Server</th>` : ''}${showApp ? html`<th title="The app a database belongs to: created with it, named after it, or linked here (Cipi 5.9.0+)">App</th>` : ''}<th>Engine</th><th>User</th><th class="text-right">Size</th><th>Last backup</th><th class="text-right">Actions</th></tr></thead>
        <tbody>${visible.map((d) => this.row(d, multi && !s.scope, showApp))}</tbody>
      </table></div></div>
      <p class="text-xs text-subtle mt-3">${visible.length} of ${scoped.length} databases${scopeServer ? ' on ' + scopeServer.name : multi ? ` on ${servers.length} servers` : ''} · Dropping a database stays on the server CLI (<code>cipi db delete</code>) by design.</p>`;
    }

    return html`
      ${pageHeader({
        title: 'Databases',
        subtitle: scopeServer ? html`MariaDB and PostgreSQL on <strong class="text-strong">${scopeServer.name}</strong>. ${multi ? html`<button type="button" data-action="setScope" data-arg="0" class="text-link">Show every server</button>` : ''}` : multi ? 'MariaDB and PostgreSQL databases on every connected server.' : 'MariaDB and PostgreSQL databases.',
        actions: servers.length ? html`<button type="button" data-action="refresh" class="btn btn-secondary">${icon('refresh', s.loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4')} Refresh</button><button type="button" data-action="openCreate" class="btn btn-primary">${icon('plus')} Create database</button>` : '',
      })}
      ${!s.loading && Object.keys(errors).length ? alert('danger', html`<ul class="space-y-0.5">${Object.entries(errors).map(([id, m]) => html`<li><strong class="text-strong">${this.app.serverName(id)}</strong> — ${m}</li>`)}</ul>`, Object.keys(errors).length === 1 ? 'One server did not answer' : `${Object.keys(errors).length} servers did not answer`, 'mb-4') : ''}
      ${!s.loading && engineCards.length
        ? html`<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">${engineCards.map((c) => html`<div class="card">
            <div class="flex items-center justify-between gap-2"><p class="stat-label">${engineLabel(c.engine)}</p>${c.default ? html`<span class="badge badge-accent">Default</span>` : ''}</div>
            <p class="stat-value mt-1">${counts[c.engine] || 0}</p>
            <p class="stat-meta">${plural('database', counts[c.engine] || 0)}${s.scope && c.port ? ' · port ' + c.port : multi && !s.scope && c.servers ? ` · on ${c.servers} ${plural('server', c.servers)}` : ''}</p>
          </div>`)}</div>`
        : !s.loading && Object.keys(s.enginesUnsupported).length
          ? alert('info', 'Engine details need API 1.12+ (Cipi 4.8). Databases are listed without engine information.', null, 'mb-4')
          : ''}
      ${servers.length
        ? html`<div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div class="flex flex-wrap items-center gap-2">
              ${multi ? segmented([{ value: '0', label: 'All servers', count: s.dbs.length }, ...servers.map((sv) => ({ value: String(sv.id), label: sv.name, count: serverCounts[sv.id] || 0, title: sv.host, prefix: html`<span class="dot ${s.serverErrors[sv.id] ? 'dot-red' : 'dot-green'}" style="width:.4rem;height:.4rem;box-shadow:none;margin-right:.4rem;vertical-align:middle"></span>` }))], String(s.scope), 'setScope', 'Filter by server') : ''}
              ${segmented([{ value: 'all', label: 'All', count: counts.all }, ...engineCards.map((c) => ({ value: c.engine, label: engineLabel(c.engine), count: counts[c.engine] || 0 }))], s.engine, 'setEngine', 'Filter by engine')}
            </div>
            <div class="search-input" style="min-width: 14rem;">${icon('search')}<input type="search" data-model="search" data-live="input" value="${s.search}" placeholder="${multi && !s.scope ? 'Search databases, servers…' : 'Search databases…'}" aria-label="Search databases"></div>
          </div>`
        : ''}
      ${body}
      ${s.create ? this.createModal() : ''}
      ${s.link ? this.linkModal() : ''}
      ${s.restore ? this.restoreModal() : ''}`;
  }

  row(d, showServer, showApp) {
    const engine = d.engine || '';
    const last = (this.state.backups[d.server_id] || {})[d.name];
    const args = JSON.stringify([d.name, engine, d.server_id]);
    const linkTitle = { linked: 'Linked to this app here or with cipi db link', own: 'Created with this app', namespace: 'Named after this app' }[d.link] || '';
    return html`<tr>
      <td class="font-mono font-semibold text-strong">${d.name}</td>
      ${showServer ? html`<td class="whitespace-nowrap"><button type="button" data-action="setScope" data-arg="${d.server_id}" class="badge badge-neutral" title="Only the databases on ${d.server_name}">${icon('server', 'h-3 w-3')} ${d.server_name}</button></td>` : ''}
      ${showApp
        ? html`<td class="whitespace-nowrap">${d.app
            ? html`<a href="#/apps/${d.server_id}/${encodeURIComponent(d.app)}" class="row-link" title="${linkTitle}">${d.app}</a>${d.link === 'linked' ? html`<span class="badge badge-mono ml-1">linked</span>` : ''}`
            : d.linkable
              ? html`<span class="text-subtle">—</span>`
              : html`<span class="text-subtle" title="This server does not report it (needs Cipi 5.9.0 and API 1.39)">n/a</span>`}</td>`
        : ''}
      <td><span class="badge ${engine === 'pgsql' ? 'badge-blue' : 'badge-neutral'}">${engineLabel(engine || null)}</span></td>
      <td class="font-mono text-xs text-muted">${d.user || '—'}</td>
      <td class="text-right tabular-nums text-soft">${d.size || '—'}</td>
      <td class="text-xs text-muted font-mono truncate" style="max-width: 16rem;" title="${last || ''}">${last ? last.split('/').pop() : '—'}</td>
      <td><div class="btn-actions">
        <button type="button" data-action="backup" data-args="${args}" class="btn btn-ghost btn-sm" title="Dump to /home/cipi/backups">${icon('download')} Backup</button>
        <button type="button" data-action="openRestore" data-args="${args}" class="btn btn-ghost btn-sm">${icon('upload')} Restore</button>
        <div class="dropdown">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-dropdown aria-label="More">${icon('more')}</button>
          <div class="dropdown-menu" hidden>
            <button type="button" class="dropdown-item" data-action="regeneratePassword" data-args="${args}" data-confirm="Generate a new password for ${d.name}? Apps using it need the new DB_PASSWORD.">${icon('key')} New password</button>
            ${d.linkable && d.link !== 'own' ? html`<button type="button" class="dropdown-item" data-action="openLink" data-args="${args}">${icon('link')} ${d.link === 'linked' ? 'Change app link' : 'Link to an app'}</button>` : ''}
          </div>
        </div>
      </div></td>
    </tr>`;
  }

  createModal() {
    const c = this.state.create;
    const e = this.state.errors;
    const servers = this.app.activeServers();
    const engines = this.state.enginesBy[c.serverId] || [];
    const def = this.state.defaultEngineBy[c.serverId];
    const apps = this.state.appsBy[c.serverId] || [];
    return modal({
      title: 'Create database',
      subtitle: `On ${this.app.serverName(c.serverId)} — a user with the same name is created; its password is shown once.`,
      close: 'closeCreate',
      persistent: true,
      form: 'createDatabase',
      body: html`<div class="modal-body space-y-4">
        ${servers.length > 1 ? html`<div><label for="db-server">Server</label><select id="db-server" data-change="selectCreateServer">${servers.map((s) => html`<option value="${s.id}" ${s.id === c.serverId ? raw('selected') : ''}>${s.name} — ${s.host}</option>`)}</select></div>` : ''}
        <div><label for="db-name">Name</label><input id="db-name" type="text" data-model="create.name" value="${c.name}" placeholder="analytics" autocomplete="off" autofocus>${fieldError(e, 'name')}</div>
        ${engines.length
          ? html`<div><span class="label">Engine</span><div class="grid grid-cols-2 gap-2">${engines.map((x) => html`<label class="check-card"><input type="radio" name="db-engine" data-model="create.engine" value="${x.engine}" ${x.engine === c.engine ? raw('checked') : ''}><span><span class="check-card-title">${engineLabel(x.engine)}</span><span class="check-card-text">${def === x.engine ? 'Server default' : 'Installed'}${x.port ? ' · port ' + x.port : ''}</span></span></label>`)}</div>${fieldError(e, 'engine')}</div>`
          : ''}
        ${apps.length
          ? html`<div><label for="db-app">Belongs to app <span class="text-subtle font-normal">— optional</span></label>
              <select id="db-app" data-model="create.app"><option value="">No app — a database on its own</option>${apps.map((a) => html`<option value="${a}" ${a === c.app ? raw('selected') : ''}>${a}</option>`)}</select>
              <p class="field-hint">For the database of a WordPress or another custom app, or a second database of a Laravel app: it is then shown with that app. A label only — nothing is written to the app.</p>${fieldError(e, 'app')}</div>`
          : ''}
      </div>`,
      footer: html`<button type="button" data-action="closeCreate" class="btn btn-secondary">Cancel</button><button type="submit" class="btn btn-primary"><span>Create database</span></button>`,
    });
  }

  linkModal() {
    const l = this.state.link;
    const apps = this.state.appsBy[l.serverId] || [];
    return modal({
      title: `Link ${l.name} to an app`,
      subtitle: "It is then shown as that app's database. A label: the database keeps its user and password, and stays when the app is deleted.",
      close: 'closeLink',
      persistent: true,
      form: 'saveLink',
      body: html`<div class="modal-body space-y-4">${apps.length
        ? html`<div><label for="link-app">App</label><select id="link-app" data-model="link.app"><option value="">Choose an app…</option>${apps.map((a) => html`<option value="${a}" ${a === l.app ? raw('selected') : ''}>${a}</option>`)}</select>${fieldError(this.state.errors, 'linkApp')}</div>`
        : html`<p class="text-muted text-sm">There is no app on this server to link it to.</p>`}</div>`,
      footer: html`${l.linked ? html`<button type="button" data-action="unlink" class="btn btn-ghost danger" style="margin-right:auto">Remove the link</button>` : ''}
        <button type="button" data-action="closeLink" class="btn btn-secondary">Cancel</button>
        <button type="submit" class="btn btn-primary" ${!apps.length ? raw('disabled') : ''}>${icon('link')} Link</button>`,
    });
  }

  restoreModal() {
    const r = this.state.restore;
    const e = this.state.errors;
    const features = this.state.features[r.serverId];
    const uploads = features && features.uploads;
    const busy = r.state !== 'idle';
    const percent = r.size ? Math.round((r.sent / r.size) * 100) : 0;
    const warning = alert('warn', html`The dump replaces the current contents of <strong>${r.name}</strong>. Take a backup first if you may need them.`);
    const confirmField = html`<div><label for="restore-confirm">Type <code>${r.name}</code> to confirm</label><input id="restore-confirm" type="text" data-model="restore.confirmation" value="${r.confirmation}" autocomplete="off" ${busy ? raw('disabled') : ''}>${fieldError(e, 'confirmation')}</div>`;

    const body = r.mode === 'upload' && uploads
      ? html`<div class="modal-body space-y-4">${warning}
          <div>
            <span class="label">Dump on this Mac</span>
            <div class="flex items-center gap-3">
              <button type="button" data-action="chooseDump" class="btn btn-secondary" ${busy ? raw('disabled') : ''}>${icon('document')} Choose file…</button>
              <span class="text-sm ${r.dump ? 'text-strong font-mono' : 'text-muted'} truncate">${r.dump ? `${r.dump.name} · ${bytes(r.dump.size)}` : 'No file chosen'}</span>
            </div>
            <p class="field-hint">A <code>.sql</code> or <code>.sql.gz</code> up to ${bytes(uploads.max_size)}. It is sent in pieces of ${bytes(uploads.chunk_size)}, checked on the server, and deleted there after the restore.</p>
            ${fieldError(e, 'dump')}
          </div>
          ${busy
            ? html`<div><div class="upload-bar" role="progressbar" aria-valuenow="${percent}"><div class="upload-bar-fill" style="width:${r.state === 'restoring' ? 100 : percent}%"></div></div>
                <p class="text-xs text-muted mt-1.5 tabular-nums">${r.state === 'uploading' ? `${bytes(r.sent)} of ${bytes(r.size)} · ${percent}%` : 'Uploaded — starting the restore…'}</p></div>`
            : ''}
          ${confirmField}
        </div>`
      : html`<div class="modal-body space-y-4">${warning}
          <div><label for="restore-file">Dump file on the server</label><input id="restore-file" type="text" data-model="restore.file" value="${r.file}" class="font-mono" placeholder="/home/cipi/backups/${r.name}_2026-10-07_0300.sql.gz"><p class="field-hint">A <code>.sql.gz</code> created by Backup or <code>cipi db backup</code>.</p>${fieldError(e, 'file')}</div>
          ${confirmField}
        </div>`;

    return html`<div class="modal-overlay" role="dialog" aria-modal="true" data-escape="closeRestore"><div class="modal-content"><form data-submit="restore" novalidate>
      <div class="modal-header"><div><h2 class="modal-title">Restore ${r.name}</h2><p class="text-xs text-muted mt-0.5">${this.app.serverName(r.serverId)}</p></div>${!busy ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="closeRestore" aria-label="Close">${icon('x')}</button>` : ''}</div>
      ${uploads
        ? html`<div class="modal-tabs" role="tablist">
            <button type="button" class="${cls('modal-tab', { active: r.mode === 'file' })}" data-action="setRestoreMode" data-arg="file" ${busy ? raw('disabled') : ''}>A file on the server</button>
            <button type="button" class="${cls('modal-tab', { active: r.mode === 'upload' })}" data-action="setRestoreMode" data-arg="upload" ${busy ? raw('disabled') : ''}>${icon('upload')} Upload from this Mac</button>
          </div>`
        : ''}
      ${body}
      <div class="modal-footer">
        ${r.state === 'uploading'
          ? html`<button type="button" class="btn btn-secondary" data-action="stopUpload">Stop the upload</button>`
          : html`<button type="button" data-action="closeRestore" class="btn btn-secondary" ${busy ? raw('disabled') : ''}>Cancel</button>`}
        <button type="submit" class="btn btn-danger-solid" ${busy ? raw('disabled') : ''}>${icon('upload')} ${r.mode === 'upload' ? 'Upload and restore' : 'Restore'}</button>
      </div>
    </form></div></div>`;
  }
}
