import { Component } from '../component.js';
import { html, cls, raw } from '../lib/html.js';
import { invoke, bridge } from '../bridge.js';
import { icon, pageHeader, alert, notify } from '../ui.js';
import { zones, timezone, formatDate, zoneAbbreviation } from '../lib/format.js';
import { Presets } from '../lib/cipi.js';

/** How the app looks and behaves on this Mac. */
export class SettingsPage extends Component {
  constructor(app) {
    super(app);
    const s = app.settings;
    this.state = {
      timezone: s.timezone || '',
      jobPollMs: String(s.jobPollMs || 1500),
      httpTimeout: String(s.httpTimeout || 30),
      httpDiskTimeout: String(s.httpDiskTimeout || 180),
    };
  }

  title() {
    return 'Settings';
  }

  async set(patch, message = 'Saved.') {
    await this.app.updateSettings(patch);
    this.app.sidebar.queueRender();
    this.app.header.queueRender();
    this.queueRender();
    if (message) notify.success(message);
  }

  setTheme(theme) {
    this.app.applyTheme(theme);
    this.app.header.queueRender();
    this.queueRender();
  }

  setFleet(value) {
    return this.set({ fleetView: value === '1' }, value === '1' ? 'Fleet view on — every server in one list.' : 'Fleet view off — pick the server from the header.');
  }

  setServerNav(value) {
    return this.set({ serverNav: value === 'picker' ? 'picker' : 'sidebar' });
  }

  setNotify(on) {
    return this.set({ notifyJobs: !!on }, on ? 'You are notified when a job ends in the background.' : 'Job notifications off.');
  }

  setAutoUpdate(on) {
    return this.set({ autoUpdate: !!on }, on ? 'Cipi looks for a new version at launch and every few hours.' : 'Automatic checks off — use Check for updates.');
  }

  checkUpdates() {
    return this.app.updates.check(true);
  }

  /** Called by the updater when a check ends. */
  onUpdates() {
    this.queueRender();
  }

  updatesCard() {
    const s = this.app.settings;
    const u = this.app.updates ? this.app.updates.state : {};
    const version = this.app.info.version || '—';
    let status;
    if (u.checking) status = 'Checking…';
    else if (u.available) status = html`<strong class="text-strong">Cipi ${u.version} is available.</strong> <button type="button" class="text-link" data-action="showUpdate">Show</button>`;
    else if (u.error) status = html`<span style="color: var(--danger)">The last check failed: ${u.error}</span>`;
    else if (u.configured === false) status = bridge.preview ? 'The browser preview does not update itself.' : 'This build was made without the update key (a development build): it does not update itself.';
    else if (u.checkedAt) status = `Up to date — checked ${formatDate(u.checkedAt, 'H:i')}.`;
    else status = 'Not checked yet in this session.';
    return html`<div class="card">
      <div class="card-header"><div><h2 class="card-title">Updates</h2><p class="card-subtitle">New versions come from the releases of cipi-sh/desktop, signed: Cipi checks the signature before it installs, and always asks first.</p></div></div>
      <p class="text-sm mb-3">Version <span class="font-mono">${version}</span> · ${status}</p>
      <label class="check"><input type="checkbox" data-change="setAutoUpdate" ${s.autoUpdate !== false ? raw('checked') : ''}> Check for updates automatically</label>
      <p class="field-hint">At launch and every six hours. A new version shows a bar under the header; nothing is downloaded until you choose Install.</p>
      <div class="mt-3"><button type="button" data-action="checkUpdates" class="btn btn-secondary btn-sm">${icon('refresh')} Check for updates</button></div>
    </div>`;
  }

  showUpdate() {
    this.app.updates.show();
  }

  async testNotification() {
    const shown = await invoke('notify', { title: 'Cipi', body: 'Notifications work. Jobs that end in the background show up like this.', force: true });
    if (!shown) notify.info('macOS did not show it: allow notifications for Cipi in System Settings → Notifications.');
  }

  saveTimezone() {
    return this.set({ timezone: this.state.timezone }, 'Time zone saved.');
  }

  saveNetwork() {
    const poll = Math.max(500, Math.min(10000, parseInt(this.state.jobPollMs, 10) || 1500));
    const t = Math.max(5, Math.min(300, parseInt(this.state.httpTimeout, 10) || 30));
    const d = Math.max(t, Math.min(1800, parseInt(this.state.httpDiskTimeout, 10) || 180));
    this.setState({ jobPollMs: String(poll), httpTimeout: String(t), httpDiskTimeout: String(d) });
    return this.set({ jobPollMs: poll, httpTimeout: t, httpDiskTimeout: d });
  }

  resetPresets() {
    return this.set({ presets: { artisan: null, run: null } }, 'The one-click commands are back to the defaults.');
  }

  view() {
    const s = this.app.settings;
    const info = this.app.info;
    const theme = s.theme || 'system';
    const customPresets = Presets.isCustom(s, 'artisan') || Presets.isCustom(s, 'run');
    const option = (value, label, current) => html`<option value="${value}" ${value === current ? raw('selected') : ''}>${label}</option>`;

    return html`
      ${pageHeader({ title: 'Settings', subtitle: 'How Cipi looks and behaves on this Mac. Connections live under Connections.' })}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Appearance</h2><p class="card-subtitle">Follow macOS, or keep one look. ⇧⌘L toggles it.</p></div></div>
          <div class="segmented">${[['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => html`<button type="button" class="${cls('segmented-item', { active: theme === v })}" data-action="setTheme" data-arg="${v}">${l}</button>`)}</div>
        </div>

        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Time zone</h2><p class="card-subtitle">Every time the app shows — deploy audits, last runs — follows it. Now: ${formatDate(new Date(), 'H:i')} ${zoneAbbreviation()}.</p></div></div>
          <form data-submit="saveTimezone" class="flex items-end gap-2">
            <div class="flex-1"><label for="tz">Time zone</label>
              <select id="tz" data-model="timezone">${option('', `This Mac (${Intl.DateTimeFormat().resolvedOptions().timeZone})`, this.state.timezone)}${zones().map((z) => option(z, z, this.state.timezone))}</select></div>
            <button type="submit" class="btn btn-primary"><span>Save</span></button>
          </form>
        </div>

        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Fleet view</h2><p class="card-subtitle">Apps and Databases of every server in one list, or one server at a time with a switcher in the header.</p></div></div>
          <div class="space-y-2">
            <label class="check-card"><input type="radio" name="fleet" value="1" data-change="setFleet" ${s.fleetView !== false ? raw('checked') : ''}><span><span class="check-card-title">Every server in one list</span><span class="check-card-text">A server column and a filter on Apps and Databases.</span></span></label>
            <label class="check-card"><input type="radio" name="fleet" value="0" data-change="setFleet" ${s.fleetView === false ? raw('checked') : ''}><span><span class="check-card-title">One server at a time</span><span class="check-card-text">Pick it from the switcher in the header.</span></span></label>
          </div>
          ${s.fleetView !== false
            ? html`<div class="mt-4"><label for="server-nav">Servers in the sidebar</label><select id="server-nav" data-change="setServerNav">${option('sidebar', 'One entry per server', s.serverNav)}${option('picker', 'One entry, with a picker on the Server page', s.serverNav)}</select></div>`
            : ''}
        </div>

        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Notifications</h2><p class="card-subtitle">When a deploy, a create or an install ends while Cipi is in the background, macOS tells you. The Dock icon counts the jobs still running.</p></div></div>
          <label class="check"><input type="checkbox" data-change="setNotify" ${s.notifyJobs !== false ? raw('checked') : ''}> Notify me when a job ends</label>
          <div class="mt-3"><button type="button" data-action="testNotification" class="btn btn-secondary btn-sm">${icon('info')} Send a test notification</button></div>
        </div>

        ${this.updatesCard()}

        <div class="card">
          <div class="card-header"><div><h2 class="card-title">Network</h2><p class="card-subtitle">How long a request may take, and how often a running job is asked for its state.</p></div></div>
          <form data-submit="saveNetwork" class="space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label for="poll">Job polling (ms)</label><input id="poll" type="number" min="500" max="10000" data-model="jobPollMs" value="${this.state.jobPollMs}"></div>
              <div><label for="timeout">Request timeout (s)</label><input id="timeout" type="number" min="5" max="300" data-model="httpTimeout" value="${this.state.httpTimeout}"></div>
              <div><label for="disk-timeout">Disk & backups (s)</label><input id="disk-timeout" type="number" min="5" max="1800" data-model="httpDiskTimeout" value="${this.state.httpDiskTimeout}"></div>
            </div>
            <p class="field-hint">Disk usage and stored backup runs are measured on request on the server, so they get a longer timeout.</p>
            <div class="flex justify-end"><button type="submit" class="btn btn-primary"><span>Save</span></button></div>
          </form>
        </div>

        <div class="card">
          <div class="card-header"><div><h2 class="card-title">One-click commands</h2><p class="card-subtitle">The saved commands above the Artisan and Commands tabs of every app. Edit them from those tabs.</p></div></div>
          <p class="text-sm text-muted mb-3">${customPresets ? 'You changed the lists.' : 'The default lists are in use.'}</p>
          <button type="button" data-action="resetPresets" class="btn btn-secondary btn-sm" ${!customPresets ? raw('disabled') : ''} data-confirm="Restore both lists to the defaults?">Restore the defaults</button>
        </div>

        <div class="card lg:col-span-2">
          <div class="card-header"><div><h2 class="card-title">About</h2></div></div>
          <dl class="kv">
            <dt>Cipi for Mac</dt><dd>${info.version || '—'}${bridge.preview ? ' (browser preview)' : ''}</dd>
            <dt>Shell</dt><dd>${info.shell || '—'}${info.arch ? ' · ' + info.arch : ''}</dd>
            <dt>Background service</dt><dd>cipid ${(info.daemon && info.daemon.version) || info.version || '—'}</dd>
            <dt>Written for</dt><dd>Cipi REST API 1.39 — older servers work, each missing section says what it needs.</dd>
            <dt>API tokens</dt><dd>${info.encryption === 'keychain' || s.encryption === 'keychain' ? 'In the macOS Keychain, shared with cipi-cli' : 'Kept in memory (browser preview)'}; never shown to the interface.</dd>
            ${info.dataPath ? html`<dt>Data</dt><dd class="font-mono text-xs">${info.dataPath}</dd>` : ''}
          </dl>
          <p class="field-hint mt-4">Cipi is CLI-first: everything here can be done with <code>cipi</code> over SSH, and removing this app leaves every server untouched.</p>
        </div>
      </div>`;
  }
}
