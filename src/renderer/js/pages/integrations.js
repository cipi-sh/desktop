import { Component } from '../component.js';
import { html } from '../lib/html.js';
import { invoke, openExternal } from '../bridge.js';
import { icon, pageHeader, alert, modal, notify, confirmDialog, segmented, dot, empty } from '../ui.js';
import { field, readValues } from '../lib/fields.js';
import { ago } from '../lib/format.js';

/** The groups of the Integrations page, in cipi/gui's order. */
export const CATEGORIES = {
  cloud: 'Clouds and servers',
  dns: 'Domains and DNS',
  storage: 'Object storage',
  email: 'Email',
  monitoring: 'Monitoring',
  security: 'Security',
};

/** Unwraps {ok, result} / {ok: false, error} of the connector channels. */
export async function connectorCall(channel, args) {
  const answer = await invoke(channel, args);
  if (answer && answer.ok === false) throw new Error((answer.error && answer.error.message) || 'The connector failed.');
  return answer && 'result' in answer ? answer.result : answer;
}

/**
 * Integrations — the providers the app can drive (the connectors of
 * cipi/gui), with their accounts: credentials checked with the provider
 * before they are saved, kept in the Keychain.
 */
export class IntegrationsPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = { loading: true, missing: '', catalog: [], accounts: [], group: query.group || 'all', form: null, errors: null };
  }

  title() {
    return 'Integrations';
  }

  async init() {
    const status = await invoke('connectors:status').catch(() => ({ missing: 'cipid is not answering.' }));
    if (status.missing) return this.setState({ loading: false, missing: status.missing });
    try {
      const [catalog, accounts] = await Promise.all([connectorCall('connectors:catalog'), invoke('connectors:accounts')]);
      this.setState({ loading: false, catalog: catalog || [], accounts: accounts || [] });
    } catch (e) {
      this.setState({ loading: false, missing: e.message });
    }
  }

  refresh() {
    return this.init();
  }

  setGroup(group) {
    this.setState({ group });
    this.app.setQuery({ group: group === 'all' ? null : group });
  }

  connector(key) {
    return this.state.catalog.find((c) => c.key === key);
  }

  add(key) {
    this.setState({ form: { id: '', connector: key, name: this.connector(key)?.label || key, values: {} }, errors: null });
  }

  edit(id) {
    const a = this.state.accounts.find((x) => x.id === id);
    if (a) this.setState({ form: { id: a.id, connector: a.connector, name: a.name, values: { ...(a.values || {}) } }, errors: null });
  }

  closeForm() {
    this.setState({ form: null, errors: null });
  }

  async save() {
    const f = this.state.form;
    const def = this.connector(f.connector);
    const credentials = readValues(this.root, 'cred', def.fields || []);
    const name = this.root.querySelector('#account-name')?.value || f.name;
    try {
      await connectorCall('connectors:save', { id: f.id, connector: f.connector, name, credentials });
      notify.success(`${def.label}: account saved and checked.`);
      this.setState({ form: null });
      await this.refreshAccounts();
    } catch (e) {
      this.setState({ form: { ...f, name, values: { ...f.values, ...credentials } }, errors: e.message });
    }
  }

  async verify(id) {
    try {
      const a = await connectorCall('connectors:verify', { id });
      if (a.healthy) notify.success(a.status || 'Credentials work.');
      else notify.error(a.status);
    } catch (e) {
      notify.error(e.message);
    }
    await this.refreshAccounts();
  }

  async remove(id) {
    const a = this.state.accounts.find((x) => x.id === id);
    if (!a || !(await confirmDialog(`Remove the account “${a.name}”?`, { label: 'Remove', danger: true, detail: 'Its credentials are deleted from the Keychain. Nothing changes at the provider.' }))) return;
    await connectorCall('connectors:remove', { id });
    notify.success('Account removed.');
    await this.refreshAccounts();
  }

  async refreshAccounts() {
    const accounts = await invoke('connectors:accounts');
    this.setState({ accounts: accounts || [] });
    this.app.loadConnectedProviders?.();
  }

  docs(url) {
    openExternal(url);
  }

  inGroup(c, group) {
    return group === 'all' || c.category === group || Object.keys(c.also_in || {}).includes(group);
  }

  view() {
    const s = this.state;
    const header = pageHeader({
      eyebrow: 'Connections',
      title: 'Integrations',
      subtitle: 'The providers around your servers — clouds, DNS, storage, email, monitoring, security. Credentials are checked with the provider, then kept in your Keychain.',
    });
    if (s.loading) return html`${header}<div class="card card-body text-sm text-muted">Loading the connectors…</div>`;
    if (s.missing) return html`${header}${alert('warn', s.missing, 'The connectors are not available')}`;

    const counts = { all: s.catalog.length };
    for (const key of Object.keys(CATEGORIES)) counts[key] = s.catalog.filter((c) => this.inGroup(c, key)).length;
    const list = s.catalog.filter((c) => this.inGroup(c, s.group));

    return html`${header}
      <div class="mb-4">${segmented([{ value: 'all', label: 'All', count: counts.all }, ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label, count: counts[value] }))], s.group, 'setGroup', 'Group')}</div>
      ${list.length ? html`<div class="provider-grid">${list.map((c) => this.card(c))}</div>` : empty('puzzle', 'No provider in this group')}
      ${s.form ? this.formModal() : ''}`;
  }

  card(c) {
    const accounts = this.state.accounts.filter((a) => a.connector === c.key);
    const extra = (c.also_in || {})[this.state.group];
    return html`<div class="card card-body provider-card">
      <div class="flex items-start gap-3">
        <span class="provider-badge">${c.short || c.label.slice(0, 2)}</span>
        <div class="min-w-0 flex-1">
          <h3 class="font-semibold text-strong">${c.label}</h3>
          <p class="text-xs text-muted mt-0.5">${extra || c.description}</p>
        </div>
      </div>
      ${accounts.length
        ? html`<div>${accounts.map((a) => html`<div class="account-row">
            ${dot(a.healthy ? 'dot-green' : 'dot-red')}
            <a href="#/infrastructure/${c.key}/${a.id}" class="font-medium text-strong truncate">${a.name}</a>
            <span class="text-2xs text-subtle truncate flex-1" title="${a.status}">${a.status}${a.checked_at ? ' · ' + ago(a.checked_at, true) : ''}</span>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="verify" data-arg="${a.id}" title="Check again">${icon('refresh')}</button>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="edit" data-arg="${a.id}" title="Edit">${icon('pencil')}</button>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="remove" data-arg="${a.id}" title="Remove">${icon('trash')}</button>
          </div>`)}</div>`
        : ''}
      <div class="flex items-center gap-2 mt-auto">
        <button type="button" class="btn btn-secondary btn-sm" data-action="add" data-arg="${c.key}">${icon('plus')} ${accounts.length ? 'Another account' : 'Add account'}</button>
        ${accounts.length ? html`<a href="#/infrastructure/${c.key}" class="btn btn-ghost btn-sm">Open ${icon('arrow-right')}</a>` : ''}
      </div>
    </div>`;
  }

  formModal() {
    const f = this.state.form;
    const c = this.connector(f.connector);
    return modal({
      title: f.id ? `Edit ${c.label} account` : `Add a ${c.label} account`,
      subtitle: 'Checked with the provider before it is saved.',
      close: 'closeForm',
      persistent: true,
      form: 'save',
      size: 'lg',
      body: html`<div class="modal-body space-y-4">
        ${this.state.errors ? alert('danger', this.state.errors) : ''}
        <div><label for="account-name">Name</label><input id="account-name" type="text" value="${f.name}" autocomplete="off" autofocus></div>
        ${(c.fields || []).map((fd) => field(fd, f.values, { prefix: 'cred', keepsSecret: !!f.id }))}
        ${(c.instructions || []).length
          ? html`<div class="card card-body text-xs space-y-1.5"><p class="font-semibold text-strong">Where to make the credentials</p>${c.instructions.map((line) => html`<p class="text-muted">${line}</p>`)}</div>`
          : ''}
        <div class="flex gap-3 text-xs">
          ${c.guide ? html`<button type="button" class="text-link" data-action="docs" data-arg="${c.guide}">Step by step on cipi.sh ↗</button>` : ''}
          ${c.docs ? html`<button type="button" class="text-link" data-action="docs" data-arg="${c.docs}">${c.label} documentation ↗</button>` : ''}
        </div>
      </div>`,
      footer: html`<button type="button" class="btn btn-ghost" data-action="closeForm">Cancel</button><button type="submit" class="btn btn-primary">${f.id ? 'Save' : 'Check and save'}</button>`,
    });
  }
}
