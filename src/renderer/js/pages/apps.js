import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { api, many } from '../bridge.js';
import { icon, pageHeader, empty, alert, modal, fieldError, segmented, skeleton, envBadge, dot, notify } from '../ui.js';
import {
  normalizeApp, appKind, appKindLabel, appRuntimeLabel, engineLabel, runtimeLabel, kindBadge, siteUrl,
  appType, appPreviewOf, APP_TYPES, FRAMEWORK_KINDS, COMPILED_KINDS,
  friendlyError, isUnsupported, NODE_PRESETS, RESERVED_USERNAMES, DOMAIN_RE, AppEnv, BuildCommand, PhpVersions, PHP_FALLBACK, DeployLog,
} from '../lib/cipi.js';
import { ago, formatDate, zoneAbbreviation } from '../lib/format.js';

const EMPTY_FORM = () => ({
  kind: 'laravel', user: '', domain: '', repository: '', branch: 'main', env: 'production', php: '', docroot: '', engine: '', octane: false,
  assetBuild: '', nodeMode: 'spa', nodeFramework: '', nodeVersion: '', nodeBuild: '', nodeStart: '', nodeOutput: '', nodeHealthPath: '',
  // WordPress, Symfony, Laravel Rust, Laravel Go (API 1.52+ / Cipi 5.23.0+)
  bedrock: false, symfonyWorker: false, symfonyScheduler: false, rustQueue: true, rustScheduler: true, rustSsr: false, goMain: '',
  noDb: false, publicRepo: false,
});

/** Types that need a database engine chosen when they have one. */
const ENGINE_KINDS = ['laravel', 'symfony', 'rust', 'go'];
const isFramework = (kind) => Object.hasOwn(FRAMEWORK_KINDS, kind);

/** Every app of every connected server in one list (fleet view), or of the current server. */
export class AppsPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = {
      apps: [], serverErrors: {}, loading: true, lastDeploys: {}, deploysLoaded: false, deploysSupported: false,
      scope: Number(query.server) || 0, search: query.q || '', kind: query.type || 'all',
      create: null, createServerId: 0, createOptions: null, errors: {}, draft: null,
      deleting: null, deleteConfirmation: '',
    };
    this.openCreateOnInit = query.create === '1';
    if (!app.fleet) this.state.scope = app.currentServer() ? app.currentServer().id : 0;
  }

  title() {
    const s = this.app.server(this.state.scope);
    return s ? 'Apps · ' + s.name : 'Apps';
  }

  servers() {
    if (this.app.fleet) return this.app.activeServers();
    const c = this.app.currentServer();
    return c ? [c] : [];
  }

  init() {
    this.load();
    if (this.openCreateOnInit) {
      this.app.setQuery({ create: null });
      this.openCreate();
    }
  }

  refresh() {
    return this.load();
  }

  onServersChanged() {
    this.queueRender();
  }

  onAnyJobFinished(job) {
    if (job.status === 'completed' && /^(Deploy|Roll back|Delete app|Create app|Suspend|Unsuspend)/.test(job.label)) this.load(true);
  }

  async load(quiet = false) {
    const servers = this.servers();
    if (!quiet) this.setState({ loading: true, apps: [], serverErrors: {}, lastDeploys: {}, deploysLoaded: false });
    if (!servers.length) return this.setState({ loading: false });
    const results = await many(servers.map((s) => s.id), '/apps');
    const apps = [];
    const serverErrors = {};
    for (const s of servers) {
      const r = results[s.id];
      if (!r || !Array.isArray(r.data) && !(r.data && typeof r.data === 'object')) {
        serverErrors[s.id] = friendlyError({ message: (r && r.error) || 'No response', status: r && r.status });
        continue;
      }
      for (const a of Array.isArray(r.data) ? r.data : Object.values(r.data)) {
        if (!a || typeof a !== 'object' || !a.app) continue;
        apps.push({ ...normalizeApp(a), server_id: s.id, server_name: s.name });
      }
    }
    apps.sort((a, b) => a.app.localeCompare(b.app) || a.server_name.localeCompare(b.server_name));
    this.setState({ apps, serverErrors, loading: false });
    this.loadLastDeploys(servers.filter((s) => !serverErrors[s.id]));
  }

  /** When each app was last deployed (API 1.39+ / Cipi 5.9.0+): asked once the list is on screen. */
  async loadLastDeploys(servers) {
    if (!servers.length) return this.setState({ deploysLoaded: true });
    const results = await many(servers.map((s) => s.id), '/deploys/last', false);
    const lastDeploys = {};
    let supported = false;
    for (const a of this.state.apps) {
      const r = results[a.server_id];
      if (!r || !r.data || typeof r.data !== 'object' || r.error) continue;
      supported = true;
      const run = r.data[a.app];
      lastDeploys[a.server_id + ':' + a.app] = run && typeof run === 'object'
        ? {
            result: run.result === 'failed' ? 'failed' : 'ok',
            kind: run.kind === 'rollback' ? 'rollback' : 'deploy',
            release: run.release !== undefined && run.release !== null ? String(run.release) : null,
            duration: run.duration !== undefined && run.duration !== null && !Number.isNaN(Number(run.duration)) ? Number(run.duration) : null,
            finished_at: typeof run.finished_at === 'string' ? run.finished_at : null,
            trigger: typeof run.trigger === 'string' ? run.trigger : null,
          }
        : null;
    }
    this.setState({ lastDeploys, deploysLoaded: true, deploysSupported: supported });
  }

  lastDeployCell(a) {
    const key = a.server_id + ':' + a.app;
    if (!(key in this.state.lastDeploys)) return null;
    const run = this.state.lastDeploys[key];
    if (!run) return { state: 'none', when: 'never', title: 'No deploy recorded yet' };
    const what = run.kind === 'rollback' ? 'Rollback' : 'Deploy';
    const title = what + (run.result === 'failed' ? ' failed' : ' OK') +
      (run.release !== null ? ' · release ' + run.release : '') +
      (run.duration !== null ? ' · took ' + DeployLog.format(run.duration) : '') +
      (run.trigger !== null ? ' · by ' + DeployLog.triggerLabel(run.trigger) : '') +
      (run.finished_at ? ' · ' + formatDate(run.finished_at) + ' ' + zoneAbbreviation() : '');
    return { state: run.result === 'failed' ? 'failed' : run.kind === 'rollback' ? 'rollback' : 'ok', when: run.finished_at ? ago(run.finished_at, true) : '—', title };
  }

  // ── Filters ─────────────────────────────────────────────────────────

  setScope(id) {
    this.setState({ scope: Number(id) });
    this.app.setQuery({ server: Number(id) || null });
  }

  setKind(kind) {
    this.setState({ kind });
    this.app.setQuery({ type: kind === 'all' ? null : kind });
  }

  onModel(path, value) {
    if (path === 'search') this.app.setQuery({ q: value || null });
    if (path === 'create.nodeFramework' && NODE_PRESETS[value]) {
      this.state.create.nodeMode = NODE_PRESETS[value].mode;
      this.queueRender();
    }
  }

  clearFilters() {
    this.setState({ search: '', kind: 'all', scope: this.app.fleet ? 0 : this.state.scope });
    this.app.setQuery({ q: null, type: null, server: null });
  }

  // ── Row actions ─────────────────────────────────────────────────────

  suffix(serverId) {
    return this.app.activeServers().length > 1 ? ' on ' + this.app.serverName(serverId) : '';
  }

  deploy(name, serverId) {
    return this.app.jobs.start({ serverId: Number(serverId), label: `Deploy ${name}` + this.suffix(serverId), request: (a) => a.post(`/apps/${name}/deploy`), owner: this });
  }

  toggleSuspend(name, serverId, suspended) {
    const path = `/apps/${name}/${suspended ? 'unsuspend' : 'suspend'}`;
    return this.app.jobs.start({ serverId: Number(serverId), label: (suspended ? 'Unsuspend ' : 'Suspend ') + name + this.suffix(serverId), request: (a) => a.post(path), owner: this });
  }

  confirmDelete(name, serverId) {
    this.setState({ deleting: { name, serverId: Number(serverId) }, deleteConfirmation: '', errors: {} });
  }

  cancelDelete() {
    this.setState({ deleting: null });
  }

  async deleteApp() {
    const d = this.state.deleting;
    if (this.state.deleteConfirmation !== d.name) return this.setState({ errors: { deleteConfirmation: 'Type the app name to confirm.' } });
    const job = await this.app.jobs.start({ serverId: d.serverId, label: `Delete app ${d.name}` + this.suffix(d.serverId), request: (a) => a.del(`/apps/${d.name}`), owner: this });
    if (job) this.setState({ deleting: null });
  }

  onJobCompleted(job) {
    if (job.label.startsWith('Create app')) this.setState({ draft: null });
    this.load(true);
  }

  onJobFailed() {
    this.load(true);
  }

  // ── Create ──────────────────────────────────────────────────────────

  async openCreate() {
    const servers = this.app.activeServers();
    if (!servers.length) return notify.info('Connect a server first.');
    const draft = this.state.draft;
    const target = draft && draft.serverId ? draft.serverId : this.state.scope || (this.app.currentServer() || servers[0]).id;
    this.setState({ create: draft ? draft.form : EMPTY_FORM(), errors: {}, createServerId: target, createOptions: null });
    await this.loadCreateOptions(target, !!draft);
  }

  closeCreate() {
    const f = this.state.create;
    const typed = f && (['user', 'domain', 'repository', 'docroot', 'assetBuild', 'nodeFramework', 'nodeBuild', 'nodeStart', 'nodeOutput', 'nodeHealthPath', 'goMain'].some((k) => String(f[k] || '').trim() !== '') || f.branch !== 'main' || f.env !== 'production' || f.kind !== 'laravel' || f.octane);
    this.setState({ create: null, draft: typed ? { form: f, serverId: this.state.createServerId } : null });
  }

  clearCreate() {
    this.setState({ create: EMPTY_FORM(), errors: {}, draft: null });
    this.loadCreateOptions(this.state.createServerId, false);
  }

  setCreateServer(id) {
    this.setState({ createServerId: Number(id) });
    return this.loadCreateOptions(Number(id), true);
  }

  setAppKind(kind) {
    const f = this.state.create;
    f.kind = kind;
    if (kind !== 'laravel') f.octane = false;
    if (ENGINE_KINDS.includes(kind) && !f.engine && this.state.createOptions && this.state.createOptions.engines.length) f.engine = this.defaultEngine(this.state.createOptions.engines);
    this.setState({ errors: {} });
  }

  defaultEngine(engines) {
    const d = engines.find((e) => e.default);
    return d ? d.engine : (engines[0] && engines[0].engine) || '';
  }

  async loadCreateOptions(serverId, keep) {
    const c = api(serverId);
    const [engines, php, node] = await Promise.allSettled([c.get('/dbs/engines'), c.get('/php'), c.get('/node')]);
    const options = { engines: [], php: [...PHP_FALLBACK], legacy: [], defaultPhp: null, node: [], nodeUnsupported: false };
    if (engines.status === 'fulfilled') {
      const list = engines.value && Array.isArray(engines.value.engines) ? engines.value.engines : [];
      options.engines = list.filter((e) => e && typeof e.engine === 'string' && ['installed', 'running'].includes(e.status));
    }
    if (php.status === 'fulfilled' && php.value) {
      const assignable = PhpVersions.assignable(php.value);
      options.legacy = PhpVersions.legacy(php.value);
      if (assignable.length) options.php = assignable;
      if (typeof php.value.default === 'string' && php.value.default) options.defaultPhp = php.value.default;
    }
    if (node.status === 'fulfilled') {
      const data = node.value && Array.isArray(node.value.runtimes) ? node.value.runtimes : Array.isArray(node.value) ? node.value : [];
      options.node = data.filter((r) => r && r.major);
    } else if (isUnsupported(node.reason)) {
      options.nodeUnsupported = true;
    }
    if (this.disposed || !this.state.create || this.state.createServerId !== serverId) return;
    const f = this.state.create;
    if (!(keep && f.engine && options.engines.some((e) => e.engine === f.engine))) f.engine = this.defaultEngine(options.engines);
    if (!(keep && f.nodeVersion && options.node.some((r) => String(r.major) === f.nodeVersion))) f.nodeVersion = '';
    if (!(keep && options.php.includes(f.php))) f.php = options.defaultPhp && options.php.includes(options.defaultPhp) ? options.defaultPhp : options.php[options.php.length - 1] || '8.5';
    this.setState({ createOptions: options });
  }

  validateCreate() {
    const f = this.state.create;
    const o = this.state.createOptions || { engines: [] };
    const e = {};
    f.env = String(f.env || '').trim();
    if (!/^[a-z][a-z0-9]{2,31}$/.test(f.user)) e.user = 'Use 3–32 lowercase letters or digits, starting with a letter.';
    else if (RESERVED_USERNAMES.includes(f.user)) e.user = 'This name is reserved on Cipi servers.';
    if (!f.domain || f.domain.length > 255 || !DOMAIN_RE.test(f.domain)) e.domain = 'Enter a hostname such as app.example.com or *.example.com.';
    if (!AppEnv.valid(f.env)) e.env = AppEnv.message;
    if (isFramework(f.kind)) {
      const compiled = COMPILED_KINDS.includes(f.kind);
      if (!f.repository.trim()) e.repository = 'A Git repository is required: each deploy is a release of it. A site uploaded over SFTP is a Custom PHP app.';
      if (f.branch.length > 64) e.branch = 'At most 64 characters.';
      if (compiled) {
        if (f.nodeHealthPath && !f.nodeHealthPath.startsWith('/')) e.nodeHealthPath = 'The health path starts with /.';
        const main = f.kind === 'go' ? f.goMain.trim() : '';
        if (main && main !== '.' && (!/^\.\/[A-Za-z0-9_][A-Za-z0-9_./-]{0,127}$/.test(main) || main.includes('..'))) e.goMain = 'The main package is a directory of the repository, such as ./cmd/server.';
      } else {
        if (!/^\d+\.\d+$/.test(f.php)) e.php = 'Choose a PHP version.';
        f.assetBuild = f.assetBuild.trim();
        const buildError = BuildCommand.error(f.assetBuild);
        if (buildError) e.assetBuild = buildError;
        if (f.kind !== 'wordpress' && f.docroot && !/^[A-Za-z0-9._/-]*$/.test(f.docroot)) e.docroot = 'Letters, digits, . _ / - only.';
      }
      if (f.kind !== 'wordpress' && !f.noDb && o.engines.length && !o.engines.some((x) => x.engine === f.engine)) e.engine = 'Choose a database engine.';
    } else if (f.kind === 'node') {
      if (!f.repository.trim()) e.repository = 'A Node app deploys from a Git repository.';
      if (!f.branch.trim()) e.branch = 'The branch is required.';
      if (f.nodeHealthPath && !f.nodeHealthPath.startsWith('/')) e.nodeHealthPath = 'The health path starts with /.';
    } else {
      if (!/^\d+\.\d+$/.test(f.php)) e.php = 'Choose a PHP version.';
      if (f.kind === 'laravel') {
        if (!f.repository.trim()) e.repository = 'A Laravel app deploys from a Git repository.';
        if (!f.branch.trim()) e.branch = 'The branch is required.';
        if (o.engines.length && !o.engines.some((x) => x.engine === f.engine)) e.engine = 'Choose a database engine.';
        f.assetBuild = f.assetBuild.trim();
        const buildError = BuildCommand.error(f.assetBuild);
        if (buildError) e.assetBuild = buildError;
      } else if (f.docroot && !/^[A-Za-z0-9._/-]*$/.test(f.docroot)) {
        e.docroot = 'Letters, digits, . _ / - only.';
      }
    }
    return e;
  }

  /** WordPress, Symfony, Laravel Rust, Laravel Go: `framework` names the type and a repository is required. */
  async createFrameworkApp(payload) {
    const f = this.state.create;
    const compiled = COMPILED_KINDS.includes(f.kind);
    Object.assign(payload, { framework: FRAMEWORK_KINDS[f.kind], repository: f.repository.trim() });
    if (f.branch.trim()) payload.branch = f.branch.trim();
    if (f.publicRepo) payload.public = true;
    if (compiled) {
      for (const [k, v] of Object.entries({ node_version: f.nodeVersion, build: f.nodeBuild, health_path: f.nodeHealthPath })) if (String(v || '').trim() !== '') payload[k] = String(v).trim();
      // On by default on the server: only "off" is said.
      if (!f.rustQueue) payload.queue = false;
      if (!f.rustScheduler) payload.scheduler = false;
      if (f.rustSsr) payload.ssr = true;
      const main = f.kind === 'go' ? f.goMain.trim() : '';
      if (main && main !== '.') payload.go_main = main;
    } else {
      payload.php = f.php;
      if (f.kind === 'symfony') {
        if (f.symfonyWorker) payload.worker = true;
        if (f.symfonyScheduler) payload.scheduler = true;
      }
      if (f.kind === 'wordpress' && f.bedrock) payload.docroot = 'web';
      else if (f.kind !== 'wordpress' && f.docroot.trim()) payload.docroot = f.docroot.trim();
      if (f.assetBuild) payload.node_build = f.assetBuild;
    }
    if (f.kind !== 'wordpress') {
      if (f.noDb) payload.no_db = true;
      else if (f.engine) payload.engine = f.engine;
    }
    const label = { wordpress: 'WordPress', symfony: 'Symfony', rust: 'Laravel Rust', go: 'Laravel Go' }[f.kind];
    const serverId = this.state.createServerId;
    const job = await this.app.jobs.start({ serverId, label: `Create ${label} app ${f.user}` + this.suffix(serverId), request: (a) => a.post('/apps', payload), owner: this });
    if (job) this.setState({ create: null, draft: { form: f, serverId } });
  }

  async createApp() {
    const f = this.state.create;
    const errors = this.validateCreate();
    if (Object.keys(errors).length) return this.setState({ errors });
    const payload = { user: f.user, domain: f.domain.toLowerCase(), env: f.env };
    if (isFramework(f.kind)) return this.createFrameworkApp(payload);
    if (f.publicRepo && f.repository.trim()) payload.public = true;
    if (f.kind === 'node') {
      Object.assign(payload, { node: f.nodeMode, repository: f.repository, branch: f.branch || 'main' });
      const extra = {
        framework: f.nodeFramework,
        node_version: f.nodeVersion,
        build: f.nodeBuild,
        start: f.nodeMode === 'ssr' ? f.nodeStart : '',
        output: f.nodeMode !== 'ssr' ? f.nodeOutput : '',
        health_path: f.nodeMode === 'ssr' ? f.nodeHealthPath : '',
      };
      for (const [k, v] of Object.entries(extra)) if (String(v || '').trim() !== '') payload[k] = String(v).trim();
    } else {
      const custom = f.kind === 'custom';
      Object.assign(payload, { php: f.php, custom });
      if (f.repository) {
        payload.repository = f.repository;
        payload.branch = f.branch || 'main';
      }
      if (custom && f.docroot) payload.docroot = f.docroot;
      if (!custom && f.engine) payload.engine = f.engine;
      if (!custom && f.octane) payload.octane = true;
      if (!custom && f.assetBuild) payload.node_build = f.assetBuild;
    }
    const serverId = this.state.createServerId;
    const job = await this.app.jobs.start({ serverId, label: `Create app ${f.user}` + this.suffix(serverId), request: (a) => a.post('/apps', payload), owner: this });
    // Kept until the job succeeds, so a refused name or domain can be fixed and sent again.
    if (job) this.setState({ create: null, draft: { form: f, serverId } });
  }

  // ── View ────────────────────────────────────────────────────────────

  filtered() {
    const { apps, scope, kind, search } = this.state;
    const scoped = scope ? apps.filter((a) => a.server_id === scope) : apps;
    const counts = { all: scoped.length, laravel: 0, node: 0, custom: 0 };
    for (const a of scoped) counts[appType(a)] = (counts[appType(a)] || 0) + 1;
    const needle = search.trim().toLowerCase();
    const visible = scoped.filter((a) => {
      if (kind !== 'all' && appType(a) !== kind) return false;
      if (!needle) return true;
      return [a.app, a.domain, a.aliases.join(' '), a.repository, a.server_name, a.env].join(' ').toLowerCase().includes(needle);
    });
    return { scoped, counts, visible };
  }

  view() {
    const servers = this.servers();
    const { apps, loading, scope, serverErrors, kind } = this.state;
    const multi = this.app.fleet && servers.length > 1;
    const scopeServer = this.app.server(scope);
    const { scoped, counts, visible } = this.filtered();
    const errors = scope ? (serverErrors[scope] ? { [scope]: serverErrors[scope] } : {}) : serverErrors;

    const subtitle = scopeServer
      ? html`The apps on <strong class="text-strong">${scopeServer.name}</strong>, with the previews of their branches. ${multi ? html`<button type="button" data-action="setScope" data-arg="0" class="text-link">Show every server</button>` : ''}`
      : multi
        ? 'The apps of every connected server — Laravel, Node, WordPress, Symfony, Laravel Rust and Go, custom PHP — with the previews of their branches.'
        : servers.length
          ? html`The apps on <strong class="text-strong">${servers[0].name}</strong>, with the previews of their branches.`
          : '';

    let body;
    if (!servers.length) {
      body = html`<div class="card">${empty('servers', 'No server connected', 'Connect a Cipi server first; its apps will show up here.', html`<a href="#/connections?add=1" class="btn btn-primary">Connect a server</a>`)}</div>`;
    } else if (loading) {
      body = html`<div class="card card-flush">${[1, 2, 3, 4].map(() => html`<div class="flex items-center gap-4 px-5 py-4 border-b">${skeleton('w-32')}${skeleton('w-48')}${skeleton('w-24', 'h-4', 'ml-auto')}</div>`)}</div>`;
    } else if (!scoped.length && (scope ? serverErrors[scope] : !apps.length && Object.keys(serverErrors).length)) {
      body = html`<div class="card">${empty('warning', scopeServer ? `Apps on ${scopeServer.name} could not be loaded` : 'Apps could not be loaded', 'The server did not answer — the reason is above.', html`<button type="button" data-action="refresh" class="btn btn-primary">Try again</button>`)}</div>`;
    } else if (!scoped.length) {
      body = html`<div class="card">${empty('apps', scopeServer ? `No apps on ${scopeServer.name} yet` : 'No apps yet', 'Create a Laravel app (FPM or Octane), a Node app (SPA, static or SSR) or a custom PHP site. Cipi provisions the user, vhost, database, workers and deploy key.', html`<button type="button" data-action="openCreate" class="btn btn-primary">${icon('plus')} Create the first app</button>`)}</div>`;
    } else if (!visible.length) {
      body = html`<div class="card">${empty('search', 'No apps match', `Nothing matches${this.state.search ? ' “' + this.state.search + '”' : ''}${kind !== 'all' ? ' in ' + (APP_TYPES[kind] || kind) + ' apps' : ''}${scopeServer ? ' on ' + scopeServer.name : ''}.`, html`<button type="button" class="btn btn-secondary" data-action="clearFilters">Clear filters</button>`)}</div>`;
    } else {
      body = this.table(visible, multi && !scope);
    }

    const serverCounts = {};
    for (const a of apps) serverCounts[a.server_id] = (serverCounts[a.server_id] || 0) + 1;

    return html`
      ${pageHeader({
        title: 'Apps',
        subtitle,
        actions: servers.length
          ? html`<button type="button" data-action="refresh" class="btn btn-secondary">${icon('refresh', loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4')} Refresh</button>
              <button type="button" data-action="openCreate" class="btn btn-primary" title="⌘N">${icon('plus')} New app</button>`
          : '',
      })}
      ${!loading && Object.keys(errors).length
        ? alert('danger', html`<ul class="space-y-0.5">${Object.entries(errors).map(([id, m]) => html`<li><strong class="text-strong">${this.app.serverName(id) || 'Server ' + id}</strong> — ${m}</li>`)}</ul>
            <div class="flex flex-wrap gap-2 mt-2"><button type="button" data-action="refresh" class="btn btn-secondary btn-sm">Retry</button><a href="#/connections" class="btn btn-ghost btn-sm">Check connections</a></div>`,
            Object.keys(errors).length === 1 ? 'One server did not answer' : `${Object.keys(errors).length} servers did not answer`, 'mb-4')
        : ''}
      ${servers.length
        ? html`<div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div class="flex flex-wrap items-center gap-2">
              ${multi ? segmented([{ value: 0, label: 'All servers', count: apps.length }, ...servers.map((s) => ({ value: s.id, label: s.name, count: serverCounts[s.id] || 0, title: s.host, prefix: html`<span class="dot ${serverErrors[s.id] ? 'dot-red' : 'dot-green'}" style="width:.4rem;height:.4rem;box-shadow:none;margin-right:.4rem;vertical-align:middle"></span>` }))].map((i) => ({ ...i, value: String(i.value) })), String(scope), 'setScope', 'Filter by server') : ''}
              ${segmented([['all', 'All'], ...Object.entries(APP_TYPES).filter(([v]) => ['laravel', 'node', 'custom'].includes(v) || counts[v] || kind === v).map(([v, l]) => [v, v === 'custom' ? 'Custom' : l])].map(([v, l]) => ({ value: v, label: l, count: counts[v] || 0 })), kind, 'setKind', 'Filter by type')}
            </div>
            <div class="search-input" style="min-width: 16rem;">${icon('search')}<input type="search" data-model="search" data-live="input" value="${this.state.search}" placeholder="${multi && !scope ? 'Search name, domain, alias, server…' : 'Search name, domain, alias…'}" aria-label="Search apps"></div>
          </div>`
        : ''}
      ${body}
      ${this.state.create ? this.createModal() : ''}
      ${this.state.deleting ? this.deleteModal() : ''}`;
  }

  table(list, showServer) {
    const showDeploys = !this.state.deploysLoaded || this.state.deploysSupported;
    return html`<div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr>
        <th>App</th>${showServer ? html`<th>Server</th>` : ''}<th>Type</th><th>Runtime</th><th>Database</th><th>Branch</th>
        ${showDeploys ? html`<th title="The last finished deploy or rollback, whoever started it (Cipi 5.9.0+)">Last deploy</th>` : ''}
        <th>Status</th><th class="text-right">Actions</th>
      </tr></thead>
      <tbody>${this.withPreviews(list).map((a) => this.row(a, showServer, showDeploys))}</tbody>
    </table></div></div>`;
  }

  /** Each preview right under the app it is a branch of, when that app is in the list. */
  withPreviews(list) {
    const key = (a) => a.server_id + '/' + a.app;
    const parents = new Set(list.filter((a) => !appPreviewOf(a)).map(key));
    const children = {};
    for (const a of list) {
      const of = appPreviewOf(a);
      if (of && parents.has(a.server_id + '/' + of)) (children[a.server_id + '/' + of] ||= []).push(a);
    }
    const out = [];
    for (const a of list) {
      const of = appPreviewOf(a);
      if (of && parents.has(a.server_id + '/' + of)) continue;
      out.push(a);
      for (const p of children[key(a)] || []) out.push(p);
    }
    return out;
  }

  row(a, showServer, showDeploys) {
    const kind = appKind(a);
    const type = appType(a);
    const previewOf = appPreviewOf(a);
    const href = `#/apps/${a.server_id}/${encodeURIComponent(a.app)}`;
    const linked = a.databases || [];
    let database = '—';
    if (kind === 'laravel') database = html`${engineLabel(a.engine)}${linked.length ? html` <span class="badge badge-mono ml-1" title="Linked: ${linked.map((d) => d.name).join(', ')}">+${linked.length}</span>` : ''}`;
    else if (linked.length) database = html`<span class="font-mono text-xs" title="Linked with cipi db link: ${linked.map((d) => d.name + ' (' + engineLabel(d.engine) + ')').join(', ')}">${linked[0].name}${linked.length > 1 ? html` <span class="text-subtle">+${linked.length - 1}</span>` : ''}</span>`;

    let deployCell = '';
    if (showDeploys) {
      const cell = this.state.deploysLoaded ? this.lastDeployCell(a) : null;
      deployCell = html`<td class="whitespace-nowrap text-xs">${!this.state.deploysLoaded
        ? html`<span class="skeleton h-3 w-12 inline-block"></span>`
        : cell
          ? html`<span class="inline-flex items-center gap-1.5" title="${cell.title}">${dot(cell.state === 'failed' ? 'dot-red' : cell.state === 'rollback' ? 'dot-amber' : cell.state === 'ok' ? 'dot-green' : '')}<span class="${cell.state === 'none' ? 'text-subtle' : 'text-soft'}">${cell.when}</span></span>`
          : html`<span class="text-subtle">—</span>`}</td>`;
    }

    return html`<tr>
      <td>
        <span class="inline-flex items-center gap-2" style="${previewOf ? 'padding-left:1.1rem' : ''}">${previewOf ? html`<span class="text-subtle" title="Preview of ${previewOf}">${icon('branch', 'h-3 w-3')}</span>` : ''}<a href="${href}" class="row-link">${a.app}</a>${previewOf ? html`<span class="badge badge-blue" title="The preview of a branch of ${previewOf}: removed when the branch is deleted">Preview</span>` : envBadge(a.env)}</span>
        <p class="text-xs text-muted flex items-center gap-1 mt-0.5"><span class="truncate" style="max-width: 18rem;">${a.domain}</span>${a.aliases.length ? html`<span class="text-subtle">+${a.aliases.length}</span>` : ''}</p>
      </td>
      ${showServer ? html`<td class="whitespace-nowrap"><button type="button" data-action="setScope" data-arg="${a.server_id}" class="badge badge-neutral" title="Only the apps on ${a.server_name}">${icon('server', 'h-3 w-3')} ${a.server_name}</button></td>` : ''}
      <td><span class="badge ${kindBadge(type)}">${appKindLabel(a)}</span></td>
      <td class="text-soft whitespace-nowrap">${type === 'laravel-rust' || type === 'laravel-go' ? appRuntimeLabel(a) : kind === 'node' ? `Node ${a.node_version || 'default'}` : html`PHP ${a.php || '—'}${a.octane ? html`<span class="badge badge-mono ml-1" title="${runtimeLabel(a.octane, a.octane_port)}">Octane</span>` : ''}`}</td>
      <td class="text-muted">${database}</td>
      <td class="text-muted font-mono text-xs">${a.branch || '—'}</td>
      ${deployCell}
      <td>${a.suspended ? html`<span class="badge badge-amber">${icon('pause', 'h-3 w-3')} Suspended</span>` : html`<span class="badge badge-green">Live</span>`}</td>
      <td><div class="btn-actions">
        ${a.repository || kind !== 'custom' ? html`<button type="button" data-action="deploy" data-args="${JSON.stringify([a.app, a.server_id])}" class="btn btn-ghost btn-sm" title="Deploy">${icon('rocket')} Deploy</button>` : ''}
        <div class="dropdown">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-dropdown aria-label="More actions">${icon('more')}</button>
          <div class="dropdown-menu" hidden>
            <a href="${href}" class="dropdown-item">${icon('apps')} Open</a>
            <a href="${siteUrl(a)}" target="_blank" rel="noopener" class="dropdown-item">${icon('external')} Open site</a>
            <a href="${href}?tab=logs" class="dropdown-item">${icon('terminal')} Logs</a>
            <div class="dropdown-divider"></div>
            <button type="button" class="dropdown-item" data-action="toggleSuspend" data-args="${JSON.stringify([a.app, a.server_id, !!a.suspended])}" data-confirm="${a.suspended ? '' : `Take ${a.app} offline with an HTTP 503 maintenance page?`}">${icon(a.suspended ? 'play' : 'pause')} ${a.suspended ? 'Unsuspend' : 'Suspend'}</button>
            <button type="button" class="dropdown-item danger" data-action="confirmDelete" data-args="${JSON.stringify([a.app, a.server_id])}">${icon('trash')} Delete app</button>
          </div>
        </div>
      </div></td>
    </tr>`;
  }

  deleteModal() {
    const d = this.state.deleting;
    return modal({
      title: 'Delete app',
      subtitle: this.app.serverName(d.serverId),
      close: 'cancelDelete',
      form: 'deleteApp',
      body: html`<div class="modal-body space-y-4">
        ${alert('danger', html`Deleting <strong>${d.name}</strong> removes its Linux user and home, vhost, PHP pool or Node process, workers and database.`, 'This cannot be undone')}
        <div><label for="delete-confirm">Type <code>${d.name}</code> to confirm</label>
        <input id="delete-confirm" type="text" data-model="deleteConfirmation" value="${this.state.deleteConfirmation}" autocomplete="off" autofocus>
        ${fieldError(this.state.errors, 'deleteConfirmation')}</div>
      </div>`,
      footer: html`<button type="button" data-action="cancelDelete" class="btn btn-secondary">Cancel</button><button type="submit" class="btn btn-danger-solid">${icon('trash')} Delete app</button>`,
    });
  }

  createModal() {
    const f = this.state.create;
    const e = this.state.errors;
    const o = this.state.createOptions;
    const servers = this.app.activeServers();
    const preset = NODE_PRESETS[f.nodeFramework] || { mode: f.nodeMode, build: 'npm run build', start: 'npm run start', output: 'dist' };
    const input = (id, model, label, placeholder = '', extra = {}) => html`<div class="${extra.span || ''}">
      <label for="${id}">${label}${extra.optional ? html` <span class="text-subtle font-normal">(optional)</span>` : ''}</label>
      <input id="${id}" type="text" data-model="create.${model}" value="${f[model]}" placeholder="${placeholder}" class="${extra.mono ? 'font-mono' : ''}" autocomplete="off" spellcheck="false" ${extra.autofocus ? raw('autofocus') : ''} ${extra.list ? raw(`list="${extra.list}"`) : ''} ${extra.maxlength ? raw(`maxlength="${extra.maxlength}"`) : ''}>
      ${extra.hint ? html`<p class="field-hint">${extra.hint}</p>` : ''}
      ${fieldError(e, model)}
    </div>`;

    const types = [
      ['laravel', 'Laravel', 'PHP-FPM or Octane, database, workers, zero-downtime deploys'],
      ['node', 'Node', 'SPA, static or SSR (Next, Nuxt, SvelteKit, Astro, Remix)'],
      ['custom', 'Custom PHP', 'Any PHP site, SFTP or Git, no database'],
      ['wordpress', 'WordPress', 'Classic or Bedrock, from Git, MySQL/MariaDB'],
      ['symfony', 'Symfony', 'PHP-FPM, database, Messenger workers, scheduler'],
      ['rust', 'Laravel Rust', 'Compiled Rust server, blue/green, queue and scheduler'],
      ['go', 'Laravel Go', 'Compiled Go server, blue/green, queue and scheduler'],
    ];
    const check = (model, title, text, span = '') => html`<label class="check-card ${span}"><input type="checkbox" data-model="create.${model}" data-live ${f[model] ? raw('checked') : ''}><span><span class="check-card-title">${title}</span><span class="check-card-text">${raw(text)}</span></span></label>`; // text: constants of this file
    const engineField = () => html`<div>
      <label for="c-engine">Database</label>
      ${f.noDb
        ? html`<input type="text" value="No database" disabled>`
        : o && o.engines.length
          ? html`<select id="c-engine" data-model="create.engine">${o.engines.map((x) => html`<option value="${x.engine}" ${x.engine === f.engine ? raw('selected') : ''}>${engineLabel(x.engine)}${x.default ? ' · default' : ''}</option>`)}</select>`
          : html`<input type="text" value="${o ? 'Server default' : 'Loading…'}" disabled>`}
      ${fieldError(e, 'engine')}
    </div>`;
    const phpField = () => {
      const php = o ? o.php : PHP_FALLBACK;
      return html`<div>
        <label for="c-php">PHP version</label>
        <select id="c-php" data-model="create.php">${php.map((v) => html`<option value="${v}" ${v === f.php ? raw('selected') : ''}>PHP ${v}</option>`)}</select>
        ${o && o.legacy.length ? html`<p class="field-hint">Not offered: PHP ${o.legacy.join(', ')} (legacy — installed before Cipi 4.5.4).</p>` : ''}
        ${fieldError(e, 'php')}
      </div>`;
    };
    const assetField = () => input('c-asset', 'assetBuild', 'Asset build', BuildCommand.PLACEHOLDER, { mono: true, optional: true, span: 'sm:col-span-2', maxlength: BuildCommand.MAX_LENGTH, hint: 'Runs on every deploy, before the release goes live. Starts with npm, npx, yarn, pnpm, bun or node.' });

    let specific;
    if (f.kind === 'wordpress') {
      specific = html`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        ${phpField()}
        <div><label>Database</label><input type="text" value="MySQL / MariaDB" disabled><p class="field-hint">WordPress runs on MySQL or MariaDB: nothing to choose.</p></div>
        ${check('bedrock', 'Bedrock', 'A roots.io project: served from <code>web/</code>, WordPress in <code>web/wp</code>, configured by <code>.env</code>.', 'sm:col-span-2')}
        ${assetField()}
      </div>`;
    } else if (f.kind === 'symfony') {
      specific = html`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        ${phpField()}
        ${engineField()}
        ${check('noDb', 'No database', 'The app keeps no data of its own, or uses one linked later.')}
        ${input('c-docroot', 'docroot', 'Document root', 'public', { mono: true, optional: true })}
        ${check('symfonyWorker', 'Messenger worker', '<code>messenger:consume async</code> under Supervisor, started again on each new release. For an app that has <code>symfony/messenger</code>.')}
        ${check('symfonyScheduler', 'Scheduler', 'A worker on <code>scheduler_default</code>, the transport of <code>symfony/scheduler</code>.')}
        ${assetField()}
      </div>`;
    } else if (f.kind === 'rust' || f.kind === 'go') {
      specific = html`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        ${engineField()}
        ${check('noDb', 'No database', 'The app keeps no data of its own, or uses one linked later.')}
        <div>
          <label for="c-node">Node version <span class="text-subtle font-normal">(frontend)</span></label>
          <select id="c-node" data-model="create.nodeVersion">
            <option value="">Server default</option>
            ${(o ? o.node : []).map((r) => html`<option value="${r.major}" ${String(r.major) === f.nodeVersion ? raw('selected') : ''}>Node ${r.major}${r.version ? ' (' + r.version + ')' : ''}${r.default ? ' · default' : ''}</option>`)}
          </select>
        </div>
        ${input('c-build', 'nodeBuild', 'Frontend build', 'npm run build', { mono: true, optional: true })}
        ${input('c-health', 'nodeHealthPath', 'Health path', '/up', { mono: true, optional: true, hint: 'Checked before the new colour takes the traffic.' })}
        ${f.kind === 'go' ? input('c-gomain', 'goMain', 'Main package', './cmd/server', { mono: true, optional: true, hint: 'A directory of the repository; empty for the root.' }) : html`<div></div>`}
        ${check('rustQueue', 'Queue worker', 'The app’s own binary with <code>queue:work</code>, restarted on each new release.')}
        ${check('rustScheduler', 'Scheduler', '<code>schedule:run</code> every minute, from the release being served.')}
        ${check('rustSsr', 'Inertia server-side rendering', 'A Node process beside the app renders the first page: <code>npm run build:ssr</code> on deploy, <code>INERTIA_SSR=true</code> in the <code>.env</code>. ' + (f.kind === 'go' ? 'Each app has an SSR server of its own, on its own port.' : 'One app per server can have it: the job refuses a second.'), 'sm:col-span-2')}
      </div>`;
    } else if (f.kind === 'node') {
      specific = html`
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="c-framework">Framework</label>
            <select id="c-framework" data-model="create.nodeFramework" data-live>
              <option value="">None / custom</option>
              ${Object.entries(NODE_PRESETS).map(([k, p]) => html`<option value="${k}" ${f.nodeFramework === k ? raw('selected') : ''}>${p.label}</option>`)}
            </select>
          </div>
          <div>
            <label for="c-mode">Mode</label>
            <select id="c-mode" data-model="create.nodeMode" data-live>
              ${[['spa', 'SPA — built, served by nginx with a fallback'], ['static', 'Static — built files only'], ['ssr', 'SSR — a Node process behind nginx']].map(([v, l]) => html`<option value="${v}" ${f.nodeMode === v ? raw('selected') : ''}>${l}</option>`)}
            </select>
          </div>
          <div>
            <label for="c-node">Node version</label>
            <select id="c-node" data-model="create.nodeVersion">
              <option value="">Server default</option>
              ${(o ? o.node : []).map((r) => html`<option value="${r.major}" ${String(r.major) === f.nodeVersion ? raw('selected') : ''}>Node ${r.major}${r.version ? ' (' + r.version + ')' : ''}${r.default ? ' · default' : ''}</option>`)}
            </select>
            ${o && o.nodeUnsupported ? html`<p class="field-hint">Node runtimes need API 1.31+ / Cipi 5.4.0+.</p>` : ''}
          </div>
          ${input('c-build', 'nodeBuild', 'Build command', preset.build, { mono: true, optional: true })}
          ${f.nodeMode === 'ssr'
            ? html`${input('c-start', 'nodeStart', 'Start command', preset.start, { mono: true, optional: true })}${input('c-health', 'nodeHealthPath', 'Health path', '/', { mono: true, optional: true })}`
            : input('c-output', 'nodeOutput', 'Output directory', preset.output || 'dist', { mono: true, optional: true })}
        </div>`;
    } else {
      const php = o ? o.php : PHP_FALLBACK;
      specific = html`
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="c-php">PHP version</label>
            <select id="c-php" data-model="create.php">${php.map((v) => html`<option value="${v}" ${v === f.php ? raw('selected') : ''}>PHP ${v}</option>`)}</select>
            ${o && o.legacy.length ? html`<p class="field-hint">Not offered: PHP ${o.legacy.join(', ')} (legacy — installed before Cipi 4.5.4).</p>` : ''}
            ${fieldError(e, 'php')}
          </div>
          ${f.kind === 'laravel'
            ? html`<div>
                <label for="c-engine">Database</label>
                ${o && o.engines.length
                  ? html`<select id="c-engine" data-model="create.engine">${o.engines.map((x) => html`<option value="${x.engine}" ${x.engine === f.engine ? raw('selected') : ''}>${engineLabel(x.engine)}${x.default ? ' · default' : ''}</option>`)}</select>`
                  : html`<input type="text" value="${o ? 'Server default' : 'Loading…'}" disabled>`}
                ${fieldError(e, 'engine')}
              </div>
              <label class="check-card sm:col-span-2"><input type="checkbox" data-model="create.octane" ${f.octane ? raw('checked') : ''}><span><span class="check-card-title">Laravel Octane (FrankenPHP)</span><span class="check-card-text">A long-running worker instead of PHP-FPM. The app needs laravel/octane.</span></span></label>
              ${input('c-asset', 'assetBuild', 'Asset build', BuildCommand.PLACEHOLDER, { mono: true, optional: true, span: 'sm:col-span-2', maxlength: BuildCommand.MAX_LENGTH, hint: 'Runs on every deploy, before the release goes live. Starts with npm, npx, yarn, pnpm, bun or node.' })}`
            : input('c-docroot', 'docroot', 'Document root', 'public', { mono: true, optional: true, hint: 'Relative to the app home; empty for the default.' })}
        </div>`;
    }

    return modal({
      title: 'New app',
      subtitle: 'Cipi provisions the user, vhost, PHP pool or Node process, database and deploy key.',
      close: 'closeCreate',
      persistent: true,
      size: 'lg',
      form: 'createApp',
      body: html`<div class="modal-body space-y-5">
        ${servers.length > 1
          ? html`<div><label for="c-server">Server</label><select id="c-server" data-change="setCreateServer">${servers.map((s) => html`<option value="${s.id}" ${s.id === this.state.createServerId ? raw('selected') : ''}>${s.name} — ${s.host}</option>`)}</select></div>`
          : ''}
        <div>
          <span class="label">Type</span>
          <div class="type-picker">${types.map(([k, l, t]) => html`<button type="button" class="${cls('type-option', { active: f.kind === k })}" data-action="setAppKind" data-arg="${k}"><strong>${l}</strong><span>${t}</span></button>`)}</div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          ${input('c-user', 'user', 'App name', 'shop', { mono: true, autofocus: true, hint: 'The Linux user and database name: 3–32 lowercase letters or digits.' })}
          ${input('c-domain', 'domain', 'Primary domain', 'shop.example.com', { hint: 'Wildcards such as *.example.com work too.' })}
          ${input('c-repo', 'repository', 'Repository', 'git@github.com:org/repo.git', { mono: true, optional: f.kind === 'custom' })}
          ${input('c-branch', 'branch', 'Branch', 'main', { mono: true, optional: isFramework(f.kind), hint: isFramework(f.kind) ? 'Empty for the repository’s default branch.' : '' })}
          ${check('publicRepo', 'Public repository', 'Read over https: no deploy key, no webhook — it deploys when asked, never on push.', 'sm:col-span-2')}
          <div>
            <label for="c-env">Environment</label>
            <input id="c-env" type="text" data-model="create.env" value="${f.env}" list="c-env-list" class="font-mono" maxlength="32" autocomplete="off" spellcheck="false">
            <datalist id="c-env-list">${AppEnv.SUGGESTIONS.map((s) => html`<option value="${s}"></option>`)}</datalist>
            <p class="field-hint">Deploys read <code>cipi-&lt;environment&gt;.yml</code> before <code>cipi.yml</code> (API 1.36+).</p>
            ${fieldError(e, 'env')}
          </div>
        </div>
        ${specific}
        ${!o ? html`<p class="text-xs text-muted flex items-center gap-2"><span class="spinner" style="width:.7rem;height:.7rem;border-width:1.5px"></span> Reading what ${this.app.serverName(this.state.createServerId)} offers…</p>` : ''}
      </div>`,
      footer: html`<button type="button" data-action="clearCreate" class="btn btn-ghost mr-auto">Clear form</button>
        <button type="button" data-action="closeCreate" class="btn btn-secondary">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('plus')} Create app</button>`,
    });
  }
}
