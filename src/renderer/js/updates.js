// Updates of Cipi for Mac, seen from the window. The Rust side (updater.rs)
// asks the release feed and installs; this side asks at launch and every few
// hours (unless Settings → Updates says not to), shows a bar under the header
// when a version is out — with what is new in it — and follows the download.
// Nothing is installed without a yes in the native dialog that Install opens.

import { html, raw } from './lib/html.js';
import { notesHtml } from './lib/markdown.js';
import { invoke, on, bridge } from './bridge.js';
import { Component } from './component.js';
import { icon, notify } from './ui.js';

const FIRST_CHECK_MS = 20 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

/** The update bar, and the state Settings → Updates reads. */
export class Updates extends Component {
  constructor(app) {
    super(app);
    this.state = {
      configured: null,
      available: false,
      version: null,
      current: null,
      notes: '',
      checkedAt: null,
      checking: false,
      error: null,
      dismissed: null,
      expanded: false,
      progress: null,
    };
  }

  start() {
    this.offs = [
      on('update:available', (info) => this.found(info)),
      on('update:progress', (p) => this.setState({ progress: p })),
    ];
    if (bridge.preview && !this.app.info.updatesInPreview) return;
    const auto = () => this.app.settings.autoUpdate !== false && this.check(false);
    this.later(auto, FIRST_CHECK_MS);
    this.timer = setInterval(auto, EVERY_MS);
  }

  later(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  found(info) {
    if (!info || !info.available) return;
    this.setState({
      configured: true, available: true, version: info.version, current: info.current,
      notes: info.notes || '', checkedAt: new Date(), error: null,
    });
    this.syncPill();
  }

  /** interactive: from Settings — the answer is a native dialog, an update found is offered at once. */
  async check(interactive) {
    this.setState({ checking: true, error: null });
    try {
      const r = (await invoke('update:check', { interactive })) || {};
      this.setState({ configured: !!r.configured, current: r.current || this.app.info.version || null, checkedAt: new Date() });
      if (r.available) this.found(r);
      else this.setState({ available: false, version: null, notes: '' });
      this.syncPill();
      if (this.app.page && this.app.page.onUpdates) this.app.page.onUpdates();
      return r;
    } catch (e) {
      this.setState({ error: String((e && e.message) || e), checkedAt: new Date() });
      if (interactive && bridge.preview) notify.error(this.state.error);
      return null;
    } finally {
      this.setState({ checking: false });
    }
  }

  async install() {
    try {
      const r = await invoke('update:install');
      if (r && r.installed === false) this.setState({ progress: null });
    } catch (e) {
      this.setState({ progress: { stage: 'failed', error: String((e && e.message) || e) } });
    }
  }

  dismiss() {
    this.setState({ dismissed: this.state.version, expanded: false });
    this.syncPill();
  }

  show() {
    this.setState({ dismissed: null });
    this.syncPill();
  }

  /** The "Update" pill of the sidebar footer: there while a closed bar has an update to offer. */
  syncPill() {
    const pill = document.getElementById('update-pill');
    if (pill) pill.hidden = !this.waiting;
  }

  toggleNotes() {
    this.setState({ expanded: !this.state.expanded });
  }

  /** An update is out and its bar was closed: the sidebar footer offers it again. */
  get waiting() {
    return this.state.available && this.state.dismissed === this.state.version;
  }

  view() {
    const s = this.state;
    const p = s.progress;
    if (p && p.stage !== 'failed') {
      const pct = p.total ? Math.round((p.downloaded / p.total) * 100) : null;
      const label = { downloading: `Downloading Cipi ${p.version || s.version || ''}${pct !== null ? ` — ${pct}%` : '…'}`, installing: 'Installing…', restarting: 'Restarting…' }[p.stage] || 'Updating…';
      return html`<div class="update-bar" role="status">
        ${icon('download', 'h-4 w-4 shrink-0')}
        <span class="text-sm text-strong">${label}</span>
        <div class="progress-bar flex-1" style="max-width: 18rem"><div class="progress-fill" style="width: ${p.stage === 'downloading' ? pct || 0 : 100}%"></div></div>
      </div>`;
    }
    if (p && p.stage === 'failed') {
      return html`<div class="update-bar update-bar-error" role="alert">
        ${icon('x-circle', 'h-4 w-4 shrink-0')}
        <span class="text-sm flex-1 min-w-0 truncate">The update was not installed: ${p.error || 'unknown error'}.</span>
        <button type="button" class="btn btn-ghost btn-sm" data-action="install">Try again</button>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="clearProgress" aria-label="Close">${icon('x')}</button>
      </div>`;
    }
    if (!s.available || s.dismissed === s.version) return '';
    return html`<div class="update-bar" role="status">
      <div class="update-bar-row">
        ${icon('download', 'h-4 w-4 shrink-0 text-accent')}
        <span class="text-sm flex-1 min-w-0"><strong class="text-strong">Cipi ${s.version} is available.</strong> <span class="text-muted">You have ${s.current || this.app.info.version || 'an older version'}.</span></span>
        ${s.notes ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="toggleNotes">${s.expanded ? 'Hide' : 'What’s new'}</button>` : ''}
        <button type="button" class="btn btn-primary btn-sm" data-action="install" title="Asks before it downloads anything">Install and restart…</button>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="dismiss" aria-label="Later" title="Later">${icon('x')}</button>
      </div>
      ${s.expanded ? html`<div class="update-notes">${raw(notesHtml(s.notes))}</div>` : ''}
    </div>`;
  }

  clearProgress() {
    this.setState({ progress: null });
  }

  destroy() {
    clearInterval(this.timer);
    for (const off of this.offs || []) off();
    super.destroy();
  }
}
