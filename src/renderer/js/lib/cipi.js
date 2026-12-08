// What cipi/gui knows about Cipi, ported from its PHP support classes:
// app normalisation and labels (InteractsWithCipiServer), AppEnv,
// BuildCommand, PhpVersions, Presets, JobOutputParser and DeployLog.

export const PANEL_API = '1.39';

export const TOKEN_ABILITIES = [
  'apps-view', 'apps-create', 'apps-edit', 'apps-delete', 'apps-suspend', 'apps-basicauth',
  'apps-env', 'apps-auth', 'apps-artisan', 'apps-run', 'apps-deploy-config',
  'aliases-view', 'aliases-create', 'aliases-delete', 'www-manage',
  'redirects-view', 'redirects-manage', 'proxies-view', 'proxies-manage',
  'node-view', 'node-manage', 'node-runtimes-manage', 'search-view', 'search-manage',
  'deploy-manage', 'ssl-manage', 'dbs-view', 'dbs-create', 'dbs-manage',
  'php-view', 'php-manage', 'ssh-view', 'ssh-manage', 'services-view', 'services-manage',
  'smtp-view', 'smtp-manage', 'health-view', 'health-manage',
  'packages-view', 'monitor-view', 'zt-view', 'disk-view', 'yml-view', 'yml-manage',
  'ip-whitelist-view', 'ip-whitelist-manage', 'status-view',
  'backups-view', 'backups-manage',
];

export const RESERVED_USERNAMES = ['root', 'admin', 'www', 'mail', 'ftp', 'mysql', 'nginx', 'cipi', 'api', 'gui', 'test', 'dev', 'staging', 'production', 'demo'];

export const PHP_FALLBACK = ['8.4', '8.5'];

/** Framework presets — same defaults as `cipi app create --node --framework=…`. */
export const NODE_PRESETS = {
  next: { label: 'Next.js', mode: 'ssr', build: 'npm run build', start: 'npx next start -H 127.0.0.1', output: '' },
  nuxt: { label: 'Nuxt', mode: 'ssr', build: 'npm run build', start: 'node .output/server/index.mjs', output: '' },
  sveltekit: { label: 'SvelteKit', mode: 'ssr', build: 'npm run build', start: 'node build', output: '' },
  astro: { label: 'Astro', mode: 'ssr', build: 'npm run build', start: 'node ./dist/server/entry.mjs', output: '' },
  remix: { label: 'Remix', mode: 'ssr', build: 'npm run build', start: 'npm run start', output: '' },
  vite: { label: 'Vite', mode: 'spa', build: 'npm run build', start: '', output: 'dist' },
};

export const DOMAIN_RE = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

// ── Errors ────────────────────────────────────────────────────────────

/** True when the endpoint is missing (older API) or the token lacks the ability. */
export function isUnsupported(e) {
  return [403, 404, 405, 501].includes(Number(e && e.status));
}

export function friendlyError(e) {
  const message = String((e && e.message) || e || 'Unknown error');
  const status = Number(e && e.status);
  if (message === 'Server Error' || message.startsWith('API request failed with status 500')) {
    return 'Server API error (HTTP 500). On the managed server run: cipi self-update && cipi api update';
  }
  if (status === 401) return 'The server rejected the API token (401). Update it under Connections, or create a new one with cipi api token create.';
  if (status === 403 && (message === 'Invalid ability provided.' || message.toLowerCase().includes('ability'))) {
    return 'This token is missing the ability for that action (403). Recreate it with the full ability list from Connections.';
  }
  if (status === 403 && message.includes('IP not allowed')) return message + ' — add this Mac to the API IP whitelist on the server (cipi api ip-whitelist).';
  return message;
}

/** The reason a section could not be read, as one line with its HTTP status. */
export function apiReason(e) {
  let message = friendlyError(e).replace(/\s+/g, ' ').trim();
  if (message.length > 400) message = message.slice(0, 400) + '…';
  const status = Number(e && e.status);
  return status > 0 && !message.includes(String(status)) ? `${message} (HTTP ${status})` : message;
}

// ── Apps ──────────────────────────────────────────────────────────────

export function flag(value) {
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1' || value === 1;
}

const str = (v) => (v === null || v === undefined || typeof v === 'object' ? '' : String(v));

export function normalizeApp(input) {
  const app = { ...input };
  const engine = app.engine;
  app.engine = typeof engine === 'string' && engine !== '' ? engine : null;
  app.node = flag(app.node ?? false);
  if ('custom' in app) app.custom = flag(app.custom);
  else app.custom = 'engine' in input && app.engine === null && !app.node;
  for (const f of ['basic_auth', 'force_https', 'suspended']) if (f in app) app[f] = flag(app[f]);

  const octane = app.octane;
  if (typeof octane === 'string' && octane !== '' && octane !== 'false' && octane !== '0') app.octane = octane === 'true' || octane === '1' ? 'frankenphp' : octane;
  else if (flag(octane)) app.octane = 'frankenphp';
  else app.octane = null;

  const port = app.octane_port;
  app.octane_port = port !== null && port !== undefined && port !== '' && !Number.isNaN(Number(port)) ? Number(port) : null;
  app.www_redirect = typeof app.www_redirect === 'string' && app.www_redirect !== '' ? app.www_redirect : null;
  app.node_mode = typeof app.node_mode === 'string' && app.node_mode !== '' ? app.node_mode : null;
  app.node_version = app.node_version !== null && app.node_version !== undefined && typeof app.node_version !== 'object' && String(app.node_version) !== '' ? String(app.node_version) : null;
  app.redirect = app.redirect && typeof app.redirect === 'object' && !Array.isArray(app.redirect) ? app.redirect : null;
  app.redirects = Array.isArray(app.redirects) ? app.redirects : app.redirects && typeof app.redirects === 'object' ? Object.values(app.redirects) : [];
  app.proxies = Array.isArray(app.proxies) ? app.proxies : app.proxies && typeof app.proxies === 'object' ? Object.values(app.proxies) : [];
  app.aliases = Array.isArray(app.aliases) ? app.aliases : app.aliases && typeof app.aliases === 'object' ? Object.values(app.aliases) : [];
  const linked = [];
  for (const db of Array.isArray(app.databases) ? app.databases : []) {
    if (db && typeof db.name === 'string' && db.name !== '') linked.push({ name: db.name, engine: typeof db.engine === 'string' && db.engine !== '' ? db.engine : 'mariadb' });
  }
  app.databases = linked;
  app.preview_of = typeof app.preview_of === 'string' && app.preview_of !== '' ? app.preview_of : null;
  for (const key of ['php', 'branch', 'repository', 'domain', 'created_at']) app[key] = str(app[key]);
  app.env = AppEnv.normalize(app.env);
  return app;
}

export const isNodeApp = (app) => flag(app && app.node);
export const isCustomApp = (app) => flag(app && app.custom) && !isNodeApp(app);
export const isLaravelApp = (app) => !flag(app && app.custom) && !isNodeApp(app);
export const appKind = (app) => (isNodeApp(app) ? 'node' : isCustomApp(app) ? 'custom' : 'laravel');

/**
 * Apps made with a framework (API 1.52+ / Cipi 5.23.0+). appKind() keeps the server's view on
 * purpose: WordPress and Symfony are custom apps to it (Laravel-only actions refuse them), Laravel
 * Rust and Laravel Go are Node servers (blue/green). The framework is what a person reads.
 */
export const APP_FRAMEWORKS = { wordpress: 'WordPress', symfony: 'Symfony', 'laravel-rust': 'Laravel Rust', 'laravel-go': 'Laravel Go' };
/** The create form's type → the `framework` the API takes. */
export const FRAMEWORK_KINDS = { wordpress: 'wordpress', symfony: 'symfony', rust: 'laravel-rust', go: 'laravel-go' };
export const COMPILED_KINDS = ['rust', 'go'];
export const APP_TYPES = { laravel: 'Laravel', 'laravel-rust': 'Laravel Rust', 'laravel-go': 'Laravel Go', symfony: 'Symfony', wordpress: 'WordPress', node: 'Node', custom: 'Custom PHP' };

export const appFramework = (app) => (app && typeof app.framework === 'string' && Object.hasOwn(APP_FRAMEWORKS, app.framework) ? app.framework : null);
/** A key of APP_TYPES: what is shown and filtered. */
export const appType = (app) => appFramework(app) || appKind(app);
export const appPreviewOf = (app) => (app && typeof app.preview_of === 'string' && app.preview_of !== '' ? app.preview_of : null);
/** A preview is another branch of an app deployed from a repository; not of a preview. */
export const appCanHavePreviews = (app) => appType(app) !== 'custom' && !!(app && app.repository) && !appPreviewOf(app);

export function nodeModeLabel(mode) {
  return { spa: 'SPA', static: 'Static', ssr: 'SSR' }[mode] || mode || '—';
}

export function appKindLabel(app) {
  const framework = appFramework(app);
  if (framework) return APP_FRAMEWORKS[framework];
  if (isNodeApp(app)) return 'Node ' + nodeModeLabel(app.node_mode);
  if (flag(app.custom)) return 'Custom PHP';
  return 'Laravel';
}

export function appRuntimeLabel(app) {
  const framework = appFramework(app);
  if (framework === 'laravel-rust') return 'Rust · blue/green';
  if (framework === 'laravel-go') return 'Go · blue/green';
  if (isNodeApp(app)) return 'Node ' + (app.node_version || 'default');
  const php = app.php ? 'PHP ' + app.php : 'PHP';
  return app.octane ? php + ' · Octane' : php + ' · FPM';
}

export function engineLabel(engine) {
  return { pgsql: 'PostgreSQL', mariadb: 'MariaDB', mysql: 'MySQL', valkey: 'Valkey', redis: 'Redis', meilisearch: 'Meilisearch' }[engine] || engine || '—';
}

export function runtimeLabel(octane, port) {
  if (octane) return 'Octane (' + octane + ')' + (port ? ' :' + port : '');
  return 'PHP-FPM';
}

export function wwwRedirectLabel(mode) {
  return { 'to-root': 'www → apex', 'from-root': 'apex → www' }[mode] || 'None';
}

export const kindBadge = (kind) => (['laravel', 'laravel-rust', 'laravel-go'].includes(kind) ? 'badge-accent' : kind === 'node' ? 'badge-blue' : ['wordpress', 'symfony'].includes(kind) ? 'badge-mono' : 'badge-neutral');

export function siteUrl(app) {
  const domain = String(app.domain || '').replace('*.', '').replace(/^\.+/, '');
  return (app.force_https ? 'https://' : 'http://') + domain;
}

export function repositoryUrl(repo) {
  repo = String(repo || '');
  const m = repo.match(/^git@([^:]+):(.+?)(\.git)?$/);
  if (m) return 'https://' + m[1] + '/' + m[2];
  return /^https?:\/\//.test(repo) ? repo.replace(/\.git$/, '') : null;
}

export function isSensitiveKey(key) {
  return /(PASSWORD|PASS|SECRET|TOKEN|_KEY$|^APP_KEY$|PRIVATE|CREDENTIAL|DSN)/i.test(key);
}

// ── AppEnv ────────────────────────────────────────────────────────────

export const AppEnv = {
  DEFAULT: 'production',
  PATTERN: /^[a-z0-9][a-z0-9_-]{0,31}$/,
  MAX_LENGTH: 32,
  SUGGESTIONS: ['production', 'staging', 'development', 'testing'],
  message: 'Use up to 32 lowercase letters, digits, - or _, starting with a letter or digit — production, staging, development, testing or your own.',
  valid: (env) => AppEnv.PATTERN.test(env),
  normalize: (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : 'production'),
  badgeClass: (env) => (env === 'production' ? 'badge-gray' : 'badge-env'),
  ymlFiles: (env) => ['cipi-' + env + '.yml', 'cipi.yml'],
};

// ── BuildCommand ──────────────────────────────────────────────────────

export const BuildCommand = {
  MAX_LENGTH: 200,
  PLACEHOLDER: 'npm ci && npm run build',
  error(command) {
    if (command === null || command === undefined || command === '') return null;
    if (command.length > 200) return 'The build command can be at most 200 characters.';
    if (/[|<>`]|\$\(/.test(command)) return 'Pipes, redirects, backticks and $( ) are not allowed in the build command.';
    if (!/^[a-zA-Z0-9_./= :&;'"-]+$/.test(command)) return 'Use letters, digits, spaces and . / = : & ; \' " - _ only.';
    if (!/^(npm|npx|yarn|pnpm|bun|node)( |$)/.test(command)) return 'Start the build command with npm, npx, yarn, pnpm, bun or node.';
    return null;
  },
};

// ── PhpVersions ───────────────────────────────────────────────────────

export function versionCompare(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const PhpVersions = {
  installed(data) {
    const out = [];
    for (const row of (data && data.versions) || []) if (row && row.version) out.push(String(row.version));
    return out;
  },
  legacy(data) {
    const installable = ((data && data.installable) || []).filter((v) => v !== null && typeof v !== 'object').map(String);
    if (!installable.length) return [];
    installable.sort(versionCompare);
    const oldest = installable[0];
    return PhpVersions.installed(data).filter((v) => !installable.includes(v) && versionCompare(v, oldest) < 0);
  },
  assignable(data) {
    const legacy = PhpVersions.legacy(data);
    return PhpVersions.installed(data).filter((v) => !legacy.includes(v));
  },
};

// ── Presets (one-click commands of the Artisan and Commands tabs) ────

export const Presets = {
  DEFAULTS: {
    artisan: ['about', 'migrate:status', 'migrate --force', 'optimize', 'optimize:clear', 'cache:clear', 'config:cache', 'queue:restart', 'schedule:list', 'storage:link'],
    run: ['composer install --no-dev --no-interaction', 'composer dump-autoload --optimize', 'npm ci', 'npm run build', 'git status', 'du -sh current shared logs'],
  },
  MAX: 40,
  MAX_LENGTH: 200,
  get(settings, kind) {
    const stored = settings && settings.presets ? settings.presets[kind] : null;
    return Array.isArray(stored) ? Presets.clean(stored) : [...Presets.DEFAULTS[kind]];
  },
  isCustom: (settings, kind) => !!(settings && settings.presets && Array.isArray(settings.presets[kind])),
  normalize(kind, command) {
    let c = String(command || '').replace(/\s+/g, ' ').trim();
    if (kind === 'artisan') c = c.replace(/^(php\s+)?artisan\s+/i, '').trim();
    return c;
  },
  error(settings, kind, command) {
    const c = Presets.normalize(kind, command);
    const list = Presets.get(settings, kind);
    if (c === '') return 'Enter a command to save.';
    if (c.length > Presets.MAX_LENGTH) return `A saved command can be at most ${Presets.MAX_LENGTH} characters.`;
    if (/[\x00-\x1f\x7f]/.test(c)) return 'A saved command is a single line of text.';
    if (list.includes(c)) return 'That command is already in the list.';
    if (list.length >= Presets.MAX) return `The list is full (${Presets.MAX} commands): remove one first.`;
    return null;
  },
  clean(list) {
    const out = [];
    for (const item of list) {
      if (typeof item !== 'string') continue;
      const t = item.trim();
      if (t !== '' && t.length <= Presets.MAX_LENGTH && !/[\x00-\x1f\x7f]/.test(t) && !out.includes(t)) out.push(t);
    }
    return out.slice(0, Presets.MAX);
  },
};

// ── JobOutputParser ───────────────────────────────────────────────────

const DEPLOYER_USAGE = /\n\s*deploy \[-p\|--parallel\][\s\S]*$/;
export const YML_OUTCOMES = ['applied', 'unchanged', 'partial', 'blocked', 'invalid', 'no-file'];

const isUsageLine = (line) => /^deploy \[-p\|--parallel\]/.test(String(line).trim());
const isNoiseLine = (line) => {
  const t = String(line).trim();
  return ['✔ Ok', '➤ Executing task deploy:failed', '==============='].includes(t) || t.startsWith('➤ Executing task ');
};
const scalar = (v) => v !== null && v !== undefined && typeof v !== 'object';
const lines = (list) => (Array.isArray(list) ? list.filter((l) => scalar(l) && String(l).trim() !== '').map(String) : []);

export const Jobs = {
  stripAnsi: (text) => String(text || '').replace(/\x1b\[[0-9;]*m/g, ''),

  cleanOutput(output) {
    return Jobs.stripAnsi(output).replace(DEPLOYER_USAGE, '').replace(/\s+$/, '');
  },

  extractError(output, result) {
    if (result && result.error && !isUsageLine(result.error)) return String(result.error);
    const yml = Jobs.ymlApplyError(result);
    if (yml) return yml;
    const text = Jobs.cleanOutput(output);
    let m;
    if ((m = text.match(/\[ERROR\]\s*(.+?)(?:\n|$)/))) return m[1].trim();
    if ((m = text.match(/Deploy failed \(exit \d+\)/))) return m[0];
    if ((m = text.match(/In Client\.php line \d+:\s*\n\s*\n\s*([\s\S]+?)(?:\n\s*\n|$)/))) return 'Deployer: ' + m[1].trim();
    if ((m = text.match(/The command ".+?" failed\.\s*\n\s*\n\s*Exit Code:[\s\S]*?\n\s*\n\s*Host Name:[\s\S]*?\n\s*\n\s*=+\s*\n\s*([\s\S]+?)(?:\n\s*\n|$)/))) return m[1].trim();
    if ((m = text.match(/(ssh: connect to host .+)$/m))) return m[1].trim();
    if ((m = text.match(/(fatal: .+)$/m))) return m[1].trim();
    if ((m = text.match(/(Could not read from remote repository\.)/))) return m[1];
    if ((m = text.match(/(Permission denied \(publickey\)\.?)/))) return m[1];
    if ((m = text.match(/(Composer[^\n]+failed[^\n]*)/i))) return m[1].trim();
    const rest = text.split('\n').filter((l) => l.trim() !== '' && !isUsageLine(l) && !isNoiseLine(l));
    if (rest.length) return rest[rest.length - 1].trim();
    return 'Job failed. See CLI output for details.';
  },

  isDeployFailure(output, type) {
    if (['app-deploy', 'app-deploy-rollback', 'app-deploy-unlock'].includes(type)) return true;
    const t = Jobs.stripAnsi(output);
    return t.includes('dep deploy') || t.includes('Deploy failed');
  },

  deployHints: () => [
    'Verify the app has a Git repository configured (Laravel apps require one).',
    'Add the deploy key to your Git provider: cipi deploy <app> --key',
    'Trust a custom Git host if needed: cipi deploy <app> --trust-host=git.example.com',
    'Run manually on the server: cipi deploy <app>',
    'If deploy is stuck: use Unlock deploy, then retry.',
  ],

  deployPublished(output) {
    const t = Jobs.stripAnsi(output);
    return t.includes('Successfully deployed!') || /^\s*✓ Deploy completed/mu.test(t);
  },

  publishedDeployError(output, exitCode) {
    const text = Jobs.cleanOutput(output);
    const marks = [text.indexOf('Successfully deployed!'), text.indexOf('✓ Deploy completed')].filter((p) => p >= 0);
    const after = marks.length ? text.slice(Math.min(...marks)) : text;
    const how = exitCode !== null && exitCode !== undefined ? `exited with code ${exitCode}` : 'exited with an error';
    const m = after.match(/\[(?:ERROR|WARN)\]\s*(.+?)(?:\n|$)/);
    if (m) return `The release is live, but cipi deploy ${how} afterwards: ${m[1].trim()}`;
    return `The release is live, but cipi deploy ${how} afterwards without saying why. Check the deploy log. Cipi before 5.8.1 exits 1 after every successful deploy: run cipi self-update on the server.`;
  },

  publishedDeployHints: () => [
    'The release is live: nothing was rolled back.',
    'Check the post-deploy steps of cipi.yml and the deploy log (App → Logs).',
    'Cipi before 5.8.1 exits 1 after every successful deploy started from the API: run cipi self-update on the server.',
  ],

  secrets(result) {
    const rows = [];
    const add = (label, value, masked = false) => {
      if (scalar(value) && String(value) !== '') rows.push({ label, value: String(value), masked });
    };
    if (!result || typeof result !== 'object') return rows;
    const ssh = result.ssh && typeof result.ssh === 'object' ? result.ssh : {};
    add('SSH / SFTP user', ssh.user);
    add('SSH password', ssh.password, true);
    const database = result.database && typeof result.database === 'object' ? result.database : {};
    add('Database user', database.user);
    add('Database password', database.password, true);
    if (!('ssh' in result)) {
      add('Database', typeof result.database === 'string' ? result.database : null);
      add('Engine', result.engine);
      add('User', result.user);
      add('Password', result.password, true);
      add('Connection URL', result.url, true);
    }
    add('Deploy key', result.deploy_key);
    add('Webhook URL', result.webhook ?? result.webhook_url);
    add('Webhook token', result.webhook_token, true);
    add('Backup file', result.file);
    return rows;
  },

  repositoryAccess(result) {
    const access = result && result.repository_access;
    if (!access || typeof access !== 'object' || !['ok', 'nobranch', 'denied'].includes(access.status)) return null;
    const t = (v) => (scalar(v) && String(v).trim() !== '' ? String(v).trim() : null);
    return { status: access.status, branch: t(access.branch), error: t(access.error), hint: t(access.hint) };
  },

  build(result) {
    const b = result && result.build;
    return typeof b === 'string' && b.trim() !== '' ? b.trim() : null;
  },

  ymlApply(result) {
    if (!result || !YML_OUTCOMES.includes(result.outcome)) return null;
    const num = (v) => (v !== null && v !== undefined && !Number.isNaN(Number(v)) ? Number(v) : 0);
    return {
      outcome: result.outcome,
      applied: num(result.applied),
      failed: num(result.failed),
      failures: lines(result.failures),
      blockers: lines(result.blockers),
      errors: lines(result.errors),
    };
  },

  ymlApplyError(result) {
    const yml = Jobs.ymlApply(result || {});
    if (!yml) return null;
    const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    return {
      partial: `cipi.yml applied in part: ${count(yml.failed, 'change')} failed, ${yml.applied} applied.`,
      blocked: `cipi.yml not applied: ${count(yml.blockers.length, 'blocker')} to resolve first.`,
      invalid: 'cipi.yml is not valid — nothing was applied.',
      'no-file': 'There is no cipi.yml in the current release.',
    }[yml.outcome] || null;
  },
};

// ── DeployLog ─────────────────────────────────────────────────────────

const START = /^(?:\[([^\]]*)\]\s*)?===== deploy start\s+app=\S+ trigger=(\S+) branch=(\S+) from-release=(\S+) =====/;
const BANNER = /^(?:\[([^\]]*)\]\s*)?===== deploy (ROLLBACK )?(OK|FAILED)\s+app=\S+ release=(\S+) duration=(\d+)s exit=-?\d+ =====/;

export const DeployLog = {
  bannersFromRuns(runs) {
    const banners = [];
    for (const run of runs || []) {
      if (!run || typeof run !== 'object' || Number.isNaN(Number(run.duration)) || run.duration === null || run.duration === undefined) continue;
      const release = String(run.release ?? '');
      if (release === '') continue;
      banners.push({
        event: run.kind === 'rollback' ? 'rollback' : run.result === 'ok' ? 'published' : 'failed',
        release,
        seconds: Math.max(0, parseInt(run.duration, 10)),
      });
    }
    return banners.reverse();
  },

  banners(logLines) {
    return DeployLog.sections(logLines).map((s) => ({ event: s.event, release: s.release, seconds: s.seconds }));
  },

  sections(logLines) {
    const events = [];
    let count = 0;
    for (const line of logLines || []) {
      const index = count++;
      if (typeof line !== 'string') continue;
      let m;
      if ((m = line.match(START))) {
        events.push({ kind: 'start', index, ts: m[1] || null, trigger: m[2], branch: m[3], from_release: m[4] });
      } else if ((m = line.match(BANNER))) {
        events.push({ kind: 'end', index, ts: m[1] || null, event: m[2] ? 'rollback' : m[3] === 'OK' ? 'published' : 'failed', release: m[4], seconds: parseInt(m[5], 10) });
      }
    }
    const sections = [];
    let start = null;
    let previousEnd = -1;
    events.forEach((event, k) => {
      if (event.kind === 'start') {
        start = event;
        return;
      }
      const next = events[k + 1];
      const to = !next ? count - 1 : next.kind === 'start' ? next.index - 1 : event.index;
      sections.push({
        event: event.event,
        release: event.release,
        seconds: event.seconds,
        trigger: start ? start.trigger : null,
        branch: start ? start.branch : null,
        from_release: start ? start.from_release : null,
        started_at: start ? start.ts : null,
        finished_at: event.ts,
        from: start ? start.index : previousEnd + 1,
        end: event.index,
        to,
      });
      previousEnd = event.index;
      start = null;
    });
    return sections;
  },

  slice(logLines, section) {
    const out = [];
    for (let i = Math.max(0, section.from); i <= section.to && i < logLines.length; i++) if (typeof logLines[i] === 'string') out.push(logLines[i]);
    return out;
  },

  match(records, banners) {
    const took = {};
    for (const [index, banner] of Object.entries(DeployLog.matchIndexes(records, banners))) took[index] = banners[banner].seconds;
    return took;
  },

  matchIndexes(records, banners) {
    const matched = {};
    const free = banners.map(() => true);
    records.forEach((record, index) => {
      const release = String(record.release ?? '');
      const event = String(record.event ?? 'published');
      if (release === '' || release === '?') return;
      const wanted = [release];
      if (event === 'failed') {
        wanted.push(DeployLog.liveBefore(records, index) ?? (/^\d+$/.test(release) && parseInt(release, 10) > 1 ? String(parseInt(release, 10) - 1) : release));
      }
      for (let i = banners.length - 1; i >= 0; i--) {
        if (free[i] && banners[i].event === event && wanted.includes(banners[i].release)) {
          matched[index] = i;
          free[i] = false;
          break;
        }
      }
    });
    return matched;
  },

  liveBefore(records, index) {
    for (let i = index + 1; i < records.length; i++) {
      const release = String(records[i].release ?? '');
      if (['published', 'rollback'].includes(records[i].event) && release !== '' && release !== '?') return release;
    }
    return null;
  },

  /** 54s, 1m02s, 1h02m — the CLI's own format. */
  format(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    if (s < 60) return s + 's';
    if (s < 3600) return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
    return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
  },

  triggerLabel(trigger) {
    if (trigger === null || trigger === undefined || trigger === '') return 'something outside Cipi (dep run by hand)';
    return { webhook: 'a Git push', panel: 'the panel', cli: 'the command line', rollback: 'a rollback', mcp: 'cipi/agent (MCP)' }[trigger] || trigger;
  },
};

/** Terminal line colour, as in the GUI's terminal partial. */
export function terminalLineClass(line) {
  const lower = line.toLowerCase();
  const trim = line.trimStart();
  if (lower.includes('[error]') || lower.includes('.error:') || lower.includes('error:') || lower.includes('fatal') || lower.includes('failed') || /"\s(5\d\d)\s/.test(line)) return 'error';
  if (lower.includes('warn')) return 'warn';
  if (trim.startsWith('✓') || lower.includes('successfully') || line.includes(' DONE')) return 'ok';
  if (trim.startsWith('$ ') || trim.startsWith('→')) return 'prompt';
  if (trim.startsWith('#') || trim.startsWith('--') || trim.startsWith('task ')) return 'dim';
  return '';
}
