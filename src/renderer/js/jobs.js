// Async jobs (deploys, creates, installs…): started by a page, polled here,
// shown in an overlay that can be sent to the background — the GUI's
// ManagesAsyncJobs trait and job-overlay partial. Jobs outlive the page that
// started them; when one ends with the window in the background, macOS shows
// a notification, and the Dock badge counts the jobs still running.

import { Component } from './component.js';
import { html } from './lib/html.js';
import { Jobs, friendlyError } from './lib/cipi.js';
import { api, invoke } from './bridge.js';
import { icon, alert, terminal, secret, notify } from './ui.js';
import { pluralCount } from './lib/format.js';

let seq = 0;

export class JobManager {
  constructor(app) {
    this.app = app;
    this.jobs = [];
    this.overlay = new JobOverlay(app, this);
    this.listeners = new Set();
  }

  mount(el) {
    this.overlay.attach(el);
  }

  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  changed() {
    this.overlay.queueRender();
    for (const cb of this.listeners) cb();
    invoke('badge', { count: this.running().length }).catch(() => {});
  }

  running() {
    return this.jobs.filter((j) => j.running);
  }

  /**
   * Send the request and follow the job it returns.
   * @param {{ serverId: number, label: string, request: () => Promise<any>, owner?: object, background?: boolean }} opts
   * @returns {Promise<object|false>} the job, false when the request itself failed
   */
  async start({ serverId, label, request, owner = null, background = false }) {
    let response;
    try {
      response = await request(api(serverId));
    } catch (e) {
      const message = friendlyError(e);
      notify.error(message);
      if (owner && !owner.disposed && owner.onJobError) owner.onJobError(e, message);
      return false;
    }
    if (!response || !response.job_id) {
      // Some endpoints answer at once: nothing to follow.
      return { id: null, label, status: 'completed', response };
    }
    const job = {
      key: ++seq,
      id: response.job_id,
      serverId,
      serverName: this.app.serverName(serverId),
      label,
      type: null,
      status: response.status || 'pending',
      output: null,
      result: null,
      error: null,
      hints: [],
      published: false,
      startedAt: Date.now(),
      finishedAt: null,
      running: true,
      attempts: 0,
      owner,
    };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 30);
    if (!background) this.show(job);
    this.changed();
    this.poll(job);
    return job;
  }

  show(job) {
    this.overlay.setState({ job, visible: true });
  }

  hide() {
    const job = this.overlay.state.job;
    this.overlay.setState({ visible: false, job: job && job.running ? job : null });
  }

  async poll(job) {
    const settings = this.app.settings;
    const interval = Math.max(500, Number(settings.jobPollMs) || 1500);
    const max = Math.max(20, Number(settings.jobPollMax) || 400);
    while (job.running) {
      await new Promise((r) => setTimeout(r, job.attempts === 0 ? Math.min(600, interval) : interval));
      job.attempts++;
      let data;
      try {
        data = await api(job.serverId).get('/jobs/' + encodeURIComponent(job.id));
      } catch (e) {
        if (e.isConnection && job.attempts < max) continue; // a blip: keep following
        this.finish(job, { status: 'failed' }, friendlyError(e));
        return;
      }
      job.status = (data && data.status) || 'pending';
      job.type = (data && data.type) || job.type;
      if (['completed', 'failed'].includes(job.status)) {
        this.finish(job, data);
        return;
      }
      if (job.attempts >= max) {
        this.finish(job, { status: 'failed' }, 'Job polling timed out. The operation may still be running on the server.');
        return;
      }
      this.overlay.queueRender();
    }
  }

  finish(job, data, errorMessage = null) {
    job.running = false;
    job.finishedAt = Date.now();
    job.status = data.status === 'completed' ? 'completed' : 'failed';
    job.type = data.type || job.type;
    const rawOutput = data.output || '';
    job.output = rawOutput ? Jobs.cleanOutput(rawOutput) : null;
    job.result = data.result && typeof data.result === 'object' ? data.result : null;
    job.secrets = job.status === 'completed' ? Jobs.secrets(job.result || {}) : [];
    job.repoAccess = Jobs.repositoryAccess(job.result || {});
    job.build = Jobs.build(job.result || {});
    job.yml = Jobs.ymlApply(job.result || {});
    job.published = job.status === 'failed' && job.type === 'app-deploy' && Jobs.deployPublished(job.output || '');

    let toastType = 'success';
    let message = `${job.label} completed.`;
    if (errorMessage) {
      job.error = errorMessage;
      toastType = 'error';
      message = errorMessage;
    } else if (job.status === 'failed' && job.published) {
      const exit = data.exit_code !== undefined && data.exit_code !== null && !Number.isNaN(Number(data.exit_code)) ? Number(data.exit_code) : null;
      job.error = Jobs.publishedDeployError(rawOutput, exit);
      job.hints = Jobs.publishedDeployHints();
      toastType = 'info';
      message = job.error;
    } else if (job.status === 'failed') {
      job.error = Jobs.extractError(rawOutput, job.result);
      job.hints = Jobs.isDeployFailure(rawOutput, job.type) ? Jobs.deployHints() : [];
      toastType = 'error';
      message = job.error;
    }

    notify[toastType](message);
    invoke('notify', {
      title: job.status === 'completed' ? `${job.label} — done` : job.published ? `${job.label} — live, with a warning` : `${job.label} — failed`,
      body: (job.serverName ? job.serverName + ': ' : '') + (job.status === 'completed' ? 'Completed.' : message),
    }).catch(() => {});

    const owner = job.owner;
    if (owner && !owner.disposed) {
      try {
        if (job.status === 'completed' && owner.onJobCompleted) owner.onJobCompleted(job, data);
        else if (job.status === 'failed' && owner.onJobFailed) owner.onJobFailed(job, data);
      } catch (e) {
        console.error(e);
      }
    }
    this.app.jobFinished(job);

    // A job sent to the background comes back only when a toast cannot carry its outcome.
    const shown = this.overlay.state.visible && this.overlay.state.job === job;
    if (!shown && (job.status === 'failed' || job.secrets.length > 0)) this.show(job);
    this.changed();
  }
}

class JobOverlay extends Component {
  constructor(app, manager) {
    super(app);
    this.manager = manager;
    this.state = { job: null, visible: false };
    this.ticker = null;
  }

  afterRender() {
    const job = this.state.job;
    if (this.state.visible && job && job.running && !this.ticker) {
      this.ticker = this.every(1000, () => this.queueRender());
    } else if ((!this.state.visible || !job || !job.running) && this.ticker) {
      this.clear(this.ticker);
      this.ticker = null;
    }
  }

  dismiss() {
    this.manager.hide();
  }

  view() {
    const job = this.state.job;
    if (!this.state.visible || !job) return '';
    const status = job.status;
    const elapsed = Math.max(0, Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000));
    const statusIcon =
      status === 'completed'
        ? html`<div class="job-status-icon job-status-icon-success">${icon('check', 'h-4 w-4', '2.5')}</div>`
        : status === 'failed'
          ? html`<div class="job-status-icon job-status-icon-error">${icon('x', 'h-4 w-4', '2.5')}</div>`
          : html`<div class="spinner spinner-lg"></div>`;

    return html`<div class="modal-overlay" role="dialog" aria-modal="true" data-escape="dismiss">
      <div class="modal-content modal-lg">
        <div class="modal-header">
          <div class="flex items-center gap-3 min-w-0">
            ${statusIcon}
            <div class="min-w-0">
              <h2 class="modal-title truncate">${job.label || 'Processing…'}</h2>
              <p class="text-xs text-muted mt-0.5 flex flex-wrap items-center gap-2">
                <span class="badge ${status === 'completed' ? 'badge-green' : status === 'failed' ? 'badge-red' : 'badge-accent'}">${status.charAt(0).toUpperCase() + status.slice(1)}</span>
                <span class="tabular-nums">${elapsed}s</span>
                ${job.serverName ? html`<span class="inline-flex items-center gap-1">${icon('server', 'h-3 w-3')} ${job.serverName}</span>` : ''}
                ${job.type ? html`<code class="text-2xs">${job.type}</code>` : ''}
              </p>
            </div>
          </div>
          ${!job.running ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="dismiss" aria-label="Close">${icon('x')}</button>` : ''}
        </div>

        <div class="modal-body space-y-4">
          ${job.error ? (job.published ? alert('warn', job.error, 'The release is live, but the command then failed') : alert('danger', job.error, 'The job failed')) : ''}
          ${job.hints && job.hints.length
            ? alert(job.published ? 'info' : 'warn', html`<ul class="space-y-1 mt-1 list-disc">${job.hints.map((h) => html`<li>${h}</li>`)}</ul>`, job.published ? 'What to check' : 'Deploy troubleshooting')
            : ''}
          ${!job.running ? repositoryAccess(job) : ''}
          ${!job.running && job.yml ? ymlResult(job.yml) : ''}
          ${job.secrets && job.secrets.length
            ? html`<div class="card p-4" style="border-color: var(--accent-line);">
                <div class="flex items-center gap-2 mb-2">${icon('key', 'h-4 w-4 text-accent')}<p class="font-semibold text-strong">Save these credentials now</p></div>
                <p class="text-xs text-muted mb-2">They are shown once and are not stored by this app.</p>
                ${job.secrets.map((s) => secret(s.label, s.value, s.masked))}
              </div>`
            : ''}
          ${job.output
            ? terminal(job.output.split('\n'), { title: 'cipi · ' + (job.type || 'output') })
            : job.result && !(job.secrets && job.secrets.length)
              ? terminal(JSON.stringify(job.result, null, 2).split('\n'), { title: 'result.json' })
              : job.running
                ? html`<div class="terminal"><div class="terminal-header"><span class="terminal-dot" style="background:#ff5f57;"></span><span class="terminal-dot" style="background:#febc2e;"></span><span class="terminal-dot" style="background:#28c840;"></span><span class="terminal-title">waiting for the server…</span></div>
                    <div class="terminal-body"><div class="terminal-line dim">$ queued on the Cipi API — output appears when the job finishes</div><div class="terminal-line"><span class="spinner" style="width:.75rem;height:.75rem;vertical-align:middle;"></span></div></div></div>`
                : ''}
          ${job.id ? html`<p class="text-2xs text-subtle font-mono selectable">job ${job.id}</p>` : ''}
        </div>

        <div class="modal-footer">
          ${job.running
            ? html`<span class="text-xs text-muted mr-auto self-center">The job keeps running on the server if you close this; you are notified when it ends.</span>
                <button type="button" class="btn btn-secondary" data-action="dismiss">Run in background</button>`
            : html`<button type="button" class="btn btn-primary" data-action="dismiss">Done</button>`}
        </div>
      </div>
    </div>`;
  }
}

/** Repository access check and build command of an app create / edit (API 1.34+). */
export function repositoryAccess(job) {
  const access = job.repoAccess;
  const out = [];
  if (access) {
    if (access.status === 'ok') {
      out.push(alert('success', html`Repository reachable${access.branch ? html` · branch <code>${access.branch}</code>` : ''} — the deploy key can read it.`));
    } else if (access.status === 'nobranch') {
      out.push(
        alert(
          'warn',
          html`<p>Deploys fail until the app points at an existing branch: change it under Overview → Configuration${access.hint ? ', or on the server over SSH:' : '.'}</p>${access.hint ? secret('Run on the server', access.hint) : ''}`,
          access.branch ? `Repository reachable, but it has no branch “${access.branch}”` : 'Repository reachable, but the branch does not exist',
        ),
      );
    } else {
      out.push(
        alert(
          'warn',
          html`<p>The first deploy will fail until this is fixed. The app itself was ${job.type === 'app-edit' ? 'updated' : 'created'}.</p>
          ${access.error ? html`<p class="mt-2">Git said: <code>${access.error}</code></p>` : ''}
          ${access.hint
            ? html`<p class="mt-2">The API cannot save Git tokens. Fix it on the server over SSH:</p>${secret('Run on the server', access.hint)}`
            : html`<p class="mt-2">Add the deploy key to the repository, then check again on the server with <code>cipi git check${job.result && typeof job.result.app === 'string' ? ' ' + job.result.app : ''}</code>.</p>`}`,
          'The deploy key cannot read the repository',
        ),
      );
    }
  }
  if (job.build) {
    out.push(html`<p class="text-xs text-muted flex flex-wrap items-center gap-2">${icon('package', 'h-3.5 w-3.5')}<span>Build command <code>${job.build}</code> — runs on every deploy, before the release goes live.</span></p>`);
  }
  return out;
}

/** Outcome of a cipi.yml apply (job app-yml-apply). */
export function ymlResult(r) {
  const list = (items, mono = false) => html`<ul class="mt-1 space-y-1 list-disc ${mono ? 'font-mono text-xs' : ''}">${items.map((i) => html`<li>${i}</li>`)}</ul>`;
  const out = [];
  switch (r.outcome) {
    case 'applied':
      out.push(alert('success', `cipi.yml applied — ${pluralCount(r.applied, 'change')}.`));
      break;
    case 'unchanged':
      out.push(alert('info', 'Nothing to apply — the server already matches cipi.yml.'));
      break;
    case 'partial':
      out.push(alert('warn', html`<p>${pluralCount(r.applied, 'change')} applied. Fix what failed and apply again — only what still differs is changed.</p>${r.failures.length ? list(r.failures) : ''}`, `cipi.yml applied in part: ${pluralCount(r.failed, 'change')} failed`));
      break;
    case 'blocked':
      out.push(alert('danger', list(r.blockers), 'cipi.yml not applied — resolve these first'));
      break;
    case 'invalid':
      out.push(alert('danger', r.errors.length ? list(r.errors, true) : '', 'cipi.yml is not valid — nothing was applied'));
      break;
    case 'no-file':
      out.push(alert('warn', 'There is no cipi.yml in the current release — commit one and deploy.'));
      break;
  }
  if (r.errors.length && r.outcome !== 'invalid') out.push(alert('danger', list(r.errors), 'Errors'));
  return out;
}
