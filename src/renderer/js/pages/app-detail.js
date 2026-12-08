import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { api, ApiError } from '../bridge.js';
import { icon, pageHeader, empty, alert, modal, fieldError, skeleton, envBadge, dot, terminal, secret, notify, tabs as tabNav } from '../ui.js';
import { ymlResult } from '../jobs.js';
import { LogViewer } from './logs.js';
import {
  normalizeApp, appKind, appKindLabel, appRuntimeLabel, engineLabel, runtimeLabel, kindBadge, siteUrl, repositoryUrl, nodeModeLabel,
  appType, appPreviewOf, appCanHavePreviews,
  wwwRedirectLabel, friendlyError, isUnsupported, isSensitiveKey, AppEnv, BuildCommand, PhpVersions, PHP_FALLBACK, Presets, DeployLog, DOMAIN_RE,
} from '../lib/cipi.js';
import { ago, formatDate, zoneLabel, plural, pluralCount } from '../lib/format.js';

const DEPLOY_TAIL_LINES = 15;

/** One app: overview, domains, routing, deploys, cipi.yml, .env, Composer auth, Artisan, commands, basic auth, logs. */
export class AppDetailPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.serverId = params.serverId;
    this.appName = params.app;
    this.state = {
      app: null, loading: true, error: null, tab: query.tab || 'overview', errors: {},
      phpVersions: [], legacyPhp: [], phpUnsupported: false, nodeRuntimes: [], nodeInfo: null,
      health: {}, healthEnabled: false, healthUnsupported: false, healthResult: null, healthUrl: '', healthExpect: '200',
      search: null, searchUnsupported: false,
      edit: {},
      www: null, wwwUnsupported: false, newAlias: '',
      routingLoaded: false, routingUnsupported: false, appRedirect: null, pathRedirects: [], proxies: [],
      redirect: { to: '', code: '301', keepPath: true }, pathRedirect: { from: '', to: '', code: '301', keepPath: true },
      proxy: { prefix: '', upstream: '', timeout: '60', strip: false, preserveHost: false, buffering: true },
      dc: null, dcUnsupported: false,
      auditDays: '90', audit: [], auditTook: {}, auditLoaded: false, auditUnsupported: false, historyUnsupported: false,
      deployStatus: null, deployStatusUnsupported: false, deployTail: [], auditLog: null,
      yml: null, ymlUnsupported: null, ymlUnsupportedDetail: null, ymlSudoers: null, ymlLastApply: null,
      envRows: [], envOriginal: {}, envLoaded: false, envUnsupported: false, envNewKey: '', envNewValue: '', envFilter: '', envReveal: {},
      authJson: null, authJsonExists: false, authJsonLoaded: false, authJsonUnsupported: false,
      artisanCommand: '', runCommand: '', runAllowed: [], runNotes: [], runLoaded: false, runUnsupported: false, presetEditing: '', presetDraft: '',
      basicAuth: null, basicAuthUser: '', basicAuthPassword: '', generatedPassword: null,
      deleting: false, deleteConfirmation: '',
      previews: [], previewsLoaded: false, previewsUnavailable: null, previewsDomain: null, previewBranch: '', previewDb: 'empty', previewKeep: false, previewRefused: null,
    };
    this.statusTimer = null;
  }

  title() {
    return this.appName + ' · ' + this.app.serverName(this.serverId);
  }

  get api() {
    return api(this.serverId);
  }

  async init() {
    if (!this.app.server(this.serverId)) {
      this.setState({ loading: false, error: 'That server is not connected to this app any more.' });
      return;
    }
    await Promise.all([this.loadApp(), this.pollDeployStatus(true)]);
    if (this.state.app) {
      if (!(this.state.tab in this.tabs())) this.state.tab = 'overview';
      if (this.state.tab !== 'overview') this.loadTab(this.state.tab);
    }
    this.scheduleStatusPoll();
  }

  refresh() {
    this.state.auditLoaded = false;
    return Promise.all([this.loadApp(), this.loadTab(this.state.tab)]);
  }

  // ── Load ────────────────────────────────────────────────────────────

  async loadApp() {
    try {
      const data = await this.api.get(`/apps/${this.appName}`);
      if (!data || !data.app) throw new ApiError({ message: `App '${this.appName}' was not found on this server.`, status: 404 });
      const a = normalizeApp(data);
      const edit = {
        domain: a.domain, repository: a.repository, branch: a.branch, env: a.env, php: a.php || '8.5',
        nodeMode: a.node_mode || '', nodeVersion: a.node_version || '', build: '', start: '', output: '', healthPath: '',
      };
      this.setState({ app: a, edit, error: null });
      await Promise.all([this.loadPhp(), this.loadNodeRuntimes(), this.loadNodeStatus(a), this.loadHealth(a), appKind(a) === 'laravel' ? this.loadSearch() : null]);
    } catch (e) {
      this.setState({ error: friendlyError(e) });
      if (this.state.app) notify.error(friendlyError(e));
    } finally {
      this.setState({ loading: false });
    }
  }

  async loadPhp() {
    try {
      const data = await this.api.get('/php');
      const assignable = PhpVersions.assignable(data);
      const legacy = PhpVersions.legacy(data);
      this.setState({ phpVersions: assignable.length || legacy.length ? assignable : [...PHP_FALLBACK], legacyPhp: legacy, phpUnsupported: false });
    } catch (e) {
      this.setState({ phpVersions: [...PHP_FALLBACK], legacyPhp: [], phpUnsupported: isUnsupported(e) });
    }
  }

  async loadNodeRuntimes() {
    try {
      const data = await this.api.get('/node');
      const list = data && Array.isArray(data.runtimes) ? data.runtimes : Array.isArray(data) ? data : [];
      this.setState({ nodeRuntimes: list.filter((r) => r && r.major) });
    } catch {
      this.setState({ nodeRuntimes: [] });
    }
  }

  async loadNodeStatus(a) {
    if (appKind(a) !== 'node') return this.setState({ nodeInfo: null });
    try {
      const s = (await this.api.get(`/apps/${this.appName}/node`)) || {};
      const edit = this.state.edit;
      if (s.version) edit.nodeVersion = String(s.version);
      if (s.mode) edit.nodeMode = String(s.mode);
      edit.build = String(s.build || '');
      edit.start = String(s.start || '');
      edit.output = String(s.output || '');
      edit.healthPath = String(s.health_path || '');
      this.setState({ nodeInfo: s });
    } catch (e) {
      if (!isUnsupported(e)) notify.error(friendlyError(e));
    }
  }

  async loadHealth(a) {
    const domain = String(a.domain || '').replace('*.', '');
    const def = domain ? 'https://' + domain + (appKind(a) === 'laravel' ? '/up' : '/') : '';
    try {
      const h = (await this.api.get(`/apps/${this.appName}/health`)) || {};
      this.setState({ health: h, healthEnabled: !!h.enabled, healthUrl: String(h.url || def), healthExpect: String(h.expect || 200), healthUnsupported: false, healthResult: null });
    } catch {
      this.setState({ health: {}, healthEnabled: false, healthUrl: def, healthExpect: '200', healthUnsupported: true, healthResult: null });
    }
  }

  async loadSearch() {
    try {
      this.setState({ search: (await this.api.get('/search')) || {}, searchUnsupported: false });
    } catch (e) {
      if (isUnsupported(e) || e.status === 503) this.setState({ searchUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  tabs() {
    const a = this.state.app || {};
    const kind = appKind(a);
    const t = { overview: 'Overview', domains: 'Domains & SSL', routing: 'Routing', deploy: 'Deploy' };
    if (appCanHavePreviews(a)) t.previews = 'Previews';
    t.yml = 'cipi.yml';
    // Every app deployed in releases has a .env of its own (shared/.env); a custom app has none.
    if (appType(a) !== 'custom') t.env = 'Environment';
    if (kind !== 'node') t.authjson = 'Composer auth';
    if (kind === 'laravel') t.artisan = 'Artisan';
    t.run = 'Commands';
    t.access = 'Access';
    t.logs = 'Logs';
    return t;
  }

  setTab(tab) {
    if (!(tab in this.tabs())) return;
    this.setState({ tab, errors: {} });
    this.app.setQuery({ tab: tab === 'overview' ? null : tab });
    return this.loadTab(tab);
  }

  loadTab(tab) {
    switch (tab) {
      case 'domains': return this.loadWww();
      case 'routing': return this.loadRouting();
      case 'deploy': return this.loadDeployTab();
      case 'yml': return this.loadYml();
      case 'env': return this.loadEnv();
      case 'authjson': return this.loadAuthJson();
      case 'run': return this.loadRunCommands();
      case 'access': return this.loadBasicAuth();
      case 'previews': return this.loadPreviews();
      case 'logs':
        if (!this.children.logs) this.children.logs = new LogViewer(this.app, { serverId: this.serverId, appName: this.appName });
        return this.queueRender();
      default: return null;
    }
  }

  // ── Jobs ────────────────────────────────────────────────────────────

  job(label, request) {
    return this.app.jobs.start({ serverId: this.serverId, label, request, owner: this });
  }

  async onJobCompleted(job) {
    if (job.label.startsWith('Delete app')) {
      this.app.navigate('#/apps');
      return;
    }
    if (job.type === 'app-yml-apply') this.setState({ ymlLastApply: job.yml });
    this.state.auditLoaded = false;
    await this.loadApp();
    if (['domains', 'routing', 'deploy', 'yml', 'previews'].includes(this.state.tab)) this.loadTab(this.state.tab);
    this.pollDeployStatus(true);
    if (this.children.logs && this.state.tab === 'logs') this.children.logs.reload();
  }

  async onJobFailed(job) {
    this.state.auditLoaded = false;
    if (job.type === 'app-yml-apply') {
      this.setState({ ymlLastApply: job.yml });
      await this.loadApp();
      this.loadYml();
    }
    if (job.published) await this.loadApp();
    if (this.state.tab === 'deploy') this.loadDeployTab();
    this.pollDeployStatus(true);
    if (this.children.logs && this.state.tab === 'logs') this.children.logs.reload();
  }

  deploy() {
    return this.job('Deploy ' + this.appName, (a) => a.post(`/apps/${this.appName}/deploy`));
  }
  rollback() {
    return this.job('Roll back ' + this.appName, (a) => a.post(`/apps/${this.appName}/deploy/rollback`));
  }
  unlockDeploy() {
    return this.job('Unlock deploy', (a) => a.post(`/apps/${this.appName}/deploy/unlock`));
  }
  suspendApp() {
    return this.job('Suspend ' + this.appName, (a) => a.post(`/apps/${this.appName}/suspend`));
  }
  unsuspendApp() {
    return this.job('Unsuspend ' + this.appName, (a) => a.post(`/apps/${this.appName}/unsuspend`));
  }
  fixPermissions() {
    return this.job('Fix permissions', (a) => a.post(`/apps/${this.appName}/fix-permissions`));
  }
  restartNode() {
    return this.job('Restart Node (blue/green)', (a) => a.post(`/apps/${this.appName}/node/restart`));
  }
  recreateWebhook(rotate) {
    return this.job(rotate ? 'Recreate webhook + rotate secret' : 'Recreate webhook', (a) => a.post(`/apps/${this.appName}/webhook/recreate`, { rotate_secret: !!rotate }));
  }
  installSsl() {
    return this.job("Let's Encrypt certificate", (a) => a.post(`/apps/${this.appName}/ssl`));
  }
  forceSsl() {
    return this.job('Force HTTPS', (a) => a.post(`/apps/${this.appName}/ssl/force`));
  }

  // ── Overview: configuration, health, search ────────────────────────

  saveApp() {
    const a = this.state.app;
    const ed = this.state.edit;
    const isNode = appKind(a) === 'node';
    const e = {};
    ed.env = String(ed.env || '').trim();
    if (!AppEnv.valid(ed.env)) e.env = AppEnv.message;
    if (ed.domain && !DOMAIN_RE.test(ed.domain)) e.domain = 'Enter a hostname such as app.example.com or *.example.com.';
    const phpChanged = !isNode && ed.php !== a.php;
    const { phpVersions, legacyPhp } = this.state;
    if (phpChanged && (phpVersions.length || legacyPhp.length) && !phpVersions.includes(ed.php)) {
      const pick = phpVersions.length ? 'pick: ' + phpVersions.join(', ') : 'install a current version from Server → PHP';
      e.php = legacyPhp.includes(ed.php)
        ? `PHP ${ed.php} is a legacy version: an app cannot be moved to it. ${pick.charAt(0).toUpperCase() + pick.slice(1)}.`
        : `PHP ${ed.php} is not installed on this server. Install it from Server → PHP, or ${pick}.`;
    }
    if (Object.keys(e).length) return this.setState({ errors: e });

    const payload = {};
    if (!isNode && ed.php && ed.php !== a.php) payload.php = ed.php;
    if (ed.branch !== a.branch) payload.branch = ed.branch;
    if (ed.env !== a.env) payload.env = ed.env;
    if (ed.repository !== a.repository) payload.repository = ed.repository;
    if (ed.domain && ed.domain !== a.domain) payload.domain = ed.domain.toLowerCase();
    const currentNode = a.node_version || '';
    const nodeVersion = String(ed.nodeVersion || '').trim();
    if (nodeVersion !== currentNode) {
      if (nodeVersion === '' || nodeVersion === 'default') {
        if (currentNode !== '') payload.node_version = 'default';
      } else payload.node_version = nodeVersion;
    }
    if (isNode) {
      if (ed.nodeMode && ed.nodeMode !== (a.node_mode || '')) payload.node = ed.nodeMode;
      const info = this.state.nodeInfo || {};
      for (const [key, value] of Object.entries({ build: ed.build, start: ed.start, output: ed.output, health_path: ed.healthPath })) {
        const v = String(value || '').trim();
        if (v !== '' && v !== String(info[key] || '')) payload[key] = v;
      }
    }
    this.setState({ errors: {} });
    if (!Object.keys(payload).length) return notify.info('Nothing changed.');
    return this.job('Update ' + this.appName, (c) => c.put(`/apps/${this.appName}`, payload));
  }

  async saveHealth() {
    const url = String(this.state.healthUrl || '').trim();
    const expect = Number(this.state.healthExpect);
    const e = {};
    if (url && !/^https?:\/\/.+/i.test(url)) e.healthUrl = 'The URL must start with http:// or https://';
    if (!Number.isInteger(expect) || expect < 100 || expect > 599) e.healthExpect = 'A status between 100 and 599.';
    if (Object.keys(e).length) return this.setState({ errors: e });
    try {
      const payload = { expect };
      if (url) payload.url = url;
      const h = await this.api.putData(`/apps/${this.appName}/health`, payload);
      this.setState({ health: h || {}, healthEnabled: true, healthResult: null, errors: {} });
      notify.success('Healthcheck saved — probed every 5 minutes.');
    } catch (err) {
      notify.error(friendlyError(err));
    }
  }

  async disableHealth() {
    try {
      const h = await this.api.delData(`/apps/${this.appName}/health`);
      this.setState({ health: h || {}, healthEnabled: false, healthResult: null });
      notify.success('Healthcheck disabled.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async runHealthCheck() {
    try {
      const r = (await this.api.postData(`/apps/${this.appName}/health/check`)) || {};
      this.setState({ healthResult: r });
      if (r.ok) notify.success(`Healthcheck OK (${r.got ?? ''})`);
      else notify.error(`Healthcheck failed: got ${r.got ?? '?'}, expected ${r.expect ?? '?'}`);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  searchEnabledForApp() {
    const apps = this.state.search && this.state.search.apps;
    return !!(apps && typeof apps === 'object' && this.appName in apps);
  }

  async enableSearch() {
    try {
      await this.api.post(`/apps/${this.appName}/search/enable`);
      notify.success('Search enabled — SCOUT_DRIVER=meilisearch with a scoped key.');
      this.loadSearch();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async disableSearch() {
    try {
      await this.api.post(`/apps/${this.appName}/search/disable`);
      notify.success('Search disabled — previous SCOUT_DRIVER restored.');
      this.loadSearch();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── Domains ─────────────────────────────────────────────────────────

  async loadWww() {
    try {
      this.setState({ www: (await this.api.get(`/apps/${this.appName}/www`)) || {}, wwwUnsupported: false });
    } catch (e) {
      if (isUnsupported(e)) this.setState({ www: null, wwwUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  wwwAdd() {
    return this.job('Add www/apex alias', (a) => a.post(`/apps/${this.appName}/www/add`));
  }
  wwwToRoot() {
    return this.job('Redirect www → apex', (a) => a.post(`/apps/${this.appName}/www/force-to-root`));
  }
  wwwFromRoot() {
    return this.job('Redirect apex → www', (a) => a.post(`/apps/${this.appName}/www/force-from-root`));
  }
  wwwClear() {
    return this.job('Clear www redirect', (a) => a.post(`/apps/${this.appName}/www/clear`));
  }

  async addAlias() {
    const alias = String(this.state.newAlias || '').trim().toLowerCase();
    if (!alias || alias.length > 255 || !DOMAIN_RE.test(alias)) return this.setState({ errors: { newAlias: 'Enter a hostname such as www.example.com.' } });
    const job = await this.job('Add alias ' + alias, (a) => a.post(`/apps/${this.appName}/aliases/${alias}`));
    if (job) this.setState({ newAlias: '', errors: {} });
  }

  removeAlias(alias) {
    return this.job('Remove alias ' + alias, (a) => a.del(`/apps/${this.appName}/aliases/${alias}`));
  }

  // ── Routing ─────────────────────────────────────────────────────────

  async loadRouting() {
    try {
      const [redirects, proxies] = await Promise.all([this.api.get(`/apps/${this.appName}/redirects`), this.api.get(`/apps/${this.appName}/proxies`)]);
      this.syncRedirects(redirects || {});
      this.syncProxies(proxies || {});
      this.setState({ routingLoaded: true, routingUnsupported: false });
    } catch (e) {
      if (isUnsupported(e)) this.setState({ routingUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  syncRedirects(data) {
    const appRedirect = data.redirect && typeof data.redirect === 'object' ? data.redirect : null;
    const patch = { appRedirect, pathRedirects: Array.isArray(data.redirects) ? data.redirects : data.redirects ? Object.values(data.redirects) : [] };
    if (appRedirect) patch.redirect = { to: String(appRedirect.to || ''), code: String(appRedirect.code || 301), keepPath: appRedirect.keep_path !== false };
    this.setState(patch);
  }

  syncProxies(data) {
    this.setState({ proxies: Array.isArray(data.proxies) ? data.proxies : data.proxies ? Object.values(data.proxies) : [] });
  }

  async routing(call, success) {
    try {
      await call();
      notify.success(success);
      this.setState({ errors: {} });
      this.loadApp();
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  saveAppRedirect() {
    const r = this.state.redirect;
    if (!/^https?:\/\//i.test(String(r.to || '').trim())) return this.setState({ errors: { redirectTo: 'Use an absolute URL starting with https://' } });
    return this.routing(async () => this.syncRedirects((await this.api.putData(`/apps/${this.appName}/redirect`, { to: r.to.trim(), code: Number(r.code), keep_path: !!r.keepPath })) || {}), 'Whole-app redirect saved.');
  }

  toggleAppRedirect() {
    const enabled = !!(this.state.appRedirect && this.state.appRedirect.enabled);
    return this.routing(async () => this.syncRedirects((await this.api.postData(`/apps/${this.appName}/redirect/${enabled ? 'disable' : 'enable'}`)) || {}), enabled ? 'Redirect disabled — the app serves traffic again.' : 'Redirect enabled.');
  }

  removeAppRedirect() {
    return this.routing(async () => {
      this.syncRedirects((await this.api.delData(`/apps/${this.appName}/redirect`)) || {});
      this.setState({ redirect: { to: '', code: '301', keepPath: true } });
    }, 'Whole-app redirect removed.');
  }

  addPathRedirect() {
    const p = this.state.pathRedirect;
    const e = {};
    if (!String(p.from || '').startsWith('/')) e.pathFrom = 'The path starts with /';
    if (!String(p.to || '').trim()) e.pathTo = 'Where should it go?';
    if (Object.keys(e).length) return this.setState({ errors: e });
    return this.routing(async () => {
      this.syncRedirects((await this.api.postData(`/apps/${this.appName}/redirects`, { from: p.from.trim(), to: p.to.trim(), code: Number(p.code), keep_path: !!p.keepPath })) || {});
      this.setState({ pathRedirect: { from: '', to: '', code: '301', keepPath: true } });
    }, 'Path redirect saved.');
  }

  removePathRedirect(from) {
    return this.routing(async () => this.syncRedirects((await this.api.delData(`/apps/${this.appName}/redirects`, { from })) || {}), 'Path redirect removed.');
  }

  addProxy() {
    const p = this.state.proxy;
    const e = {};
    if (!String(p.prefix || '').startsWith('/')) e.proxyPrefix = 'The prefix starts with /';
    if (!/^https?:\/\//i.test(String(p.upstream || '').trim())) e.proxyUpstream = 'Use an http:// or https:// upstream URL';
    const t = Number(p.timeout);
    if (!Number.isInteger(t) || t < 1 || t > 3600) e.proxyTimeout = '1 to 3600 seconds.';
    if (Object.keys(e).length) return this.setState({ errors: e });
    return this.routing(async () => {
      this.syncProxies((await this.api.postData(`/apps/${this.appName}/proxies`, { prefix: p.prefix.trim(), upstream: p.upstream.trim(), strip_prefix: !!p.strip, preserve_host: !!p.preserveHost, timeout: t, buffering: !!p.buffering })) || {});
      this.setState({ proxy: { prefix: '', upstream: '', timeout: '60', strip: false, preserveHost: false, buffering: true } });
    }, 'Proxy saved.');
  }

  removeProxy(prefix) {
    return this.routing(async () => this.syncProxies((await this.api.delData(`/apps/${this.appName}/proxies`, { prefix })) || {}), 'Proxy removed.');
  }

  // ── Deploy: pipeline, audit, status ────────────────────────────────

  async loadDeployTab() {
    const tasks = [];
    if (appKind(this.state.app || {}) === 'laravel') tasks.push(this.loadDeployConfig());
    if (!this.state.auditLoaded) tasks.push(this.loadAudit());
    await Promise.all(tasks);
  }

  async loadDeployConfig() {
    try {
      const d = (await this.api.get(`/apps/${this.appName}/deploy-config`)) || {};
      this.syncDeployConfig(d);
    } catch (e) {
      if (isUnsupported(e) || e.status === 422) this.setState({ dcUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  syncDeployConfig(d) {
    this.setState({
      dcUnsupported: false,
      dc: {
        keepReleases: String(d.keep_releases ?? 5), migrate: d.migrate ?? true, optimize: d.optimize ?? true, storageLink: d.storage_link ?? true,
        queueRestart: d.queue_restart ?? true, horizonTerminate: !!d.horizon_terminate, predeploySnapshot: !!d.predeploy_snapshot,
        nodeBuild: String(d.node_build || ''), extraArtisan: (Array.isArray(d.extra_artisan) ? d.extra_artisan : []).map(String).join('\n'),
      },
    });
  }

  async saveDeployConfig() {
    const dc = this.state.dc;
    dc.nodeBuild = dc.nodeBuild.trim();
    const e = {};
    const keep = Number(dc.keepReleases);
    if (!Number.isInteger(keep) || keep < 1 || keep > 20) e.dcKeep = 'Between 1 and 20.';
    const be = BuildCommand.error(dc.nodeBuild);
    if (be) e.dcNodeBuild = be;
    if (Object.keys(e).length) return this.setState({ errors: e });
    try {
      const d = await this.api.putData(`/apps/${this.appName}/deploy-config`, {
        keep_releases: keep, migrate: !!dc.migrate, optimize: !!dc.optimize, storage_link: !!dc.storageLink, queue_restart: !!dc.queueRestart,
        horizon_terminate: !!dc.horizonTerminate, predeploy_snapshot: !!dc.predeploySnapshot, node_build: dc.nodeBuild,
        extra_artisan: dc.extraArtisan.split('\n').map((l) => l.trim()).filter(Boolean),
      });
      this.syncDeployConfig(d || {});
      this.setState({ errors: {} });
      notify.success('Deploy options saved — deploy.php regenerated.');
    } catch (err) {
      notify.error(friendlyError(err));
    }
  }

  setAuditDays(days) {
    this.state.auditDays = days;
    return this.loadAudit();
  }

  async loadAudit() {
    const days = Math.max(1, Math.min(3650, parseInt(this.state.auditDays, 10) || 90));
    try {
      const data = (await this.api.get(`/apps/${this.appName}/deploy/audit`, { days })) || {};
      const records = (Array.isArray(data.records) ? data.records : []).slice().reverse();
      const banners = records.length ? await this.deployBanners() : [];
      this.setState({ audit: records, auditTook: records.length ? DeployLog.match(records, banners) : {}, auditLoaded: true, auditUnsupported: false, auditDays: String(days) });
    } catch (e) {
      if (isUnsupported(e) || e.status === 503) this.setState({ auditUnsupported: true, auditLoaded: true });
      else notify.error(friendlyError(e));
    }
  }

  async deployBanners() {
    if (!this.state.historyUnsupported) {
      try {
        const data = await this.api.get(`/apps/${this.appName}/deploy/history`, { limit: 500 });
        if (data && Array.isArray(data.runs)) return DeployLog.bannersFromRuns(data.runs);
      } catch {
        // fall back to reading the log
      }
      this.state.historyUnsupported = true;
    }
    return DeployLog.banners((await this.deployLogPages(1)).lines);
  }

  async deployLogPages(pages = 1) {
    let lines = [];
    let total = 1;
    for (let page = 1; page <= pages && page <= total; page++) {
      let data;
      try {
        data = (await this.api.get(`/apps/${this.appName}/logs`, { type: 'deploy', per_page: 1000, page })) || {};
      } catch {
        break;
      }
      const older = [];
      for (const file of Array.isArray(data.files) ? data.files : []) {
        if (!file || !Array.isArray(file.lines)) continue;
        total = Math.max(total, Number(file.total_pages || 1));
        for (const l of file.lines) if (typeof l === 'string') older.push(l);
      }
      lines = older.concat(lines);
    }
    return { lines, total };
  }

  async showAuditLog(index) {
    const i = Number(index);
    const records = this.state.audit;
    if (!records[i]) return;
    this.setState({ auditLog: { index: i, lines: [], missing: false, loading: true } });
    let pages = await this.deployLogPages(1);
    let sections = DeployLog.sections(pages.lines);
    let matched = DeployLog.matchIndexes(records, sections);
    if (!(i in matched) && pages.total > 1) {
      pages = await this.deployLogPages(2);
      sections = DeployLog.sections(pages.lines);
      matched = DeployLog.matchIndexes(records, sections);
    }
    if (!this.state.auditLog) return;
    if (i in matched) this.setState({ auditLog: { index: i, lines: DeployLog.slice(pages.lines, sections[matched[i]]), missing: false } });
    else this.setState({ auditLog: { index: i, lines: [], missing: true } });
  }

  closeAuditLog() {
    this.setState({ auditLog: null });
  }

  deployTimes() {
    const secs = [];
    this.state.audit.forEach((r, i) => {
      if (r.event === 'published' && i in this.state.auditTook) secs.push(this.state.auditTook[i]);
    });
    if (!secs.length) return null;
    return { last: secs[0], average: Math.round(secs.reduce((a, b) => a + b, 0) / secs.length), count: secs.length };
  }

  scheduleStatusPoll() {
    this.clear(this.statusTimer);
    if (this.state.deployStatusUnsupported || this.disposed) return;
    this.statusTimer = this.after(this.deployActive() ? 3000 : 10000, async () => {
      await this.pollDeployStatus(false);
      this.scheduleStatusPoll();
    });
  }

  async pollDeployStatus(quiet) {
    if (this.state.deployStatusUnsupported) return;
    let status;
    try {
      status = (await this.api.get(`/apps/${this.appName}/deploy/status`, { tail: DEPLOY_TAIL_LINES })) || {};
    } catch (e) {
      if (isUnsupported(e) || (e.status === 503 && !e.isConnection)) this.setState({ deployStatusUnsupported: true, deployStatus: null, deployTail: [] });
      return;
    }
    const previous = this.state.deployStatus;
    const tail = (Array.isArray(status.tail) ? status.tail : []).filter((l) => typeof l === 'string');
    delete status.tail;
    this.state.deployStatus = status;
    this.setState({ deployTail: this.deployBanner() ? tail : [] });
    if (!quiet && previous && activeIn(previous) && !activeIn(status)) this.onExternalDeployFinished(previous, status);
  }

  deployActive() {
    return !!(this.state.deployStatus && activeIn(this.state.deployStatus));
  }

  deployBanner() {
    const status = this.state.deployStatus;
    if (!status) return null;
    const state = String(status.state || 'idle');
    if (!['running', 'queued', 'interrupted'].includes(state)) return null;
    const cur = status.current && typeof status.current === 'object' ? status.current : {};
    const trigger = typeof cur.trigger === 'string' && cur.trigger !== '' ? cur.trigger : null;
    const by = DeployLog.triggerLabel(trigger);
    const from = String(cur.from_release || '');
    const started = cur.started_at || null;
    const elapsed = cur.elapsed !== undefined && cur.elapsed !== null && !Number.isNaN(Number(cur.elapsed)) ? Math.max(0, Number(cur.elapsed)) : null;
    const title = state === 'queued' ? 'Deploy queued — a push was received' : state === 'interrupted' ? 'The last deploy did not finish — started by ' + by : (trigger === 'rollback' ? 'Rolling back' : 'Deploying') + ' — started by ' + by;
    const detail = state === 'queued'
      ? 'The webhook accepted it; the per-minute cron on the server starts it within a minute.'
      : state === 'interrupted'
        ? 'Nothing is running it any more — a reboot, a killed process. Check the log below; if the lock it left behind is stuck, unlock it.'
        : status.phase === 'post-deploy'
          ? 'The new release is live. The post-deploy steps, cipi.yml and the healthcheck are running.'
          : 'Deployer is building the release: checkout, dependencies, build, migrations.' + (from && from !== 'none' ? ` Release ${from} stays live until the new one is ready.` : '');
    const startedText = started ? 'Started ' + formatDate(started, 'H:i:s') + (state === 'interrupted' ? ' on ' + formatDate(started, 'Y-m-d') : '') + '.' : '';
    return { state, variant: state === 'interrupted' ? 'warn' : 'info', title, detail, startedText, trigger, branch: String(cur.branch || ''), from, started, elapsed };
  }

  onExternalDeployFinished(previous, status) {
    const cur = previous.current || {};
    const last = status.last || {};
    const trigger = String(cur.trigger || last.trigger || '');
    const ownJob = this.app.jobs.running().some((j) => j.serverId === this.serverId && ((trigger === 'panel' && j.label === 'Deploy ' + this.appName) || (trigger === 'rollback' && j.label === 'Roll back ' + this.appName)));
    if (!ownJob) {
      const by = DeployLog.triggerLabel(trigger || last.trigger || null);
      if (status.state === 'interrupted') notify.error(`The deploy started by ${by} did not finish — nothing is running it any more. Check the deploy log; unlock if the lock is stuck.`);
      else {
        const kind = last.kind === 'rollback' ? 'Rollback' : 'Deploy';
        const release = String(last.release ?? '');
        const took = last.duration !== undefined && last.duration !== null ? ' in ' + DeployLog.format(last.duration) : '';
        if (last.result === 'ok') notify.success(`${kind} by ${by} finished${took}${release && release !== '?' ? `: release ${release} is live.` : '.'}`);
        else notify.error(`${kind} by ${by} failed${took}${release && release !== '?' ? ` — release ${release} is still live.` : '.'}`);
      }
    }
    this.state.auditLoaded = false;
    this.loadApp();
    if (this.state.tab === 'deploy') this.loadDeployTab();
    if (this.state.tab === 'yml') this.loadYml();
    if (this.children.logs && this.state.tab === 'logs') this.children.logs.reload();
  }

  // ── cipi.yml ────────────────────────────────────────────────────────

  async loadYml() {
    try {
      const d = (await this.api.get(`/apps/${this.appName}/yml`)) || {};
      const lines = (l) => (Array.isArray(l) ? l.filter((x) => x !== null && typeof x !== 'object' && String(x) !== '').map(String) : []);
      const flag = (v) => (typeof v === 'boolean' ? v : null);
      this.setState({
        ymlUnsupported: null,
        ymlUnsupportedDetail: null,
        yml: {
          env: typeof d.env === 'string' && d.env.trim() ? d.env.trim() : null,
          file: typeof d.file === 'string' && d.file ? d.file : null,
          auto: d.auto === true,
          valid: flag(d.valid),
          in_sync: flag(d.in_sync),
          errors: lines(d.errors),
          warnings: lines(d.warnings),
          changes: (Array.isArray(d.changes) ? d.changes : []).filter((c) => c && c.summary).map((c) => ({ kind: String(c.kind || ''), summary: String(c.summary) })),
          blockers: lines(d.blockers),
          notes: lines(d.notes),
        },
      });
    } catch (e) {
      const reason = ymlReason(e);
      if (reason) this.setState({ yml: null, ymlUnsupported: reason, ymlUnsupportedDetail: reason === 'server' && e.status === 503 ? e.message : null });
      else notify.error(friendlyError(e));
    }
  }

  ymlCanApply() {
    const y = this.state.yml;
    return !!(y && y.file && y.valid === true && y.in_sync !== true && !y.blockers.length);
  }

  async applyYml() {
    if (!this.ymlCanApply()) return notify.info('Nothing to apply.');
    await this.app.jobs.start({ serverId: this.serverId, label: 'Apply cipi.yml', request: (a) => a.post(`/apps/${this.appName}/yml/apply`), owner: this });
  }

  onJobError(e) {
    if (this.previewPending && e.status === 422) this.setState({ previewRefused: friendlyError(e) });
    if (ymlReason(e) === 'ability') notify.error('This token lacks the yml-manage ability (403). Recreate it from Connections with yml-manage to apply cipi.yml and turn auto-apply on or off.');
  }

  async setYmlAuto(on) {
    try {
      const d = (await this.api.postData(`/apps/${this.appName}/yml/auto/${on ? 'enable' : 'disable'}`)) || {};
      this.setState({ ymlSudoers: typeof d.sudoers === 'boolean' ? d.sudoers : null });
      notify.success(on ? 'Auto-apply on — cipi.yml is applied after every successful deploy.' : 'Auto-apply off — deploys no longer apply cipi.yml.');
      this.loadYml();
    } catch (e) {
      const reason = ymlReason(e);
      notify.error(reason === 'ability'
        ? 'This token lacks the yml-manage ability (403). Recreate it from Connections with yml-manage.'
        : reason === 'server'
          ? (e.status === 503 ? e.message.replace(/\.$/, '') : 'Not available on this server') + ' — cipi.yml needs Cipi 5.6.4+ and cipi/api 1.35+ (cipi self-update && cipi api update).'
          : friendlyError(e));
    }
  }

  // ── .env ────────────────────────────────────────────────────────────

  async loadEnv() {
    if (appKind(this.state.app || {}) !== 'laravel') return this.setState({ envUnsupported: true });
    try {
      const d = (await this.api.get(`/apps/${this.appName}/env`)) || {};
      this.syncEnv(d.vars && typeof d.vars === 'object' ? d.vars : {});
      this.setState({ envLoaded: true, envUnsupported: false });
    } catch (e) {
      if (isUnsupported(e) || String(e.message).toLowerCase().includes('custom app')) this.setState({ envUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  syncEnv(vars) {
    const original = {};
    for (const [k, v] of Object.entries(vars)) if (k) original[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    this.setState({ envOriginal: original, envRows: Object.entries(original).map(([key, value]) => ({ key, value })), envReveal: {} });
  }

  envDiff() {
    const current = {};
    for (const r of this.state.envRows) if (String(r.key || '').trim()) current[r.key.trim()] = String(r.value ?? '');
    const set = {};
    for (const [k, v] of Object.entries(current)) if (!(k in this.state.envOriginal) || this.state.envOriginal[k] !== v) set[k] = v;
    const unset = Object.keys(this.state.envOriginal).filter((k) => !(k in current));
    return { set, unset };
  }

  addEnvRow() {
    const key = String(this.state.envNewKey || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) return this.setState({ errors: { envNewKey: 'Keys use A–Z, 0–9 and _ and start with a letter.' } });
    if (this.state.envRows.some((r) => r.key.toUpperCase() === key)) return this.setState({ errors: { envNewKey: `${key} already exists — edit it in the list.` } });
    this.setState({ envRows: [...this.state.envRows, { key, value: this.state.envNewValue }], envNewKey: '', envNewValue: '', errors: {} });
  }

  removeEnvRow(index) {
    const rows = this.state.envRows.slice();
    rows.splice(Number(index), 1);
    this.setState({ envRows: rows });
  }

  resetEnv() {
    this.syncEnv(this.state.envOriginal);
  }

  toggleReveal(key) {
    this.setState({ envReveal: { ...this.state.envReveal, [key]: !this.state.envReveal[key] } });
  }

  async saveEnv() {
    const { set, unset } = this.envDiff();
    if (!Object.keys(set).length && !unset.length) return notify.info('No .env changes to save.');
    try {
      const payload = {};
      if (Object.keys(set).length) payload.set = set;
      if (unset.length) payload.unset = unset;
      const d = (await this.api.putData(`/apps/${this.appName}/env`, payload)) || {};
      this.syncEnv(d.vars && typeof d.vars === 'object' ? d.vars : {});
      notify.success(`.env saved (${Object.keys(set).length + unset.length} changes). Deploy or run config:cache to apply.`);
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── Composer auth.json ──────────────────────────────────────────────

  authTemplate() {
    return JSON.stringify({ 'http-basic': { 'repo.example.com': { username: 'token', password: 'secret' } } }, null, 4);
  }

  async loadAuthJson() {
    try {
      const d = (await this.api.get(`/apps/${this.appName}/auth`)) || {};
      this.setState({ authJson: JSON.stringify(d.content ?? {}, null, 4), authJsonExists: true, authJsonLoaded: true, authJsonUnsupported: false });
    } catch (e) {
      if ([403, 501].includes(e.status)) return this.setState({ authJsonUnsupported: true });
      const m = String(e.message).toLowerCase();
      if (e.status === 404 || m.includes('not found') || m.includes('does not exist') || m.includes('no such file')) {
        return this.setState({ authJson: this.authTemplate(), authJsonExists: false, authJsonLoaded: true });
      }
      notify.error(friendlyError(e));
    }
  }

  async saveAuthJson() {
    const raw = String(this.state.authJson || '').trim();
    let decoded;
    try {
      decoded = JSON.parse(raw);
      if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new Error('an object is required');
    } catch (err) {
      return this.setState({ errors: { authJson: 'Invalid JSON: ' + err.message } });
    }
    try {
      if (!this.state.authJsonExists) await this.api.post(`/apps/${this.appName}/auth`, {});
      const d = (await this.api.putRaw(`/apps/${this.appName}/auth`, raw)).data || {};
      notify.success(this.state.authJsonExists ? 'auth.json saved.' : 'auth.json created.');
      this.setState({ authJson: JSON.stringify(d.content ?? decoded, null, 4), authJsonExists: true, errors: {} });
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async deleteAuthJson() {
    try {
      await this.api.del(`/apps/${this.appName}/auth`);
      this.setState({ authJsonExists: false, authJson: this.authTemplate() });
      notify.success('auth.json deleted.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── Artisan & commands ──────────────────────────────────────────────

  usePreset(kind, command) {
    this.setState(kind === 'artisan' ? { artisanCommand: command } : { runCommand: command });
  }

  editPresets(kind) {
    this.setState({ presetEditing: this.state.presetEditing === kind ? '' : kind, presetDraft: '', errors: {} });
  }

  async addPreset(kind) {
    const command = this.state.presetDraft.trim() !== '' ? this.state.presetDraft : kind === 'artisan' ? this.state.artisanCommand : this.state.runCommand;
    const error = Presets.error(this.app.settings, kind, command);
    if (error) return this.setState({ errors: { presetDraft: error } });
    const list = [...Presets.get(this.app.settings, kind), Presets.normalize(kind, command)];
    await this.app.updateSettings({ presets: { ...this.app.settings.presets, [kind]: list } });
    this.setState({ presetDraft: '', errors: {} });
    notify.success('Saved to the list — for every app.');
  }

  async removePreset(kind, command) {
    const list = Presets.get(this.app.settings, kind).filter((c) => c !== command);
    await this.app.updateSettings({ presets: { ...this.app.settings.presets, [kind]: list } });
    this.queueRender();
  }

  async resetPresets(kind) {
    await this.app.updateSettings({ presets: { ...this.app.settings.presets, [kind]: null } });
    notify.success("The list is back to the defaults.");
    this.queueRender();
  }

  runArtisan() {
    const command = String(this.state.artisanCommand || '').replace(/^(php\s+)?artisan\s+/, '').trim();
    if (!command) return this.setState({ errors: { artisanCommand: 'Enter an Artisan command.' } });
    this.setState({ errors: {} });
    return this.job('artisan ' + command, (a) => a.post(`/apps/${this.appName}/artisan`, { command }));
  }

  async loadRunCommands() {
    if (this.state.runLoaded) return;
    try {
      const d = (await this.api.get('/run-commands')) || {};
      this.setState({
        runAllowed: (Array.isArray(d.commands) ? d.commands : []).filter((c) => typeof c === 'string' && c),
        runNotes: (Array.isArray(d.notes) ? d.notes : []).filter((n) => typeof n === 'string' && n),
        runLoaded: true,
        runUnsupported: false,
      });
    } catch (e) {
      if (isUnsupported(e)) this.setState({ runUnsupported: true });
      else notify.error(friendlyError(e));
    }
  }

  runAppCommand() {
    const command = String(this.state.runCommand || '').trim();
    if (!command) return this.setState({ errors: { runCommand: 'Enter a command.' } });
    this.setState({ errors: {} });
    return this.job('$ ' + command, (a) => a.post(`/apps/${this.appName}/run`, { command }));
  }

  // ── Basic auth ──────────────────────────────────────────────────────

  // ── Previews: a branch on an address of its own under the server's domain ──

  async loadPreviews() {
    this.setState({ previewsLoaded: false, previewsUnavailable: null });
    try {
      const data = (await this.api.get(`/apps/${this.appName}/previews`)) || {};
      const list = (Array.isArray(data.previews) ? data.previews : []).filter((p) => p && typeof p.name === 'string' && p.name !== '');
      this.setState({ previews: list, previewsDomain: typeof data.server_domain === 'string' && data.server_domain ? data.server_domain : null });
    } catch (e) {
      const why = e.status === 403
        ? 'The token of this connection cannot list previews: create a new one on the server and update the connection.'
        : isUnsupported(e) || [404, 405, 501, 503].includes(e.status)
          ? 'Previews need an up-to-date Cipi on this server (sudo cipi self-update && sudo cipi api update).'
          : friendlyError(e);
      this.setState({ previews: [], previewsUnavailable: why });
    } finally {
      this.setState({ previewsLoaded: true });
    }
  }

  previewDbModes() {
    const modes = [['empty', 'A new, empty database'], ['copy', 'A copy of this app’s database']];
    if (appType(this.state.app || {}) !== 'laravel') modes.push(['none', 'No database']);
    return modes;
  }

  async createPreview() {
    const s = this.state;
    const branch = String(s.previewBranch || '').trim();
    let error = null;
    if (!branch) error = 'Enter the branch to preview.';
    else if (branch.length > 190 || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) error = 'A branch name: letters, digits, dots, dashes, underscores and slashes.';
    else if (branch.includes('..')) error = 'A branch name has no "..".';
    else if (s.app && branch === s.app.branch) error = 'That is the branch this app itself deploys: a preview is of another branch.';
    if (error) return this.setState({ errors: { previewBranch: error } });
    const payload = { branch };
    if (this.previewDbModes().some(([m]) => m === s.previewDb)) payload.db = s.previewDb;
    if (s.previewKeep) payload.keep = true;
    this.setState({ errors: {}, previewRefused: null });
    this.previewPending = true;
    const job = await this.job('Preview of ' + branch, (a) => a.post(`/apps/${this.appName}/previews`, payload)).finally(() => { this.previewPending = false; });
    if (job) this.setState({ previewBranch: '', previewKeep: false });
  }

  async togglePreviewKeep(name) {
    const i = this.state.previews.findIndex((p) => p.name === name);
    if (i < 0) return;
    const keep = !this.state.previews[i].keep;
    try {
      await this.api.put(`/previews/${encodeURIComponent(name)}/keep`, { keep });
      this.state.previews[i] = { ...this.state.previews[i], keep };
      this.queueRender();
      notify.success(keep ? 'This preview stays when its branch is deleted.' : 'This preview is removed when its branch is deleted.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  deletePreview(name) {
    // Only a preview of this app, as the server listed it.
    if (!this.state.previews.some((p) => p.name === name)) return null;
    return this.job('Delete preview ' + name, (a) => a.del(`/previews/${encodeURIComponent(name)}`));
  }

  previewsView(a) {
    const s = this.state;
    const p = s.previews;
    let list;
    if (!s.previewsLoaded) list = html`<div class="p-5">${skeleton('w-48')}</div>`;
    else if (s.previewsUnavailable) list = html`<div class="p-5">${alert('warn', s.previewsUnavailable)}</div>`;
    else if (!p.length) {
      list = html`<div class="p-5">${empty('branch', 'No previews', s.previewsDomain
        ? html`Create one from a branch: it gets an address like <code>${a.app}-&lt;branch&gt;-&lt;random&gt;.${s.previewsDomain}</code>.`
        : 'Set the server’s domain first: previews get an address under it.')}</div>`;
    } else {
      list = html`<div class="table-scroll"><table class="table-compact">
        <thead><tr><th>Branch</th><th>Address</th><th>Deploys</th><th class="text-right"></th></tr></thead>
        <tbody>${p.map((x) => html`<tr>
          <td><span class="font-mono text-sm">${x.branch || ''}</span><a href="#/apps/${this.serverId}/${encodeURIComponent(x.name)}" class="block text-xs text-link" title="A preview is an app: open its page">${x.name}</a></td>
          <td>${x.url ? html`<a href="${x.url}" target="_blank" rel="noopener" class="text-sm text-soft inline-flex items-center gap-1" style="max-width: 17rem" title="${x.domain || x.url}"><span class="truncate">${x.domain || x.url}</span>${icon('external', 'h-3.5 w-3.5 shrink-0')}</a>` : html`<span class="text-sm text-soft truncate" style="max-width: 17rem">${x.domain || ''}</span>`}
            <p class="text-xs text-muted">${x.database ? html`Database <span class="font-mono">${x.database}</span>` : 'No database'}</p></td>
          <td>${x.webhook === false ? html`<span class="badge badge-neutral" title="No webhook: deploy it by hand">Manual</span>` : x.auto === false ? html`<span class="badge badge-neutral">Off</span>` : html`<span class="badge badge-green">On push</span>`}
            ${x.keep ? html`<span class="badge badge-amber" title="Not removed when its branch is deleted">Kept</span>` : ''}</td>
          <td class="whitespace-nowrap"><div class="flex items-center justify-end gap-1">
            <button type="button" class="btn btn-ghost btn-sm" data-action="togglePreviewKeep" data-arg="${x.name}">${x.keep ? 'Do not keep' : 'Keep'}</button>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="deletePreview" data-arg="${x.name}" data-confirm="Delete the preview of ${x.branch || x.name}? Its address, certificate, database and files are removed." aria-label="Delete the preview of ${x.branch || x.name}">${icon('trash', 'h-3.5 w-3.5')}</button>
          </div></td>
        </tr>`)}</tbody>
      </table></div>`;
    }

    let form;
    if (s.previewsUnavailable) form = html`<p class="text-sm text-muted">${s.previewsUnavailable}</p>`;
    else if (s.previewsLoaded && !s.previewsDomain) {
      form = html`<p class="text-sm text-muted">Previews get an address under the server’s domain, which is not set yet. Set it on the server’s <a href="#/servers/${this.serverId}?tab=domain" class="text-link">Domain</a> tab.</p>`;
    } else {
      form = html`<form data-submit="createPreview" class="space-y-4">
        <div>
          <label for="preview-branch">Branch</label>
          <input id="preview-branch" type="text" data-model="previewBranch" value="${s.previewBranch}" class="font-mono" placeholder="feature/new-cart" autocomplete="off" spellcheck="false">
          ${fieldError(s.errors, 'previewBranch')}
        </div>
        <div>
          <label for="preview-db">Database</label>
          <select id="preview-db" data-model="previewDb">${this.previewDbModes().map(([m, l]) => html`<option value="${m}" ${s.previewDb === m ? raw('selected') : ''}>${l}</option>`)}</select>
        </div>
        <label class="check-card"><input type="checkbox" data-model="previewKeep" ${s.previewKeep ? raw('checked') : ''}><span><span class="check-card-title">Keep it</span><span class="check-card-text">Not removed when its branch is deleted from the repository.</span></span></label>
        ${s.previewRefused ? alert('danger', s.previewRefused, 'Refused — nothing changed') : ''}
        <div class="flex justify-end"><button type="submit" class="btn btn-primary">${icon('branch')} Create preview</button></div>
      </form>`;
    }

    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="card card-flush lg:col-span-2">
        <div class="card-header p-5 mb-0">
          <div><h2 class="card-title flex items-center gap-2">${icon('branch')} Previews</h2><p class="card-subtitle">Branches of this app on an address of their own, with their own database and certificate — deployed at every push, removed when the branch is deleted.</p></div>
          <button type="button" data-action="loadPreviews" class="btn btn-ghost btn-icon btn-sm" aria-label="Reload previews">${icon('refresh')}</button>
        </div>
        ${list}
      </div>
      <div class="card"><div class="card-header"><h2 class="card-title">New preview</h2></div>${form}</div>
    </div>`;
  }

  async loadBasicAuth() {
    try {
      const b = (await this.api.get(`/apps/${this.appName}/basicauth`)) || {};
      b.enabled = b.enabled === true || b.enabled === 'true' || b.enabled === 1 || b.enabled === '1';
      this.setState({ basicAuth: b });
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  async enableBasicAuth() {
    const user = String(this.state.basicAuthUser || '').trim();
    const password = String(this.state.basicAuthPassword || '');
    const e = {};
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(user)) e.basicAuthUser = 'Letters, digits, . _ - only.';
    if (password && (password.length < 8 || password.length > 128)) e.basicAuthPassword = 'Between 8 and 128 characters, or empty to generate one.';
    if (Object.keys(e).length) return this.setState({ errors: e });
    try {
      const payload = { user };
      if (password) payload.password = password;
      const r = (await this.api.postData(`/apps/${this.appName}/basicauth/enable`, payload)) || {};
      this.setState({ basicAuth: { ...r, enabled: r.enabled === undefined ? true : !!r.enabled }, generatedPassword: r.password || null, basicAuthPassword: '', errors: {}, app: { ...this.state.app, basic_auth: true } });
      notify.success('Basic auth enabled.');
    } catch (err) {
      notify.error(friendlyError(err));
    }
  }

  async disableBasicAuth() {
    try {
      await this.api.post(`/apps/${this.appName}/basicauth/disable`);
      this.setState({ basicAuth: { enabled: false, users: [] }, generatedPassword: null, app: { ...this.state.app, basic_auth: false } });
      notify.success('Basic auth disabled.');
    } catch (e) {
      notify.error(friendlyError(e));
    }
  }

  // ── Delete ──────────────────────────────────────────────────────────

  confirmDelete() {
    this.setState({ deleting: true, deleteConfirmation: '', errors: {} });
  }

  cancelDelete() {
    this.setState({ deleting: false });
  }

  async deleteApp() {
    if (this.state.deleteConfirmation !== this.appName) return this.setState({ errors: { deleteConfirmation: 'Type the app name to confirm.' } });
    const job = await this.job('Delete app ' + this.appName, (a) => a.del(`/apps/${this.appName}`));
    if (job) this.setState({ deleting: false });
  }

  // ════════════════════════════════════════════════════════════════════
  // View
  // ════════════════════════════════════════════════════════════════════

  view() {
    const s = this.state;
    const server = this.app.server(this.serverId);
    if (s.loading && !s.app) {
      return html`${skeleton('w-32', 'h-4', 'mb-3')}${skeleton('w-64', 'h-8', 'mb-6')}<div class="grid grid-cols-1 lg:grid-cols-2 gap-4"><div class="card">${skeleton('w-full', 'h-40')}</div><div class="card">${skeleton('w-full', 'h-40')}</div></div>`;
    }
    if (!s.app) {
      return html`${pageHeader({ title: this.appName, eyebrow: html`<a href="#/apps">← Apps</a>` })}
        <div class="card">${empty('warning', 'App not available', `${String(s.error || 'The app could not be loaded').replace(/\.$/, '')}.`, html`<a href="#/apps" class="btn btn-secondary">Back to apps</a><button type="button" data-action="refresh" class="btn btn-primary">Try again</button>`)}</div>`;
    }

    const a = s.app;
    const kind = appKind(a);
    const isNode = kind === 'node';
    const isSsr = isNode && a.node_mode === 'ssr';
    const banner = this.deployBanner();
    const busy = this.deployActive();
    const routingCount = a.redirects.length + a.proxies.length;

    return html`
      ${pageHeader({
        title: a.app,
        eyebrow: html`<a href="#/apps">Apps</a>${icon('chevron-right', 'h-3 w-3')}${server ? html`<a href="#/apps?server=${server.id}">${server.name}</a>` : ''}`,
        subtitle: html`<span class="flex flex-wrap items-center gap-2 mt-1">
          ${a.suspended ? html`<span class="badge badge-amber">${icon('pause', 'h-3 w-3')} Suspended</span>` : html`<span class="badge badge-green">${dot('dot-green')} Live</span>`}
          ${envBadge(a.env)}
          <span class="badge ${kindBadge(appType(a))}">${appKindLabel(a)}</span>
          <span class="badge">${appRuntimeLabel(a)}</span>
          ${appPreviewOf(a) ? html`<a href="#/apps/${this.serverId}/${encodeURIComponent(appPreviewOf(a))}" class="badge badge-blue" title="This app is the preview of a branch: it is removed when the branch is deleted from the repository">${icon('branch', 'h-3 w-3')} Preview of ${appPreviewOf(a)}</a>` : ''}
          ${a.force_https ? html`<span class="badge">${icon('lock', 'h-3 w-3')} HTTPS</span>` : ''}
          ${a.basic_auth ? html`<span class="badge">${icon('key', 'h-3 w-3')} Basic auth</span>` : ''}
          <a href="${siteUrl(a)}" target="_blank" rel="noopener" class="text-sm text-soft inline-flex items-center gap-1 ml-1">${a.domain} ${icon('external', 'h-3.5 w-3.5')}</a>
          ${server ? html`<a href="#/servers/${server.id}" class="text-sm text-soft inline-flex items-center gap-1 ml-1" title="Open the server this app runs on">${icon('server', 'h-3.5 w-3.5')} ${server.name}</a>` : ''}
        </span>`,
        actions: html`
          ${kind === 'custom' && a.repository === ''
            ? html`<span class="text-xs text-muted">SFTP-only app</span>`
            : html`<button type="button" data-action="deploy" class="btn btn-primary" ${busy ? raw('disabled title="A deploy is already running"') : ''}>${icon('rocket')} Deploy</button>`}
          <div class="dropdown">
            <button type="button" class="btn btn-secondary" data-dropdown>Actions ${icon('chevron-down', 'h-3.5 w-3.5')}</button>
            <div class="dropdown-menu" hidden>
              <a href="${siteUrl(a)}" target="_blank" rel="noopener" class="dropdown-item">${icon('external')} Open site</a>
              ${server ? html`<a href="#/servers/${server.id}" class="dropdown-item">${icon('server')} Server: ${server.name}</a>` : ''}
              ${repositoryUrl(a.repository) ? html`<a href="${repositoryUrl(a.repository)}" target="_blank" rel="noopener" class="dropdown-item">${icon('branch')} Repository</a>` : ''}
              ${isSsr ? html`<button type="button" class="dropdown-item" data-action="restartNode" data-confirm="Blue/green restart ${a.app}? The new process must pass its health path before traffic switches.">${icon('refresh')} Restart Node process</button>` : ''}
              <button type="button" class="dropdown-item" data-action="fixPermissions" data-confirm="Restore ownership and modes of /home/${a.app}?">${icon('wrench')} Fix permissions</button>
              ${a.suspended
                ? html`<button type="button" class="dropdown-item" data-action="unsuspendApp">${icon('play')} Unsuspend</button>`
                : html`<button type="button" class="dropdown-item" data-action="suspendApp" data-confirm="Take ${a.app} offline with an HTTP 503 maintenance page?">${icon('pause')} Suspend (maintenance page)</button>`}
              <div class="dropdown-divider"></div>
              <button type="button" class="dropdown-item danger" data-action="confirmDelete">${icon('trash')} Delete app</button>
            </div>
          </div>`,
      })}
      ${banner ? this.bannerView(banner) : ''}
      ${tabNav(this.tabs(), s.tab, 'setTab', { domains: a.aliases.length ? a.aliases.length + 1 : 0, routing: routingCount })}
      ${s.error ? alert('danger', s.error, null, 'mb-4') : ''}
      ${this.tabView(s.tab, a)}
      ${s.auditLog ? this.auditLogModal() : ''}
      ${s.deleting ? this.deleteModal() : ''}`;
  }

  bannerView(b) {
    return html`<div class="alert alert-${b.variant} mb-4" role="status">
      ${b.state === 'interrupted' ? icon('warning', 'shrink-0') : html`<div class="spinner shrink-0"></div>`}
      <div class="min-w-0 flex-1">
        <p class="alert-title flex flex-wrap items-center gap-2">
          <span>${b.title}</span>
          ${b.elapsed !== null && b.state === 'running' ? html`<span class="badge badge-neutral tabular-nums" title="Running for">${DeployLog.format(b.elapsed)}</span>` : ''}
          ${b.branch ? html`<span class="badge">${icon('branch', 'h-3 w-3')} ${b.branch}</span>` : ''}
        </p>
        <p class="text-sm">${(b.detail + ' ' + b.startedText).trim()}</p>
        ${this.state.deployTail.length
          ? html`<details class="mt-2" data-keep="deploy-tail" ${b.state === 'running' ? raw('open') : ''}><summary class="text-xs text-muted cursor-pointer select-none">Last lines of the deploy log</summary>
              <div class="mt-2">${terminal(this.state.deployTail, { title: 'deploy.log', subtitle: b.state === 'running' ? 'live' : null })}</div></details>`
          : ''}
        ${b.state === 'interrupted'
          ? html`<div class="mt-3 flex flex-wrap gap-2">
              <button type="button" data-action="unlockDeploy" data-confirm="Remove the deploy lock? Only do this if no deploy is running." class="btn btn-secondary btn-sm">${icon('unlock')} Unlock</button>
              <button type="button" data-action="setTab" data-arg="deploy" class="btn btn-ghost btn-sm">Deploy tab</button></div>`
          : ''}
      </div>
    </div>`;
  }

  tabView(tab, a) {
    switch (tab) {
      case 'domains': return this.domainsView(a);
      case 'routing': return this.routingView();
      case 'deploy': return this.deployView(a);
      case 'yml': return this.ymlView(a);
      case 'env': return this.envView();
      case 'authjson': return this.authJsonView();
      case 'artisan': return this.artisanView();
      case 'run': return this.runView(a);
      case 'access': return this.accessView();
      case 'previews': return this.previewsView(a);
      case 'logs': return html`<div data-child="logs"></div>`;
      default: return this.overviewView(a);
    }
  }

  // ── Overview ────────────────────────────────────────────────────────

  overviewView(a) {
    const s = this.state;
    const kind = appKind(a);
    const isNode = kind === 'node';
    const isLaravel = kind === 'laravel';
    const isSsr = isNode && a.node_mode === 'ssr';
    const ed = s.edit;
    const e = s.errors;
    const repoUrl = repositoryUrl(a.repository);
    const nodeInfo = s.nodeInfo;

    const details = html`<div class="card lg:col-span-2">
      <div class="card-header"><h2 class="card-title">Details</h2></div>
      <dl class="kv">
        <dt>Type</dt><dd>${appKindLabel(a)}${isNode && nodeInfo && nodeInfo.framework ? ' · ' + nodeInfo.framework : ''}</dd>
        <dt>Runtime</dt><dd>${isNode ? 'Node ' + (a.node_version || 'server default') : `PHP ${a.php} · ${runtimeLabel(a.octane, a.octane_port)}`}</dd>
        ${isLaravel ? html`<dt>Database</dt><dd>${engineLabel(a.engine)} · <span class="font-mono">${a.app}</span>${a.databases.length ? html`<span class="text-muted"> · linked: ${a.databases.map((d) => d.name).join(', ')}</span>` : ''}</dd>` : ''}
        ${isLaravel && a.node_version ? html`<dt>Asset build</dt><dd>Node ${a.node_version} (pinned)</dd>` : ''}
        <dt>Repository</dt><dd>${a.repository ? (repoUrl ? html`<a href="${repoUrl}" target="_blank" rel="noopener" class="text-link font-mono text-xs">${a.repository}</a>` : html`<span class="font-mono text-xs">${a.repository}</span>`) : html`<span class="text-muted">None — SFTP uploads</span>`}</dd>
        <dt>Branch</dt><dd class="font-mono text-xs">${a.branch || '—'}</dd>
        <dt>Environment</dt><dd>${envBadge(a.env)} <span class="text-xs text-muted">· deploys read <code>cipi-${a.env}.yml</code>, then <code>cipi.yml</code></span></dd>
        <dt>Domains</dt><dd>${a.domain}${a.aliases.map((al) => html`<br><span class="text-muted">${al}</span>`)}</dd>
        <dt>Home</dt><dd class="font-mono text-xs">/home/${a.app}</dd>
        <dt>Created</dt><dd>${a.created_at || '—'}</dd>
      </dl>
    </div>`;

    const currentPhp = a.php || '';
    const extraPhp = [...new Set([currentPhp, ed.php].filter((v) => v && !s.phpVersions.includes(v)))];
    const input = (id, model, label, placeholder = '', mono = false, span = '') => html`<div class="${span}"><label for="${id}">${label}</label><input id="${id}" type="text" data-model="edit.${model}" value="${ed[model] ?? ''}" placeholder="${placeholder}" class="${mono ? 'font-mono' : ''}" autocomplete="off" spellcheck="false">${fieldError(e, model)}</div>`;

    const config = html`<div class="card lg:col-span-3">
      <div class="card-header"><div><h2 class="card-title">Configuration</h2><p class="card-subtitle">Only changed fields are sent. Changing the repository recreates the deploy key and webhook.</p></div></div>
      <form data-submit="saveApp" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          ${input('edit-domain', 'domain', 'Primary domain', 'app.example.com or *.example.com', false, 'sm:col-span-2')}
          ${input('edit-repo', 'repository', 'Repository', 'git@github.com:org/repo.git', true)}
          ${input('edit-branch', 'branch', 'Branch', 'main', true)}
          <div>
            <label for="edit-env">Environment</label>
            <input id="edit-env" type="text" data-model="edit.env" value="${ed.env}" list="edit-env-list" class="font-mono" maxlength="32" autocomplete="off" spellcheck="false">
            <datalist id="edit-env-list">${AppEnv.SUGGESTIONS.map((x) => html`<option value="${x}"></option>`)}</datalist>
            <p class="field-hint">Picks <code>cipi-&lt;environment&gt;.yml</code> over <code>cipi.yml</code> on deploys (cipi/api 1.36+).</p>
            ${fieldError(e, 'env')}
          </div>
          ${isNode
            ? html`<div><label for="edit-mode">Mode</label><select id="edit-mode" data-model="edit.nodeMode" data-live>${['spa', 'static', 'ssr'].map((m) => html`<option value="${m}" ${ed.nodeMode === m ? raw('selected') : ''}>${nodeModeLabel(m)}</option>`)}</select></div>
              <div><label for="edit-node">Node version</label><select id="edit-node" data-model="edit.nodeVersion"><option value="">Server default</option>${s.nodeRuntimes.map((r) => html`<option value="${r.major}" ${String(r.major) === ed.nodeVersion ? raw('selected') : ''}>Node ${r.major}${r.version ? ' (' + r.version + ')' : ''}${r.default ? ' · default' : ''}</option>`)}</select></div>
              ${input('edit-build', 'build', 'Build command', 'npm run build', true)}
              ${ed.nodeMode === 'ssr' ? html`${input('edit-start', 'start', 'Start command', 'npm run start', true)}${input('edit-health', 'healthPath', 'Health path', '/', true)}` : input('edit-output', 'output', 'Output directory', 'dist', true)}`
            : html`<div>
                <label for="edit-php">PHP version</label>
                <select id="edit-php" data-model="edit.php">
                  ${extraPhp.map((v) => html`<option value="${v}" ${v === ed.php ? raw('selected') : ''}>PHP ${v} ${s.legacyPhp.includes(v) ? '(legacy)' : '(not installed?)'}</option>`)}
                  ${s.phpVersions.map((v) => html`<option value="${v}" ${v === ed.php ? raw('selected') : ''}>PHP ${v}</option>`)}
                </select>
                <p class="field-hint">${s.phpUnsupported ? 'PHP list unavailable — showing local hints.' : html`Installed on this server · <a href="#/servers/${this.serverId}?tab=php" class="text-link">manage PHP</a>`}</p>
                ${s.legacyPhp.includes(currentPhp) ? html`<p class="field-hint">PHP ${currentPhp} is a legacy version. The app keeps running on it, but a server with Deployer 8 refuses to deploy it, and once moved to a current version it cannot go back.</p>` : ''}
                ${fieldError(e, 'php')}
              </div>
              ${isLaravel ? html`<div><label for="edit-node-pin">Node for asset builds</label><select id="edit-node-pin" data-model="edit.nodeVersion"><option value="">Server default</option>${s.nodeRuntimes.map((r) => html`<option value="${r.major}" ${String(r.major) === ed.nodeVersion ? raw('selected') : ''}>Node ${r.major}${r.default ? ' · default' : ''}</option>`)}</select><p class="field-hint">Pins <code>npm run build</code> during deploys to a Node major.</p></div>` : ''}`}
        </div>
        <div class="flex justify-end"><button type="submit" class="btn btn-primary"><span>Save changes</span></button></div>
      </form>
    </div>`;

    const hs = s.health.state || null;
    const health = html`<div class="card lg:col-span-3">
      <div class="card-header">
        <div><h2 class="card-title flex items-center gap-2">${icon('heart')} HTTP healthcheck</h2><p class="card-subtitle">Probed every 5 minutes, and right after every deploy. Three failures in a row send the <code>health_fail</code> notification.</p></div>
        ${s.healthEnabled ? html`<span class="badge ${hs === 'ok' ? 'badge-green' : hs === 'fail' ? 'badge-red' : ''}">${hs ? hs.toUpperCase() : 'Pending'}${s.health.failcount > 0 ? ` · ${s.health.failcount} fails` : ''}</span>` : ''}
      </div>
      ${s.healthUnsupported
        ? html`<p class="text-muted">Healthchecks need API 1.16+ / Cipi 5.0.7+ and the <code>health-view</code> / <code>health-manage</code> abilities.</p>`
        : html`<form data-submit="saveHealth" class="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div class="sm:col-span-3"><label for="health-url">URL</label><input id="health-url" type="text" data-model="healthUrl" value="${s.healthUrl}" placeholder="https://${a.domain}/up">${fieldError(e, 'healthUrl')}
              <p class="text-xs text-muted mt-1">Laravel answers <code>/up</code> only with the health route on (<code>bootstrap/app.php</code>: <code>health: '/up'</code>).</p></div>
            <div><label for="health-expect">Expected status</label><input id="health-expect" type="number" data-model="healthExpect" value="${s.healthExpect}" min="100" max="599">${fieldError(e, 'healthExpect')}</div>
            <div class="col-span-full flex flex-wrap items-center gap-2">
              <button type="submit" class="btn btn-primary btn-sm"><span>${s.healthEnabled ? 'Update' : 'Enable healthcheck'}</span></button>
              ${s.healthEnabled ? html`<button type="button" data-action="runHealthCheck" class="btn btn-secondary btn-sm"><span>Check now</span></button><button type="button" data-action="disableHealth" data-confirm="Disable the healthcheck for this app?" class="btn btn-ghost btn-sm danger">Disable</button>` : ''}
              ${s.healthResult ? html`<span class="text-sm ml-auto ${s.healthResult.ok ? 'text-success' : 'text-danger'}">Got ${s.healthResult.got ?? '?'} · expected ${s.healthResult.expect ?? '?'}</span>` : ''}
            </div>
          </form>`}
    </div>`;

    let side = '';
    if (isLaravel) {
      const sr = s.search;
      side = html`<div class="card lg:col-span-2">
        <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('search')} Search</h2><p class="card-subtitle">Meilisearch for Laravel Scout, with a key scoped to this app.</p></div>${sr && this.searchEnabledForApp() ? html`<span class="badge badge-green">Enabled</span>` : ''}</div>
        ${s.searchUnsupported
          ? html`<p class="text-muted">Needs API 1.31+ / Cipi 5.2.2+ and the <code>search-view</code> ability.</p>`
          : !sr
            ? skeleton('w-full', 'h-8')
            : !sr.installed
              ? html`<p class="text-muted">Meilisearch is not installed on this server. Install it on the host with <code>cipi search install</code>.</p>`
              : html`<p class="text-sm text-muted mb-3">Meilisearch ${sr.version || ''} · ${sr.running ? 'running' : 'stopped'}${this.searchEnabledForApp() && sr.apps[this.appName] && sr.apps[this.appName].prefix ? html` · indexes <code>${sr.apps[this.appName].prefix}*</code>` : ''}</p>
                  ${this.searchEnabledForApp()
                    ? html`<button type="button" data-action="disableSearch" data-confirm="Disable Meilisearch for this app? The previous SCOUT_DRIVER is restored." class="btn btn-ghost btn-sm danger">Disable search</button>`
                    : html`<button type="button" data-action="enableSearch" class="btn btn-primary btn-sm" ${!sr.running ? raw('disabled') : ''}>Enable search</button>`}`}
      </div>`;
    } else if (isNode && nodeInfo) {
      side = html`<div class="card lg:col-span-2">
        <div class="card-header"><h2 class="card-title">Node runtime</h2>${isSsr ? html`<button type="button" data-action="restartNode" data-confirm="Blue/green restart ${a.app}?" class="btn btn-secondary btn-sm">${icon('refresh')} Restart</button>` : ''}</div>
        <dl class="kv">
          <dt>Mode</dt><dd>${nodeModeLabel(nodeInfo.mode)}</dd>
          <dt>Version</dt><dd>Node ${nodeInfo.version || 'default'}</dd>
          <dt>Build</dt><dd class="font-mono text-xs">${nodeInfo.build || '—'}</dd>
          ${isSsr ? html`<dt>Start</dt><dd class="font-mono text-xs">${nodeInfo.start || '—'}</dd><dt>Health path</dt><dd class="font-mono text-xs">${nodeInfo.health_path || '/'}</dd>` : html`<dt>Output</dt><dd class="font-mono text-xs">${nodeInfo.output || 'dist'}</dd>`}
        </dl>
      </div>`;
    }

    return html`<div class="grid grid-cols-1 lg:grid-cols-5 gap-4">${details}${config}${health}${side}</div>`;
  }

  // ── Domains ─────────────────────────────────────────────────────────

  domainsView(a) {
    const s = this.state;
    const mode = s.www ? s.www.redirect || null : null;
    return html`<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="card">
        <div class="card-header"><div><h2 class="card-title">Domains</h2><p class="card-subtitle">The primary domain plus aliases served by the same vhost.</p></div></div>
        <ul>
          <li class="list-row"><span class="font-medium selectable">${a.domain}</span><span class="badge badge-accent">Primary</span></li>
          ${a.aliases.map((al) => html`<li class="list-row"><span class="selectable">${al}</span><button type="button" data-action="removeAlias" data-arg="${al}" data-confirm="Remove alias ${al}?" class="btn btn-ghost btn-sm danger">Remove</button></li>`)}
        </ul>
        <form data-submit="addAlias" class="mt-4">
          <label for="new-alias">Add alias</label>
          <div class="flex gap-2"><input id="new-alias" type="text" data-model="newAlias" value="${s.newAlias}" placeholder="www.example.com" class="flex-1" autocomplete="off"><button type="submit" class="btn btn-secondary"><span>Add</span></button></div>
          ${fieldError(s.errors, 'newAlias')}
          <p class="field-hint">Re-run the certificate after adding hostnames.</p>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('shield')} SSL certificate</h2><p class="card-subtitle">Let's Encrypt for the primary domain and every alias, renewed automatically.</p></div>
          ${a.force_https ? html`<span class="badge badge-green">${icon('lock', 'h-3 w-3')} HTTPS forced</span>` : html`<span class="badge badge-amber">HTTP allowed</span>`}</div>
        <div class="btn-group"><button type="button" data-action="installSsl" class="btn btn-primary">${icon('shield')} Issue / renew certificate</button><button type="button" data-action="forceSsl" class="btn btn-secondary">Re-apply HTTPS redirect</button></div>
        <p class="field-hint mt-3">Wildcard (<code>*.domain</code>) certificates need DNS-01 with a Cloudflare token — run <code>cipi ssl install ${a.app} --dns=cloudflare --wildcard</code> on the host.</p>
      </div>
      <div class="card lg:col-span-2">
        <div class="card-header"><div><h2 class="card-title">www ↔ apex</h2><p class="card-subtitle">Serve both hostnames, or make one canonical with a 301.</p></div><button type="button" data-action="loadWww" class="btn btn-ghost btn-sm">${icon('refresh')} Refresh</button></div>
        ${s.wwwUnsupported
          ? html`<p class="text-muted">Needs Cipi 4.8+ / API 1.12+ and the <code>www-manage</code> ability.</p>`
          : !s.www
            ? skeleton('w-full', 'h-12')
            : html`<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                <div class="card p-4 bg-raised"><p class="stat-label">Apex</p><p class="font-mono text-sm mt-1 break-words">${s.www.apex || '—'}</p></div>
                <div class="card p-4 bg-raised"><p class="stat-label">www</p><p class="font-mono text-sm mt-1 break-words">${s.www.www || '—'}</p></div>
                <div class="card p-4 bg-raised"><p class="stat-label">Canonical</p><p class="text-sm mt-1">${wwwRedirectLabel(mode)}</p></div>
              </div>
              <div class="btn-group">
                <button type="button" data-action="wwwAdd" class="btn btn-secondary btn-sm">Add the other hostname as alias</button>
                <button type="button" data-action="wwwToRoot" class="btn btn-sm ${mode === 'to-root' ? 'btn-primary' : 'btn-secondary'}">www → apex</button>
                <button type="button" data-action="wwwFromRoot" class="btn btn-sm ${mode === 'from-root' ? 'btn-primary' : 'btn-secondary'}">apex → www</button>
                ${mode ? html`<button type="button" data-action="wwwClear" data-confirm="Serve both hostnames without a redirect?" class="btn btn-ghost btn-sm danger">Clear redirect</button>` : ''}
              </div>`}
      </div>
    </div>`;
  }

  // ── Routing ─────────────────────────────────────────────────────────

  routingView() {
    const s = this.state;
    const e = s.errors;
    if (s.routingUnsupported) {
      return alert('warn', html`Redirects and proxies need API 1.31+ and Cipi 5.4.1+ (run <code>cipi self-update</code>), plus the abilities <code>redirects-view</code>, <code>redirects-manage</code>, <code>proxies-view</code>, <code>proxies-manage</code>.`, 'Routing needs a newer server');
    }
    if (!s.routingLoaded) return html`<div class="card">${skeleton('w-full', 'h-24')}</div>`;
    const r = s.redirect;
    const pr = s.pathRedirect;
    const px = s.proxy;
    const codes = { 301: '301 permanent', 302: '302 temporary', 307: '307 temporary', 308: '308 permanent' };
    return html`<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="card">
        <div class="card-header"><div><h2 class="card-title">Whole-app redirect</h2><p class="card-subtitle">Every hostname redirects in one hop — handy for moved or retired sites. ACME challenges stay reachable.</p></div>
          ${s.appRedirect ? html`<span class="badge ${s.appRedirect.enabled ? 'badge-blue' : 'badge-gray'}">${s.appRedirect.enabled ? 'Active' : 'Saved · off'}</span>` : ''}</div>
        <form data-submit="saveAppRedirect" class="space-y-3">
          <div><label for="redirect-to">Target URL</label><input id="redirect-to" type="text" data-model="redirect.to" value="${r.to}" placeholder="https://new.example.com">${fieldError(e, 'redirectTo')}</div>
          <div class="flex flex-wrap items-end gap-4">
            <div class="w-48"><label for="redirect-code">Status</label><select id="redirect-code" data-model="redirect.code">${Object.entries(codes).map(([c, l]) => html`<option value="${c}" ${String(r.code) === c ? raw('selected') : ''}>${l}</option>`)}</select></div>
            <label class="check pb-2"><input type="checkbox" data-model="redirect.keepPath" ${r.keepPath ? raw('checked') : ''}> Keep path and query</label>
          </div>
          <div class="btn-group">
            <button type="submit" class="btn btn-primary btn-sm"><span>Save redirect</span></button>
            ${s.appRedirect ? html`<button type="button" data-action="toggleAppRedirect" class="btn btn-secondary btn-sm">${s.appRedirect.enabled ? 'Disable' : 'Enable'}</button><button type="button" data-action="removeAppRedirect" data-confirm="Remove the whole-app redirect?" class="btn btn-ghost btn-sm danger">Remove</button>` : ''}
          </div>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><div><h2 class="card-title">Path redirects</h2><p class="card-subtitle">A source ending in <code>/</code> matches the whole prefix.</p></div></div>
        ${s.pathRedirects.length
          ? html`<ul class="mb-4">${s.pathRedirects.map((rule) => html`<li class="list-row"><div class="min-w-0 flex-1"><p class="font-mono text-xs break-words selectable"><span class="text-strong">${rule.from || ''}</span> <span class="text-subtle">→</span> ${rule.to || ''}</p><p class="text-2xs text-subtle mt-0.5">${rule.code || 301}${rule.keep_path ? ' · keeps path' : ''}</p></div>
              <button type="button" data-action="removePathRedirect" data-arg="${rule.from || ''}" data-confirm="Remove this redirect?" class="btn btn-ghost btn-sm danger">Remove</button></li>`)}</ul>`
          : html`<p class="text-muted mb-4">No path redirects.</p>`}
        <form data-submit="addPathRedirect" class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label for="pr-from">From</label><input id="pr-from" type="text" data-model="pathRedirect.from" value="${pr.from}" placeholder="/blog/" class="font-mono">${fieldError(e, 'pathFrom')}</div>
            <div><label for="pr-to">To</label><input id="pr-to" type="text" data-model="pathRedirect.to" value="${pr.to}" placeholder="https://blog.example.com/" class="font-mono">${fieldError(e, 'pathTo')}</div>
          </div>
          <div class="flex flex-wrap items-end gap-4">
            <div class="w-32"><label for="pr-code">Status</label><select id="pr-code" data-model="pathRedirect.code">${['301', '302', '307', '308'].map((c) => html`<option value="${c}" ${String(pr.code) === c ? raw('selected') : ''}>${c}</option>`)}</select></div>
            <label class="check pb-2"><input type="checkbox" data-model="pathRedirect.keepPath" ${pr.keepPath ? raw('checked') : ''}> Keep path</label>
            <button type="submit" class="btn btn-secondary btn-sm ml-auto mb-1"><span>Add redirect</span></button>
          </div>
        </form>
      </div>
      <div class="card lg:col-span-2">
        <div class="card-header"><div><h2 class="card-title">Prefix reverse proxies</h2><p class="card-subtitle">Send a path prefix to another service. Ports Cipi already uses (SSH, databases, Valkey, Meilisearch, other apps) are refused.</p></div></div>
        ${s.proxies.length
          ? html`<div class="table-scroll mb-4"><table class="table-compact table-plain"><thead><tr><th>Prefix</th><th>Upstream</th><th>Options</th><th></th></tr></thead><tbody>
              ${s.proxies.map((p) => html`<tr><td class="font-mono text-xs text-strong">${p.prefix || ''}</td><td class="font-mono text-xs">${p.upstream || ''}</td>
                <td><div class="flex flex-wrap gap-1"><span class="badge">${p.timeout || 60}s</span>${p.strip_prefix ? html`<span class="badge">strip prefix</span>` : ''}${p.preserve_host ? html`<span class="badge">preserve host</span>` : ''}${!('buffering' in p) || p.buffering ? html`<span class="badge">buffered</span>` : html`<span class="badge">streaming</span>`}</div></td>
                <td class="text-right"><button type="button" data-action="removeProxy" data-arg="${p.prefix || ''}" data-confirm="Remove this proxy?" class="btn btn-ghost btn-sm danger">Remove</button></td></tr>`)}
            </tbody></table></div>`
          : html`<p class="text-muted mb-4">No proxies.</p>`}
        <form data-submit="addProxy" class="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div><label for="px-prefix">Prefix</label><input id="px-prefix" type="text" data-model="proxy.prefix" value="${px.prefix}" placeholder="/api/" class="font-mono">${fieldError(e, 'proxyPrefix')}</div>
          <div class="md:col-span-2"><label for="px-upstream">Upstream</label><input id="px-upstream" type="text" data-model="proxy.upstream" value="${px.upstream}" placeholder="http://127.0.0.1:3000" class="font-mono">${fieldError(e, 'proxyUpstream')}</div>
          <div><label for="px-timeout">Timeout (s)</label><input id="px-timeout" type="number" data-model="proxy.timeout" value="${px.timeout}" min="1" max="3600">${fieldError(e, 'proxyTimeout')}</div>
          <div class="col-span-full flex flex-wrap items-center gap-4">
            <label class="check"><input type="checkbox" data-model="proxy.strip" ${px.strip ? raw('checked') : ''}> Strip prefix</label>
            <label class="check"><input type="checkbox" data-model="proxy.preserveHost" ${px.preserveHost ? raw('checked') : ''}> Preserve Host header</label>
            <label class="check"><input type="checkbox" data-model="proxy.buffering" ${px.buffering ? raw('checked') : ''}> Buffering</label>
            <button type="submit" class="btn btn-secondary btn-sm ml-auto"><span>Add proxy</span></button>
          </div>
        </form>
      </div>
    </div>`;
  }

  // ── Deploy ──────────────────────────────────────────────────────────

  deployView(a) {
    const s = this.state;
    const busy = this.deployActive();
    const times = s.auditLoaded && !s.auditUnsupported ? this.deployTimes() : null;
    const live = this.deployBanner();
    const isLaravel = appKind(a) === 'laravel';

    const actions = html`<div class="card">
      <div class="card-header"><h2 class="card-title">Deploy</h2></div>
      <p class="text-sm text-muted mb-4">Zero-downtime release from <code>${a.branch || 'main'}</code>. Pushes deploy automatically through the webhook.</p>
      <div class="space-y-2">
        <button type="button" data-action="deploy" class="btn btn-primary w-full" ${busy ? raw('disabled') : ''}>${icon('rocket')} Deploy now</button>
        <button type="button" data-action="rollback" data-confirm="Roll back to the previous release?" class="btn btn-secondary w-full" ${busy ? raw('disabled') : ''}>${icon('rollback')} Roll back</button>
        <button type="button" data-action="unlockDeploy" data-confirm="Remove the deploy lock? Only do this if no deploy is running." class="btn btn-ghost w-full">${icon('unlock')} Unlock a stuck deploy</button>
      </div>
      ${busy ? html`<p class="text-xs text-muted mt-2">A deploy is already running — Deployer holds the lock until it ends, and the page follows it above.</p>` : ''}
      ${s.auditLoaded && !s.auditUnsupported
        ? html`<div class="mt-5 pt-4 border-t">
            <p class="font-medium text-strong mb-1 flex items-center gap-1.5">${icon('clock', 'h-4 w-4 text-muted')} Deploy time</p>
            ${times
              ? html`<p class="text-sm text-soft">Last deploy took <strong class="text-strong tabular-nums">${DeployLog.format(times.last)}</strong>${times.count > 1 ? html` · <span class="tabular-nums">${DeployLog.format(times.average)}</span> on average over ${pluralCount(times.count, 'deploy')}` : ''}.</p><p class="text-xs text-muted mt-1">From the deploy log — the Took column in the audit has every deploy.</p>`
              : s.audit.length
                ? html`<p class="text-xs text-muted">No timing yet. Cipi 5.6+ writes how long each deploy took to the deploy log; it shows here from the next deploy.</p>`
                : html`<p class="text-xs text-muted">Shown once a deploy has run.</p>`}
          </div>`
        : ''}
      ${a.repository
        ? html`<div class="mt-5 pt-4 border-t">
            <p class="font-medium text-strong mb-1">Git webhook</p>
            <p class="text-xs text-muted mb-3">Recreate the GitHub/GitLab hook, or rotate <code>CIPI_WEBHOOK_TOKEN</code>.</p>
            <div class="btn-group">
              <button type="button" data-action="recreateWebhook" data-args="[false]" data-confirm="Recreate the provider webhook?" class="btn btn-secondary btn-sm">Recreate</button>
              <button type="button" data-action="recreateWebhook" data-args="[true]" data-confirm="Rotate the webhook secret? The old one stops working immediately." class="btn btn-ghost btn-sm">Rotate secret</button>
            </div>
          </div>`
        : ''}
    </div>`;

    let auditBody;
    if (s.auditUnsupported) auditBody = html`<div class="px-5 pb-5"><p class="text-muted">The audit needs API 1.31+ / Cipi 5.4.0+ and the <code>deploy-manage</code> ability.</p></div>`;
    else if (!s.auditLoaded) auditBody = html`<div class="px-5 pb-5">${skeleton('w-full', 'h-24')}</div>`;
    else if (!s.audit.length && !live) auditBody = html`<div class="px-5 pb-5"><p class="text-muted">No records in this period. The ledger starts with the first deploy after Cipi 5.4.0.</p></div>`;
    else {
      auditBody = html`<div class="table-scroll max-h-panel overflow-y-auto" data-keep="audit"><table class="table-compact">
        <thead><tr><th>#</th><th>When</th><th>Event</th><th>Release</th><th class="text-right" title="From the deploy log (Cipi 5.6+)">Took</th><th>Origin</th><th>By</th><th class="text-right"><span class="sr-only">Log</span></th></tr></thead>
        <tbody>
          ${live
            ? html`<tr><td class="font-mono text-2xs text-subtle">—</td>
                <td class="whitespace-nowrap"><span class="text-strong">${live.started ? ago(live.started) : 'now'}</span><span class="block text-2xs text-subtle">${live.started ? formatDate(live.started) : ''}</span></td>
                <td><span class="badge ${live.state === 'interrupted' ? 'badge-amber' : 'badge-accent'}">${{ queued: 'queued', interrupted: 'interrupted' }[live.state] || 'in progress'}</span></td>
                <td class="font-mono text-xs whitespace-nowrap">${live.from ? live.from + ' → …' : '…'}</td>
                <td class="text-right tabular-nums text-xs text-soft">${live.elapsed !== null && live.state === 'running' ? DeployLog.format(live.elapsed) : '—'}</td>
                <td class="text-xs"><span class="badge badge-neutral">${live.trigger || '—'}</span></td><td class="text-xs">—</td><td></td></tr>`
            : ''}
          ${s.audit.map((rec, i) => {
            const event = String(rec.event || '');
            const claimed = rec.claimed && typeof rec.claimed === 'object' ? rec.claimed : {};
            const operator = String(rec.operator || '').trim();
            const actor = String(claimed.actor || '').trim();
            const source = String(claimed.source || '').trim();
            return html`<tr>
              <td class="font-mono text-2xs text-subtle">${rec.seq ?? ''}</td>
              <td class="whitespace-nowrap"><span class="text-strong" title="${rec.ts || ''}">${rec.ts ? ago(rec.ts) : '—'}</span><span class="block text-2xs text-subtle">${formatDate(rec.ts)}</span></td>
              <td><span class="badge ${{ published: 'badge-green', failed: 'badge-red', rollback: 'badge-amber' }[event] || ''}">${event || '—'}</span></td>
              <td class="font-mono text-xs whitespace-nowrap">${rec.release ?? '—'}${rec.commit ? html`<span class="text-subtle"> · ${String(rec.commit).slice(0, 7)}</span>` : ''}</td>
              <td class="text-right tabular-nums text-xs ${i in s.auditTook ? 'text-soft' : 'text-subtle'}">${i in s.auditTook ? DeployLog.format(s.auditTook[i]) : '—'}</td>
              <td class="text-xs"><span class="badge badge-neutral">${rec.origin || '—'}</span>${rec.trigger ? html`<span class="text-subtle"> ${rec.trigger}</span>` : ''}</td>
              <td class="text-xs">${operator ? html`<span class="text-strong">${operator}</span>` : actor ? html`<span class="text-strong" title="Reported by the app's own code (${source || 'cipi/agent'}), not checked by the server">${actor}</span>` : '—'}
                ${rec.ip ? html`<span class="block font-mono text-2xs text-subtle">${rec.ip}</span>` : ''}
                ${operator && actor ? html`<span class="block text-2xs text-subtle">${actor} (${source || 'claimed'})</span>` : actor && (source || claimed.ip) ? html`<span class="block text-2xs text-subtle">via ${source || 'the app'}${claimed.ip ? ' · ' + claimed.ip : ''}</span>` : ''}</td>
              <td class="text-right"><button type="button" data-action="showAuditLog" data-arg="${i}" class="btn btn-ghost btn-icon btn-sm" title="This deploy's lines of the deploy log">${icon('terminal', 'h-3.5 w-3.5')}</button></td>
            </tr>`;
          })}
        </tbody></table></div>`;
    }

    const audit = html`<div class="card card-flush lg:col-span-2">
      <div class="card-header p-5 mb-0">
        <div><h2 class="card-title">Deploy audit</h2><p class="card-subtitle">Hash-chained ledger of every deploy — who or what started it, and from where. Times in ${zoneLabel()} (<a href="#/settings" class="text-link">change</a>).</p></div>
        <div class="flex items-center gap-2">
          <select class="input-sm w-auto" data-change="setAuditDays" aria-label="Period">${[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']].map(([d, l]) => html`<option value="${d}" ${s.auditDays === d ? raw('selected') : ''}>${l}</option>`)}</select>
          <button type="button" data-action="loadAudit" class="btn btn-ghost btn-icon btn-sm" aria-label="Refresh audit">${icon('refresh')}</button>
        </div>
      </div>
      ${auditBody}
    </div>`;

    let pipeline = '';
    if (isLaravel) {
      const dc = s.dc;
      pipeline = html`<div class="card lg:col-span-3">
        <div class="card-header"><div><h2 class="card-title">Deploy pipeline</h2><p class="card-subtitle">Structured Deployer options. Saving regenerates <code>deploy.php</code> from Cipi's template.</p></div></div>
        ${s.dcUnsupported
          ? html`<p class="text-muted">Needs API 1.14+ / Cipi 5.0.3+ and the <code>apps-deploy-config</code> ability.</p>`
          : !dc
            ? skeleton('w-full', 'h-20')
            : html`<form data-submit="saveDeployConfig" class="space-y-4">
                <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
                  ${[['migrate', 'migrate', 'Run migrations'], ['optimize', 'optimize', 'Cache config & routes'], ['storageLink', 'storage:link', 'Public storage link'], ['queueRestart', 'queue:restart', 'Reload workers'], ['horizonTerminate', 'horizon:terminate', 'Restart Horizon'], ['predeploySnapshot', 'DB snapshot', 'Dump before migrating']].map(([prop, t, text]) => html`<label class="check-card"><input type="checkbox" data-model="dc.${prop}" ${dc[prop] ? raw('checked') : ''}><span><span class="check-card-title font-mono text-xs">${t}</span><span class="check-card-text">${text}</span></span></label>`)}
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div><label for="dc-keep">Releases to keep</label><input id="dc-keep" type="number" data-model="dc.keepReleases" value="${dc.keepReleases}" min="1" max="20">${fieldError(s.errors, 'dcKeep')}</div>
                  <div class="md:col-span-2"><label for="dc-node">Asset build</label><input id="dc-node" type="text" data-model="dc.nodeBuild" value="${dc.nodeBuild}" placeholder="npm ci && npm run build — empty to skip" class="font-mono" maxlength="200">${fieldError(s.errors, 'dcNodeBuild')}</div>
                </div>
                <div><label for="dc-extra">Extra Artisan commands <span class="text-subtle font-normal">(one per line, after migrations)</span></label><textarea id="dc-extra" data-model="dc.extraArtisan" rows="3" class="font-mono" placeholder="scout:sync-index-settings">${dc.extraArtisan}</textarea></div>
                <div class="flex justify-end"><button type="submit" class="btn btn-primary"><span>Save pipeline</span></button></div>
              </form>`}
      </div>`;
    }

    return html`<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">${actions}${audit}${pipeline}</div>`;
  }

  auditLogModal() {
    const l = this.state.auditLog;
    const rec = this.state.audit[l.index] || {};
    return modal({
      title: `Deploy log — release ${rec.release ?? '?'}`,
      subtitle: `${String(rec.event || 'deploy').replace(/^./, (c) => c.toUpperCase())}${rec.ts ? ' · ' + formatDate(rec.ts) : ''}${rec.origin ? ' · ' + rec.origin : ''}`,
      close: 'closeAuditLog',
      size: 'lg',
      body: html`<div class="modal-body space-y-3">
        ${l.loading
          ? skeleton('w-full', 'h-40')
          : l.missing
            ? alert('info', html`This deploy is older than the last 2000 lines of the deploy log. On the server: <code>cipi deploy ${this.appName} --log=5000</code>.`, 'Not in the part of the log the app reads')
            : html`<p class="text-xs text-muted">From the start banner of this deploy to the post-deploy steps, cipi.yml apply and healthcheck verdict that followed it.</p>${terminal(l.lines, { title: 'deploy.log', tall: true, autoScroll: false })}`}
      </div>`,
      footer: html`<button type="button" class="btn btn-secondary" data-action="closeAuditLog">Close</button>`,
    });
  }

  // ── cipi.yml ────────────────────────────────────────────────────────

  ymlView(a) {
    const s = this.state;
    if (s.ymlUnsupported === 'ability') {
      return alert('warn', html`The tab needs the <code>yml-view</code> ability, and <code>yml-manage</code> to apply the file and turn auto-apply on or off. Existing tokens do not get them automatically: recreate the token from <a href="#/connections" class="text-link">Connections</a>.`, 'This token cannot read cipi.yml');
    }
    if (s.ymlUnsupported === 'server') {
      return alert('warn', html`Requires Cipi 5.6.4+ and cipi/api 1.35+ — run <code>cipi self-update &amp;&amp; cipi api update</code> on the server, then give the token <code>yml-view</code> and <code>yml-manage</code>. Until then: <code>cipi yml plan ${a.app}</code> and <code>cipi yml apply ${a.app}</code> over SSH.${s.ymlUnsupportedDetail ? html`<p class="mt-2">The server said: <code>${s.ymlUnsupportedDetail}</code></p>` : ''}`, 'cipi.yml needs a newer server');
    }
    const y = s.yml;
    if (!y) return html`<div class="card">${skeleton('w-full', 'h-24')}</div>`;
    const changes = y.changes.length;
    const [badge, state] = !y.file ? ['badge-gray', 'No file'] : y.valid === false ? ['badge-red', 'Invalid'] : y.blockers.length ? ['badge-red', 'Blocked'] : y.in_sync === true ? ['badge-green', 'In sync'] : ['badge-amber', `${changes} ${plural('change', changes)} to apply`];
    const canApply = this.ymlCanApply();
    const isNode = appKind(a) === 'node';
    const nodeExtra = isNode ? ', and Node mode, version, build and start command' : '';
    const env = y.env || a.env;
    const files = AppEnv.ymlFiles(env);
    const list = (items, mono = false) => html`<ul class="mt-1 space-y-1 list-disc ${mono ? 'font-mono text-xs' : ''}">${items.map((i) => html`<li>${i}</li>`)}</ul>`;

    return html`
      ${s.ymlLastApply ? html`<div class="space-y-3 mb-4">${ymlResult(s.ymlLastApply)}</div>` : ''}
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div class="card lg:col-span-2">
          <div class="card-header">
            <div><h2 class="card-title flex items-center gap-2">${icon('document')} cipi.yml</h2><p class="card-subtitle">The server settings the repository asks for — aliases, PHP, limits, workers, the deploy branch and recipe, crons, backups — compared with what this server has now.</p></div>
            <div class="flex items-center gap-2"><span class="badge ${badge}">${state}</span><button type="button" data-action="loadYml" class="btn btn-ghost btn-icon btn-sm" aria-label="Refresh plan">${icon('refresh')}</button></div>
          </div>
          <dl class="kv mb-4">
            <dt>Environment</dt><dd>${envBadge(env)} <span class="text-xs text-muted">· reads <code>${files[0]}</code> first, then <code>${files[1]}</code></span></dd>
            <dt>File</dt><dd>${y.file ? html`<span class="font-mono text-xs">${y.file}</span>` : html`<span class="text-muted">No cipi.yml in the current release</span>`}</dd>
            ${y.file ? html`<dt>Valid</dt><dd>${y.valid === false ? 'No — see the errors below' : 'Yes'}</dd>` : ''}
          </dl>
          ${!y.file
            ? html`<p class="text-sm text-muted">Commit a <code>cipi.yml</code> — or a <code>${files[0]}</code> for this environment only — at the root of the repository and deploy. To start from what this server already has, run <code>cipi yml generate ${a.app} &gt; cipi.yml</code> on the server.</p>`
            : html`<div class="space-y-3">
                ${y.valid === false ? alert('danger', list(y.errors, true), 'cipi.yml is not valid — fix it in the repository and deploy') : ''}
                ${y.blockers.length ? alert('danger', list(y.blockers), 'Apply is blocked until these are resolved') : ''}
                ${y.warnings.length ? alert('warn', list(y.warnings), 'Warnings') : ''}
              </div>
              ${y.valid !== false
                ? html`<div class="mt-4"><p class="stat-label mb-2">Plan</p>
                    ${y.in_sync === true
                      ? html`<p class="text-sm text-success flex items-center gap-2">${icon('check-circle')} In sync — the server already matches cipi.yml.</p>`
                      : !y.changes.length
                        ? html`<p class="text-sm text-muted">No changes to list.</p>`
                        : html`<ul>${y.changes.map((c) => html`<li class="list-row"><span class="text-sm min-w-0 flex-1 break-words">${c.summary}</span>${c.kind ? html`<span class="badge badge-mono">${c.kind}</span>` : ''}</li>`)}</ul>`}
                  </div>`
                : ''}
              ${y.notes.length ? html`<ul class="mt-4 space-y-1 text-xs text-muted">${y.notes.map((n) => html`<li class="whitespace-pre-wrap">${n}</li>`)}</ul>` : ''}`}
          <div class="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t">
            <p class="text-xs text-subtle">${canApply ? html`Runs <code>cipi yml apply ${a.app}</code> on the server.` : !y.file ? 'Nothing to apply without a cipi.yml.' : y.valid === false ? 'Fix the errors before applying.' : y.blockers.length ? 'Resolve the blockers before applying.' : 'Nothing to apply.'}</p>
            <button type="button" data-action="applyYml" class="btn btn-primary" ${!canApply ? raw('disabled') : ''}>${icon('play')} Apply now</button>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Auto-apply</h2><p class="card-subtitle">Apply cipi.yml after every successful deploy — from the CLI, the panel or the Git webhook.</p></div><span class="badge ${y.auto ? 'badge-green' : 'badge-gray'}">${y.auto ? 'On' : 'Off'}</span></div>
          <p class="text-sm text-muted mb-4">While it is on, anyone who can commit to the repository can change this app's aliases, PHP settings, limits, workers, deploy branch and recipe, scheduled commands, databases and backup schedule${nodeExtra}.</p>
          ${y.auto && s.ymlSudoers === false ? alert('warn', html`The sudo rule that lets webhook deploys apply the file is missing — run <code>cipi yml auto ${a.app} on</code> on the server.`, null, 'mb-4') : ''}
          ${y.auto
            ? html`<button type="button" data-action="setYmlAuto" data-args="[false]" data-confirm="Turn off auto-apply for ${a.app}? Deploys keep the server settings as they are; cipi.yml is applied only when you apply it." class="btn btn-secondary">Turn off</button>`
            : html`<button type="button" data-action="setYmlAuto" data-args="[true]" data-confirm="Turn on auto-apply for ${a.app}? cipi.yml will be applied after every successful deploy: anyone who can commit to the repository can then change this app's aliases, PHP settings, limits, workers, deploy branch and recipe, scheduled commands, databases and backup schedule${nodeExtra}." class="btn btn-primary">Turn on</button>`}
        </div>
      </div>`;
  }

  // ── .env ────────────────────────────────────────────────────────────

  envView() {
    const s = this.state;
    if (s.envUnsupported) return html`<div class="card"><p class="text-muted">.env editing needs API 1.14+ / Cipi 5.0.3+ and the <code>apps-env</code> ability.</p></div>`;
    if (!s.envLoaded) return html`<div class="card">${skeleton('w-full', 'h-40')}</div>`;
    const { set, unset } = this.envDiff();
    const changes = Object.keys(set).length + unset.length;
    const filter = String(s.envFilter || '').toLowerCase();
    return html`<div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Environment</h2><p class="card-subtitle"><code>shared/.env</code> — changes apply on the next deploy or <code>config:cache</code>.</p></div>
        <div class="flex items-center gap-2">
          <div class="search-input">${icon('search')}<input type="search" data-model="envFilter" data-live="input" value="${s.envFilter}" placeholder="Filter keys…" class="input-sm" aria-label="Filter variables"></div>
          <button type="button" data-action="loadEnv" class="btn btn-ghost btn-icon btn-sm" aria-label="Reload">${icon('refresh')}</button>
        </div>
      </div>
      <div class="space-y-2 max-h-panel overflow-y-auto pr-1" data-keep="env">
        ${s.envRows.length
          ? s.envRows.map((row, i) => {
              if (filter && !row.key.toLowerCase().includes(filter)) return '';
              const isNew = !(row.key in s.envOriginal);
              const changed = !isNew && s.envOriginal[row.key] !== row.value;
              const sensitive = isSensitiveKey(row.key);
              const shown = !sensitive || s.envReveal[row.key];
              return html`<div class="env-row ${isNew ? 'is-new' : changed ? 'is-changed' : ''}">
                <input type="text" value="${row.key}" class="font-mono input-sm" readonly tabindex="-1" aria-label="Key">
                <div class="relative">
                  <input type="${shown ? 'text' : 'password'}" id="env-${i}" data-model="envRows.${i}.value" data-live="input" value="${row.value}" class="font-mono input-sm" autocomplete="off" spellcheck="false" aria-label="Value of ${row.key}" style="${sensitive ? 'padding-right:2.25rem' : ''}">
                  ${sensitive ? html`<button type="button" class="absolute text-subtle" style="right:.5rem;top:50%;transform:translateY(-50%)" data-action="toggleReveal" data-arg="${row.key}" aria-label="${shown ? 'Hide value' : 'Show value'}">${icon(shown ? 'eye-off' : 'eye')}</button>` : ''}
                </div>
                <button type="button" data-action="removeEnvRow" data-arg="${i}" class="btn btn-ghost btn-icon btn-sm danger" aria-label="Remove ${row.key}">${icon('trash')}</button>
              </div>`;
            })
          : html`<p class="text-muted">The file is empty.</p>`}
      </div>
      <form data-submit="addEnvRow" class="env-row mt-4 pt-4 border-t">
        <input type="text" data-model="envNewKey" value="${s.envNewKey}" class="font-mono input-sm" placeholder="NEW_KEY" autocomplete="off" aria-label="New key">
        <input type="text" data-model="envNewValue" value="${s.envNewValue}" class="font-mono input-sm" placeholder="value" autocomplete="off" aria-label="New value">
        <button type="submit" class="btn btn-secondary btn-sm">${icon('plus')} Add</button>
      </form>
      ${fieldError(s.errors, 'envNewKey')}
      <div class="flex flex-wrap items-center justify-between gap-3 mt-4">
        <p class="text-xs ${changes ? 'text-accent' : 'text-subtle'}">${changes ? `${changes} unsaved ${plural('change', changes)}` : `${s.envRows.length} variables · sensitive values are hidden`}</p>
        <div class="btn-group">${changes ? html`<button type="button" data-action="resetEnv" class="btn btn-ghost">Discard</button>` : ''}<button type="button" data-action="saveEnv" class="btn btn-primary"><span>Save .env</span></button></div>
      </div>
    </div>`;
  }

  authJsonView() {
    const s = this.state;
    return html`<div class="card max-w-3xl">
      <div class="card-header">
        <div><h2 class="card-title">Composer auth.json</h2><p class="card-subtitle">Credentials for private Composer repositories (Nova, Spark, Satis…), shared across releases. Not the same as HTTP basic auth.</p></div>
        ${s.authJsonLoaded ? html`<span class="badge ${s.authJsonExists ? 'badge-green' : 'badge-gray'}">${s.authJsonExists ? 'shared/auth.json' : 'Not created'}</span>` : ''}
      </div>
      ${s.authJsonUnsupported
        ? html`<p class="text-muted">Needs API 1.14+ and the <code>apps-auth</code> ability.</p>`
        : !s.authJsonLoaded
          ? skeleton('w-full', 'h-40')
          : html`<textarea id="authjson" data-model="authJson" rows="14" class="font-mono text-sm" spellcheck="false" aria-label="auth.json">${s.authJson}</textarea>
              ${fieldError(s.errors, 'authJson')}
              <div class="flex flex-wrap items-center justify-between gap-2 mt-3">
                <p class="text-xs text-subtle">${s.authJsonExists ? 'Saving replaces the whole file.' : 'Edit the template, then create the file.'}</p>
                <div class="btn-group">${s.authJsonExists ? html`<button type="button" data-action="deleteAuthJson" data-confirm="Delete shared/auth.json for this app?" class="btn btn-ghost danger">Delete</button>` : ''}<button type="button" data-action="saveAuthJson" class="btn btn-primary"><span>${s.authJsonExists ? 'Save' : 'Create auth.json'}</span></button></div>
              </div>`}
    </div>`;
  }

  presetList(kind) {
    const s = this.state;
    const presets = Presets.get(this.app.settings, kind);
    const editing = s.presetEditing === kind;
    const custom = Presets.isCustom(this.app.settings, kind);
    return html`<div class="mb-4">
      <div class="flex flex-wrap items-center gap-1.5">
        ${presets.length
          ? presets.map((p) => editing
              ? html`<span class="preset-chip"><span class="font-mono">${p}</span><button type="button" data-action="removePreset" data-args="${JSON.stringify([kind, p])}" class="preset-chip-remove" title="Remove ${p} from the list">${icon('x')}</button></span>`
              : html`<button type="button" data-action="usePreset" data-args="${JSON.stringify([kind, p])}" class="btn btn-secondary btn-xs font-mono">${p}</button>`)
          : html`<span class="text-xs text-muted">No saved commands.${!editing ? ' Add the ones you run.' : ''}</span>`}
        <button type="button" data-action="editPresets" data-arg="${kind}" class="btn btn-ghost btn-xs">${editing ? html`${icon('check')} Done` : html`${icon('pencil')} Edit list`}</button>
      </div>
      ${editing
        ? html`<div class="preset-editor">
            <form data-submit="addPreset" data-arg="${kind}" class="input-group">
              <span class="input-addon">${kind === 'artisan' ? 'php artisan' : '$'}</span>
              <input type="text" data-model="presetDraft" value="${s.presetDraft}" class="font-mono flex-1" maxlength="200" placeholder="${kind === 'artisan' ? 'horizon:terminate' : 'composer show --outdated'}" autocomplete="off">
              <button type="submit" class="btn btn-secondary">${icon('plus')} Save command</button>
            </form>
            ${fieldError(s.errors, 'presetDraft')}
            <p class="field-hint">One list for every app. Leave the box empty to save what is in the input below.
              ${custom ? html`<button type="button" data-action="resetPresets" data-arg="${kind}" data-confirm="Restore the default list? The commands you added are removed and the ones you removed come back." data-confirm-label="Restore defaults" class="text-link">Restore the defaults</button>` : ''}</p>
          </div>`
        : ''}
    </div>`;
  }

  artisanView() {
    const s = this.state;
    return html`<div class="card max-w-3xl">
      <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('terminal')} Artisan</h2><p class="card-subtitle">Runs as the app user in the current release. Interactive commands like <code>tinker</code> are refused.</p></div></div>
      ${this.presetList('artisan')}
      <form data-submit="runArtisan">
        <div class="input-group"><span class="input-addon">php artisan</span><input type="text" id="artisan-command" data-model="artisanCommand" value="${s.artisanCommand}" class="font-mono flex-1" placeholder="migrate --force" autocomplete="off" spellcheck="false" aria-label="Artisan command"><button type="submit" class="btn btn-primary">${icon('play')} Run</button></div>
        ${fieldError(s.errors, 'artisanCommand')}
      </form>
    </div>`;
  }

  runView(a) {
    const s = this.state;
    return html`<div class="card max-w-3xl">
      <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('code')} Commands</h2><p class="card-subtitle">Whitelisted, non-interactive commands in <code>/home/${a.app}</code> — composer, npm, git, file tools.</p></div></div>
      ${s.runUnsupported
        ? html`<p class="text-muted">Needs API 1.14+ / Cipi 5.0.3+ and the <code>apps-run</code> ability.</p>`
        : html`${this.presetList('run')}
            <form data-submit="runAppCommand">
              <div class="input-group"><span class="input-addon">$</span><input type="text" id="run-command" data-model="runCommand" value="${s.runCommand}" class="font-mono flex-1" placeholder="composer install --no-dev --no-interaction" autocomplete="off" spellcheck="false" aria-label="Command"><button type="submit" class="btn btn-primary">${icon('play')} Run</button></div>
              ${fieldError(s.errors, 'runCommand')}
            </form>
            ${s.runLoaded && s.runAllowed.length
              ? html`<details class="mt-4 text-sm" data-keep="run-allowed"><summary class="cursor-pointer text-muted">Allowed programs (${s.runAllowed.length})</summary>
                  <div class="flex flex-wrap gap-1 mt-3">${s.runAllowed.map((c) => html`<span class="badge badge-mono">${c}</span>`)}</div>
                  ${s.runNotes.length ? html`<ul class="mt-3 space-y-1 text-xs text-muted list-disc">${s.runNotes.map((n) => html`<li>${n}</li>`)}</ul>` : ''}</details>`
              : ''}`}
    </div>`;
  }

  accessView() {
    const s = this.state;
    const b = s.basicAuth;
    return html`<div class="card max-w-xl">
      <div class="card-header"><div><h2 class="card-title flex items-center gap-2">${icon('key')} HTTP basic auth</h2><p class="card-subtitle">Put a password in front of the whole site — staging, previews, launches.</p></div>${b ? html`<span class="badge ${b.enabled ? 'badge-green' : 'badge-gray'}">${b.enabled ? 'Enabled' : 'Off'}</span>` : ''}</div>
      ${!b
        ? skeleton('w-full', 'h-20')
        : b.enabled
          ? html`<p class="text-sm text-muted mb-4">Users: <span class="font-mono text-strong">${(b.users || []).join(', ') || '—'}</span></p>
              ${s.generatedPassword ? html`<div class="card p-4 mb-4" style="border-color: var(--accent-line);"><p class="text-xs text-muted mb-1">Generated password — shown once</p>${secret('Password', s.generatedPassword)}</div>` : ''}
              <button type="button" data-action="disableBasicAuth" data-confirm="Remove the password prompt from this site?" class="btn btn-danger">Disable basic auth</button>`
          : html`<form data-submit="enableBasicAuth" class="space-y-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><label for="ba-user">Username</label><input id="ba-user" type="text" data-model="basicAuthUser" value="${s.basicAuthUser}" autocomplete="off">${fieldError(s.errors, 'basicAuthUser')}</div>
                <div><label for="ba-pass">Password</label><input id="ba-pass" type="password" data-model="basicAuthPassword" value="${s.basicAuthPassword}" placeholder="Leave empty to generate" autocomplete="new-password">${fieldError(s.errors, 'basicAuthPassword')}</div>
              </div>
              <button type="submit" class="btn btn-primary"><span>Enable basic auth</span></button>
            </form>`}
    </div>`;
  }

  deleteModal() {
    return modal({
      title: 'Delete app',
      close: 'cancelDelete',
      form: 'deleteApp',
      body: html`<div class="modal-body space-y-4">
        ${alert('danger', html`Deleting <strong>${this.appName}</strong> removes its Linux user and home, vhost, PHP pool or Node process, workers and database.`, 'This cannot be undone')}
        <div><label for="delete-confirm">Type <code>${this.appName}</code> to confirm</label><input id="delete-confirm" type="text" data-model="deleteConfirmation" value="${this.state.deleteConfirmation}" autocomplete="off" autofocus>${fieldError(this.state.errors, 'deleteConfirmation')}</div>
      </div>`,
      footer: html`<button type="button" data-action="cancelDelete" class="btn btn-secondary">Cancel</button><button type="submit" class="btn btn-danger-solid">${icon('trash')} Delete app</button>`,
    });
  }
}

function activeIn(status) {
  return ['running', 'queued'].includes(status && status.state);
}

/** `ability` when the token lacks the ability, `server` when the API or Cipi is too old. */
function ymlReason(e) {
  if (e.status === 403 && !String(e.message).includes('IP not allowed')) return 'ability';
  if ([404, 405, 501].includes(e.status)) return 'server';
  if (e.status === 503 && !e.isConnection) return 'server';
  return null;
}
