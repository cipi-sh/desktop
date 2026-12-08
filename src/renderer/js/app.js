// The window: sidebar, header and the page in view, with a hash router.

import { html, cls } from './lib/html.js';
import { invoke, on, bridge } from './bridge.js';
import { Component, registry } from './component.js';
import { JobManager } from './jobs.js';
import { icon, logo, dot, notify } from './ui.js';
import { setTimezone } from './lib/format.js';
import { DashboardPage } from './pages/dashboard.js';
import { ConnectionsPage } from './pages/connections.js';
import { AppsPage } from './pages/apps.js';
import { AppDetailPage } from './pages/app-detail.js';
import { DatabasesPage } from './pages/databases.js';
import { ServerPage } from './pages/server.js';
import { SettingsPage } from './pages/settings.js';
import { IntegrationsPage, connectorCall } from './pages/integrations.js';
import { InfrastructurePage } from './pages/infrastructure.js';
import { LocalPage } from './pages/local.js';
import { GitPage } from './pages/git.js';
import { Updates } from './updates.js';

class App {
  constructor() {
    this.servers = [];
    this.settings = {};
    this.info = {};
    this.page = null;
    this.route = { name: '', params: {}, query: {} };
    this.jobs = new JobManager(this);
    this.providers = [];
  }

  /** The connectors with an account: the sidebar's Infrastructure. */
  async loadConnectedProviders() {
    try {
      const [accounts, catalog] = await Promise.all([invoke('connectors:accounts'), connectorCall('connectors:catalog')]);
      const keys = [...new Set((accounts || []).map((a) => a.connector))];
      this.providers = keys.map((key) => (catalog || []).find((c) => c.key === key)).filter(Boolean);
    } catch {
      this.providers = [];
    }
    if (this.sidebar) this.sidebar.queueRender();
  }

  async boot() {
    const [servers, settings, info] = await Promise.all([invoke('servers:list'), invoke('settings:get'), invoke('app:info').catch(() => ({}))]);
    this.servers = servers || [];
    this.settings = settings || {};
    this.info = info || {};
    setTimezone(this.settings.timezone);
    this.applyTheme(this.settings.theme, false);

    document.getElementById('app').innerHTML = String(html`
      <div class="cipi-gui-shell">
        <aside class="cipi-gui-sidebar" aria-label="Main navigation">
          <div class="sidebar-inner">
            <div class="sidebar-brand app-drag">
              <a href="#/dashboard" class="flex items-center gap-3 text-strong">${logo()}<span class="brand-name">cipi</span></a>
              <span class="brand-tag ml-auto">desktop</span>
            </div>
            <div id="nav" class="flex-1 overflow-y-auto"></div>
            <div class="sidebar-footer">
              <span>Cipi ${this.info.version || ''}${bridge.preview ? ' · preview' : ''}</span>
              <button type="button" id="update-pill" class="update-pill" hidden title="Show the update">${icon('download', 'h-3 w-3')} Update</button>
              <a href="https://cipi.sh/docs" target="_blank" rel="noopener" class="text-subtle">Docs ↗</a>
            </div>
          </div>
        </aside>
        <div class="app-column">
          <header class="cipi-gui-header app-drag" id="header"></header>
          <div id="update-bar"></div>
          <div class="app-scroll" id="scroll"><main id="main" class="cipi-gui-main"></main></div>
        </div>
      </div>`);

    this.sidebar = new Sidebar(this);
    this.sidebar.attach(document.getElementById('nav'));
    this.loadConnectedProviders();
    this.header = new Header(this);
    this.header.attach(document.getElementById('header'));
    this.jobs.mount(document.getElementById('overlay-root'));
    this.updates = new Updates(this);
    this.updates.attach(document.getElementById('update-bar'));
    this.updates.start();
    document.getElementById('update-pill').addEventListener('click', () => this.updates.show());
    this.jobs.onChange(() => this.header.queueRender());

    on('servers-changed', (servers) => {
      this.servers = servers || [];
      this.sidebar.queueRender();
      this.header.queueRender();
      if (this.page && this.page.onServersChanged) this.page.onServersChanged();
    });
    on('navigate', (route) => this.navigate(route));
    on('command', (command) => this.command(command));
    on('system-theme', () => this.settings.theme === 'system' && this.applyTheme('system', false));
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => this.settings.theme === 'system' && this.applyTheme('system', false));

    window.addEventListener('hashchange', () => this.route_());
    document.addEventListener('click', (e) => this.globalClick(e), true);
    document.addEventListener('keydown', (e) => this.globalKey(e));

    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      history.replaceState(null, '', this.servers.length ? '#/dashboard' : '#/connections');
    }
    this.route_();
  }

  // ── Routing ─────────────────────────────────────────────────────────

  parse(hash) {
    const [pathPart, queryPart = ''] = String(hash || '').replace(/^#/, '').split('?');
    const parts = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
    const query = Object.fromEntries(new URLSearchParams(queryPart));
    const [a, b, c] = parts;
    if (a === 'apps' && b && c) return { name: 'app', params: { serverId: Number(b), app: c }, query };
    if (a === 'apps') return { name: 'apps', params: {}, query };
    if (a === 'databases') return { name: 'databases', params: {}, query };
    if (a === 'servers' && b) return { name: 'server', params: { serverId: Number(b) }, query };
    if (a === 'server') return { name: 'server', params: { serverId: null }, query };
    if (a === 'connections') return { name: 'connections', params: {}, query };
    if (a === 'integrations') return { name: 'integrations', params: {}, query };
    if (a === 'local') return { name: 'local', params: {}, query };
    if (a === 'git') return { name: 'git', params: {}, query };
    if (a === 'infrastructure' && b) return { name: 'infrastructure', params: { connector: b, account: c || '' }, query };
    if (a === 'settings') return { name: 'settings', params: {}, query };
    return { name: 'dashboard', params: {}, query };
  }

  route_() {
    const route = this.parse(location.hash);
    this.route = route;
    const Page = { dashboard: DashboardPage, apps: AppsPage, app: AppDetailPage, databases: DatabasesPage, server: ServerPage, connections: ConnectionsPage, settings: SettingsPage, integrations: IntegrationsPage, infrastructure: InfrastructurePage, local: LocalPage, git: GitPage }[route.name];
    if (this.page) this.page.destroy();
    const main = document.getElementById('main');
    main.innerHTML = '';
    const host = document.createElement('div');
    main.appendChild(host);
    document.getElementById('scroll').scrollTop = 0;
    this.page = new Page(this, route.params, route.query);
    this.page.attach(host);
    if (this.page.init) this.page.init();
    this.sidebar.queueRender();
    this.header.queueRender();
    document.title = this.page.title ? this.page.title() + ' — Cipi' : 'Cipi';
  }

  navigate(hash) {
    if (!hash) return;
    if (location.hash === hash) this.route_();
    else location.hash = hash;
  }

  /** Change the query of the page in view without reloading it (tabs, filters). */
  setQuery(patch) {
    const [path] = location.hash.split('?');
    const query = new URLSearchParams(location.hash.split('?')[1] || '');
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || v === '' || v === false) query.delete(k);
      else query.set(k, String(v));
    }
    const qs = query.toString();
    history.replaceState(null, '', path + (qs ? '?' + qs : ''));
    this.route.query = Object.fromEntries(query);
    if (this.page && this.page.title) document.title = this.page.title() + ' — Cipi';
    this.sidebar.queueRender();
  }

  // ── Servers ─────────────────────────────────────────────────────────

  server(id) {
    return this.servers.find((s) => s.id === Number(id)) || null;
  }

  serverName(id) {
    const s = this.server(id);
    return s ? s.name : '';
  }

  activeServers() {
    return this.servers.filter((s) => s.is_active);
  }

  get fleet() {
    return this.settings.fleetView !== false;
  }

  /** The server in view when fleet view is off (and the default elsewhere). */
  currentServer() {
    const active = this.activeServers();
    return active.find((s) => s.id === Number(this.settings.currentServerId)) || active[0] || null;
  }

  async setCurrentServer(id) {
    await this.updateSettings({ currentServerId: Number(id) });
    this.sidebar.queueRender();
    this.header.queueRender();
  }

  async reloadServers() {
    this.servers = await invoke('servers:list');
    this.sidebar.queueRender();
    this.header.queueRender();
  }

  async updateSettings(patch) {
    this.settings = await invoke('settings:set', patch);
    setTimezone(this.settings.timezone);
    return this.settings;
  }

  // ── Theme ───────────────────────────────────────────────────────────

  resolvedTheme(theme = this.settings.theme) {
    if (theme === 'light' || theme === 'dark') return theme;
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  applyTheme(theme, persist = true) {
    document.documentElement.setAttribute('data-theme', this.resolvedTheme(theme));
    try {
      if (theme === 'light' || theme === 'dark') localStorage.setItem('cipi-theme', theme);
      else localStorage.removeItem('cipi-theme');
    } catch {
      // private mode
    }
    if (persist) {
      this.updateSettings({ theme });
      invoke('theme:set', { theme }).catch(() => {});
    }
  }

  toggleTheme() {
    this.applyTheme(this.resolvedTheme() === 'dark' ? 'light' : 'dark');
    this.header.queueRender();
  }

  // ── Menu commands, global keys ──────────────────────────────────────

  async command(command) {
    if (command === 'refresh') return this.page && this.page.refresh ? this.page.refresh() : this.route_();
    if (command === 'toggle-theme') return this.toggleTheme();
    if (command === 'back') return history.back();
    if (command === 'forward') return history.forward();
    if (command === 'link-site') {
      if (this.route.name !== 'local') this.navigate('#/local?link=1');
      else if (this.page.openLink) this.page.openLink();
      return;
    }
    if (command === 'new-app') {
      if (this.route.name !== 'apps') this.navigate('#/apps?create=1');
      else this.page.openCreate();
      return;
    }
    if (command === 'add-server') {
      if (this.route.name !== 'connections') this.navigate('#/connections?add=1');
      else this.page.openAdd();
      return;
    }
    if (command === 'focus-search') {
      const input = document.querySelector('#main input[type="search"]');
      if (input) input.focus();
      return;
    }
    if (command === 'export-connections') {
      if (await invoke('dialog:export-connections')) notify.success('Connections exported. API tokens are not in the file.');
      return;
    }
    if (command === 'import-connections') {
      const result = await invoke('dialog:import-connections');
      if (!result) return;
      if (result.error) notify.error(result.error);
      else notify.success(`${result.added} ${result.added === 1 ? 'connection' : 'connections'} imported — paste each API token under Connections to enable them.`);
      await this.reloadServers();
      if (this.route.name === 'connections') this.route_();
    }
  }

  globalClick(e) {
    const toggle = e.target.closest('[data-dropdown]');
    const openMenus = document.querySelectorAll('.dropdown-menu:not([hidden])');
    if (toggle) {
      const menu = toggle.closest('.dropdown').querySelector('.dropdown-menu');
      for (const m of openMenus) if (m !== menu) m.hidden = true;
      if (menu) menu.hidden = !menu.hidden;
      e.preventDefault();
      return;
    }
    for (const m of openMenus) if (!m.contains(e.target)) m.hidden = true;
  }

  globalKey(e) {
    if (e.key !== 'Escape') return;
    const menus = document.querySelectorAll('.dropdown-menu:not([hidden])');
    if (menus.length) {
      menus.forEach((m) => (m.hidden = true));
      return;
    }
    if (document.querySelector('#confirm-root > *')) return;
    const overlays = [...document.querySelectorAll('[data-escape]')].filter((el) => el.dataset.escape);
    const top = overlays[overlays.length - 1];
    if (!top) return;
    const owner = registry.get(top.closest('[data-component]')?.dataset.component);
    if (owner) {
      e.preventDefault();
      owner.invoke(top.dataset.escape, []);
    }
  }

  jobFinished(job) {
    if (this.page && this.page !== job.owner && this.page.onAnyJobFinished) this.page.onAnyJobFinished(job);
  }
}

// ── Sidebar ───────────────────────────────────────────────────────────

class Sidebar extends Component {
  link(href, iconName, label, active, extra = {}) {
    return html`<a href="${href}" class="${cls('nav-link', { active })}" title="${extra.title || ''}" ${active ? 'aria-current="page"' : ''}>
      ${icon(iconName)}<span class="truncate">${label}</span>
      ${extra.dot ? html`<span class="dot ${extra.dot} nav-dot"></span>` : ''}
      ${extra.meta ? html`<span class="nav-meta truncate">${extra.meta}</span>` : ''}
    </a>`;
  }

  view() {
    const app = this.app;
    const r = app.route;
    const servers = app.activeServers();
    const onServer = r.name === 'server';
    const current = app.currentServer();
    const out = [];
    if (app.fleet) {
      out.push(html`<p class="nav-section">Fleet</p>`);
      out.push(this.link('#/dashboard', 'dashboard', 'Dashboard', r.name === 'dashboard'));
      out.push(this.link('#/apps', 'apps', 'Apps', r.name === 'apps' || r.name === 'app'));
      out.push(this.link('#/databases', 'database', 'Databases', r.name === 'databases'));
      if (servers.length) {
        out.push(html`<p class="nav-section">${servers.length === 1 ? 'Server' : 'Servers'}</p>`);
        if (app.settings.serverNav !== 'picker') {
          const pageServer = app.page && app.page.serverId;
          for (const s of servers) {
            out.push(this.link(`#/servers/${s.id}`, 'server', s.name, onServer && pageServer === s.id, { title: s.host, dot: s.last_error ? 'dot-red' : 'dot-green' }));
          }
        } else {
          out.push(this.link(`#/servers/${current.id}`, 'server', 'Server', onServer, { meta: current.name }));
        }
      }
    } else {
      out.push(html`<p class="nav-section">Overview</p>`);
      out.push(this.link('#/dashboard', 'dashboard', 'Dashboard', r.name === 'dashboard'));
      out.push(html`<p class="nav-section">Current server</p>`);
      out.push(this.link('#/apps', 'apps', 'Apps', r.name === 'apps' || r.name === 'app'));
      out.push(this.link('#/databases', 'database', 'Databases', r.name === 'databases'));
      if (current) out.push(this.link(`#/servers/${current.id}`, 'server', 'Server', onServer));
    }
    out.push(html`<p class="nav-section">This Mac</p>`);
    out.push(this.link('#/local', 'laptop', 'Local', r.name === 'local'));
    out.push(this.link('#/git', 'branch', 'Git', r.name === 'git'));
    if (app.providers.length) {
      out.push(html`<p class="nav-section">Infrastructure</p>`);
      for (const p of app.providers) out.push(this.link(`#/infrastructure/${p.key}`, 'cloud', p.label, r.name === 'infrastructure' && app.page && app.page.connector === p.key));
    }
    out.push(html`<p class="nav-section">App</p>`);
    // One entry for what the app is connected to: servers, and the integrations under it.
    out.push(this.link('#/connections', 'servers', 'Connections', r.name === 'connections' || r.name === 'integrations', { meta: String(app.servers.length || '') }));
    if (r.name === 'connections' || r.name === 'integrations') {
      out.push(html`<div class="nav-sub">
        ${this.link('#/connections', 'server', 'Servers', r.name === 'connections')}
        ${this.link('#/integrations', 'puzzle', 'Integrations', r.name === 'integrations')}
      </div>`);
    }
    out.push(this.link('#/settings', 'settings', 'Settings', r.name === 'settings'));
    return html`<nav class="px-3 pb-4">${out}</nav>`;
  }
}

// ── Header ────────────────────────────────────────────────────────────

class Header extends Component {
  back() {
    history.back();
  }

  forward() {
    history.forward();
  }

  toggleTheme() {
    this.app.toggleTheme();
  }

  switchServer(id) {
    this.app.setCurrentServer(Number(id)).then(() => this.app.route_());
  }

  showJob(key) {
    const job = this.app.jobs.jobs.find((j) => j.key === Number(key));
    if (job) this.app.jobs.show(job);
  }

  view() {
    const app = this.app;
    const running = app.jobs.running();
    const recent = app.jobs.jobs.slice(0, 8);
    const current = app.currentServer();
    const servers = app.activeServers();
    return html`
      <div class="flex items-center gap-2 min-w-0">
        <div class="header-nav">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="back" title="Back (⌘[)">${icon('arrow-left')}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="forward" title="Forward (⌘])" style="transform: scaleX(-1)">${icon('arrow-left')}</button>
        </div>
        ${!app.fleet && current
          ? html`<div class="dropdown">
              <button type="button" class="server-switch-btn" data-dropdown>${dot(current.last_error ? 'dot-red' : 'dot-green')}<span class="truncate">${current.name}</span><span class="text-xs text-subtle truncate">${current.host}</span>${icon('chevron-up-down', 'h-3.5 w-3.5 text-subtle')}</button>
              <div class="dropdown-menu left server-switch-menu" hidden>
                ${servers.map((s) => html`<button type="button" class="${cls('server-switch-item', { current: s.id === current.id })}" data-action="switchServer" data-arg="${s.id}">${dot(s.last_error ? 'dot-red' : 'dot-green')}<span class="flex-1 min-w-0"><span class="block font-medium truncate">${s.name}</span><span class="block text-2xs text-subtle truncate">${s.host}</span></span>${s.id === current.id ? icon('check', 'h-4 w-4 text-accent') : ''}</button>`)}
                <div class="dropdown-divider"></div>
                <a href="#/connections" class="dropdown-item">${icon('servers')} Manage connections</a>
              </div>
            </div>`
          : ''}
      </div>
      <div class="flex items-center gap-2">
        <div class="dropdown">
          <button type="button" class="theme-toggle jobs-btn" data-dropdown title="Activity">${running.length ? html`<span class="spinner" style="width:.85rem;height:.85rem;border-width:1.5px"></span>` : icon('bolt')}${running.length ? html`<span class="jobs-count">${running.length}</span>` : ''}</button>
          <div class="dropdown-menu jobs-menu" hidden>
            <p class="dropdown-label">Activity</p>
            ${recent.length
              ? recent.map((j) => html`<button type="button" class="jobs-item" data-action="showJob" data-arg="${j.key}">
                  ${j.running ? html`<span class="spinner" style="width:.8rem;height:.8rem;border-width:1.5px"></span>` : j.status === 'completed' ? icon('check-circle', 'h-4 w-4 text-success') : icon('x-circle', 'h-4 w-4 text-danger')}
                  <span class="flex-1 min-w-0"><span class="block text-sm text-strong truncate">${j.label}</span><span class="block text-2xs text-subtle truncate">${j.serverName}${j.type ? ' · ' + j.type : ''}</span></span>
                </button>`)
              : html`<p class="px-3 py-2 text-sm text-muted">No jobs yet. Deploys, creates and installs show up here.</p>`}
          </div>
        </div>
        <button type="button" class="theme-toggle" data-action="toggleTheme" title="Toggle light / dark (⇧⌘L)">
          <span class="theme-icon-sun">${icon('sun')}</span><span class="theme-icon-moon">${icon('moon')}</span>
        </button>
      </div>`;
  }
}

const app = new App();
window.cipiApp = app;
app.boot().catch((e) => {
  console.error(e);
  document.getElementById('app').innerHTML = `<div class="auth-shell"><div class="card auth-card"><p class="alert-title">Cipi could not start</p><p class="text-sm text-muted mt-2">${String(e && e.message || e).replace(/</g, '&lt;')}</p></div></div>`;
});
