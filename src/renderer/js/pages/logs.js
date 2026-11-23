import { Component } from '../component.js';
import { html } from '../lib/html.js';
import { api } from '../bridge.js';
import { icon, alert, terminal, segmented } from '../ui.js';
import { friendlyError } from '../lib/cipi.js';
import { number } from '../lib/format.js';

const LOG_TYPES = ['all', 'nginx', 'php', 'worker', 'deploy', 'laravel'];
const LARAVEL_LOG_PATH = '/shared/storage/logs/';
const LABELS = { all: 'All', php: 'PHP-FPM', nginx: 'Nginx' };

/** An app's logs: nginx, PHP-FPM, Laravel, worker and deploy, paged, with a live mode. */
export class LogViewer extends Component {
  constructor(app, { serverId, appName }) {
    super(app);
    this.serverId = serverId;
    this.appName = appName;
    this.state = { type: 'all', page: 1, perPage: 100, files: [], types: [], warnings: [], hint: null, error: null, loading: true, live: false };
    this.loaded = false;
    this.liveTimer = null;
  }

  afterRender() {
    if (!this.loaded) {
      this.loaded = true;
      this.load();
    }
  }

  setType(type) {
    this.setState({ type, page: 1 });
    return this.load();
  }

  older() {
    this.setState({ page: this.state.page + 1 });
    return this.load();
  }

  newer() {
    if (this.state.page <= 1) return;
    this.setState({ page: this.state.page - 1 });
    return this.load();
  }

  toggleLive(on) {
    this.state.live = !!on;
    this.clear(this.liveTimer);
    this.liveTimer = null;
    if (this.state.live) {
      this.state.page = 1;
      this.liveTimer = this.every(5000, () => this.load(true));
    }
    this.queueRender();
  }

  reload() {
    return this.load();
  }

  async fetch(type) {
    return api(this.serverId).get(`/apps/${this.appName}/logs`, { type, page: this.state.page, per_page: this.state.perPage });
  }

  normalize(files) {
    const out = [];
    for (const file of Array.isArray(files) ? files : []) {
      const lines = (Array.isArray(file.lines) ? file.lines : []).filter((l) => typeof l === 'string' && l !== '');
      if (lines.length) out.push({ ...file, lines });
    }
    return out;
  }

  filter(files, type) {
    return type === 'laravel' ? (files || []).filter((f) => String(f.path || '').includes(LARAVEL_LOG_PATH)) : files || [];
  }

  async load(quiet = false) {
    if (!quiet) this.setState({ loading: true, error: null, hint: null });
    const type = this.state.type;
    try {
      let data = (await this.fetch(type)) || {};
      let files = this.normalize(this.filter(data.files, type));
      let hint = null;
      if (!files.length && type === 'laravel') {
        const fallback = (await this.fetch('all')) || {};
        const laravel = this.normalize(this.filter(fallback.files, 'laravel'));
        if (laravel.length) {
          data = fallback;
          files = laravel;
          hint = 'Loaded Laravel logs from the combined app log snapshot.';
        }
      }
      if (!files.length) {
        hint = type === 'laravel'
          ? `Laravel logs were not returned by the server API. On the server run: cipi self-update && cipi api update, then test \`sudo -u www-data sudo cipi app logs read ${this.appName} --type=laravel --page=1 --per-page=20\``
          : `No log output for filter "${LABELS[type] || type}". On the server test: \`sudo -u www-data sudo cipi app logs read ${this.appName} --type=all --page=1 --per-page=20\``;
      }
      this.setState({ files, types: Array.isArray(data.available_types) ? data.available_types : [], warnings: Array.isArray(data.warnings) ? data.warnings : [], hint, loading: false, error: null });
    } catch (e) {
      this.setState({ files: quiet ? this.state.files : [], loading: false, error: friendlyError(e) });
    }
  }

  options() {
    const t = this.state.types;
    if (t.length) return [...new Set(['all', ...t, this.state.type])];
    return LOG_TYPES;
  }

  view() {
    const s = this.state;
    const files = s.files;
    return html`
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        ${segmented(this.options().map((t) => ({ value: t, label: LABELS[t] || t.charAt(0).toUpperCase() + t.slice(1) })), s.type, 'setType', 'Log type')}
        <div class="flex flex-wrap items-center gap-2">
          <label class="check text-sm"><input type="checkbox" data-change="toggleLive" ${s.live ? 'checked' : ''}> Live (5s) ${s.live ? html`<span class="dot dot-accent dot-pulse"></span>` : ''}</label>
          <div class="btn-group">
            <button type="button" data-action="older" class="btn btn-secondary btn-sm" title="Older lines">← Older</button>
            <span class="text-xs text-muted self-center tabular-nums">Page ${s.page}</span>
            <button type="button" data-action="newer" class="btn btn-secondary btn-sm" ${s.page <= 1 ? 'disabled' : ''} title="Newer lines">Newer →</button>
          </div>
          <button type="button" data-action="reload" class="btn btn-ghost btn-icon btn-sm" aria-label="Reload logs">${icon('refresh', s.loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4')}</button>
        </div>
      </div>
      ${s.error ? alert('danger', s.error, null, 'mb-4') : ''}
      ${s.hint ? alert('info', s.hint, null, 'mb-4') : ''}
      ${s.loading && !files.length
        ? html`<div class="terminal"><div class="terminal-body"><div class="terminal-line dim">Loading logs…</div></div></div>`
        : !files.length
          ? terminal([], { title: `${this.appName} — ${s.type === 'all' ? 'all logs' : s.type}` })
          : html`<div class="space-y-4">${files.map((f) => terminal(f.lines, { title: f.path || "log", subtitle: `${number(f.total_lines || 0)} lines · page ${f.page || 1}/${f.total_pages || 1}`, tall: files.length === 1 }))}</div>`}
      ${s.warnings.length ? alert('warn', s.warnings.map((w) => html`<p>${w}</p>`), 'Warnings', 'mt-4') : ''}`;
  }
}
