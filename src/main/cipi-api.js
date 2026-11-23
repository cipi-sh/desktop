'use strict';

/**
 * The Cipi REST API client — a port of cipi/gui's CipiApiClient.
 *
 * It lives in the main process only: the API tokens never reach the
 * renderer. Every call answers { ok, status, body } or throws a
 * CipiApiError with the same message and status cipi/gui would show.
 */

const USER_AGENT = 'cipi-desktop';

class CipiApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   * @param {object|null} details  validation errors, or { connection: '…' } when the server was not reached
   */
  constructor(message, status = 500, details = null) {
    super(message);
    this.name = 'CipiApiError';
    this.status = status;
    this.details = details;
  }

  static fromResponse(status, body) {
    const b = body && typeof body === 'object' ? body : null;
    const message = (b && (b.error || b.message)) || `API request failed with status ${status}`;
    const details = b && b.errors && typeof b.errors === 'object' ? b.errors : null;
    return new CipiApiError(String(message), status, details);
  }

  toJSON() {
    return { message: this.message, status: this.status, details: this.details };
  }
}

/** Normalise what the user typed as the server URL: https:// added, trailing slash removed. */
function normalizeUrl(url) {
  let u = String(url || '').trim();
  if (u !== '' && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u.replace(/\/+$/, '');
}

/** A token pasted as "Bearer abc…" works too. */
function normalizeToken(token) {
  return String(token || '').trim().replace(/^bearer\s+/i, '').trim();
}

function buildQuery(query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null) continue;
    params.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
  }
  const s = params.toString();
  return s ? '?' + s : '';
}

class CipiApiClient {
  /**
   * @param {{ url: string, token: string }} server
   * @param {{ timeout?: number, diskTimeout?: number, onConnected?: Function, onError?: Function, fetch?: Function }} options
   */
  constructor(server, options = {}) {
    this.server = server;
    this.timeout = (options.timeout ?? 30) * 1000;
    this.onConnected = options.onConnected || (() => {});
    this.onError = options.onError || (() => {});
    this.fetch = options.fetch || globalThis.fetch;
  }

  get apiUrl() {
    return normalizeUrl(this.server.url) + '/api';
  }

  /**
   * @param {string} method  get | post | put | delete | putRaw
   * @param {string} path    /apps/shop, always relative to {url}/api
   * @param {{ query?: object, data?: object, raw?: string, timeout?: number }} opts
   * @returns {Promise<any>} the decoded JSON body
   */
  async request(method, path, opts = {}) {
    const m = String(method || 'get').toLowerCase();
    let url = this.apiUrl + path + buildQuery(opts.query);
    const headers = {
      Authorization: 'Bearer ' + this.server.token,
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    };
    let body;
    let httpMethod = m.toUpperCase();

    if (m === 'putraw') {
      httpMethod = 'PUT';
      headers['Content-Type'] = 'application/json';
      body = opts.raw ?? '';
    } else if (['post', 'put', 'delete'].includes(m) && opts.data && Object.keys(opts.data).length > 0) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.data);
    } else if (m === 'post' || m === 'put') {
      headers['Content-Type'] = 'application/json';
      body = '{}';
    }

    const timeoutMs = opts.timeout ? opts.timeout * 1000 : this.timeout;
    let response;
    try {
      response = await this.fetch(url, {
        method: httpMethod,
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });
    } catch (e) {
      const reason = e && e.name === 'TimeoutError' ? `timed out after ${Math.round(timeoutMs / 1000)}s` : (e && e.cause && e.cause.message) || (e && e.message) || 'network error';
      this.onError('Connection failed: ' + reason);
      throw new CipiApiError('Unable to connect to server. Check the URL and network.', 503, { connection: reason });
    }

    return this.handle(response);
  }

  async handle(response) {
    const text = await response.text();
    let json = null;
    if (text !== '') {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }

    if (response.ok) {
      this.onConnected();
      return json ?? {};
    }

    const status = response.status;
    const errorText = json && typeof json === 'object' ? String(json.error ?? '') : '';
    // 4xx answers such as 404/409/422 prove the server is reachable; only auth
    // failures and server errors flag the connection as broken — and a 503
    // that only says the server's Cipi is older than a feature needs does not.
    const needsNewerCipi = status === 503 && errorText.includes(' needs Cipi ');
    if (status === 401 || (status === 403 && errorText.includes('IP not allowed')) || (status >= 500 && !needsNewerCipi)) {
      this.onError((json && (json.error || json.message)) || `HTTP ${status}`);
    } else {
      this.onConnected();
    }

    throw CipiApiError.fromResponse(status, json);
  }

  /**
   * One chunk of a database dump (multipart, API 1.39+). `bytes` is a Buffer
   * of a few megabytes, never the whole dump.
   */
  async sendChunk(uploadId, index, bytes) {
    const form = new FormData();
    form.append('index', String(index));
    form.append('chunk', new Blob([bytes]), 'chunk.bin');
    let response;
    try {
      response = await this.fetch(this.apiUrl + '/dbs/uploads/' + encodeURIComponent(uploadId) + '/chunks', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + this.server.token, Accept: 'application/json', 'User-Agent': USER_AGENT },
        body: form,
        signal: AbortSignal.timeout(Math.max(120000, this.timeout)),
      });
    } catch (e) {
      const reason = (e && e.message) || 'network error';
      throw new CipiApiError('Unable to connect to server. Check the URL and network.', 503, { connection: reason });
    }
    return this.handle(response);
  }
}

module.exports = { CipiApiClient, CipiApiError, normalizeUrl, normalizeToken, buildQuery };
