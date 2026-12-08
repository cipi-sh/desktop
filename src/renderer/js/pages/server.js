import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { api } from '../bridge.js';
import { icon, pageHeader, empty, alert, modal, fieldError, skeleton, copyable, terminal, progress, dot, notify, tabs as tabNav } from '../ui.js';
import { engineLabel, friendlyError, isUnsupported, apiReason, PhpVersions } from '../lib/cipi.js';
import { ago, number, diskSize, diskMb, meterClass, plural, pluralCount } from '../lib/format.js';

const TABS = {
  overview: 'Overview', domain: 'Domain', disk: 'Disk', php: 'PHP', node: 'Node', engines: 'Databases', backups: 'Backups', services: 'Services',
  health: 'Health', monitor: 'Monitor', smtp: 'Email', ssh: 'SSH', search: 'Search', packages: 'Packages', zt: 'Zero Trust', ip: 'API access',
};
const NODE_MAJORS = ['26', '24', '22', '20'];
const BACKUP_EVERY = { '15m': 'Every 15 minutes', '30m': 'Every 30 minutes', '1h': 'Every hour', '6h': 'Every 6 hours', '12h': 'Every 12 hours', '1d': 'Every day (02:00)', '7d': 'Every 7 days (02:00)' };
const GLOB = /^[A-Za-z0-9_.*?[\]-]{1,64}(\s*[,\s]\s*[A-Za-z0-9_.*?[\]-]{1,64})*$/;
const TABLE_GLOB = /^[A-Za-z0-9_.*?[\]-]{1,128}(\s*[,\s]\s*[A-Za-z0-9_.*?[\]-]{1,128})*$/;

/** One server: status, disk, PHP, Node, database engines, backups, services, monitor, email, SSH keys, search, packages, Zero Trust, API IP whitelist. */
export class ServerPage extends Component {
  constructor(app, params, query) {
    super(app);
    const servers = app.activeServers();
    const requested = params.serverId ? app.server(params.serverId) : null;
    const server = requested && requested.is_active ? requested : !params.serverId ? app.currentServer() : null;
    this.serverId = server ? server.id : null;
    this.missing = params.serverId && !server;
    this.state = {
      tab: TABS[query.tab] ? query.tab : 'overview', loaded: {}, unsupported: {}, reason: {}, tabError: {}, errors: {},
      status: {}, services: [], monitor: {}, healthChecks: [], disk: {}, diskDbs: [], diskDbsError: null,
      php: { default: null, installable: [], versions: [] }, phpInstall: '', node: [], nodeInstall: '', nodeRestart: true,
      engines: { default: null, engines: [] }, sshKeys: [], sshKey: '', search: {}, packages: [], zt: {}, ip: {}, ipEntry: '',
      serverDomain: {}, domainInput: '', domainSsl: true, domainSkipDns: false, domainRefused: null,
      smtp: {}, smtpForm: { host: '', port: '587', user: '', password: '', from: '', to: '', tls: true, enabled: true, test: true },
      backup: {}, backupRuns: null, backupRunErrors: [], backupTest: null, backupForm: null,
    };
    this.backupPoll = null;
    if (servers.length && !this.serverId) this.missing = true;
  }

  title() {
    const s = this.app.server(this.serverId);
    return s ? 'Server · ' + s.name : 'Server';
  }

  get api() {
    return api(this.serverId);
  }

  init() {
    if (this.serverId) this.loadTab(this.state.tab);
  }

  refresh() {
    this.setState({ loaded: {}, reason: {}, tabError: {} });
    return this.loadTab(this.state.tab).then(() => notify.info('Refreshed.'));
  }

  onServersChanged() {
    this.queueRender();
  }

  setTab(tab) {
    if (!TABS[tab]) return;
    this.setState({ tab, errors: {} });
    this.app.setQuery({ tab: tab === 'overview' ? null : tab });
    if (!this.state.loaded[tab]) return this.loadTab(tab);
  }

  switchServer(id) {
    this.app.navigate(`#/servers/${id}` + (this.state.tab !== 'overview' ? `?tab=${this.state.tab}` : ''));
  }

  async guard(tab, loader) {
    const reason = { ...this.state.reason };
    const tabError = { ...this.state.tabError };
    delete reason[tab];
    delete tabError[tab];
    try {
      await loader();
      this.setState({ unsupported: { ...this.state.unsupported, [tab]: false }, reason, tabError });
    } catch (e) {
      if (isUnsupported(e) || e.status === 503) {
        reason[tab] = apiReason(e);
        this.setState({ unsupported: { ...this.state.unsupported, [tab]: true }, reason, tabError });
      } else {
        notify.error(friendlyError(e));
        tabError[tab] = apiReason(e);
        this.setState({ reason, tabError });
      }
    } finally {
      this.setState({ loaded: { ...this.state.loaded, [tab]: true } });
    }
  }

  loadTab(tab) {
    const c = this.api;
    const loaders = {
      overview: async () => {
        const [status, services, monitor, health] = await Promise.allSettled([c.get('/status'), c.get('/services'), c.get('/monitor'), c.get('/health')]);
        if (status.status === 'rejected') throw status.reason;
        this.setState({
          status: status.value || {},
          services: services.status === 'fulfilled' && Array.isArray(services.value) ? services.value : [],
          monitor: monitor.status === 'fulfilled' ? monitor.value || {} : {},
          healthChecks: health.status === 'fulfilled' && Array.isArray(health.value) ? health.value : [],
        });
      },
      domain: async () => {
        const sd = (await c.get('/server/domain')) || {};
        this.setState({ serverDomain: sd, domainInput: this.state.domainInput || String(sd.wildcard || (sd.domain ? '*.' + sd.domain : '')), domainRefused: null });
      },
      disk: async () => {
        this.setState({ disk: (await c.get('/disk', undefined, { slow: true })) || {}, diskDbs: [], diskDbsError: null });
        try {
          const dbs = await c.get('/disk/dbs', undefined, { slow: true });
          this.setState({ diskDbs: (Array.isArray(dbs) ? dbs : []).filter((e) => e && e.engine) });
        } catch (e) {
          this.setState({ diskDbsError: friendlyError(e) });
        }
      },
      php: async () => {
        const php = { default: null, installable: [], versions: [], ...((await c.get('/php')) || {}) };
        const installed = php.versions.map((v) => v.version);
        const candidates = (php.installable.length ? php.installable : ['8.3', '8.4', '8.5']).filter((v) => !installed.includes(v));
        this.setState({ php, phpInstall: candidates[0] || '' });
      },
      node: async () => {
        const data = await c.get('/node');
        const node = (data && Array.isArray(data.runtimes) ? data.runtimes : Array.isArray(data) ? data : []).filter((r) => r && r.major);
        this.state.node = node;
        const installable = this.nodeInstallable();
        this.setState({ node, nodeInstall: installable.includes(this.state.nodeInstall) ? this.state.nodeInstall : installable[0] || '' });
      },
      engines: async () => this.setState({ engines: { default: null, engines: [], ...((await c.get('/dbs/engines')) || {}) } }),
      backups: () => this.loadBackups(),
      services: async () => this.setState({ services: (await c.get('/services')) || [] }),
      health: async () => this.setState({ healthChecks: (await c.get('/health')) || [] }),
      monitor: async () => this.setState({ monitor: (await c.get('/monitor')) || {} }),
      smtp: async () => this.syncSmtp((await c.get('/smtp')) || {}),
      ssh: async () => this.setState({ sshKeys: (await c.get('/ssh/keys')) || [] }),
      search: async () => this.setState({ search: (await c.get('/search')) || {} }),
      packages: async () => {
        const d = await c.get('/packages');
        this.setState({ packages: d && Array.isArray(d.packages) ? d.packages : Array.isArray(d) ? d : [] });
      },
      zt: async () => this.setState({ zt: (await c.get('/zt')) || {} }),
      ip: async () => this.setState({ ip: (await c.get('/ip-whitelist')) || {} }),
    };
    return this.guard(tab, loaders[tab] || (() => {}));
  }

  job(label, request) {
    return this.app.jobs.start({ serverId: this.serverId, label, request, owner: this });
  }

  onJobCompleted() {
    this.state.loaded = {};
    this.loadTab(this.state.tab);
  }

  onJobFailed() {
    this.onJobCompleted();
  }

  // ── Domain: one wildcard record for webhooks, previews and the API name ──

  /** "*.Example.com" or "example.com" → "*.example.com"; null for what is not a domain. */
  static wildcard(input) {
    let d = String(input || '').trim().toLowerCase();
    if (d.startsWith('*.')) d = d.slice(2);
    d = d.replace(/\.$/, '');
    if (!d || d.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/.test(d)) return null;
    return '*.' + d;
  }

  async saveServerDomain() {
    const wildcard = ServerPage.wildcard(this.state.domainInput);
    if (!wildcard) return this.setState({ errors: { domainInput: 'Enter a wildcard record that points at this server: *.example.com, or *.cipi.example.com.' } });
    const payload = { domain: wildcard };
    if (!this.state.domainSsl) payload.ssl = false;
    if (this.state.domainSkipDns) payload.skip_dns_check = true;
    this.setState({ errors: {}, domainInput: wildcard, domainRefused: null });
    this.domainPending = true;
    await this.job('Server domain ' + wildcard, (a) => a.put('/server/domain', payload)).finally(() => { this.domainPending = false; });
  }

  async removeServerDomain() {
    this.setState({ domainRefused: null });
    this.domainPending = true;
    const job = await this.job('Remove the server domain', (a) => a.del('/server/domain')).finally(() => { this.domainPending = false; });
    if (job) this.setState({ domainInput: '' });
  }

  /** What the server refused (422: DNS not pointing here, previews still under the domain) shows by the form. */
  onJobError(e, message) {
    if (this.domainPending && e.status === 422) this.setState({ domainRefused: message });
  }

  async syncServerDomain() {
    try {
      const sd = await this.api.post('/server/domain/sync');
      if (sd && typeof sd === 'object') this.setState({ serverDomain: { ...this.state.serverDomain, ...sd } });
      notify.success('Webhook endpoints written again.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  domainView(server) {
    const s = this.state;
    const sd = s.serverDomain || {};
    const on = !!sd.configured;
    const base = String(sd.domain || '');
    const hooks = sd.webhooks && typeof sd.webhooks === 'object' ? sd.webhooks : {};
    const hookApps = (Array.isArray(hooks.apps) ? hooks.apps : []).filter((x) => typeof x === 'string');
    const previews = (Array.isArray(sd.previews) ? sd.previews : []).filter((x) => x && typeof x === 'object');
    const example = base || 'example.com';
    const ip = (s.status.system || {}).ip || server.ip;
    return html`<div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
      <div class="lg:col-span-3 space-y-4">
        <div class="card">
          <div class="card-header">
            <div><h2 class="card-title flex items-center gap-2">${icon('globe')} The server’s domain</h2><p class="card-subtitle">One wildcard DNS record that points at this server — <code>*.example.com</code>, or a level down, <code>*.cipi.example.com</code>. Cipi makes the names it needs under it; your apps keep the domains they have.</p></div>
            ${on ? html`<span class="badge badge-green">*.${base}</span>` : html`<span class="badge badge-neutral">Not set</span>`}
          </div>
          <form data-submit="saveServerDomain" class="space-y-4">
            <div>
              <label for="sd-domain">Wildcard record</label>
              <input id="sd-domain" type="text" data-model="domainInput" value="${s.domainInput}" class="font-mono" placeholder="*.example.com" autocomplete="off" spellcheck="false">
              ${fieldError(s.errors, 'domainInput')}
              <p class="field-hint">Create the record at your DNS provider first: type <code>A</code>, name <code>*</code> (or <code>*.cipi</code>), value this server’s address${ip ? ' — ' + ip : ''}. Cipi checks that it reaches the server before it changes anything.</p>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
              <label class="check-card"><input type="checkbox" data-model="domainSsl" ${s.domainSsl ? raw('checked') : ''}><span><span class="check-card-title">Issue the certificate</span><span class="check-card-text">For the webhook address. Git providers call <code>https</code>: leave it on.</span></span></label>
              <label class="check-card"><input type="checkbox" data-model="domainSkipDns" ${s.domainSkipDns ? raw('checked') : ''}><span><span class="check-card-title">Skip the DNS check</span><span class="check-card-text">Only when the server sits behind a proxy and cannot see its own public address.</span></span></label>
            </div>
            ${s.domainRefused ? alert('danger', s.domainRefused, 'Refused — nothing changed') : ''}
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex gap-2">${on
                ? html`<button type="button" data-action="syncServerDomain" class="btn btn-ghost btn-sm" title="Write every app's webhook endpoint again">${icon('refresh')} Write endpoints again</button>
                  <button type="button" data-action="removeServerDomain" class="btn btn-ghost btn-sm" data-confirm="Remove the server's domain? The webhook address stops answering: webhooks Cipi registered go back to each app's own domain, where a Laravel app needs the cipi/agent package to deploy on push.">${icon('trash')} Remove</button>`
                : ''}</div>
              <button type="submit" class="btn btn-primary">${on ? 'Save domain' : 'Set domain'}</button>
            </div>
          </form>
        </div>
        ${on ? html`<div class="card card-flush">
          <div class="card-header p-5 mb-0"><div><h2 class="card-title flex items-center gap-2">${icon('branch')} Previews</h2><p class="card-subtitle">Branches with an address of their own under <code>${base}</code>, created from an app’s Previews tab.</p></div><span class="badge">${previews.length}</span></div>
          ${previews.length
            ? html`<div class="table-scroll"><table class="table-compact"><thead><tr><th>App</th><th>Branch</th><th>Address</th></tr></thead><tbody>
                ${previews.map((p) => html`<tr><td><a href="#/apps/${server.id}/${encodeURIComponent(String(p.app || ''))}?tab=previews" class="text-link">${p.app || ''}</a></td><td><span class="font-mono text-sm">${p.branch || ''}</span></td><td><a href="https://${p.domain || ''}" target="_blank" rel="noopener" class="text-sm text-soft inline-flex items-center gap-1 break-all">${p.domain || ''} ${icon('external', 'h-3.5 w-3.5')}</a></td></tr>`)}
              </tbody></table></div>`
            : html`<p class="px-5 pb-5 text-sm text-muted">None yet.</p>`}
        </div>` : ''}
      </div>
      <div class="lg:col-span-2 space-y-4">
        <div class="card">
          <div class="card-header"><h2 class="card-title">What Cipi does with it</h2></div>
          <div class="space-y-4 text-sm">
            <div>
              <p class="font-medium text-strong">Deploy on push, for every app</p>
              <p class="text-muted mt-1">The Git webhook of each app is answered at <code class="break-all">https://webhooks.${example}/&lt;app&gt;</code>, so a Laravel app deploys on push without the <code>cipi/agent</code> package.</p>
              ${on ? html`<p class="mt-2">${hooks.certificate ? html`<span class="badge badge-green">${icon('lock', 'h-3 w-3')} Certificate installed</span>` : html`<span class="badge badge-amber">No certificate yet</span>`}
                <span class="text-xs text-muted ml-1">${hookApps.length} ${hookApps.length === 1 ? 'app answers' : 'apps answer'} there</span></p>` : ''}
            </div>
            <div><p class="font-medium text-strong">A preview for a branch</p><p class="text-muted mt-1"><code class="break-all">&lt;app&gt;-&lt;branch&gt;-&lt;random&gt;.${example}</code> with its own database and HTTPS, deployed at every push and removed when the branch is deleted.</p></div>
            <div><p class="font-medium text-strong">A name for the API</p><p class="text-muted mt-1">${sd.api_domain ? html`The API of this server answers at <code class="break-all">${sd.api_domain}</code>.` : html`A server whose API is installed without naming a domain is offered <code class="break-all">api.${example}</code>.`}</p></div>
          </div>
        </div>
      </div>
    </div>`;
  }

  // ── PHP / engines / services ────────────────────────────────────────

  installPhp() {
    const v = this.state.phpInstall;
    if (!/^\d+\.\d+$/.test(v)) return;
    return this.job('Install PHP ' + v, (a) => a.post('/php/install', { version: v }));
  }

  installEngine(engine) {
    return this.job('Install ' + engineLabel(engine), (a) => a.post('/dbs/engines/install', { engine }));
  }

  restartService(name) {
    return this.job('Restart ' + name, (a) => a.post(`/services/${name}/restart`));
  }

  // ── Node runtimes ───────────────────────────────────────────────────

  nodeInstallable() {
    const installed = this.state.node.map((r) => String(r.major));
    return NODE_MAJORS.filter((m) => !installed.includes(m));
  }

  installNode() {
    const major = this.state.nodeInstall;
    if (!this.nodeInstallable().includes(major)) return this.setState({ errors: { nodeInstall: 'Choose a Node major to install.' } });
    return this.job('Install Node ' + major, (a) => a.post('/node/install', { major }));
  }

  upgradeNode(major) {
    const payload = { restart: !!this.state.nodeRestart };
    if (major) payload.major = major;
    return this.job(major ? 'Upgrade Node ' + major : 'Upgrade every Node runtime', (a) => a.post('/node/upgrade', payload));
  }

  setNodeDefault(major) {
    return this.job(major === 'system' ? 'Server default: system Node' : 'Server default: Node ' + major, (a) => a.put('/node/default', { major }));
  }

  removeNode(major) {
    return this.job('Remove Node ' + major, (a) => a.del('/node/' + encodeURIComponent(major)));
  }

  // ── SSH keys ────────────────────────────────────────────────────────

  async addSshKey() {
    const key = String(this.state.sshKey || '').trim();
    if (key.length < 40 || !/^(ssh-(ed25519|rsa)|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com)\s+\S+/.test(key)) {
      return this.setState({ errors: { sshKey: 'Paste a public key (ssh-ed25519 AAAA… comment).' } });
    }
    try {
      await this.api.post('/ssh/keys', { key });
      this.setState({ sshKey: '', errors: {}, sshKeys: (await this.api.get('/ssh/keys')) || [] });
      notify.success('SSH key added for the cipi user.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async removeSshKey(id) {
    try {
      await this.api.del('/ssh/keys/' + Number(id));
      this.setState({ sshKeys: (await this.api.get('/ssh/keys')) || [] });
      notify.success('SSH key removed.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── SMTP ────────────────────────────────────────────────────────────

  syncSmtp(smtp) {
    this.setState({
      smtp,
      smtpForm: {
        host: String(smtp.host || ''), port: String(smtp.port || '587'), user: String(smtp.user || ''), password: '', from: String(smtp.from || ''), to: String(smtp.to || ''),
        tls: smtp.tls === undefined ? true : !!smtp.tls, enabled: !smtp.configured ? true : smtp.enabled === undefined ? true : !!smtp.enabled, test: true,
      },
    });
  }

  async smtpCall(call, success) {
    try {
      const body = await call();
      this.syncSmtp((body && body.data) || {});
      this.setState({ errors: {} });
      notify.success(success);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  saveSmtp() {
    const f = this.state.smtpForm;
    const e = {};
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!f.host.trim()) e.smtpHost = 'The SMTP host is required.';
    const port = Number(f.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) e.smtpPort = 'A port between 1 and 65535.';
    if (!f.user.trim()) e.smtpUser = 'The username is required.';
    if (!this.state.smtp.configured && !f.password) e.smtpPassword = 'The password is required.';
    if (!email.test(f.from)) e.smtpFrom = 'A valid email address.';
    if (!email.test(f.to)) e.smtpTo = 'A valid email address.';
    if (Object.keys(e).length) return this.setState({ errors: e });
    const payload = { host: f.host.trim(), port, user: f.user.trim(), from: f.from.trim(), to: f.to.trim(), tls: !!f.tls, enabled: !!f.enabled, test: !!f.test };
    if (f.password) payload.password = f.password;
    return this.smtpCall(() => this.api.put('/smtp', payload), f.test ? `SMTP saved — test email sent to ${f.to}.` : 'SMTP saved.');
  }

  enableSmtp() {
    return this.smtpCall(() => this.api.post('/smtp/enable'), 'Email notifications enabled.');
  }
  disableSmtp() {
    return this.smtpCall(() => this.api.post('/smtp/disable'), 'Email notifications paused.');
  }
  testSmtp() {
    return this.smtpCall(() => this.api.post('/smtp/test'), `Test email sent to ${this.state.smtp.to || 'the recipient'}.`);
  }
  deleteSmtp() {
    return this.smtpCall(() => this.api.del('/smtp'), 'SMTP configuration removed.');
  }

  // ── API IP whitelist ────────────────────────────────────────────────

  async ipCall(call, success) {
    try {
      const body = await call();
      this.setState({ ip: (body && body.data) || {}, errors: {} });
      notify.success(success);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  addIp() {
    const entry = String(this.state.ipEntry || '').trim();
    const [ip, mask] = entry.split('/');
    const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((n) => Number(n) <= 255);
    const v6 = ip && ip.includes(':') && /^[0-9a-f:.]+$/i.test(ip);
    if (!(v4 || v6) || (mask !== undefined && !/^\d+$/.test(mask))) return this.setState({ errors: { ipEntry: 'Enter an IPv4/IPv6 address or a CIDR range.' } });
    this.state.ipEntry = '';
    return this.ipCall(() => this.api.post('/ip-whitelist', { ip: entry }), entry + ' can now call the API.');
  }

  removeIp(ip) {
    return this.ipCall(() => this.api.del('/ip-whitelist', { ip }), ip + ' removed from the API whitelist.');
  }

  allowAllIps() {
    return this.ipCall(() => this.api.post('/ip-whitelist/allow-all'), 'The API accepts every client IP again.');
  }

  // ── Backups ─────────────────────────────────────────────────────────

  async loadBackups() {
    const data = (await this.api.get('/backups')) || {};
    const ok = 'configured' in data && (typeof data.configured === 'boolean' || [0, 1, '0', '1', 'true', 'false'].includes(data.configured));
    if (!ok) throw Object.assign(new Error('GET /api/backups answered without a backup status (no "configured" in it), so the app cannot tell whether backups are configured. Read it on the server: cipi backup status'), { status: 502 });
    data.configured = data.configured === true || data.configured === 1 || data.configured === '1' || data.configured === 'true';
    for (const list of ['destinations', 'profiles', 'apps', 'databases']) {
      data[list] = (Array.isArray(data[list]) ? data[list] : []).filter((i) => (list === 'apps' ? typeof i === 'string' : i && typeof i === 'object'));
    }
    const unc = data.uncovered || {};
    data.uncovered = { apps: (unc.apps || []).filter((a) => typeof a === 'string'), databases: (unc.databases || []).filter((d) => d && typeof d === 'object') };
    this.setState({ backup: data });
    this.scheduleBackupPoll();
  }

  backupRunning() {
    return (this.state.backup.profiles || []).some((p) => p.running);
  }

  scheduleBackupPoll() {
    this.clear(this.backupPoll);
    this.backupPoll = null;
    if (this.backupRunning()) {
      this.backupPoll = this.after(10000, async () => {
        if (this.state.tab !== 'backups') return;
        try {
          await this.loadBackups();
        } catch {
          // a poll that fails keeps what is shown
        }
      });
    }
  }

  async runBackup(profile) {
    try {
      await this.api.post('/backups/run', profile ? { profile } : {});
      notify.success((profile ? `Backup '${profile}'` : 'Backup of every enabled profile') + ' started on the server. This tab follows it; its result shows under Last run.');
      await new Promise((r) => setTimeout(r, 400));
      await this.loadBackups();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  verifyBackup(profile) {
    return this.job(profile ? `Verify backup '${profile}'` : 'Verify the newest backup of every profile', (a) => a.post('/backups/verify', profile ? { profile } : {}));
  }

  async toggleBackupProfile(profile, enabled) {
    try {
      await this.api.post(`/backups/profiles/${encodeURIComponent(profile)}/${enabled ? 'enable' : 'disable'}`);
      notify.success(`Profile '${profile}' ` + (enabled ? 'is back in the schedule.' : 'is out of the schedule. Its archives stay.'));
      await this.loadBackups();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async deleteBackupProfile(profile) {
    try {
      const body = await this.api.del(`/backups/profiles/${encodeURIComponent(profile)}`);
      const m = body && body.data && typeof body.data.message === 'string' ? body.data.message.match(/\d+ archive run\(s\) kept[^\n]*/) : null;
      notify.success(`Profile '${profile}' removed.` + (m ? ' ' + m[0].trim() : ''));
      this.setState({ backupRuns: null });
      await this.loadBackups();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async loadBackupRuns() {
    try {
      const d = (await this.api.get('/backups/runs', undefined, { slow: true })) || {};
      this.setState({ backupRuns: d.profiles && typeof d.profiles === 'object' ? d.profiles : {}, backupRunErrors: (d.errors || []).filter((e) => typeof e === 'string') });
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async testBackupDestinations() {
    try {
      const d = ((await this.api.post('/backups/destinations/test', {})) || {}).data || {};
      const t = { ok: !!d.ok, output: String(d.output || '') };
      this.setState({ backupTest: t });
      if (t.ok) notify.success('Every S3 destination answered.');
      else notify.error('A destination could not be reached — see the output.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  openBackupForm(name) {
    const dests = (this.state.backup.destinations || []).map((d) => d.name).filter(Boolean);
    const p = name ? (this.state.backup.profiles || []).find((x) => x.name === name) : null;
    if (p) {
      const every = everyFor(p);
      const r = p.retention || {};
      this.setState({
        errors: {},
        backupForm: {
          editing: name, name, scope: ['all', 'files', 'db'].includes(p.scope) ? p.scope : 'all',
          apps: (p.apps || []).join(', '), databases: (p.databases || []).join(', '), excludeDatabases: (p.exclude_databases || []).join(', '), excludeTables: (p.exclude_tables || []).join(', '),
          schedule: every ? 'every' : 'cron', every: every || '1d', cron: typeof p.cron === 'string' ? p.cron : '0 2 * * *',
          destinations: dests.filter((d) => (p.destinations || []).includes(d)), keep: String(r.keep || 0), keepDays: String(r.days || 0), keepWeeks: String(r.weeks || 0), encrypt: !!p.encrypt,
        },
      });
    } else {
      this.setState({
        errors: {},
        backupForm: { editing: null, name: '', scope: 'all', apps: '*', databases: '*', excludeDatabases: '', excludeTables: '', schedule: 'every', every: '1d', cron: '0 2 * * *', destinations: dests.includes('s3') ? ['s3'] : ['local'], keep: '0', keepDays: '28', keepWeeks: '0', encrypt: false },
      });
    }
  }

  closeBackupForm() {
    this.setState({ backupForm: null });
  }

  toggleDestination(on, el) {
    const name = el.value;
    const f = this.state.backupForm;
    f.destinations = on ? [...new Set([...f.destinations, name])] : f.destinations.filter((d) => d !== name);
  }

  async saveBackupProfile() {
    const f = this.state.backupForm;
    const names = (this.state.backup.profiles || []).map((p) => p.name);
    const e = {};
    if (!f.editing) {
      if (!/^[a-z][a-z0-9-]{1,31}$/.test(f.name)) e.bpName = 'Lowercase letters, digits and dashes, 2–32 characters, starting with a letter.';
      else if (names.includes(f.name)) e.bpName = 'A profile with this name exists already.';
    }
    if (f.scope !== 'db' && !GLOB.test(f.apps.trim())) e.bpApps = 'App names or globs separated by commas: shop, blog, api-*  (* for every app).';
    if (f.scope !== 'files' && !GLOB.test(f.databases.trim())) e.bpDatabases = 'Database names or globs separated by commas: shop, tenant_*  (* for every database).';
    if (f.excludeDatabases.trim() && !GLOB.test(f.excludeDatabases.trim())) e.bpExcludeDatabases = 'Database names or globs separated by commas.';
    if (f.excludeTables.trim() && !TABLE_GLOB.test(f.excludeTables.trim())) e.bpExcludeTables = 'Patterns like database.table separated by commas: *.jobs, shop.telescope_*';
    if (f.schedule === 'cron' && !/^[0-9*/,-]+( [0-9*/,-]+){4}$/.test(f.cron.trim())) e.bpCron = 'Five fields of digits and * / , - : for example 0 2 * * *';
    if (!f.destinations.length) e.bpDestinations = 'Choose where the backup goes.';
    const nums = [f.keep, f.keepDays, f.keepWeeks].map((v) => parseInt(v, 10));
    if (nums.some((n) => Number.isNaN(n) || n < 0)) e.bpKeepDays = 'Whole numbers, 0 or more.';
    else if (nums.reduce((a, b) => a + b, 0) === 0) e.bpKeepDays = 'Set at least one: a profile that keeps everything grows without end.';
    if (Object.keys(e).length) return this.setState({ errors: e });

    const list = (v) => v.trim().split(/[\s,]+/).filter(Boolean);
    const payload = { scope: f.scope, exclude_databases: list(f.excludeDatabases), exclude_tables: list(f.excludeTables), destinations: f.destinations, keep: nums[0], keep_days: nums[1], keep_weeks: nums[2], encrypt: !!f.encrypt };
    if (f.scope !== 'db') payload.apps = list(f.apps);
    if (f.scope !== 'files') payload.databases = list(f.databases);
    if (f.schedule === 'every') payload.every = f.every;
    else payload.cron = f.cron.trim();
    try {
      if (f.editing) await this.api.put(`/backups/profiles/${encodeURIComponent(f.editing)}`, payload);
      else await this.api.post('/backups/profiles', { name: f.name, ...payload });
      this.setState({ backupForm: null, errors: {} });
      notify.success(`Profile '${f.name}' ` + (f.editing ? 'updated.' : 'created — its first run follows its schedule, or start it now.'));
      await this.loadBackups();
    } catch (err) {
      this.setState({ errors: { bpName: friendlyError(err) } });
    }
  }

  // ════════════════════════════════════════════════════════════════════
  // View
  // ════════════════════════════════════════════════════════════════════

  view() {
    const server = this.app.server(this.serverId);
    if (!server) {
      return html`${pageHeader({ title: 'Server' })}<div class="card">${empty('servers', this.missing ? 'This server is not connected (or is disabled)' : 'No server selected', 'Connect a server to manage PHP, Node, services, notifications and API access.', html`<a href="#/connections" class="btn btn-primary">Connections</a>`)}</div>`;
    }
    const s = this.state;
    const tab = s.tab;
    const sys = s.status.system || {};
    const servers = this.app.activeServers();
    const picker = this.app.fleet && this.app.settings.serverNav === 'picker' && servers.length > 1;

    let body;
    if (!s.loaded[tab]) {
      body = html`<div class="card" aria-busy="true"><div class="space-y-3">${skeleton('w-40')}${skeleton('w-full')}${skeleton('w-3/4')}${skeleton('w-1/2')}</div></div>`;
    } else if (s.unsupported[tab]) {
      const note = tab === 'domain' ? ' (the release that brought server domains and previews)' : tab === 'backups' ? ' (API 1.39+ / Cipi 5.9.0+; abilities backups-view and backups-manage)' : ['node', 'search', 'packages', 'monitor', 'zt'].includes(tab) ? ' (API 1.31+ / Cipi 5.4.1+)' : tab === 'disk' ? ' (API 1.33+ / Cipi 5.5.2+)' : '';
      body = alert('warn', html`This section needs a newer Cipi API or a token with the matching abilities${note}. Run <code>cipi self-update &amp;&amp; cipi api update</code> on the server and recreate the token from <a href="#/connections" class="text-link">Connections</a>.
        ${s.reason[tab] ? html`<p class="mt-2">The server answered: <span class="font-mono text-xs break-words">${s.reason[tab]}</span></p>` : ''}
        <p class="mt-3"><button type="button" data-action="refresh" class="btn btn-secondary btn-sm">${icon('refresh')} Check again</button></p>`, 'Not available on this server');
    } else if (s.tabError[tab]) {
      body = alert('danger', html`What would be shown here is not what the server holds.<p class="mt-2">The server answered: <span class="font-mono text-xs break-words">${s.tabError[tab]}</span></p>
        ${tab === 'backups' ? html`<p class="mt-2">The app asks for <code>cipi backup status --json</code>, run by the API on the server. To read the same there: <code>sudo -u www-data sudo -n /usr/local/bin/cipi backup status --json</code></p>` : ''}
        <p class="mt-3"><button type="button" data-action="refresh" class="btn btn-secondary btn-sm">${icon('refresh')} Try again</button></p>`, 'This section could not be read');
    } else {
      body = this[tab + 'View'] ? this[tab + 'View'](server) : '';
    }

    return html`
      ${pageHeader({
        title: server.name,
        eyebrow: html`${icon('server', 'h-3.5 w-3.5')} Server`,
        subtitle: html`<span class="font-mono text-xs">${server.host}</span>${server.ip ? html` · ${copyable(server.ip, 'Copy IP', 'font-mono text-xs')}` : ''}${sys.cipi ? ' · Cipi ' + sys.cipi : ''}${sys.api ? ' · API ' + sys.api : ''}`,
        actions: html`
          ${picker ? html`<select class="w-auto" aria-label="Server" data-change="switchServer">${servers.map((x) => html`<option value="${x.id}" ${x.id === server.id ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}
          <a href="#/apps?server=${server.id}" class="btn btn-secondary">${icon('apps')} Apps</a>
          <button type="button" data-action="refresh" class="btn btn-secondary">${icon('refresh')} Refresh</button>`,
      })}
      ${tabNav(TABS, tab)}
      ${body}
      ${s.backupForm ? this.backupFormModal() : ''}`;
  }

  // ── Overview ────────────────────────────────────────────────────────

  overviewView(server) {
    const s = this.state;
    const status = s.status;
    const sys = status.system || {};
    const res = status.resources || {};
    const disk = res.disk || {};
    const cpu = Math.round(Number((res.cpu || {}).usage_percent || 0));
    const mem = res.memory || {};
    const mp = Math.round(Number(mem.usage_percent || 0));
    const dp = Math.round(Number(disk.usage_percent || 0));
    const checks = Array.isArray(s.monitor.checks) ? s.monitor.checks : [];
    const alerts = checks.filter((c) => ['warn', 'crit', 'fail'].includes(c.state));
    const failing = s.healthChecks.filter((h) => h.state === 'fail');
    const services = s.services.length ? s.services : Object.entries(status.services || {}).map(([name, st]) => ({ name, status: st, since: null }));
    const meter = (label, p, warn = 75) => html`<div class="metric-row"><span class="stat-label">${label}</span><span class="stat-value-sm tabular-nums">${p}%</span></div><div class="progress-bar"><div class="progress-fill ${meterClass(p, warn)}" style="width: ${p}%"></div></div>`;

    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card"><div class="card-header"><h2 class="card-title">System</h2></div>
        <dl class="kv">
          <dt>Hostname</dt><dd class="font-mono text-xs">${sys.hostname || '—'}</dd>
          <dt>OS</dt><dd>${sys.os || '—'}</dd>
          <dt>Cipi</dt><dd>${sys.cipi || '—'}</dd>
          <dt>Public IP</dt><dd class="font-mono text-xs">${sys.ip || server.ip ? copyable(sys.ip || server.ip, 'Copy IP') : '—'}</dd>
          <dt>Uptime</dt><dd>${sys.uptime ? String(sys.uptime).replace(/^up\s+/, '') : '—'}</dd>
          <dt>Apps</dt><dd><a href="#/apps?server=${server.id}" class="text-link">${status.apps ?? 0}</a></dd>
        </dl>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">Resources</h2></div>
        <div class="space-y-4">
          <div>${meter('CPU', cpu)}</div>
          <div>${meter('Memory', mp)}${mem.used_mb !== undefined && mem.total_mb !== undefined ? html`<p class="stat-meta mt-1">${number(mem.used_mb)} / ${number(mem.total_mb)} MB</p>` : ''}</div>
          <div>${meter('Disk /', dp, 80)}<p class="stat-meta mt-1">${disk.used || '?'} / ${disk.total || '?'} — <button type="button" data-action="setTab" data-arg="disk" class="text-link">per-app usage →</button></p></div>
        </div>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">Attention</h2></div>
        ${!alerts.length && !failing.length
          ? html`<div class="flex items-center gap-3 text-success">${icon('check-circle', 'h-5 w-5')}<span>No monitor alerts or failing healthchecks.</span></div>`
          : html`<ul class="space-y-2">
              ${alerts.map((c) => html`<li class="flex items-center justify-between gap-2"><span class="font-mono text-xs">monitor · ${c.check}</span><span class="badge ${monitorClass(c.state)}">${c.state}</span></li>`)}
              ${failing.map((h) => html`<li class="flex items-center justify-between gap-2"><a href="#/apps/${server.id}/${encodeURIComponent(h.app)}" class="font-mono text-xs text-link">health · ${h.app}</a><span class="badge badge-red">${h.failcount || 0} fails</span></li>`)}
            </ul>`}
        <div class="flex flex-wrap gap-2 mt-4 pt-4 border-t"><button type="button" data-action="setTab" data-arg="monitor" class="btn btn-secondary btn-sm">Monitor</button><button type="button" data-action="setTab" data-arg="health" class="btn btn-secondary btn-sm">Healthchecks</button></div>
      </div>
      <div class="card card-flush lg:col-span-2">
        <div class="card-header p-5 mb-0"><h2 class="card-title">Services</h2><button type="button" data-action="setTab" data-arg="services" class="btn btn-ghost btn-sm">All services →</button></div>
        <div class="table-scroll"><table class="table-compact"><tbody>
          ${services.slice(0, 9).map((svc) => html`<tr>
            <td class="font-mono text-xs text-strong"><span class="dot ${svc.status === 'running' ? 'dot-green' : 'dot-red'} mr-2"></span>${svc.name}</td>
            <td class="text-xs text-muted">${svc.status || ''}${svc.since ? ' · since ' + svc.since : ''}</td>
            <td class="text-right"><button type="button" data-action="restartService" data-arg="${svc.name}" data-confirm="Restart ${svc.name}?" class="btn btn-ghost btn-xs" ${svc.status === 'not_installed' ? raw('disabled') : ''}>Restart</button></td>
          </tr>`)}
        </tbody></table></div>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">PHP-FPM</h2><button type="button" data-action="setTab" data-arg="php" class="btn btn-ghost btn-sm">Manage →</button></div>
        <ul>${Array.isArray(status.php) && status.php.length ? status.php.map((r) => html`<li class="list-row"><span class="font-medium">PHP ${r.version || '?'}</span><span class="text-xs text-muted">${pluralCount(Number(r.pools || 0), 'pool')} · ${r.status || ''}</span></li>`) : html`<li class="text-muted">No PHP information.</li>`}</ul>
      </div>
    </div>`;
  }

  diskView(server) {
    const s = this.state;
    const fs = s.disk.disk || {};
    const fsPercent = Math.round(Number(fs.used_percent || 0));
    const size = Number(fs.size_gb || 0);
    const apps = Array.isArray(s.disk.apps) ? s.disk.apps : [];
    const over = apps.filter((a) => a.over_limit).length;
    return html`
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <div class="card"><div class="metric-row"><span class="stat-label">Filesystem ${fs.mount || '/'}</span><span class="stat-value-sm tabular-nums">${fsPercent}%</span></div>
          <div class="progress-bar"><div class="progress-fill ${meterClass(fsPercent, 80)}" style="width: ${Math.min(100, fsPercent)}%"></div></div>
          <p class="stat-meta mt-1 tabular-nums">${number(fs.used_gb || 0, 2)} / ${number(size, 2)} GB used · ${number(fs.free_gb || 0, 2)} GB free</p></div>
        <div class="card"><p class="stat-label">All apps</p><p class="stat-value mt-1 tabular-nums">${number(s.disk.apps_total_gb || 0, 2)} GB</p><p class="stat-meta ${over ? 'text-danger' : ''}">${s.disk.apps_percent || 0}% of the disk · ${pluralCount(apps.length, 'app')}${over ? ` · ${over} over the limit` : ''}</p></div>
        <div class="card"><p class="stat-label">Everything else</p><p class="stat-value mt-1 tabular-nums">${number(s.disk.other_gb || 0, 2)} GB</p><p class="stat-meta">${s.disk.other_percent || 0}% — system, packages, logs, local backups, other databases</p></div>
      </div>
      <div class="card card-flush mb-4">
        <div class="card-header p-5 mb-0"><div><h2 class="card-title">Apps</h2><p class="card-subtitle">Files are the app home (releases, shared storage, logs); the database is the one named after the app. Largest first, as a share of the ${number(size, 2)} GB on ${fs.mount || '/'}.</p></div></div>
        <div class="table-scroll"><table>
          <thead><tr><th>App</th><th class="text-right">Files</th><th class="text-right">Database</th><th class="text-right">Total</th><th>Disk</th><th>Limit</th></tr></thead>
          <tbody>${apps.length
            ? apps.map((r) => {
                const limit = r.limit_gb !== null && r.limit_gb !== undefined && !Number.isNaN(Number(r.limit_gb)) ? Number(r.limit_gb) : null;
                const lp = limit !== null ? Math.round(Number(r.limit_percent || 0)) : null;
                const share = Number(r.percent || 0);
                return html`<tr>
                  <td><a href="#/apps/${server.id}/${encodeURIComponent(r.app)}" class="row-link font-mono">${r.app}</a></td>
                  <td class="text-right tabular-nums">${diskSize(r.files_kb, r.files_gb)}</td>
                  <td class="text-right tabular-nums">${diskSize(r.database_kb, r.database_gb)}</td>
                  <td class="text-right tabular-nums text-strong">${diskSize(r.total_kb, r.total_gb)}</td>
                  <td style="min-width: 8rem"><div class="metric-row"><span class="text-xs tabular-nums">${number(share, 1)}%</span></div><div class="progress-bar"><div class="progress-fill" style="width: ${Math.min(100, share)}%"></div></div></td>
                  <td>${limit === null ? html`<span class="text-muted">—</span>` : r.over_limit ? html`<span class="badge badge-red tabular-nums">${limit} GB · ${lp}% · over</span>` : lp >= 90 ? html`<span class="badge badge-amber tabular-nums">${limit} GB · ${lp}%</span>` : html`<span class="badge badge-neutral tabular-nums">${limit} GB · ${lp}%</span>`}</td>
                </tr>`;
              })
            : html`<tr><td colspan="6" class="text-muted">No apps yet.</td></tr>`}</tbody>
        </table></div>
        <div class="card-footer"><p class="text-xs text-muted">Measured when this tab opens. Soft limit per app: <code>cipi app limits &lt;app&gt; --disk=&lt;GB&gt;</code> on the host — the monitor check <code>app_disk</code> warns at 90% and alerts when over.</p>
          <button type="button" data-action="refresh" class="btn btn-secondary btn-sm">${icon('refresh')} Measure again</button></div>
      </div>
      ${s.diskDbsError ? alert('warn', 'Database sizes: ' + s.diskDbsError, null, 'mb-4') : ''}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${s.diskDbs.length
          ? s.diskDbs.map((eng) => {
              const kind = eng.engine;
              const valkey = kind === 'valkey';
              const search = kind === 'meilisearch';
              const items = Array.isArray(eng.databases) ? eng.databases : [];
              return html`<div class="card card-flush">
                <div class="card-header p-5 mb-0"><div><h2 class="card-title">${engineLabel(kind)}</h2><p class="card-subtitle">${pluralCount(items.length, search ? 'index' : 'database')}${eng.note ? ' · ' + eng.note : ''}</p></div>${eng.on_disk_mb !== undefined && eng.on_disk_mb !== null ? html`<span class="badge badge-neutral tabular-nums">${diskMb(eng.on_disk_mb)} on disk</span>` : ''}</div>
                <table class="table-compact"><thead><tr><th>${search ? 'Index' : 'Database'}</th>${valkey ? html`<th class="text-right">Keys</th>` : search ? html`<th class="text-right">Documents</th>` : ''}<th class="text-right">Size</th></tr></thead>
                <tbody>${items.length
                  ? items.map((d) => html`<tr><td class="font-mono text-strong">${d.name || '—'}</td>${valkey ? html`<td class="text-right tabular-nums">${d.keys !== undefined ? number(d.keys) : '—'}</td>` : search ? html`<td class="text-right tabular-nums">${d.documents !== undefined ? number(d.documents) : '—'}</td>` : ''}<td class="text-right tabular-nums">${diskMb(d.size_mb)}</td></tr>`)
                  : html`<tr><td colspan="3" class="text-muted">${search ? 'No indexes.' : valkey ? 'No keys stored.' : 'No databases.'}</td></tr>`}
                  ${valkey && eng.memory_mb !== undefined ? html`<tr><td class="text-xs text-muted" colspan="2">Memory in use</td><td class="text-right tabular-nums text-xs text-muted">${diskMb(eng.memory_mb)}</td></tr>` : ''}
                </tbody></table>
              </div>`;
            })
          : !s.diskDbsError ? html`<div class="card text-muted">No database engine found.</div>` : ''}
      </div>`;
  }

  phpView() {
    const s = this.state;
    const legacy = PhpVersions.legacy(s.php);
    const installable = (s.php.installable.length ? s.php.installable : ['8.3', '8.4', '8.5']).filter((v) => !s.php.versions.map((r) => r.version).includes(v));
    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card card-flush lg:col-span-2">
        <div class="card-header p-5 mb-0"><div><h2 class="card-title">Installed PHP versions</h2><p class="card-subtitle">Each app picks its own version; switching is per app from its configuration.</p></div></div>
        <table><thead><tr><th>Version</th><th>FPM</th><th>Apps</th><th></th></tr></thead><tbody>
          ${s.php.versions.length
            ? s.php.versions.map((r) => html`<tr>
                <td class="font-semibold text-strong">PHP ${r.version}${legacy.includes(String(r.version)) ? html` <span class="badge badge-gray" title="Installed before Cipi 4.5.4. Apps on it keep running; no app can be created on it or moved to it.">legacy</span>` : ''}</td>
                <td><span class="badge ${r.status === 'running' ? 'badge-green' : 'badge-amber'}">${r.status || 'unknown'}</span></td>
                <td class="tabular-nums">${r.apps || 0}</td>
                <td class="text-right">${r.default || s.php.default === r.version ? html`<span class="badge badge-accent">CLI default</span>` : ''}</td>
              </tr>`)
            : html`<tr><td colspan="4" class="text-muted">No PHP versions detected.</td></tr>`}
        </tbody></table>
        ${legacy.length ? html`<p class="field-hint p-5 pt-3">PHP ${legacy.join(', ')}: legacy, installed before Cipi 4.5.4. The apps on ${legacy.length === 1 ? 'it' : 'them'} keep running and can be moved to a current version from their configuration. Remove a version no app uses on the host: <code>cipi php remove &lt;version&gt;</code>.</p>` : ''}
      </div>
      <div class="card"><div class="card-header"><div><h2 class="card-title">Install PHP</h2><p class="card-subtitle">FPM, CLI and the extensions Laravel needs. Takes a few minutes.</p></div></div>
        ${!installable.length
          ? html`<p class="text-muted">Every installable version (${(s.php.installable.length ? s.php.installable : ['8.3', '8.4', '8.5']).join(', ')}) is already installed.</p>`
          : html`<form data-submit="installPhp" class="space-y-3"><select data-model="phpInstall" aria-label="PHP version">${installable.map((v) => html`<option value="${v}" ${v === s.phpInstall ? raw('selected') : ''}>PHP ${v}</option>`)}</select><button type="submit" class="btn btn-primary w-full"><span>Install</span></button></form>`}
        <p class="field-hint mt-3">Removing a version and changing the CLI default stay on the host (<code>cipi php</code>).</p>
      </div>
    </div>`;
  }

  nodeView(server) {
    const s = this.state;
    const installable = this.nodeInstallable();
    const managed = s.node.filter((r) => r.major !== 'system');
    return html`<div class="card card-flush">
        <div class="card-header p-5 mb-0">
          <div><h2 class="card-title">Node runtimes</h2><p class="card-subtitle">Official builds, one directory per major, side by side. The server default is what Laravel asset builds and <code>cipi app run npm</code> use; a Node app keeps the major it was given.</p></div>
          ${managed.length
            ? html`<div class="flex items-center gap-3">
                <label class="check text-xs text-muted" title="After an upgrade, move the SSR apps to the new binary — blue/green, with no downtime."><input type="checkbox" data-model="nodeRestart" ${s.nodeRestart ? raw('checked') : ''}> restart SSR apps</label>
                <button type="button" data-action="upgradeNode" data-arg="" data-confirm="Upgrade every Node runtime to its latest patch?" data-confirm-label="Upgrade all" class="btn btn-secondary btn-sm">${icon('bolt')} Upgrade all</button>
              </div>`
            : ''}
        </div>
        <div class="table-scroll"><table><thead><tr><th>Major</th><th>Version</th><th>Apps</th><th></th><th class="text-right">Actions</th></tr></thead><tbody>
          ${s.node.length
            ? s.node.map((r) => {
                const major = String(r.major);
                const system = major === 'system';
                const apps = Array.isArray(r.apps) ? r.apps : [];
                return html`<tr>
                  <td class="font-semibold text-strong">${system ? 'System Node' : 'Node ' + major}${system ? html`<span class="block text-2xs text-subtle font-normal">the NodeSource package</span>` : ''}</td>
                  <td class="font-mono text-xs">${r.version || '—'}</td>
                  <td><div class="flex flex-wrap gap-1">${apps.length ? apps.map((a) => html`<a href="#/apps/${server.id}/${encodeURIComponent(a)}" class="badge badge-neutral">${a}</a>`) : html`<span class="text-subtle text-xs">—</span>`}</div></td>
                  <td class="text-right">${r.default ? html`<span class="badge badge-accent">Server default</span>` : ''}</td>
                  <td><div class="btn-actions">
                    ${!r.default ? html`<button type="button" data-action="setNodeDefault" data-arg="${major}" data-confirm="Make ${system ? 'the system Node' : 'Node ' + major} the server default? Laravel asset builds and cipi app run use it from their next run; Node apps keep their own version." data-confirm-label="Set as default" class="btn btn-ghost btn-sm">Set as default</button>` : ''}
                    ${!system ? html`<button type="button" data-action="upgradeNode" data-arg="${major}" class="btn btn-ghost btn-sm" title="Latest patch of Node ${major}">${icon('bolt')} Upgrade</button>
                      <button type="button" data-action="removeNode" data-arg="${major}" data-confirm="Remove Node ${major} from this server?" data-confirm-label="Remove" class="btn btn-ghost btn-sm danger" ${apps.length || r.default ? raw('disabled') : ''} title="${apps.length ? 'Used by: ' + apps.join(', ') : r.default ? 'It is the server default: choose another default first' : 'Remove Node ' + major}">Remove</button>` : ''}
                  </div></td>
                </tr>`;
              })
            : html`<tr><td colspan="5" class="text-muted">No Node runtimes installed.</td></tr>`}
        </tbody></table></div>
      </div>
      <div class="card mt-4 max-w-xl">
        <div class="card-header"><div><h2 class="card-title">Install a Node major</h2><p class="card-subtitle">From nodejs.org, checked against the release's checksums. Needs Cipi 5.9.0 and API 1.39 on the server.</p></div></div>
        ${installable.length
          ? html`<form data-submit="installNode" class="flex items-end gap-2"><div class="flex-1"><label for="node-major">Major</label><select id="node-major" data-model="nodeInstall">${installable.map((m) => html`<option value="${m}" ${m === s.nodeInstall ? raw('selected') : ''}>Node ${m}</option>`)}</select></div><button type="submit" class="btn btn-primary">${icon('download')} Install</button></form>${fieldError(s.errors, 'nodeInstall')}`
          : html`<p class="text-sm text-muted">Every major the app offers is installed. Another one: <code>cipi node install &lt;major&gt;</code> on the server.</p>`}
      </div>`;
  }

  enginesView() {
    const s = this.state;
    return html`<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${(s.engines.engines || []).length
          ? s.engines.engines.map((e) => {
              const ready = ['installed', 'running'].includes(e.status);
              return html`<div class="card"><div class="flex items-start justify-between gap-3">
                  <div><h2 class="card-title">${engineLabel(e.engine)}</h2><p class="card-subtitle">${ready ? 'Installed' + (e.port ? ' · port ' + e.port : '') : 'Not installed'}</p></div>
                  <div class="flex gap-1">${e.default || s.engines.default === e.engine ? html`<span class="badge badge-accent">Default</span>` : ''}<span class="badge ${ready ? 'badge-green' : 'badge-gray'}">${e.status || ''}</span></div>
                </div>
                ${!ready ? html`<button type="button" data-action="installEngine" data-arg="${e.engine}" data-confirm="Install ${engineLabel(e.engine)} on this server?" class="btn btn-primary btn-sm mt-4">Install</button>` : ''}
              </div>`;
            })
          : html`<div class="card text-muted">No engine information.</div>`}
      </div>
      <p class="field-hint mt-3">Per-database sizes: <button type="button" data-action="setTab" data-arg="disk" class="text-link">Disk tab</button> (API 1.33+). Databases themselves: <a href="#/databases?server=${this.serverId}" class="text-link">Databases</a>.</p>`;
  }

  servicesView() {
    return html`<div class="card card-flush"><table><thead><tr><th>Service</th><th>State</th><th>Since</th><th></th></tr></thead><tbody>
      ${this.state.services.length
        ? this.state.services.map((svc) => {
            const st = svc.status || 'unknown';
            return html`<tr><td class="font-mono text-strong">${svc.name}</td>
              <td><span class="badge ${st === 'running' ? 'badge-green' : st === 'not_installed' ? 'badge-gray' : 'badge-red'}">${st.replace(/_/g, ' ')}</span></td>
              <td class="text-xs text-muted">${svc.since || '—'}</td>
              <td class="text-right"><button type="button" data-action="restartService" data-arg="${svc.name}" data-confirm="Restart ${svc.name}?" class="btn btn-secondary btn-sm" ${st === 'not_installed' ? raw('disabled') : ''}>${icon('refresh')} Restart</button></td></tr>`;
          })
        : html`<tr><td colspan="4" class="text-muted">No services returned.</td></tr>`}
    </tbody></table></div>`;
  }

  healthView(server) {
    return html`<div class="card card-flush">
      <div class="card-header p-5 mb-0"><div><h2 class="card-title">HTTP healthchecks</h2><p class="card-subtitle">Every 5 minutes, and right after each app's deploys; three failures in a row notify <code>health_fail</code>. Configure them per app.</p></div></div>
      <table><thead><tr><th>App</th><th>URL</th><th>Expect</th><th>State</th></tr></thead><tbody>
        ${this.state.healthChecks.length
          ? this.state.healthChecks.map((h) => html`<tr>
              <td><a href="#/apps/${server.id}/${encodeURIComponent(h.app)}" class="row-link">${h.app}</a></td>
              <td class="font-mono text-xs break-all">${h.url || ''}</td>
              <td class="tabular-nums">${h.expect || 200}</td>
              <td><span class="badge ${h.state === 'ok' ? 'badge-green' : h.state === 'fail' ? 'badge-red' : 'badge-gray'}">${h.state ? String(h.state).toUpperCase() : 'Pending'}</span>${h.failcount > 0 ? html`<span class="text-xs text-danger ml-1">${h.failcount} fails</span>` : ''}</td>
            </tr>`)
          : html`<tr><td colspan="4" class="text-muted">No healthchecks yet — enable one from an app's overview.</td></tr>`}
      </tbody></table>
    </div>`;
  }

  monitorView() {
    const m = this.state.monitor;
    const checks = Array.isArray(m.checks) ? m.checks : [];
    return html`<div class="card card-flush">
      <div class="card-header p-5 mb-0"><div><h2 class="card-title">System monitor</h2><p class="card-subtitle">Runs every 5 minutes, alerts on state changes${m.reminder_minutes !== undefined ? ` and reminds every ${m.reminder_minutes} min while failing` : ''}. Tune with <code>cipi monitor set</code>.</p></div></div>
      <table><thead><tr><th>Check</th><th>State</th><th>Thresholds</th><th>Last alert</th></tr></thead><tbody>
        ${checks.length
          ? checks.map((c) => {
              const config = c.config && typeof c.config === 'object' ? c.config : {};
              const enabled = config.enabled === undefined ? true : !!config.enabled;
              const thresholds = Object.entries(config).filter(([k]) => k !== 'enabled').map(([k, v]) => `${k}=${typeof v === 'boolean' ? (v ? 'on' : 'off') : v}`).join(' · ');
              return html`<tr class="${enabled ? '' : 'opacity-60'}">
                <td class="font-mono text-strong">${c.check || '—'}</td>
                <td><span class="badge ${monitorClass(c.state)}">${c.state || 'pending'}</span>${!enabled ? html`<span class="badge badge-gray ml-1">disabled</span>` : ''}</td>
                <td class="text-xs text-muted font-mono">${thresholds || '—'}</td>
                <td class="text-xs text-muted">${c.last_alert ? ago(Number(c.last_alert)) : '—'}</td>
              </tr>`;
            })
          : html`<tr><td colspan="4" class="text-muted">No checks returned.</td></tr>`}
      </tbody></table>
    </div>`;
  }

  smtpView() {
    const s = this.state;
    const f = s.smtpForm;
    const e = s.errors;
    const c = s.smtp;
    const field = (id, model, label, type = 'text', placeholder = '', span = '') => html`<div class="${span}"><label for="${id}">${label}</label><input id="${id}" type="${type}" data-model="smtpForm.${model}" value="${f[model]}" placeholder="${placeholder}" autocomplete="${type === 'password' ? 'new-password' : 'off'}">${fieldError(e, 'smtp' + model.charAt(0).toUpperCase() + model.slice(1))}</div>`;
    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card lg:col-span-2">
        <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('mail')} Email notifications</h2><p class="card-subtitle">Deploys, healthchecks, monitor alerts, security events. The password is never sent back.</p></div>
          ${c.configured ? html`<span class="badge ${c.enabled ? 'badge-green' : 'badge-amber'}">${c.enabled ? 'Enabled' : 'Paused'}</span>` : html`<span class="badge badge-gray">Not configured</span>`}</div>
        <form data-submit="saveSmtp" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            ${field('smtp-host', 'host', 'SMTP host', 'text', 'smtp.example.com', 'sm:col-span-2')}
            ${field('smtp-port', 'port', 'Port', 'number')}
            ${field('smtp-user', 'user', 'Username')}
            ${field('smtp-pass', 'password', 'Password', 'password', c.configured ? 'Unchanged' : '', 'sm:col-span-2')}
            ${field('smtp-from', 'from', 'From', 'email', 'cipi@example.com', 'sm:col-span-2')}
            ${field('smtp-to', 'to', 'Send alerts to', 'email', 'ops@example.com')}
          </div>
          <div class="flex flex-wrap items-center gap-4">
            <label class="check"><input type="checkbox" data-model="smtpForm.tls" ${f.tls ? raw('checked') : ''}> STARTTLS / TLS</label>
            <label class="check"><input type="checkbox" data-model="smtpForm.enabled" ${f.enabled ? raw('checked') : ''}> Enabled</label>
            <label class="check"><input type="checkbox" data-model="smtpForm.test" ${f.test ? raw('checked') : ''}> Send a test email</label>
            <button type="submit" class="btn btn-primary ml-auto"><span>Save</span></button>
          </div>
        </form>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">Actions</h2></div>
        ${c.configured
          ? html`<div class="space-y-2">
              <button type="button" data-action="testSmtp" class="btn btn-secondary w-full">Send test email</button>
              ${c.enabled ? html`<button type="button" data-action="disableSmtp" class="btn btn-secondary w-full">Pause notifications</button>` : html`<button type="button" data-action="enableSmtp" class="btn btn-primary w-full">Resume notifications</button>`}
              <button type="button" data-action="deleteSmtp" data-confirm="Remove the SMTP configuration from this server?" class="btn btn-ghost danger w-full">Remove configuration</button>
            </div>`
          : html`<p class="text-muted">Save a configuration first.</p>`}
        <p class="field-hint mt-4">Slack, Discord, Telegram, ntfy and webhook channels, plus per-event filters, are set on the host with <code>cipi notifications</code>.</p>
      </div>
    </div>`;
  }

  sshView() {
    const s = this.state;
    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card card-flush lg:col-span-2">
        <div class="card-header p-5 mb-0"><div><h2 class="card-title">Authorized keys — cipi user</h2><p class="card-subtitle">App users have their own SSH access (<code>cipi ssh apps</code>).</p></div></div>
        <table><thead><tr><th>#</th><th>Key</th><th>Fingerprint</th><th></th></tr></thead><tbody>
          ${s.sshKeys.length
            ? s.sshKeys.map((k) => html`<tr>
                <td class="font-mono text-xs text-subtle">${k.id}</td>
                <td><p class="font-medium text-strong">${k.comment || '—'}</p><p class="text-2xs text-subtle font-mono">${k.type}</p></td>
                <td class="font-mono text-2xs text-muted break-all">${k.fingerprint}</td>
                <td class="text-right">${k.current_session ? html`<span class="badge badge-accent" title="Used by the current SSH session — cannot be removed from here">In use</span>` : html`<button type="button" data-action="removeSshKey" data-arg="${k.id}" data-confirm="Remove the key ${k.comment || '#' + k.id}?" class="btn btn-ghost btn-sm danger">Remove</button>`}</td>
              </tr>`)
            : html`<tr><td colspan="4" class="text-muted">No keys.</td></tr>`}
        </tbody></table>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">Add a key</h2></div>
        <form data-submit="addSshKey" class="space-y-3"><textarea id="ssh-key" data-model="sshKey" rows="5" placeholder="ssh-ed25519 AAAA… you@mac" class="font-mono text-xs" aria-label="Public key">${s.sshKey}</textarea>${fieldError(s.errors, 'sshKey')}<button type="submit" class="btn btn-primary w-full"><span>Add key</span></button></form>
        <p class="field-hint mt-3">Your Mac's key is usually in <code>~/.ssh/id_ed25519.pub</code>: <code>pbcopy &lt; ~/.ssh/id_ed25519.pub</code> copies it.</p>
      </div>
    </div>`;
  }

  searchView(server) {
    const sr = this.state.search;
    const apps = sr.apps && typeof sr.apps === 'object' ? sr.apps : {};
    return html`<div class="card">
      <div class="card-header"><div><h2 class="card-title">Meilisearch</h2><p class="card-subtitle">Install, upgrade and key rotation stay on the host (<code>cipi search</code>); enable it per Laravel app.</p></div>
        <span class="badge ${sr.installed ? (sr.running ? 'badge-green' : 'badge-amber') : 'badge-gray'}">${sr.installed ? (sr.running ? 'Running' : 'Stopped') : 'Not installed'}</span></div>
      ${sr.installed
        ? html`<div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
            <div><p class="stat-label">Version</p><p class="stat-value-sm">${sr.version || '—'}</p></div>
            <div><p class="stat-label">Health</p><p class="stat-value-sm">${sr.health || '—'}</p></div>
            <div><p class="stat-label">Data</p><p class="stat-value-sm">${sr.data_size || '—'}</p></div>
            <div><p class="stat-label">Listen</p><p class="stat-value-sm font-mono text-sm">${(sr.host || '127.0.0.1') + ':' + (sr.port || 7700)}</p></div>
          </div>
          <p class="label">Apps using it</p>
          ${Object.keys(apps).length
            ? Object.entries(apps).map(([name, meta]) => html`<div class="list-row"><a href="#/apps/${server.id}/${encodeURIComponent(name)}" class="row-link">${name}</a>${meta && meta.prefix ? html`<span class="font-mono text-xs text-muted">index prefix ${meta.prefix}*</span>` : ''}</div>`)
            : html`<p class="text-muted">No app has search enabled yet.</p>`}`
        : html`<p class="text-muted">Run <code>cipi search install</code> on the host, then enable it from a Laravel app's overview.</p>`}
    </div>`;
  }

  packagesView() {
    return html`<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${this.state.packages.length
          ? this.state.packages.map((p) => html`<div class="card"><div class="flex items-start justify-between gap-3">
                <div class="min-w-0"><h2 class="card-title font-mono">${p.id || '—'}</h2><p class="card-subtitle">${p.description || ''}</p></div>
                <span class="badge ${p.installed ? 'badge-green' : p.partial ? 'badge-amber' : 'badge-gray'}">${p.installed ? 'Installed' : p.partial ? 'Partial' : 'Not installed'}</span>
              </div>${Array.isArray(p.packages) && p.packages.length ? html`<p class="font-mono text-2xs text-subtle mt-3">apt: ${p.packages.join(' ')}</p>` : ''}</div>`)
          : html`<div class="card text-muted">No packages returned.</div>`}
      </div>
      <p class="field-hint mt-3">Read-only by design: <code>cipi package install &lt;id&gt;</code> on the host.</p>`;
  }

  ztView() {
    const z = this.state.zt;
    const on = (v) => v === true || v === 'true' || v === '1';
    return html`<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="card">
        <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('cloud')} Cloudflare Zero Trust</h2><p class="card-subtitle">Status only — every change stays with the operator on the CLI (<code>cipi zt</code>).</p></div><span class="badge ${z.enabled ? 'badge-green' : 'badge-gray'}">${z.enabled ? 'Enabled' : 'Disabled'}</span></div>
        <dl class="kv">
          <dt>cloudflared</dt><dd>${z.cloudflared || '—'}</dd>
          <dt>Tunnel</dt><dd class="font-mono text-xs">${z.tunnel || '—'}</dd>
          <dt>Real IP header</dt><dd class="font-mono text-xs">${z.real_ip || '—'}</dd>
          <dt>HTTP lock</dt><dd>${on(z.lock_http) ? 'On — only Cloudflare reaches 80/443' : 'Off'}</dd>
          <dt>SSH lock</dt><dd>${on(z.lock_ssh) ? 'On' : 'Off'}</dd>
          <dt>SSH hostname</dt><dd class="font-mono text-xs">${z.ssh_hostname || '—'}</dd>
        </dl>
      </div>
      ${z.raw ? html`<div>${terminal(String(z.raw).split('\n'), { title: 'cipi zt status', autoScroll: false })}</div>` : ''}
    </div>`;
  }

  ipView() {
    const s = this.state;
    const w = s.ip;
    const entries = Array.isArray(w.entries) ? w.entries : [];
    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card lg:col-span-2">
        <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('shield')} API IP whitelist</h2><p class="card-subtitle">Who may call <code>/api</code> and <code>/mcp</code> on this server.</p></div><span class="badge ${w.allow_all ? 'badge-amber' : 'badge-green'}">${w.allow_all ? 'Open to any IP' : 'Restricted'}</span></div>
        ${w.client_ip ? alert('info', html`This Mac calls the API from <code>${w.client_ip}</code>. Cipi refuses to drop it — you cannot lock yourself out from here. A laptop's address changes with its network: prefer a VPN or office range.`, null, 'mb-4') : ''}
        <ul>${entries.length
          ? entries.map((en) => html`<li class="list-row"><span class="font-mono text-strong">${en}${w.client_ip === en ? html`<span class="badge badge-accent ml-2">this Mac</span>` : ''}</span>
              ${en !== '*' && w.client_ip !== en ? html`<button type="button" data-action="removeIp" data-arg="${en}" data-confirm="Remove ${en}?" class="btn btn-ghost btn-sm danger">Remove</button>` : ''}</li>`)
          : html`<li class="text-muted">No entries.</li>`}</ul>
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">Allow an address</h2></div>
        <form data-submit="addIp" class="space-y-3"><input type="text" id="ip-entry" data-model="ipEntry" value="${s.ipEntry}" placeholder="203.0.113.10 or 10.0.0.0/8" class="font-mono" aria-label="IP or CIDR">${fieldError(s.errors, 'ipEntry')}<button type="submit" class="btn btn-primary w-full"><span>Add</span></button></form>
        ${entries.length && !w.allow_all ? html`<button type="button" data-action="allowAllIps" data-confirm="Allow every client IP to call the API?" class="btn btn-ghost w-full mt-3">Allow all IPs</button>` : ''}
        <p class="field-hint mt-3">Stored in <code>${w.file || '/etc/cipi/api-ip-whitelist'}</code>.</p>
      </div>
    </div>`;
  }

  // ── Backups ─────────────────────────────────────────────────────────

  backupsView(server) {
    const b = this.state.backup;
    if (!b.configured) {
      const file = b.config_file || '/etc/cipi/backup.json';
      return html`<div class="card">${empty('cloud', 'Backups are not configured on this server', html`Run <code>cipi backup configure</code> on the server once: it asks where the archives go — a directory on the server, an S3 bucket, or both. Profiles are then managed here.`, html`<button type="button" data-action="refresh" class="btn btn-secondary btn-sm">${icon('refresh')} Check again</button>`)}
        <div class="field-hint mt-4 text-center"><p>This is the answer of <code>cipi backup status --json</code>${b.host ? html` on <code>${b.host}</code>` : ''}: it found no <code>${file}</code>, the file <code>cipi backup configure</code> writes.</p></div></div>`;
    }
    const profiles = b.profiles || [];
    const destinations = b.destinations || [];
    const uncApps = b.uncovered.apps;
    const uncDbs = b.uncovered.databases.map((d) => (d.engine || '') + '/' + (d.name || ''));
    const covers = {};
    for (const p of profiles) {
      covers[p.name] = {
        apps: new Set((p.covers && p.covers.apps) || []),
        dbs: new Set(((p.covers && p.covers.databases) || []).map((d) => (d.engine || '') + '/' + (d.name || ''))),
      };
    }
    const stateBadge = { running: 'badge-blue', disabled: 'badge-gray', overdue: 'badge-amber', failed: 'badge-red', ok: 'badge-green', never: 'badge-neutral' };
    const stateLabel = { running: 'Running', disabled: 'Disabled', overdue: 'Overdue', failed: 'Failed', ok: 'OK', never: 'No run yet' };
    const mark = (on, p, what) => (on ? html`<span class="backup-mark ${p.enabled ? '' : 'is-off'}" title="${p.name} takes ${what}${p.enabled ? '' : ' (profile disabled)'}">${icon('check')}</span>` : html`<span class="text-subtle">·</span>`);

    return html`
      ${uncApps.length || uncDbs.length
        ? alert('warn', html`${uncApps.length ? `${pluralCount(uncApps.length, 'app')} (${uncApps.slice(0, 6).join(', ')}${uncApps.length > 6 ? '…' : ''})` : ''}${uncApps.length && uncDbs.length ? ' and ' : ''}${uncDbs.length ? `${pluralCount(uncDbs.length, 'database')} (${uncDbs.slice(0, 6).map((d) => d.split('/')[1]).join(', ')}${uncDbs.length > 6 ? '…' : ''})` : ''} ${uncApps.length + uncDbs.length === 1 ? 'is' : 'are'} not backed up. The rows are marked below.`, 'Not in any enabled profile', 'mb-4')
        : ''}
      <div class="card mb-4">
        <div class="card-header"><div><h2 class="card-title">Destinations</h2><p class="card-subtitle">Where archives go. A bucket is added on the server (<code>cipi backup destination add</code>): it takes a secret key, which this app never handles.</p></div>
          ${destinations.length > 1 ? html`<button type="button" data-action="testBackupDestinations" class="btn btn-secondary btn-sm">${icon('signal')} Test buckets</button>` : ''}</div>
        <div class="flex flex-wrap gap-2">${destinations.map((d) => html`<div class="backup-dest">
            <p class="font-semibold text-strong flex items-center gap-1.5">${icon(d.type === 'local' ? 'server' : 'cloud', 'h-3.5 w-3.5 text-muted')} ${d.name}${d.default ? html` <span class="badge badge-mono">default bucket</span>` : ''}</p>
            <p class="text-xs text-muted font-mono truncate">${d.type === 'local' ? d.path || '' : 's3://' + (d.bucket || '')}</p>
            <p class="text-2xs text-subtle mt-1">${(d.profiles || []).length === 0 ? 'not used by a profile' : `used by ${pluralCount(d.profiles.length, 'profile')}`}</p>
          </div>`)}</div>
        ${this.state.backupTest ? html`<div class="mt-3">${terminal((this.state.backupTest.output || (this.state.backupTest.ok ? 'reachable' : 'no output')).split('\n'), { title: 'cipi backup destination test', autoScroll: false })}</div>` : ''}
      </div>
      <div class="card card-flush">
        <div class="card-header p-5 mb-0">
          <div><h2 class="card-title">What is backed up, by which profile</h2><p class="card-subtitle">A column per profile: what it takes, how often, where it goes and how its last run went.</p></div>
          <div class="btn-actions">
            ${profiles.length > 1 ? html`<button type="button" data-action="runBackup" data-arg="" data-confirm="Run every enabled profile now? Each starts on the server and carries on by itself." data-confirm-label="Run all" class="btn btn-secondary btn-sm" ${this.backupRunning() ? raw('disabled') : ''}>${icon('play')} Run all</button>` : ''}
            <button type="button" data-action="openBackupForm" data-arg="" class="btn btn-primary btn-sm">${icon('plus')} New profile</button>
          </div>
        </div>
        ${!profiles.length
          ? html`<div class="p-5 pt-0">${empty('cloud', 'No backup profile yet', 'A profile says what is taken, how often, where it goes and how long it is kept.', html`<button type="button" data-action="openBackupForm" data-arg="" class="btn btn-primary">${icon('plus')} Create the first profile</button>`)}</div>`
          : html`<div class="table-scroll"><table class="backup-matrix">
              <thead><tr><th class="backup-matrix-corner">&nbsp;</th>
                ${profiles.map((p) => {
                  const st = profileState(p);
                  return html`<th class="backup-matrix-profile">
                    <div class="flex items-center justify-between gap-2"><span class="font-semibold text-strong">${p.name}</span><span class="badge ${stateBadge[st]}">${st === 'running' ? html`<span class="spinner" style="width:.6rem;height:.6rem;border-width:1.5px"></span> ` : ''}${stateLabel[st]}</span></div>
                    <dl class="backup-matrix-facts">
                      <dt>Takes</dt><dd>${{ all: 'files + databases', files: 'files', db: 'databases' }[p.scope || 'all'] || p.scope}</dd>
                      <dt>When</dt><dd title="${p.cron || ''}">${scheduleLabel(p)}</dd>
                      <dt>Where</dt><dd>${(p.destinations || []).join(', ') || '—'}${p.encrypt ? html` ${icon('lock', 'h-3 w-3 inline')}` : ''}</dd>
                      <dt>Keeps</dt><dd>${retentionLabel(p)}</dd>
                      <dt>Last run</dt><dd title="${(p.last && p.last.detail) || ''}">${p.last && p.last.epoch ? html`${ago(Number(p.last.epoch), true)}${p.last.status === 'error' ? html` — <span class="text-danger">${p.last.detail || 'failed'}</span>` : ''}` : 'never'}</dd>
                    </dl>
                    <div class="flex flex-wrap gap-1 mt-2">
                      <button type="button" data-action="runBackup" data-arg="${p.name}" class="btn btn-secondary btn-xs" ${p.running ? raw('disabled') : ''}>${icon('play')} Run</button>
                      <button type="button" data-action="openBackupForm" data-arg="${p.name}" class="btn btn-ghost btn-xs">${icon('pencil')} Edit</button>
                      <div class="dropdown">
                        <button type="button" class="btn btn-ghost btn-icon btn-xs" data-dropdown aria-label="More actions for ${p.name}">${icon('more')}</button>
                        <div class="dropdown-menu" hidden>
                          <button type="button" class="dropdown-item" data-action="verifyBackup" data-arg="${p.name}">${icon('shield')} Verify the newest run</button>
                          ${p.enabled
                            ? html`<button type="button" class="dropdown-item" data-action="toggleBackupProfile" data-args="${JSON.stringify([p.name, false])}" data-confirm="Disable profile ${p.name}? It leaves the schedule; its archives stay." data-confirm-label="Disable">${icon('pause')} Disable</button>`
                            : html`<button type="button" class="dropdown-item" data-action="toggleBackupProfile" data-args="${JSON.stringify([p.name, true])}">${icon('play')} Enable</button>`}
                          <div class="dropdown-divider"></div>
                          <button type="button" class="dropdown-item danger" data-action="deleteBackupProfile" data-arg="${p.name}" data-confirm="Remove profile ${p.name}? Its archives stay on every destination; what it covered is no longer backed up by it." data-confirm-label="Remove profile" data-confirm-danger>${icon('trash')} Remove profile</button>
                        </div>
                      </div>
                    </div>
                  </th>`;
                })}
              </tr></thead>
              <tbody>
                <tr class="backup-matrix-section"><th colspan="${profiles.length + 1}">Apps — files (${(b.apps || []).length})</th></tr>
                ${(b.apps || []).length
                  ? b.apps.map((a) => html`<tr class="${cls({ 'backup-matrix-bare': uncApps.includes(a) })}"><th scope="row"><a href="#/apps/${server.id}/${encodeURIComponent(a)}" class="row-link">${a}</a>${uncApps.includes(a) ? html` <span class="badge badge-amber">not backed up</span>` : ''}</th>
                      ${profiles.map((p) => html`<td class="backup-matrix-cell">${mark(covers[p.name].apps.has(a), p, 'the files of ' + a)}</td>`)}</tr>`)
                  : html`<tr><td colspan="${profiles.length + 1}" class="text-muted">No apps on this server.</td></tr>`}
                <tr class="backup-matrix-section"><th colspan="${profiles.length + 1}">Databases (${(b.databases || []).length})</th></tr>
                ${(b.databases || []).length
                  ? b.databases.map((d) => {
                      const key = (d.engine || '') + '/' + (d.name || '');
                      const bare = uncDbs.includes(key);
                      return html`<tr class="${cls({ 'backup-matrix-bare': bare })}"><th scope="row"><span class="font-mono">${d.name || ''}</span> <span class="badge ${d.engine === 'pgsql' ? 'badge-blue' : 'badge-neutral'}">${engineLabel(d.engine)}</span>${bare ? html` <span class="badge badge-amber">not backed up</span>` : ''}</th>
                        ${profiles.map((p) => html`<td class="backup-matrix-cell">${mark(covers[p.name].dbs.has(key), p, d.name)}</td>`)}</tr>`;
                    })
                  : html`<tr><td colspan="${profiles.length + 1}" class="text-muted">No databases on this server.</td></tr>`}
              </tbody>
            </table></div>`}
      </div>
      ${profiles.length
        ? html`<div class="card mt-4">
            <div class="card-header"><div><h2 class="card-title">Stored runs</h2><p class="card-subtitle">What each destination holds right now. Downloading or restoring one is done on the server: <code>cipi backup fetch &lt;profile&gt; &lt;run&gt;</code>.</p></div>
              <button type="button" data-action="loadBackupRuns" class="btn btn-secondary btn-sm">${icon('refresh')} ${this.state.backupRuns === null ? 'List stored runs' : 'List again'}</button></div>
            ${this.state.backupRuns === null
              ? html`<p class="text-sm text-muted">Not listed yet: it asks every bucket, which takes a few seconds.</p>`
              : html`${this.state.backupRunErrors.map((er) => alert('warn', er, null, 'mb-3'))}
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">${profiles.map((p) => {
                    const runs = this.state.backupRuns[p.name] || [];
                    return html`<div><p class="font-medium text-strong mb-1">${p.name} <span class="text-subtle font-normal">· ${pluralCount(runs.length, 'run')}</span></p>
                      ${runs.length
                        ? html`<ul class="backup-runs">${runs.slice(0, 12).map((r) => html`<li><span class="font-mono text-xs">${String(r.run || '').replace(/_/g, ' ')}</span><span class="text-xs text-muted">${(r.destinations || []).join(', ')}</span></li>`)}</ul>${runs.length > 12 ? html`<p class="text-2xs text-subtle mt-1">and ${runs.length - 12} older</p>` : ''}`
                        : html`<p class="text-xs text-muted">No run stored yet.</p>`}</div>`;
                  })}</div>`}
          </div>`
        : ''}`;
  }

  backupFormModal() {
    const f = this.state.backupForm;
    const e = this.state.errors;
    const dests = (this.state.backup.destinations || []).map((d) => d.name).filter(Boolean);
    const text = (id, model, label, placeholder, hint = '', optional = false) => html`<div><label for="${id}">${label}${optional ? html` <span class="text-subtle font-normal">— optional</span>` : ''}</label><input id="${id}" type="text" data-model="backupForm.${model}" value="${f[model]}" class="font-mono" placeholder="${placeholder}" autocomplete="off" spellcheck="false">${hint ? html`<p class="field-hint">${hint}</p>` : ''}${fieldError(e, 'bp' + model.charAt(0).toUpperCase() + model.slice(1))}</div>`;
    return modal({
      title: f.editing ? 'Edit profile ' + f.editing : 'New backup profile',
      close: 'closeBackupForm',
      persistent: true,
      size: 'lg',
      form: 'saveBackupProfile',
      body: html`<div class="modal-body space-y-4">
        ${!f.editing ? html`<div><label for="bp-name">Name</label><input id="bp-name" type="text" data-model="backupForm.name" value="${f.name}" placeholder="nightly" autocomplete="off" autofocus></div>` : ''}
        ${fieldError(e, 'bpName')}
        <div><span class="label">What it takes</span><div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          ${[['all', 'Files and databases', 'Everything a restore needs'], ['files', 'Files only', 'shared/ of Laravel apps, htdocs/ of custom ones'], ['db', 'Databases only', 'Cheap enough to run often']].map(([v, t, d]) => html`<label class="check-card"><input type="radio" name="bp-scope" data-model="backupForm.scope" data-live value="${v}" ${f.scope === v ? raw('checked') : ''}><span><span class="check-card-title">${t}</span><span class="check-card-text">${d}</span></span></label>`)}
        </div></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          ${f.scope !== 'db' ? text('bp-apps', 'apps', 'Apps', '*', html`Names or globs, comma-separated. <code>*</code> is every app, also the ones created later.`) : ''}
          ${f.scope !== 'files' ? html`${text('bp-dbs', 'databases', 'Databases', '*', html`Names or globs: <code>shop, tenant_*</code>. <code>*</code> is every database.`)}${text('bp-exdbs', 'excludeDatabases', 'Databases to leave out', 'tmp_*', '', true)}${text('bp-extbl', 'excludeTables', 'Tables to leave out', '*.jobs, *.telescope_*', '', true)}` : ''}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label for="bp-schedule">When</label><select id="bp-schedule" data-model="backupForm.schedule" data-live><option value="every" ${f.schedule === 'every' ? raw('selected') : ''}>At a regular interval</option><option value="cron" ${f.schedule === 'cron' ? raw('selected') : ''}>A cron expression</option></select></div>
          <div>${f.schedule === 'cron'
            ? html`<label for="bp-cron">Cron expression</label><input id="bp-cron" type="text" data-model="backupForm.cron" value="${f.cron}" class="font-mono" placeholder="0 2 * * *"><p class="field-hint">Five fields, the server's time: minute hour day month weekday.</p>${fieldError(e, 'bpCron')}`
            : html`<label for="bp-every">Interval</label><select id="bp-every" data-model="backupForm.every">${Object.entries(BACKUP_EVERY).map(([v, l]) => html`<option value="${v}" ${f.every === v ? raw('selected') : ''}>${l}</option>`)}</select>`}</div>
        </div>
        <div><span class="label">Where it goes</span><div class="flex flex-wrap gap-3">${dests.map((d) => html`<label class="check"><input type="checkbox" data-change="toggleDestination" value="${d}" ${f.destinations.includes(d) ? raw('checked') : ''}> ${d}</label>`)}</div>${fieldError(e, 'bpDestinations')}</div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div><label for="bp-keep">Keep the last runs</label><input id="bp-keep" type="number" min="0" data-model="backupForm.keep" value="${f.keep}"></div>
          <div><label for="bp-days">Keep days</label><input id="bp-days" type="number" min="0" data-model="backupForm.keepDays" value="${f.keepDays}"></div>
          <div><label for="bp-weeks">Keep weekly for weeks</label><input id="bp-weeks" type="number" min="0" data-model="backupForm.keepWeeks" value="${f.keepWeeks}"></div>
        </div>
        ${fieldError(e, 'bpKeepDays')}
        <label class="check-card"><input type="checkbox" data-model="backupForm.encrypt" ${f.encrypt ? raw('checked') : ''}><span><span class="check-card-title">Encrypt the archives</span><span class="check-card-text">With the server's backup key (<code>cipi backup key</code>) — keep a copy of it off the server.</span></span></label>
      </div>`,
      footer: html`<button type="button" data-action="closeBackupForm" class="btn btn-secondary">Cancel</button><button type="submit" class="btn btn-primary"><span>${f.editing ? 'Save profile' : 'Create profile'}</span></button>`,
    });
  }
}

function monitorClass(state) {
  if (state === 'ok') return 'badge-green';
  if (['warn', 'warning'].includes(state)) return 'badge-amber';
  if (['crit', 'critical', 'fail', 'failed'].includes(state)) return 'badge-red';
  return 'badge-gray';
}

function profileState(p) {
  if (p.running) return 'running';
  if (!p.enabled) return 'disabled';
  if (p.overdue) return 'overdue';
  if (p.last && p.last.status === 'error') return 'failed';
  if (p.last && p.last.status === 'ok') return 'ok';
  return 'never';
}

function scheduleLabel(p) {
  const s = Number(p.interval_seconds) || 0;
  if (s <= 0) return String(p.cron || '—');
  if (s < 3600) return `every ${Math.max(1, Math.floor(s / 60))} min`;
  if (s < 86400) return `every ${Math.floor(s / 3600)} h`;
  if (s === 86400) return 'daily';
  if (s === 604800) return 'weekly';
  if (s % 86400 === 0) return `every ${s / 86400} days`;
  return String(p.cron || '—');
}

function retentionLabel(p) {
  const r = p.retention || {};
  const parts = [];
  if (Number(r.keep) > 0) parts.push(`${Number(r.keep)} runs`);
  if (Number(r.days) > 0) parts.push(`${Number(r.days)} days`);
  if (Number(r.weeks) > 0) parts.push(`${Number(r.weeks)} weeks`);
  return parts.length ? parts.join(' · ') : '—';
}

function everyFor(p) {
  const cron = typeof p.cron === 'string' ? p.cron.trim() : '';
  return { '*/15 * * * *': '15m', '*/30 * * * *': '30m', '0 * * * *': '1h', '0 */1 * * *': '1h', '0 */6 * * *': '6h', '0 */12 * * *': '12h', '0 2 * * *': '1d', '0 2 */7 * *': '7d' }[cron] || null;
}
