import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { invoke, on, openExternal, many } from '../bridge.js';
import { icon, pageHeader, alert, modal, notify, confirmDialog, tabs, empty, dot, copyButton } from '../ui.js';
import { ago, bytes } from '../lib/format.js';

/** Unwraps {ok, result} / {ok: false, error} of the local channels. */
async function call(channel, args) {
  const answer = await invoke(channel, args);
  if (answer && answer.ok === false) throw new Error((answer.error && answer.error.message) || 'Failed.');
  return answer && typeof answer === 'object' && 'result' in answer ? answer.result : answer;
}

const KIND = { laravel: 'Laravel', symfony: 'Symfony', wordpress: 'WordPress', php: 'PHP', node: 'Node', static: 'Static' };

/**
 * Local — the projects of this Mac on https://<name>.test, with the stack of
 * a Cipi server: PHP from cipi.yml, MariaDB 11.4, PostgreSQL, Valkey, nginx.
 * Mail, dumps and logs of each site; runtimes installed on demand.
 */
export class LocalPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = {
      tab: query.tab || 'sites',
      status: null,
      sites: [],
      parked: [],
      runtimes: null,
      mail: [],
      message: null,
      dumps: [],
      logs: null,
      site: query.site || '',
      busy: {},
      progress: {},
      linkForm: query.link === '1' ? { path: '', name: '' } : null,
      dbForm: null,
      setupError: null,
      bindForm: null,
    };
  }

  title() {
    return 'Local';
  }

  async init() {
    this.offs = [
      on('local:changed', () => this.reload(false)),
      on('local:mail', (m) => this.state.tab === 'mail' && this.setState({ mail: [m, ...this.state.mail] })),
      on('local:dump', (d) => this.setState({ dumps: [d, ...this.state.dumps].slice(0, 300) })),
      on('local:progress', (p) => this.setState({ progress: { ...this.state.progress, [p.runtime + '-' + p.series]: p } })),
      on('local:process', () => this.reload(false)),
    ];
    await this.reload(true);
    if (this.state.tab === 'mail') this.loadMail();
    if (this.state.tab === 'dumps') this.loadDumps();
    if (this.state.tab === 'runtimes') this.loadRuntimes();
  }

  destroy() {
    for (const off of this.offs || []) off();
    super.destroy();
  }

  async reload(first) {
    const [status, sites, parked] = await Promise.all([invoke('local:status'), invoke('local:sites'), invoke('local:parked')]);
    this.setState({ status, sites: sites || [], parked: parked || [] });
    if (first && !this.state.site && sites && sites[0]) this.setState({ site: sites[0].name });
  }

  refresh() {
    return this.reload(false);
  }

  setTab(tab) {
    this.setState({ tab });
    this.app.setQuery({ tab: tab === 'sites' ? null : tab });
    if (tab === 'mail') return this.loadMail();
    if (tab === 'dumps') return this.loadDumps();
    if (tab === 'runtimes') return this.loadRuntimes();
    if (tab === 'logs') return this.loadLogs();
  }

  async run(key, fn, done) {
    this.setState({ busy: { ...this.state.busy, [key]: true } });
    try {
      const result = await fn();
      if (done) notify.success(typeof done === 'function' ? done(result) : done);
      return result;
    } catch (e) {
      notify.error(e.message);
      return null;
    } finally {
      this.setState({ busy: { ...this.state.busy, [key]: false } });
      this.reload(false);
    }
  }

  // ── Setup ──────────────────────────────────────────────────────────

  async setup() {
    try {
      await call('local:setup');
      notify.success('Set up: .test domains resolve and HTTPS is trusted.');
      this.setState({ setupError: null });
    } catch (e) {
      this.setState({ setupError: e.message });
    }
    return this.reload(false);
  }

  // ── Sites ──────────────────────────────────────────────────────────

  openLink() {
    this.setState({ linkForm: { path: '', name: '' } });
  }

  closeLink() {
    this.setState({ linkForm: null });
  }

  async chooseFolder(target) {
    const path = await invoke('dialog:open-folder', { title: target === 'park' ? 'A folder of projects' : 'A project folder' });
    if (!path) return;
    if (target === 'park') return this.run('park', () => call('local:park', { path }), 'Every folder in it is served on <folder>.test.');
    this.setState({ linkForm: { ...(this.state.linkForm || {}), path } });
  }

  async link() {
    const f = this.state.linkForm;
    const name = this.root.querySelector('#link-name')?.value || '';
    if (!f.path) return notify.error('Choose the folder first.');
    const site = await this.run('link', () => call('local:link', { path: f.path, name }), (s) => `https://${s.domain} serves ${s.path}`);
    if (site) this.setState({ linkForm: null, site: site.name });
  }

  async unlink(name) {
    if (!(await confirmDialog(`Stop serving ${name}.test?`, { label: 'Unlink', detail: 'The folder and its databases stay as they are.' }))) return;
    return this.run('unlink-' + name, () => call('local:unlink', { name }), `${name}.test unlinked.`);
  }

  forget(path) {
    return this.run('forget', () => call('local:forget', { path }), 'Directory forgotten.');
  }

  setPhp(name, php) {
    return this.run('php-' + name, () => call('local:update', { name, php }), (s) => `${s.domain} runs PHP ${s.php} (${s.php_from}).`);
  }

  toggleSecure(name) {
    const s = this.state.sites.find((x) => x.name === name);
    return this.run('secure-' + name, () => call('local:update', { name, secure: !s.secure }), (x) => (x.secure ? `https://${x.domain}` : `http://${x.domain}`));
  }

  open(url) {
    openExternal(url);
  }

  reveal(path) {
    invoke('shell:reveal', { path });
  }

  async checkEnv(name) {
    try {
      const res = await call('local:env-check', { site: name });
      const missing = res.missing_locally || [];
      if (!res.cipi_yml.found) notify.info('No cipi.yml in this project.');
      else if (missing.length) notify.error(`Missing in .env: ${missing.join(', ')} (env.required of ${res.cipi_yml.file}).`);
      else notify.success(`Every variable ${res.cipi_yml.file} requires is in .env.`);
    } catch (e) {
      notify.error(e.message);
    }
  }

  // ── Services, runtimes ─────────────────────────────────────────────

  service(argsJson) {
    const [name, action] = JSON.parse(argsJson);
    return this.run('svc-' + name, () => call('local:service', { name, action }), (s) => `${s.name} ${s.running ? 'running on 127.0.0.1:' + s.port : 'stopped'}.`);
  }

  openDb() {
    this.setState({ dbForm: { engine: 'mariadb', name: (this.state.site || 'app').replace(/-/g, '_') } });
  }

  closeDb() {
    this.setState({ dbForm: null });
  }

  async createDb() {
    const engine = this.root.querySelector('#db-engine').value;
    const name = this.root.querySelector('#db-name').value;
    const db = await this.run('db', () => call('local:db-create', { engine, name }));
    if (db) {
      this.setState({ dbForm: { ...this.state.dbForm, created: db } });
      notify.success(`Database ${db.name} on ${db.engine}.`);
    }
  }

  async loadRuntimes() {
    try {
      this.setState({ runtimes: await call('local:runtimes') });
    } catch (e) {
      notify.error(e.message);
    }
  }

  async install(argsJson) {
    const [runtime, series] = JSON.parse(argsJson);
    await this.run('rt-' + runtime + series, () => call('local:install', { runtime, series }), `${runtime} ${series} installed.`);
    return this.loadRuntimes();
  }

  async refreshRuntimes() {
    await this.run('rt-refresh', () => call('local:refresh-runtimes'), 'Published runtimes read again.');
    return this.loadRuntimes();
  }

  useDefault(version) {
    return this.run('use', () => call('local:use', { version }), `PHP ${version} is the default.`);
  }

  // ── Mail, dumps, logs ──────────────────────────────────────────────

  pickSite(name) {
    this.setState({ site: name, message: null });
    this.app.setQuery({ site: name });
    if (this.state.tab === 'mail') return this.loadMail();
    if (this.state.tab === 'logs') return this.loadLogs();
  }

  async loadMail() {
    this.setState({ mail: (await invoke('local:mail', { inbox: '' })) || [] });
  }

  async showMail(id) {
    this.setState({ message: await invoke('local:mail-get', { id: Number(id) }) });
  }

  closeMail() {
    this.setState({ message: null });
  }

  async clearMail() {
    await invoke('local:mail-clear', { inbox: '' });
    this.setState({ mail: [], message: null });
  }

  async loadDumps() {
    this.setState({ dumps: (await invoke('local:dumps', { site: '' })) || [] });
  }

  clearDumps() {
    this.setState({ dumps: [] });
  }

  async loadLogs(kind) {
    if (!this.state.site) return;
    try {
      const res = await call('local:logs', { site: this.state.site, kind: kind || this.state.logs?.kind || 'app' });
      this.setState({ logs: { ...res, kind: kind || this.state.logs?.kind || 'app' } });
    } catch (e) {
      this.setState({ logs: { lines: [], file: '', kind: kind || 'app', error: e.message } });
    }
  }

  setLogKind(kind) {
    return this.loadLogs(kind);
  }

  // ── View ───────────────────────────────────────────────────────────

  view() {
    const s = this.state;
    const st = s.status;
    if (!st) return html`<div class="card card-body text-sm text-muted">Starting the local environment…</div>`;
    const needsSetup = !st.dns.ok || !st.ca.ok || !st.data_volume.ok;
    return html`
      ${pageHeader({
        eyebrow: 'This Mac',
        title: 'Local',
        subtitle: html`Your projects on <code>https://&lt;name&gt;.${st.tld}</code>, with the stack of a Cipi server.`,
        actions: html`<button type="button" class="btn btn-secondary btn-sm" data-action="chooseFolder" data-arg="park">${icon('folder')} Park a folder</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="openLink">${icon('plus')} Link a project</button>`,
      })}
      ${needsSetup
        ? alert('warn', html`<div class="space-y-2">
            <p>${st.dns.ok ? '' : html`<strong>.${st.tld} domains</strong> do not resolve yet. `}${st.ca.ok ? '' : html`<strong>HTTPS</strong> is not trusted yet. `}${st.data_volume.ok ? '' : html`The <strong>case-sensitive volume</strong> of the databases is not there yet.`}</p>
            <p class="text-xs">An administrator password for a resolver of .${st.tld}; then macOS asks you to confirm the trust of a certificate authority limited to .${st.tld} and localhost. The databases get a case-sensitive APFS volume, so MariaDB matches the server.</p>
            ${s.setupError ? html`<p class="text-xs text-danger">${s.setupError}</p>` : ''}
            <button type="button" class="btn btn-primary btn-sm" data-action="setup">Set up</button>
          </div>`, 'Set up the local environment', 'mb-4')
        : ''}
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        ${this.check('Domains', st.dns)}${this.check('HTTPS', st.ca)}${this.check('Web server', st.proxy)}${this.check('Data volume', st.data_volume)}
      </div>
      <div class="mb-4">${tabs({ sites: 'Sites', services: 'Services', mail: 'Mail', dumps: 'Dumps', logs: 'Logs', runtimes: 'Runtimes' }, s.tab, 'setTab', { sites: s.sites.length, mail: s.mail.length || 0, dumps: s.dumps.length || 0 })}</div>
      ${{ sites: () => this.sitesView(), services: () => this.servicesView(), mail: () => this.mailView(), dumps: () => this.dumpsView(), logs: () => this.logsView(), runtimes: () => this.runtimesView() }[s.tab]()}
      ${s.linkForm ? this.linkModal() : ''}
      ${s.dbForm ? this.dbModal() : ''}
      ${s.bindForm ? this.bindModal() : ''}
      ${s.message ? this.mailModal() : ''}`;
  }

  check(label, c) {
    return html`<div class="card card-body py-3"><div class="flex items-center gap-2">${dot(c.ok ? 'dot-green' : 'dot-red')}<span class="text-sm font-medium text-strong">${label}</span></div><p class="text-2xs text-subtle mt-1 truncate" title="${c.detail || ''}">${c.detail || ''}</p></div>`;
  }

  sitesView() {
    const s = this.state;
    const php = s.status.php;
    const versions = [...new Set([...(php.available || []), ...(php.installed || [])])];
    if (!s.sites.length) {
      return empty('laptop', 'No local site yet', 'Link a project, or park a folder of projects: each one gets https://<folder>.test.', html`<button type="button" class="btn btn-primary btn-sm" data-action="openLink">Link a project</button>`);
    }
    return html`<div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr><th>Site</th><th>Type</th><th>PHP</th><th>Cipi</th><th class="text-right">Actions</th></tr></thead>
      <tbody>${s.sites.map((x) => html`<tr>
        <td>
          <button type="button" class="text-link font-medium" data-action="open" data-arg="${(x.secure ? 'https://' : 'http://') + x.domain}">${x.domain}</button>
          ${x.aliases && x.aliases.length ? html`<span class="text-2xs text-subtle"> + ${x.aliases.join(', ')}</span>` : ''}
          <p class="text-2xs text-subtle truncate"><button type="button" class="text-subtle" data-action="reveal" data-arg="${x.path}">${x.path}</button>${x.parked ? ' · parked' : ''}</p>
        </td>
        <td><span class="badge badge-neutral">${KIND[x.kind] || x.kind}</span>${x.workers && x.workers.length ? html` <span class="text-2xs text-subtle">${x.workers.join(', ')}</span>` : ''}</td>
        <td>${x.php
          ? html`<select aria-label="PHP of ${x.name}" data-change="setPhpOf" data-site="${x.name}" class="text-sm">
              <option value="auto" ${x.php_from !== 'pinned' ? 'selected' : ''}>${x.php_from === 'pinned' ? 'Follow cipi.yml / default' : `${x.php} — ${x.php_from}`}</option>
              ${versions.map((v) => html`<option value="${v}" ${x.php_from === 'pinned' && x.php === v ? 'selected' : ''}>Pin ${v}${php.installed.includes(v) ? '' : ' (installs)'}</option>`)}
            </select>`
          : html`<span class="text-subtle">—</span>`}</td>
        <td>${x.cipi ? this.bindingCell(x) : html`<button type="button" class="text-2xs text-link" data-action="openBind" data-arg="${x.name}">Bind…</button>`}</td>
        <td class="text-right whitespace-nowrap">
          ${x.cipi && this.serverOf(x.cipi) ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="deployBound" data-arg="${x.name}" title="Deploy ${x.cipi.app} on ${x.cipi.profile}">${icon('rocket')} Deploy</button>` : ''}
          <a href="#/git?site=${encodeURIComponent(x.name)}" class="btn btn-ghost btn-sm" title="Branches here, on origin and on Cipi">${icon('branch')}</a>
          <button type="button" class="btn btn-ghost btn-sm" data-action="checkEnv" data-arg="${x.name}" title="Compare .env with env.required of cipi.yml">.env</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="toggleSecure" data-arg="${x.name}" title="HTTPS on or off">${icon(x.secure ? 'lock' : 'unlock')}</button>
          ${x.parked ? '' : html`<button type="button" class="btn btn-ghost btn-sm text-danger" data-action="unlink" data-arg="${x.name}">Unlink</button>`}
        </td>
      </tr>`)}</tbody>
    </table></div></div>
    ${s.parked.length ? html`<div class="card card-body mt-4"><p class="text-sm font-medium text-strong mb-2">Parked directories</p>${s.parked.map((p) => html`<div class="flex items-center gap-2 text-sm py-1">${icon('folder')}<span class="font-mono text-xs flex-1 truncate">${p}</span><button type="button" class="btn btn-ghost btn-sm" data-action="forget" data-arg="${p}">Forget</button></div>`)}</div>` : ''}`;
  }

  // ── Cipi binding: a local site is the working copy of an app on a server ──

  /** The connected server a binding names: a server is the cipi-cli profile of the same name. */
  serverOf(binding) {
    return binding ? this.app.activeServers().find((x) => x.name === binding.profile) || null : null;
  }

  bindingCell(x) {
    const server = this.serverOf(x.cipi);
    const label = html`${icon('cube', 'h-3 w-3')} ${x.cipi.profile} / ${x.cipi.app}`;
    return html`<span class="inline-flex items-center gap-1">
      ${server ? html`<a href="#/apps/${server.id}/${encodeURIComponent(x.cipi.app)}" class="badge badge-accent" title="Open the app on ${server.name}">${label}</a>` : html`<span class="badge badge-amber" title="No connected server is named ${x.cipi.profile}">${label}</span>`}
      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="unbind" data-arg="${x.name}" aria-label="Unbind ${x.name}" title="Unbind">${icon('x', 'h-3 w-3')}</button>
    </span>`;
  }

  async openBind(name) {
    const site = this.state.sites.find((x) => x.name === name);
    if (!site) return;
    const servers = this.app.activeServers();
    if (!servers.length) return notify.info('Connect a Cipi server first: Connections → Add server.');
    this.setState({ bindForm: { site: name, apps: null, choice: '' } });
    const results = await many(servers.map((x) => x.id), '/apps', false);
    const apps = [];
    for (const server of servers) {
      const r = results[server.id];
      const list = r && r.data ? (Array.isArray(r.data) ? r.data : Object.values(r.data)) : [];
      for (const a of list) if (a && a.app && !a.preview_of) apps.push({ server: server.name, app: a.app, domain: a.domain || '', repository: a.repository || '' });
    }
    // The likeliest first: the same name, then a domain that carries it.
    const score = (a) => (a.app === name ? 0 : a.domain.split('.')[0] === name ? 1 : a.domain.includes(name) ? 2 : 3);
    apps.sort((a, b) => score(a) - score(b) || a.app.localeCompare(b.app) || a.server.localeCompare(b.server));
    if (!this.state.bindForm || this.state.bindForm.site !== name) return;
    this.setState({ bindForm: { site: name, apps, choice: apps.length && score(apps[0]) < 3 ? apps[0].server + '/' + apps[0].app : '' } });
  }

  closeBind() {
    this.setState({ bindForm: null });
  }

  async bind() {
    const f = this.state.bindForm;
    const [profile, app] = String(f.choice || '').split('/');
    if (!profile || !app) return notify.error('Choose the app this site is a working copy of.');
    try {
      await call('local:update', { name: f.site, cipi: { profile, app } });
      this.setState({ bindForm: null });
      notify.success(`${f.site} is bound to ${app} on ${profile}.`);
      await this.reload(false);
    } catch (e) {
      notify.error(e.message);
    }
  }

  async unbind(name) {
    try {
      await call('local:update', { name, unbind: true });
      await this.reload(false);
    } catch (e) {
      notify.error(e.message);
    }
  }

  async deployBound(name) {
    const site = this.state.sites.find((x) => x.name === name);
    const server = site && this.serverOf(site.cipi);
    if (!server) return null;
    const { app } = site.cipi;
    if (!(await confirmDialog(`Deploy ${app} on ${server.name}?`, { label: 'Deploy', detail: 'Cipi deploys the branch the app follows, as pushed to origin — not the files of this Mac.' }))) return null;
    return this.app.jobs.start({ serverId: server.id, label: `Deploy ${app}`, request: (a) => a.post(`/apps/${encodeURIComponent(app)}/deploy`), owner: this });
  }

  bindModal() {
    const f = this.state.bindForm;
    return modal({
      title: `Bind ${f.site} to a Cipi app`,
      subtitle: 'The local site becomes the working copy of an app: deploy it from here, see it in Git.',
      close: 'closeBind',
      form: 'bind',
      body: html`<div class="modal-body space-y-4">
        ${f.apps === null
          ? html`<p class="text-sm text-muted">Reading the apps of your servers…</p>`
          : f.apps.length
            ? html`<div><label for="bind-app">App</label>
                <select id="bind-app" data-model="bindForm.choice">
                  <option value="">Choose…</option>
                  ${f.apps.map((a) => html`<option value="${a.server}/${a.app}" ${f.choice === a.server + '/' + a.app ? raw('selected') : ''}>${a.app} — ${a.server}${a.domain ? ' · ' + a.domain : ''}</option>`)}
                </select>
                <p class="field-hint">Saved in the site's settings on this Mac; nothing changes on the server.</p></div>`
            : html`<p class="text-sm text-muted">No app on the connected servers.</p>`}
      </div>`,
      footer: html`<button type="button" class="btn btn-ghost" data-action="closeBind">Cancel</button><button type="submit" class="btn btn-primary" ${f.apps && f.apps.length ? '' : raw('disabled')}>Bind</button>`,
    });
  }

  setPhpOf(value, el) {
    return this.setPhp(el.dataset.site, value);
  }

  servicesView() {
    const services = this.state.status.services || [];
    const env = { mariadb: 'DB_CONNECTION=mariadb · DB_PORT=3306 · DB_USERNAME=root', mysql: 'DB_CONNECTION=mysql · DB_PORT=3307 · DB_USERNAME=root', pgsql: 'DB_CONNECTION=pgsql · DB_PORT=5432 · DB_USERNAME=postgres', valkey: 'REDIS_HOST=127.0.0.1 · REDIS_PORT=6379', mail: 'MAIL_MAILER=smtp · MAIL_HOST=127.0.0.1 · MAIL_PORT=2525 · MAIL_USERNAME=<site>' };
    return html`<div class="flex justify-end mb-3"><button type="button" class="btn btn-secondary btn-sm" data-action="openDb">${icon('database')} New database</button></div>
      <div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr><th>Service</th><th>Version</th><th>Like the server</th><th>.env</th><th class="text-right"></th></tr></thead>
      <tbody>${services.map((x) => html`<tr>
        <td><span class="flex items-center gap-2">${dot(x.running ? 'dot-green' : 'dot-gray')}<span class="font-medium text-strong">${x.name}</span><span class="text-2xs text-subtle">:${x.port}</span></span></td>
        <td class="font-mono text-xs">${x.version || html`<span class="text-subtle">not installed</span>`}</td>
        <td class="text-xs text-muted">${x.matches || ''}</td>
        <td class="text-2xs text-subtle font-mono">${env[x.name] || ''}</td>
        <td class="text-right whitespace-nowrap">${x.name === 'mail'
          ? html`<span class="text-2xs text-subtle">always on</span>`
          : x.running
            ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="service" data-arg='${JSON.stringify([x.name, 'restart'])}'>Restart</button><button type="button" class="btn btn-ghost btn-sm" data-action="service" data-arg='${JSON.stringify([x.name, 'stop'])}'>Stop</button>`
            : html`<button type="button" class="btn btn-secondary btn-sm" data-action="service" data-arg='${JSON.stringify([x.name, 'start'])}'>${x.version ? 'Start' : 'Install and start'}</button>`}</td>
      </tr>`)}</tbody></table></div></div>`;
  }

  mailView() {
    const list = this.state.mail;
    return html`<div class="flex justify-between items-center mb-3"><p class="text-xs text-muted">Nothing is sent: every message to 127.0.0.1:2525 stops here. The inbox is MAIL_USERNAME.</p>${list.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="clearMail">Clear</button>` : ''}</div>
      ${list.length
        ? html`<div class="card card-flush"><div class="table-scroll"><table><thead><tr><th>Subject</th><th>To</th><th>Inbox</th><th>When</th></tr></thead><tbody>
          ${list.map((m) => html`<tr class="cursor-pointer" data-action="showMail" data-arg="${m.id}"><td class="font-medium text-strong">${m.subject || '(no subject)'}${m.attachments && m.attachments.length ? html` ${icon('link')}` : ''}</td><td class="text-xs">${(m.to || []).join(', ')}</td><td><span class="badge badge-neutral">${m.inbox}</span></td><td class="text-xs text-muted">${ago(m.date, true)}</td></tr>`)}
        </tbody></table></div></div>`
        : empty('mail', 'No mail yet', 'Point a site at MAIL_HOST=127.0.0.1, MAIL_PORT=2525.')}`;
  }

  mailModal() {
    const m = this.state.message;
    return modal({
      title: m.subject || '(no subject)',
      subtitle: `${m.from} → ${(m.to || []).join(', ')} · ${bytes(m.size)}`,
      close: 'closeMail',
      size: 'lg',
      body: html`<div class="modal-body space-y-3">
        ${m.html ? html`<iframe class="w-full rounded border" style="height:28rem;background:#fff" sandbox="" srcdoc="${m.html}"></iframe>` : html`<pre class="code-block">${m.text || ''}</pre>`}
        ${m.attachments && m.attachments.length ? html`<p class="text-xs text-muted">Attachments: ${m.attachments.join(', ')}</p>` : ''}
      </div>`,
    });
  }

  dumpsView() {
    const list = this.state.dumps;
    return html`<div class="flex justify-between items-center mb-3"><p class="text-xs text-muted">dump() and dd() of every local site, newest first, with where they come from.</p>${list.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="clearDumps">Clear</button>` : ''}</div>
      ${list.length
        ? html`<div class="space-y-3">${list.map((d) => html`<div class="card card-body">
            <div class="flex items-center gap-2 text-2xs text-subtle mb-2"><span class="badge badge-neutral">${d.site}</span><span class="font-mono">${d.url}</span><span class="ml-auto font-mono">${(d.file || '').split('/').slice(-3).join('/')}:${d.line}</span>${copyButton(d.text || '', 'Copy')}</div>
            <div class="dump-html">${raw(d.html || '')}</div>
          </div>`)}</div>`
        : empty('code', 'No dump yet', 'Call dump() or dd() in a local site: it shows up here as well as in the page.')}`;
  }

  logsView() {
    const s = this.state;
    const l = s.logs;
    return html`<div class="flex flex-wrap items-center gap-3 mb-3">
        <select aria-label="Site" data-change="pickSite">${s.sites.map((x) => html`<option value="${x.name}" ${x.name === s.site ? 'selected' : ''}>${x.domain}</option>`)}</select>
        ${tabs({ app: 'App', nginx: 'nginx', php: 'PHP' }, (l && l.kind) || 'app', 'setLogKind')}
        <button type="button" class="btn btn-ghost btn-icon btn-sm ml-auto" data-action="loadLogs" aria-label="Reload">${icon('refresh')}</button>
      </div>
      ${l && l.error ? alert('danger', l.error) : ''}
      ${l ? html`<div class="terminal"><div class="terminal-header"><span class="text-2xs">${l.file || 'no log file yet'}</span></div><div class="terminal-body" style="max-height:32rem" data-autoscroll>${(l.lines || []).map((line) => html`<div class="${cls('terminal-line', { 'text-danger': /\.(ERROR|CRITICAL|EMERGENCY)|\[error\]|PHP Fatal/.test(line) })}">${line}</div>`)}</div></div>` : ''}`;
  }

  runtimesView() {
    const r = this.state.runtimes;
    if (!r) return html`<div class="card card-body text-sm text-muted">Reading the manifest…</div>`;
    const m = r.manifest;
    const names = Object.keys(m.runtimes);
    return html`<div class="flex items-center justify-between mb-3">
        <p class="text-xs text-muted">${m.matches}${m.published ? html` · published ${ago(m.published, true)}` : html` · <strong>not published yet</strong> — run the Runtimes workflow of cipi-sh/desktop`}</p>
        <button type="button" class="btn btn-ghost btn-sm" data-action="refreshRuntimes">${icon('refresh')} Check for updates</button>
      </div>
      <div class="card card-flush"><div class="table-scroll"><table><thead><tr><th>Runtime</th><th>Series</th><th>Installed</th><th>Published</th><th class="text-right"></th></tr></thead><tbody>
        ${names.flatMap((name) => Object.entries(m.runtimes[name]).map(([series, entry]) => {
          const installed = (r.installed[name] || {})[series];
          const prog = this.state.progress[name + '-' + series];
          const busy = this.state.busy['rt-' + name + series];
          return html`<tr>
            <td class="font-medium text-strong">${name}</td><td class="font-mono text-xs">${series}${m.defaults[name] === series ? html` <span class="badge badge-gray">default</span>` : ''}</td>
            <td class="font-mono text-xs">${installed || html`<span class="text-subtle">—</span>`}</td>
            <td class="font-mono text-xs">${entry.sha256 ? entry.version : html`<span class="text-subtle">not yet</span>`}</td>
            <td class="text-right whitespace-nowrap">${busy && prog && prog.total > 0 ? html`<span class="text-2xs text-muted">${Math.round((prog.done / prog.total) * 100)}%</span>` : ''}
              ${name === 'php' && installed && this.state.status.php.default !== series ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="useDefault" data-arg="${series}">Make default</button>` : ''}
              ${!installed || (entry.sha256 && installed !== entry.version) ? html`<button type="button" class="btn btn-secondary btn-sm" data-action="install" data-arg='${JSON.stringify([name, series])}' ${entry.sha256 ? '' : 'disabled'}>${installed ? 'Update' : 'Install'}</button>` : ''}
            </td>
          </tr>`;
        }))}
      </tbody></table></div></div>`;
  }

  linkModal() {
    const f = this.state.linkForm;
    return modal({
      title: 'Link a project',
      subtitle: `Served on https://<name>.${this.state.status.tld}, with the PHP its cipi.yml asks for.`,
      close: 'closeLink',
      persistent: true,
      form: 'link',
      body: html`<div class="modal-body space-y-4">
        <div><label>Folder</label><div class="flex gap-2"><input type="text" readonly value="${f.path}" placeholder="Choose a folder" class="flex-1 font-mono text-xs"><button type="button" class="btn btn-secondary" data-action="chooseFolder" data-arg="link">Choose…</button></div></div>
        <div><label for="link-name">Name <span class="text-subtle font-normal">(optional)</span></label><input id="link-name" type="text" value="${f.name}" placeholder="the folder's name"><p class="field-hint">Letters, digits and hyphens: <code>shop</code> → https://shop.${this.state.status.tld}</p></div>
      </div>`,
      footer: html`<button type="button" class="btn btn-ghost" data-action="closeLink">Cancel</button><button type="submit" class="btn btn-primary">Link</button>`,
    });
  }

  dbModal() {
    const f = this.state.dbForm;
    const created = f.created;
    return modal({
      title: 'New local database',
      close: 'closeDb',
      form: created ? null : 'createDb',
      body: html`<div class="modal-body space-y-4">
        ${created
          ? html`<p class="text-sm">Database <strong>${created.name}</strong> on ${created.engine}. In the site's .env:</p><pre class="code-block">DB_CONNECTION=${created.engine}\nDB_HOST=${created.host}\nDB_PORT=${created.port}\nDB_DATABASE=${created.name}\nDB_USERNAME=${created.user}\nDB_PASSWORD=</pre>${copyButton(`DB_CONNECTION=${created.engine}\nDB_HOST=${created.host}\nDB_PORT=${created.port}\nDB_DATABASE=${created.name}\nDB_USERNAME=${created.user}\nDB_PASSWORD=`)}`
          : html`<div><label for="db-engine">Engine</label><select id="db-engine"><option value="mariadb">MariaDB (like the server)</option><option value="mysql">MySQL</option><option value="pgsql">PostgreSQL</option></select></div>
            <div><label for="db-name">Name</label><input id="db-name" type="text" value="${f.name}"></div>`}
      </div>`,
      footer: created ? html`<button type="button" class="btn btn-primary" data-action="closeDb">Done</button>` : html`<button type="button" class="btn btn-ghost" data-action="closeDb">Cancel</button><button type="submit" class="btn btn-primary">Create</button>`,
    });
  }
}
