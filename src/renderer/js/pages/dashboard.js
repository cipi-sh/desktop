import { Component } from '../component.js';
import { html } from '../lib/html.js';
import { many } from '../bridge.js';
import { icon, pageHeader, empty, alert, copyable, dot, skeleton, progress, logo } from '../ui.js';
import { formatDate, zoneAbbreviation, number } from '../lib/format.js';
import { versionCompare } from '../lib/cipi.js';

/** Live status of every connected server (GET /api/status on all of them at once). */
export class DashboardPage extends Component {
  constructor(app) {
    super(app);
    this.state = { statuses: {}, loaded: false, checkedAt: null };
  }

  title() {
    return 'Dashboard';
  }

  init() {
    this.load();
    this.every(60000, () => this.load(true));
  }

  refresh() {
    return this.load();
  }

  onServersChanged() {
    this.queueRender();
  }

  async load(quiet = false) {
    const servers = this.app.activeServers();
    if (!servers.length) return this.setState({ loaded: true });
    if (!quiet) this.setState({ loading: true });
    const results = await many(servers.map((s) => s.id), '/status');
    const statuses = {};
    for (const s of servers) {
      const r = results[s.id] || { data: null, error: 'No response' };
      statuses[s.id] = { status: r.data && typeof r.data === 'object' ? r.data : null, error: r.data ? null : r.error };
    }
    this.setState({ statuses, loaded: true, loading: false, checkedAt: formatDate(new Date(), 'H:i:s') + ' ' + zoneAbbreviation() });
  }

  disk(status) {
    const d = (status && status.resources && status.resources.disk) || {};
    let percent = d.usage_percent !== undefined && !Number.isNaN(Number(d.usage_percent)) ? Number(d.usage_percent) : null;
    let used = String(d.used ?? '');
    let total = String(d.total ?? '');
    const m = (used === '' || total === '') && d.display ? String(d.display).match(/^(\S+)\/(\S+)\s*\((\d+)%\)/) : null;
    if (m) {
      used = used || m[1];
      total = total || m[2];
      if (percent === null) percent = Number(m[3]);
    }
    return { used, total, percent };
  }

  view() {
    const app = this.app;
    const servers = app.activeServers();
    const { statuses, loaded, checkedAt } = this.state;

    if (!app.servers.length) {
      return html`<div class="welcome">
        ${logo(true)}
        <h1 class="page-title">Welcome to Cipi</h1>
        <p class="page-subtitle mt-2">Manage your Cipi servers from your Mac — apps, deploys, domains, databases, runtimes and monitoring — through the Cipi REST API. Tokens stay in your Keychain.</p>
        <div class="card mt-6 text-left">
          <ol class="space-y-3 text-sm text-soft" style="list-style: decimal; padding-left: 1.2rem;">
            <li>On each server, enable the API: <code>cipi api</code></li>
            <li>Create a token: <code>cipi api token create --name=desktop --full-access</code> (API 1.39+), or the ability list shown under Connections.</li>
            <li>Add the server here with its URL and the token.</li>
          </ol>
          <div class="btn-group mt-5">
            <a href="#/connections?add=1" class="btn btn-primary">${icon('plus')} Connect a server</a>
            <a href="https://cipi.sh/docs/api" target="_blank" rel="noopener" class="btn btn-secondary">Read the API guide</a>
          </div>
        </div>
      </div>`;
    }

    const summary = { online: 0, apps: 0, services: 0, up: 0, versions: [] };
    for (const s of servers) {
      const st = statuses[s.id] && statuses[s.id].status;
      if (!st) continue;
      summary.online++;
      summary.apps += Number(st.apps || 0);
      for (const state of Object.values(st.services || {})) {
        summary.services++;
        if (state === 'running') summary.up++;
      }
      if (st.system && st.system.cipi) summary.versions.push(String(st.system.cipi));
    }
    summary.versions = [...new Set(summary.versions)].sort(versionCompare);

    const stat = (label, value, meta) => html`<div class="card"><p class="stat-label">${label}</p>${loaded ? html`<p class="stat-value mt-1">${value}</p><p class="stat-meta">${meta}</p>` : skeleton('w-24', 'h-8', 'mt-2')}</div>`;

    return html`
      ${pageHeader({
        title: 'Dashboard',
        subtitle: servers.length ? 'Live status of every connected Cipi server.' : 'Every connection is disabled — enable one under Connections.',
        actions: html`${checkedAt ? html`<span class="text-xs text-subtle">Updated ${checkedAt}</span>` : ''}
          <button type="button" data-action="refresh" class="btn btn-secondary">${icon('refresh', this.state.loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4')} Refresh</button>`,
      })}
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        ${stat('Servers online', html`${summary.online}<span class="text-muted text-lg"> / ${servers.length}</span>`, servers.length - summary.online > 0 ? `${servers.length - summary.online} unreachable` : 'All reachable')}
        ${stat('Apps', summary.apps, html`<a href="#/apps" class="text-link">across ${summary.online} ${summary.online === 1 ? 'server' : 'servers'}</a>`)}
        ${stat('Services running', html`${summary.up}<span class="text-muted text-lg"> / ${summary.services}</span>`, summary.up < summary.services ? html`<span class="text-danger">Some services are down</span>` : 'nginx, databases, workers, fail2ban')}
        ${stat('Cipi version', summary.versions.length ? summary.versions[summary.versions.length - 1] : '—', summary.versions.length > 1 ? 'Mixed: ' + summary.versions.join(', ') : 'Same on every server')}
      </div>
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">${servers.map((s) => this.serverCard(s))}</div>`;
  }

  serverCard(server) {
    const { loaded } = this.state;
    const entry = this.state.statuses[server.id] || {};
    const status = entry.status;
    const error = entry.error;
    const disk = this.disk(status);
    const res = (status && status.resources) || {};
    const cpu = res.cpu && res.cpu.usage_percent !== undefined ? Math.round(Number(res.cpu.usage_percent)) : null;
    const mem = res.memory || {};
    const memPercent = mem.usage_percent !== undefined ? Math.round(Number(mem.usage_percent)) : null;
    const services = (status && status.services) || {};
    const down = Object.entries(services).filter(([, s]) => s !== 'running').map(([n]) => n);
    const ip = server.ip || (status && status.system && status.system.ip) || null;
    const sys = (status && status.system) || {};

    const badge = !loaded
      ? html`<span class="badge"><span class="spinner" style="width:.6rem;height:.6rem;border-width:1.5px"></span> Checking</span>`
      : error
        ? html`<span class="badge badge-red">Unreachable</span>`
        : down.length
          ? html`<span class="badge badge-amber">${down.length} down</span>`
          : html`<span class="badge badge-green">Healthy</span>`;

    const metric = (label, value, percent, meta = '') => html`<div>
      <div class="metric-row"><span class="stat-label">${label}</span><span class="stat-value-sm tabular-nums">${value ?? '—'}%</span></div>
      ${progress(percent)}${meta ? html`<p class="stat-meta mt-1 tabular-nums">${meta}</p>` : ''}
    </div>`;

    let body;
    if (!loaded) {
      body = html`<div class="server-card-metrics">${['CPU', 'Memory', 'Disk', 'Apps'].map((l) => html`<div><p class="stat-label">${l}</p>${skeleton('w-12', 'h-6', 'mt-1')}</div>`)}</div>`;
    } else if (error) {
      body = html`${alert('danger', error)}<div class="flex gap-2 mt-4"><a href="#/connections" class="btn btn-secondary btn-sm">Check connection</a></div>`;
    } else {
      body = html`<div class="server-card-metrics">
          ${metric('CPU', cpu, cpu)}
          ${metric('Memory', memPercent, memPercent, mem.used_mb !== undefined && mem.total_mb !== undefined ? `${number(mem.used_mb / 1024, 1)} / ${number(mem.total_mb / 1024, 1)} GB` : '')}
          ${metric('Disk', disk.percent, disk.percent, disk.used && disk.total ? `${disk.used} / ${disk.total}` : '')}
          <div>
            <div class="metric-row"><span class="stat-label">Apps</span><span class="stat-value-sm tabular-nums">${status.apps ?? 0}</span></div>
            ${Array.isArray(status.php) && status.php.length ? html`<p class="stat-meta">PHP ${status.php.map((p) => p.version).filter(Boolean).join(' · ')}</p>` : ''}
          </div>
        </div>
        ${Object.keys(services).length
          ? html`<div class="flex flex-wrap gap-1.5 mt-4">${Object.entries(services).map(([name, state]) => html`<span class="badge ${state === 'running' ? 'badge-neutral' : 'badge-red'}" title="${name}: ${state}">${dot(state === 'running' ? 'dot-green' : 'dot-red')}${name}</span>`)}</div>`
          : ''}
        <div class="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t">
          <p class="text-xs text-muted">${sys.os || ''}${sys.cipi ? ' · Cipi ' + sys.cipi : ''}${sys.uptime ? ' · ' + String(sys.uptime).split(',')[0].replace(/^up\s+/, 'up ') : ''}</p>
          <div class="btn-group">
            <a href="#/apps?server=${server.id}" class="btn btn-secondary btn-sm">${icon('apps')} Apps</a>
            <a href="#/servers/${server.id}" class="btn btn-secondary btn-sm">${icon('server')} Manage</a>
          </div>
        </div>`;
    }

    return html`<div class="card card-hover">
      <div class="flex items-start justify-between gap-3 mb-4">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="dot ${!loaded ? '' : error ? 'dot-red' : down.length ? 'dot-amber' : 'dot-green'}"></span>
            <h2 class="text-lg font-semibold truncate"><a href="#/servers/${server.id}" class="text-strong">${server.name}</a></h2>
          </div>
          <p class="text-xs text-muted mt-0.5 truncate">${server.host}${ip ? html` · ${copyable(ip, 'Copy IP', 'font-mono')}` : ''}</p>
        </div>
        ${badge}
      </div>
      ${body}
    </div>`;
  }
}
