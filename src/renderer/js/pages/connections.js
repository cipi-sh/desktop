import { Component } from '../component.js';
import { html, cls } from '../lib/html.js';
import { invoke } from '../bridge.js';
import { icon, pageHeader, empty, alert, copyable, copyButton, terminal, modal, fieldError, notify } from '../ui.js';
import { ago } from '../lib/format.js';
import { TOKEN_ABILITIES, PANEL_API } from '../lib/cipi.js';

/** The Cipi servers this Mac manages: add, edit, rotate tokens, test, disable, remove. */
export class ConnectionsPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = { tests: {}, form: null, errors: {}, deleting: null, saving: false };
    this.openOnInit = query.add === '1';
  }

  title() {
    return 'Connections';
  }

  init() {
    if (this.openOnInit || !this.app.servers.length) {
      this.app.setQuery({ add: null });
      if (this.openOnInit) this.openAdd();
    }
  }

  onServersChanged() {
    this.queueRender();
  }

  openAdd() {
    this.setState({ form: { id: null, name: '', url: '', ip: '', token: '' }, errors: {} });
  }

  openEdit(id) {
    const s = this.app.server(id);
    if (!s) return;
    this.setState({ form: { id: s.id, name: s.name, url: s.url, ip: s.ip || '', token: '' }, errors: {} });
  }

  closeForm() {
    this.setState({ form: null, errors: {} });
  }

  async save() {
    const f = this.state.form;
    const editing = !!f.id;
    const result = await invoke('servers:save', f);
    if (!result.ok) return this.setState({ errors: result.errors || {} });
    await this.app.reloadServers();
    if (!this.app.settings.currentServerId) await this.app.updateSettings({ currentServerId: result.id });
    this.setState({ form: null, errors: {}, tests: { ...this.state.tests, [result.id]: result.test } });
    if (result.test.ok) notify.success(editing ? `Connection "${f.name}" updated.` : `Server "${f.name}" connected.`);
    else notify.error('Saved, but the connection test failed: ' + result.test.message);
  }

  async test(id) {
    const result = await invoke('servers:test', { id: Number(id) });
    this.setState({ tests: { ...this.state.tests, [id]: result } });
    await this.app.reloadServers();
  }

  async testAll() {
    await Promise.all(this.app.servers.filter((s) => s.is_active).map((s) => this.test(s.id)));
  }

  async toggle(id) {
    const s = await invoke('servers:toggle', { id: Number(id) });
    await this.app.reloadServers();
    if (s) notify.info(s.is_active ? `${s.name} enabled.` : `${s.name} disabled — hidden from the lists.`);
  }

  confirmDelete(id) {
    this.setState({ deleting: this.app.server(id) });
  }

  cancelDelete() {
    this.setState({ deleting: null });
  }

  async remove() {
    const s = this.state.deleting;
    if (!s) return;
    await invoke('servers:remove', { id: s.id });
    const tests = { ...this.state.tests };
    delete tests[s.id];
    this.setState({ deleting: null, tests });
    await this.app.reloadServers();
    notify.success(`Connection "${s.name}" removed. Nothing was changed on the server.`);
  }

  exportConnections() {
    return this.app.command('export-connections');
  }

  importConnections() {
    return this.app.command('import-connections');
  }

  view() {
    const servers = this.app.servers;
    const command = 'cipi api token create --name=desktop --abilities=' + TOKEN_ABILITIES.join(',');
    const lastIp = Object.values(this.state.tests).map((t) => t && t.client_ip).find(Boolean);

    return html`
      ${pageHeader({
        title: 'Connections',
        subtitle: html`Cipi servers this Mac manages through the REST API. Tokens are encrypted with a key kept in your ${this.app.settings.encryption === 'keychain' ? 'macOS Keychain' : 'local key store'}.`,
        actions: html`
          ${servers.length > 1 ? html`<button type="button" data-action="testAll" class="btn btn-secondary">${icon('signal')} Test all</button>` : ''}
          <div class="dropdown">
            <button type="button" class="btn btn-secondary btn-icon" data-dropdown aria-label="More">${icon('more')}</button>
            <div class="dropdown-menu" hidden>
              <button type="button" class="dropdown-item" data-action="importConnections">${icon('download')} Import connections…</button>
              <button type="button" class="dropdown-item" data-action="exportConnections">${icon('upload')} Export connections…</button>
            </div>
          </div>
          <button type="button" data-action="openAdd" class="btn btn-primary">${icon('plus')} Add server</button>`,
      })}

      ${servers.length === 0
        ? html`<div class="card">${empty('servers', 'Connect your first server', 'Every Cipi server you manage needs the REST API (cipi api) and a token. This app never stores root credentials — only that token, in your Keychain.', html`<button type="button" data-action="openAdd" class="btn btn-primary">${icon('plus')} Add server</button>`)}</div>`
        : html`<div class="card card-flush"><div class="table-scroll"><table>
            <thead><tr><th>Server</th><th>IP</th><th>Status</th><th>Last contact</th><th>Token</th><th class="text-right">Actions</th></tr></thead>
            <tbody>${servers.map((s) => this.row(s))}</tbody>
          </table></div></div>`}

      <div class="card mt-6">
        <div class="card-header">
          <div>
            <h2 class="card-title">Create a token on the server</h2>
            <p class="card-subtitle">Run this on each Cipi server (as root). It grants the ${TOKEN_ABILITIES.length} abilities the app uses with API ${PANEL_API}. On API 1.39+ <code>cipi api token create --name=desktop --full-access</code> grants them all, and the ones later versions add.</p>
          </div>
          ${copyButton(command, 'Copy command')}
        </div>
        ${terminal(['$ ' + command], { title: 'root@your-server', autoScroll: false, stripPrompt: true })}
        <p class="field-hint">Needs <code>cipi api</code> installed on that server. If the API is restricted with <code>cipi api ip-whitelist</code>, keep this Mac's address on it${lastIp ? html` — it calls from ${copyable(lastIp, 'Copy IP')} right now (<code>cipi api ip-whitelist add ${lastIp}</code>)` : ''}. A laptop changes address with the network it is on: a VPN or an office range in CIDR form works better than single addresses.</p>
      </div>

      ${this.state.form ? this.formModal() : ''}
      ${this.state.deleting
        ? modal({
            title: 'Remove connection',
            close: 'cancelDelete',
            body: html`<div class="modal-body"><p class="text-soft">Remove <strong class="text-strong">${this.state.deleting.name}</strong> from this Mac? The server, its apps and the API token on it are not touched — revoke the token there with <code>cipi api token revoke</code> if you no longer need it.</p></div>`,
            footer: html`<button type="button" data-action="cancelDelete" class="btn btn-secondary">Cancel</button><button type="button" data-action="remove" class="btn btn-danger-solid">Remove</button>`,
          })
        : ''}`;
  }

  row(s) {
    const test = this.state.tests[s.id];
    let status;
    if (!s.is_active) status = html`<span class="badge badge-gray">Disabled</span>`;
    else if (test && !test.ok) status = html`<span class="badge badge-red" title="${test.message}">Failed</span>`;
    else if (test && test.ok) status = html`<span class="badge badge-green">Connected${test.cipi ? ' · Cipi ' + test.cipi : ''}${test.api ? ' · API ' + test.api : ''}</span>`;
    else if (s.last_error) status = html`<span class="badge badge-red" title="${s.last_error}">Error</span>`;
    else status = html`<span class="badge badge-green">Active</span>`;
    const problem = (test && !test.ok && test.message) || (!test && s.is_active && s.last_error);

    return html`<tr class="${cls({ 'opacity-60': !s.is_active })}">
      <td><p class="font-semibold text-strong">${s.name}</p><p class="text-xs text-muted">${s.url}</p></td>
      <td class="font-mono text-xs text-muted">${s.ip ? copyable(s.ip, 'Copy IP') : '—'}</td>
      <td>${status}${problem ? html`<p class="text-xs text-danger mt-1 max-w-xs truncate" title="${problem}">${problem}</p>` : ''}
        ${test && test.ok && test.client_ip ? html`<p class="text-2xs text-subtle mt-1">This Mac calls from <span class="font-mono">${test.client_ip}</span>${test.whitelist_open ? ' · API open to any IP' : ''}</p>` : ''}</td>
      <td class="text-xs text-muted whitespace-nowrap">${s.last_connected_at ? ago(s.last_connected_at) : 'Never'}</td>
      <td class="font-mono text-xs text-subtle">${s.token_hint || 'none'}</td>
      <td><div class="btn-actions">
        <button type="button" data-action="test" data-arg="${s.id}" class="btn btn-ghost btn-sm">Test</button>
        ${s.is_active ? html`<a href="#/servers/${s.id}" class="btn btn-ghost btn-sm">Manage</a>` : ''}
        <div class="dropdown">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-dropdown aria-label="More actions">${icon('more')}</button>
          <div class="dropdown-menu" hidden>
            <button type="button" class="dropdown-item" data-action="openEdit" data-arg="${s.id}">${icon('pencil')} Edit or rotate token</button>
            <button type="button" class="dropdown-item" data-action="toggle" data-arg="${s.id}">${icon('power')} ${s.is_active ? 'Disable' : 'Enable'}</button>
            <div class="dropdown-divider"></div>
            <button type="button" class="dropdown-item danger" data-action="confirmDelete" data-arg="${s.id}">${icon('trash')} Remove connection</button>
          </div>
        </div>
      </div></td>
    </tr>`;
  }

  formModal() {
    const f = this.state.form;
    const e = this.state.errors;
    return modal({
      title: f.id ? 'Edit connection' : 'Add server',
      subtitle: f.id ? 'Leave the token empty to keep the current one.' : 'The token is tested right after saving.',
      close: 'closeForm',
      persistent: true,
      form: 'save',
      body: html`<div class="modal-body space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="server-name">Name</label>
            <input id="server-name" type="text" data-model="form.name" value="${f.name}" placeholder="production" autocomplete="off" autofocus>
            ${fieldError(e, 'name')}
          </div>
          <div>
            <label for="server-ip">Server IP <span class="text-subtle font-normal">(optional)</span></label>
            <input id="server-ip" type="text" data-model="form.ip" value="${f.ip}" placeholder="Detected automatically" autocomplete="off">
            <p class="field-hint">Shown in the lists; read from the server when empty.</p>
            ${fieldError(e, 'ip')}
          </div>
        </div>
        <div>
          <label for="server-url">API URL</label>
          <input id="server-url" type="url" data-model="form.url" value="${f.url}" placeholder="https://vps.example.com" autocomplete="off">
          <p class="field-hint">The host that serves <code>cipi api</code> — the app calls <code>{url}/api/…</code>.</p>
          ${fieldError(e, 'url')}
        </div>
        <div>
          <label for="server-token">API token</label>
          <input id="server-token" type="password" data-model="form.token" value="${f.token}" placeholder="${f.id ? 'Unchanged' : 'Paste the token from cipi api token create'}" autocomplete="new-password">
          ${fieldError(e, 'token')}
        </div>
      </div>`,
      footer: html`<button type="button" data-action="closeForm" class="btn btn-secondary">Cancel</button>
        <button type="submit" class="btn btn-primary"><span>${f.id ? 'Save changes' : 'Add & test'}</span></button>`,
    });
  }
}
