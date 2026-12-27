// -----------------------------------------------------------------------------
// GitHub REST client on the native fetch.
// - DRY_RUN: write calls (POST/PUT/PATCH/DELETE) are never sent, they are
//   reported through `onSimulated` and return a simulated response.
// - Errors name the missing token permission when GitHub tells which one
//   (header `x-accepted-github-permissions`), in plain French.
// -----------------------------------------------------------------------------

import { AsyncLocalStorage } from 'node:async_hooks';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { USER_AGENT } from './http.js';
import { msg } from './i18n.js';

/**
 * True when the branch of a pull request is in `owner/repo` itself. Anyone can open one from
 * a fork, with any branch name (« claude/… »): never taken for the work of Claude.
 */
export const isFromRepo = (pull, owner, repo) => String(pull?.head?.repo?.full_name ?? '').toLowerCase() === `${owner}/${repo}`.toLowerCase();

// What each fine-grained permission is used for (shown to the user).
export const PERMISSIONS = {
  administration: {
    label: 'Administration',
    use: msg('créer le dépôt, appliquer ses réglages, ses topics et ses alertes de sécurité, inviter les collaborateurs'),
  },
  contents: { label: 'Contents', use: msg('personnaliser les fichiers du dépôt et lire le code') },
  workflows: { label: 'Workflows', use: msg('ajouter les workflows dans .github/workflows') },
  secrets: { label: 'Secrets', use: msg('enregistrer le secret CLAUDE_CODE_OAUTH_TOKEN') },
  issues: { label: 'Issues', use: msg('créer l’issue de suivi, les étiquettes et écrire à Claude') },
  actions: { label: 'Actions', use: msg('lancer la release et la CI, suivre les exécutions') },
  metadata: { label: 'Metadata', use: msg('lire les informations de base des dépôts') },
  watching: {
    label: msg('Watching (dans « Account permissions » du jeton)'),
    use: msg('régler le suivi (« Watch ») du nouveau dépôt et s’abonner à ses issues et pull requests'),
  },
  pull_requests: { label: 'Pull requests', use: msg('lire les pull requests') },
};

const LEVEL = { read: msg('lecture'), write: msg('écriture'), admin: msg('administration') };

/** "administration=write; contents=read" -> readable French sentence. */
export function describePermissions(header) {
  if (!header) return null;
  const parts = String(header)
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [name, level] = p.split('=').map((s) => s.trim());
      const info = PERMISSIONS[name];
      const label = info?.label ?? name;
      const lvl = LEVEL[level] ?? level;
      if (!info) return `${label} (${lvl})`; // a permission this app does not know: its GitHub name
      // The Watching label has its own parentheses: a key of its own (matched back in the browser).
      if (name === 'watching') return msg('Watching (dans « Account permissions » du jeton) ({level}) : sert à {use}', { level: lvl, use: info.use });
      return msg('{permission} ({level}) : sert à {use}', { permission: label, level: lvl, use: info.use });
    });
  if (!parts.length) return null;
  // One key per number of parts: the browser splits the parts back without mistaking one for another.
  const [first, second, third] = parts;
  if (parts.length === 2) return msg('Droit manquant sur le jeton GitHub : {first} ; {second}.', { first, second });
  if (parts.length === 3) return msg('Droit manquant sur le jeton GitHub : {first} ; {second} ; {third}.', { first, second, third });
  return msg('Droit manquant sur le jeton GitHub : {permissions}.', { permissions: parts.join(' ; ') });
}

// GitHub does not always say which permission is missing (e.g. DELETE /subscription):
// the usual one for the call, from its path.
const GUESSED = [
  [/\/subscription$/, 'watching=write'],
  [/\/collaborators\/[^/]+$/, 'administration=write'],
  [/\/(vulnerability-alerts|automated-security-fixes|private-vulnerability-reporting|topics)$/, 'administration=write'],
  [/\/actions\/permissions\//, 'administration=write'],
  [/\/actions\/secrets\//, 'secrets=write'],
  [/\/labels(\/|$)/, 'issues=write'],
];
export function guessPermission(path) {
  const clean = String(path ?? '').split('?')[0];
  return GUESSED.find(([re]) => re.test(clean))?.[1] ?? null;
}

/** Security rule of the app: only repositories named gladys-… are ever reached. */
export function isGladysRepoName(name) {
  return /^gladys-/i.test(String(name ?? ''));
}

// Errors of fetch raised before anything is sent.
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

export class GitHubError extends Error {
  constructor(message, { status, method, path, permission, data, retryAfter, rateLimit, notSent } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.retryAfter = retryAfter ?? null; // seconds, on a secondary rate limit
    this.rateLimit = rateLimit ?? null; // { resetAt (ms) }, when the hourly quota is spent
    this.notSent = Boolean(notSent); // no connection: GitHub never got the call
    this.method = method;
    this.path = path;
    this.permission = permission;
    this.data = data;
  }
}

function rateLimitMessage(limit, per, resetAt) {
  const time = resetAt ? new Date(resetAt).toLocaleTimeString('fr-FR') : '';
  if (limit && time) return msg("Limite d'appels GitHub atteinte ({limit} {per}), réessayez après {time}.", { limit, per, time });
  if (limit) return msg("Limite d'appels GitHub atteinte ({limit} {per}).", { limit, per });
  if (time) return msg("Limite d'appels GitHub atteinte, réessayez après {time}.", { time });
  return msg("Limite d'appels GitHub atteinte.");
}

// Rate limit of each token (REST « core » quota, 5 000 calls an hour), read from
// the headers of every answer. Shared by every client using the same token.
// The background loops stop below RESERVE_CALLS (lowQuota), so that what a
// person clicks still has calls left; they start again after the reset.
export const RESERVE_CALLS = 500;
const quotas = new Map(); // "resource token" -> { remaining, limit, resetAt (ms) }
// The quotas followed: REST (« core »), GraphQL (files read together) and search.
export const QUOTA_RESOURCES = ['core', 'graphql', 'search'];
// Two answers of the same window can give reset times a second apart.
const QUOTA_RESET_SLACK_MS = 2000;
// Secondary rate limit: waits of this length at most are done here, then the
// call is sent again; a longer one is said to the caller (never a page stuck a minute).
export const SECONDARY_WAIT_MS = 15_000;
const SECONDARY_TRIES = 2;

// End date of each token, read from the header GitHub adds to every answer of a token
// that expires (« github-authentication-token-expiration: 2026-12-31 23:59:59 UTC »).
const expirations = new Map(); // token -> ms

/** "2026-12-31 23:59:59 UTC" (or "… +0100") -> ms, or null. */
export function parseTokenExpiration(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const iso = text.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/ UTC$/, 'Z').replace(/ ([+-]\d{2}):?(\d{2})$/, '$1:$2');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** End date (ms) of a GitHub token, when an answer of GitHub said it; else null. */
export function tokenExpiresAt(token) {
  return expirations.get(token) ?? null;
}

// Who spends the quota: each call counted in the quota (a 304 is not) is noted
// with its source, the label given by withSource() to the work around it
// (« Fin automatique », « Mes intégrations »…). Kept one hour.
const callSource = new AsyncLocalStorage();
export const OTHER_SOURCE = msg('clics et divers');
const HOUR_MS = 3600_000;
const calls = []; // [time (ms), token, source, free (304)], oldest first

/** Runs `fn` with its GitHub calls counted under `source`. */
export function withSource(source, fn) {
  return callSource.run(source, fn);
}

function noteCall(token, free, fallback) {
  const now = Date.now();
  let old = 0;
  while (old < calls.length && now - calls[old][0] > HOUR_MS) old += 1;
  if (old) calls.splice(0, old);
  calls.push([now, token, callSource.getStore() ?? fallback ?? OTHER_SOURCE, free]);
}

/**
 * GitHub calls of the last hour, by source (most counted first):
 * [{ source, count, free }]: `count` counted in the quota, `free` answered 304 (not counted).
 */
export function callsLastHour(token) {
  const since = Date.now() - HOUR_MS;
  const counts = new Map();
  for (const [t, tok, source, free] of calls) {
    if (t < since || (token !== undefined && tok !== token)) continue;
    const c = counts.get(source) ?? { source, count: 0, free: 0 };
    if (free) c.free += 1;
    else c.count += 1;
    counts.set(source, c);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || b.free - a.free);
}

// Remembered answers of conditional GETs, per client (enough for every launched
// repository: an answer pushed out too early costs a full call again; when one
// pass reads more than the store holds, every answer is pushed out before being
// asked again and no 304 is ever given). Kept compressed in Buffers: outside the
// JavaScript heap (192 MB in the Docker image), about 10 times smaller (lists of
// pull requests repeat whole repository objects). Bounded in number and in
// compressed size, the oldest used pushed out.
export const ETAG_ENTRIES = 6000;
export const ETAG_BYTES = 24 * 1024 * 1024;
const ETAG_MAX_ENTRY = 1024 * 1024; // bigger answers, compressed (logs, big files), are not kept

/** Answers kept for conditional GETs: url -> { etag, data (deflated text) }, least recently used first. */
class EtagStore {
  constructor() {
    this.map = new Map();
    this.bytes = 0;
    this.dirty = false; // changed since the last save to disk
  }

  get size() {
    return this.map.size;
  }

  get(url) {
    const entry = this.map.get(url);
    if (entry) {
      // Used again: moved to the end, the last pushed out.
      this.map.delete(url);
      this.map.set(url, entry);
    }
    return entry;
  }

  /** Text of an entry. */
  text(entry) {
    return inflateRawSync(entry.data).toString('utf8');
  }

  set(url, etag, text) {
    this.put(url, etag, deflateRawSync(Buffer.from(text, 'utf8'), { level: 1 }));
  }

  put(url, etag, data) {
    this.delete(url);
    if (data.length > ETAG_MAX_ENTRY) return;
    this.map.set(url, { etag, data });
    this.bytes += data.length;
    this.dirty = true;
    while (this.map.size > ETAG_ENTRIES || this.bytes > ETAG_BYTES) this.delete(this.map.keys().next().value);
  }

  delete(url) {
    const entry = this.map.get(url);
    if (!entry) return;
    this.bytes -= entry.data.length;
    this.map.delete(url);
  }

  clear() {
    this.map.clear();
    this.bytes = 0;
    this.dirty = true;
  }

  /** [[url, etag, data]], least recently used first (saved to disk). */
  dump() {
    return [...this.map].map(([url, { etag, data }]) => [url, etag, data]);
  }

  /** Entries of dump() (read from disk), before those already there. */
  restore(entries) {
    const current = [...this.map];
    this.clear();
    for (const entry of Array.isArray(entries) ? entries : []) {
      const [url, etag, data] = Array.isArray(entry) ? entry : [];
      if (typeof url === 'string' && typeof etag === 'string' && Buffer.isBuffer(data)) this.put(url, etag, data);
    }
    for (const [url, { etag, data }] of current) this.put(url, etag, data);
    this.dirty = false;
  }
}

// Repositories per GraphQL call of readFiles (a manifest weighs a few kB).
export const READ_FILES_CHUNK = 40;
// Repositories per GraphQL call of readBranches, and branches read in each.
export const READ_BRANCHES_CHUNK = 20;
export const BRANCHES_PER_REPO = 30;
// Repositories per GraphQL call of reposPushedAt (one date each).
export const PUSHED_AT_CHUNK = 50;

export class GitHub {
  constructor({ apiUrl, token, dryRun = false, timeoutMs = 20_000, onSimulated, etags = true, onlyGladys = false, allowRepos = [], source = null, secondaryWaitMs = SECONDARY_WAIT_MS } = {}) {
    this.secondaryWaitMs = secondaryWaitMs;
    this.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Secondary rate limit: no call before this time (ms), GitHub asks to stop meanwhile.
    this.pausedUntil = 0;
    this.pauseMessage = '';
    this.apiUrl = apiUrl;
    this.source = source; // label of its calls when no withSource() is around them
    // onlyGladys: every /repos/{owner}/{repo} call is refused unless the name starts
    // with gladys- (or is in allowRepos, e.g. the official template).
    this.onlyGladys = onlyGladys;
    this.allowRepos = new Set(allowRepos.map((r) => String(r).toLowerCase()));
    // A string, or a function (the token can be changed from the web page).
    this.tokenSource = token;
    this.dryRun = dryRun;
    this.timeoutMs = timeoutMs;
    this.onSimulated = onSimulated;
    // Conditional GETs: a 304 answer does not count in the GitHub rate limit.
    this.etags = etags ? new EtagStore() : null;
    // GETs being sent: the same one asked again meanwhile waits for the same answer.
    this.flights = new Map();
    // 404 answers remembered a while, for the reads that ask it (`missFor`):
    // GitHub gives no ETag on a 404, each one is counted in the quota.
    this.missing = new Map(); // url -> until (ms)
    this.writes = new Map(); // "/repos/owner/name" (lower case) -> number of writes, see #written
  }

  /** "/repos/owner/name" of a URL of the API, or ''. */
  #repoOf(url) {
    return url.startsWith(this.apiUrl) ? (/^\/repos\/[^/?#]+\/[^/?#]+/.exec(url.slice(this.apiUrl.length))?.[0] ?? '') : '';
  }

  /**
   * A write to `repo` starts or ends: what was read before it is not true any more. The 404
   * remembered are forgotten, a GET on its way is not shared with the next readers, and its
   * 404 is not remembered (it sees the number of writes change).
   */
  #written(repo) {
    if (!repo) return;
    this.forgetMissing(repo);
    const key = repo.toLowerCase();
    this.writes.set(key, (this.writes.get(key) ?? 0) + 1);
    for (const flight of [...this.flights.keys()]) {
      if (this.#repoOf(flight.split('\n')[2]).toLowerCase() === key) this.flights.delete(flight);
    }
  }

  /** Forgets the remembered 404 of a repository ("/repos/owner/name"), or all of them. */
  forgetMissing(repoPath) {
    if (!repoPath) return this.missing.clear();
    const prefix = `${this.apiUrl}${repoPath}`.toLowerCase();
    for (const url of [...this.missing.keys()]) {
      const low = url.toLowerCase();
      if (low === prefix || low.startsWith(`${prefix}/`) || low.startsWith(`${prefix}?`)) this.missing.delete(url);
    }
  }

  get token() {
    return (typeof this.tokenSource === 'function' ? this.tokenSource() : this.tokenSource) || '';
  }

  /** Last known quota of this token (REST by default, or 'graphql', 'search'): { remaining, limit, resetAt } or null. */
  quota(resource = 'core') {
    const key = `${resource} ${this.token}`;
    const q = quotas.get(key);
    if (!q) return null;
    if (q.resetAt && Date.now() >= q.resetAt) {
      quotas.delete(key);
      return null;
    }
    return q;
  }

  /** No call left until the reset (known from an earlier answer): the error to show, or null. */
  exhausted() {
    const q = this.quota();
    if (!q || q.remaining > 0) return null;
    return new GitHubError(rateLimitMessage(q.limit, msg('par heure pour ce jeton'), q.resetAt), { status: 403, rateLimit: { resetAt: q.resetAt } });
  }

  /** Fewer than RESERVE_CALLS calls left until the reset: background work waits. */
  lowQuota() {
    const q = this.quota();
    return Boolean(q && q.remaining < RESERVE_CALLS);
  }

  noteQuota(headers) {
    const expiration = this.token ? parseTokenExpiration(headers.get('github-authentication-token-expiration')) : null;
    if (expiration) expirations.set(this.token, expiration);
    const resource = headers.get('x-ratelimit-resource') ?? 'core';
    if (!this.token || !QUOTA_RESOURCES.includes(resource)) return;
    const remaining = Number(headers.get('x-ratelimit-remaining'));
    const reset = Number(headers.get('x-ratelimit-reset'));
    if (!Number.isFinite(remaining) || headers.get('x-ratelimit-remaining') === null) return;
    const key = `${resource} ${this.token}`;
    const next = { remaining, limit: Number(headers.get('x-ratelimit-limit')) || null, resetAt: reset ? reset * 1000 : null };
    // Answers sent together come back in any order, and GitHub's counters differ a little
    // from one server to another: within one window (same reset time), the lowest is kept,
    // so the number never goes up before the reset. An answer of an older window is ignored.
    const known = quotas.get(key);
    if (known?.resetAt && next.resetAt) {
      if (next.resetAt < known.resetAt - QUOTA_RESET_SLACK_MS) return;
      if (next.resetAt <= known.resetAt + QUOTA_RESET_SLACK_MS) {
        next.remaining = Math.min(next.remaining, known.remaining);
        next.resetAt = known.resetAt; // one time for the whole window (the alert is said once per reset)
      }
    }
    quotas.set(key, next);
  }

  /**
   * Sends a request. Returns { status, data, headers, simulated }.
   * `allow`: extra statuses accepted without throwing (e.g. [404]).
   * `simulate`: value (or function) returned instead of a write in DRY_RUN.
   * `missFor`: a 404 of this GET is remembered this long (ms) and answered without
   *   any call meanwhile; a write to the same repository forgets it.
   */
  async request(method, path, opts = {}) {
    for (let tries = 0; ; tries += 1) {
      // Paused by a secondary rate limit: a short rest is waited for, a long one is said at once (no call).
      const rest = this.pausedUntil - Date.now();
      if (rest > 0 && !(this.dryRun && !['GET', 'HEAD'].includes(method))) {
        if (rest > this.secondaryWaitMs) {
          throw new GitHubError(this.pauseMessage.replace(/\d+ s\.$/, `${Math.ceil(rest / 1000)} s.`), { status: 403, method, path, retryAfter: Math.ceil(rest / 1000) });
        }
        await this.sleep(rest);
        this.pausedUntil = 0;
      }
      try {
        return await this.once(method, path, opts);
      } catch (err) {
        if (!err.retryAfter) throw err;
        this.pausedUntil = Math.max(this.pausedUntil, Date.now() + err.retryAfter * 1000);
        this.pauseMessage = err.message;
        if (tries >= SECONDARY_TRIES || err.retryAfter * 1000 > this.secondaryWaitMs) throw err;
      }
    }
  }

  /** One try of request(). */
  async once(method, path, { body, allow = [], simulate, accept, raw = false, missFor = 0 } = {}) {
    this.guard(method, path);
    const write = !['GET', 'HEAD'].includes(method);
    if (write && this.dryRun) {
      this.onSimulated?.({ method, path, body });
      const data = typeof simulate === 'function' ? simulate() : (simulate ?? {});
      return { status: 0, data, headers: new Headers(), simulated: true };
    }

    const url = /^https?:\/\//.test(path) ? path : `${this.apiUrl}${path}`;
    const send = () => this.send(method, path, url, { body, accept });
    let pending;
    const repo = this.#repoOf(url);
    if (write) this.#written(repo);
    const writesBefore = this.writes.get(repo.toLowerCase());
    const missed = method === 'GET' && missFor > 0 ? this.missing.get(url) : undefined;
    if (missed && missed > Date.now()) {
      const data = { message: 'Not Found' };
      if (allow.includes(404)) return { status: 404, data, headers: new Headers(), simulated: false, remembered: true };
      throw this.error(method, path, { status: 404, headers: new Headers() }, data);
    }
    if (method === 'GET') {
      // Two loops (or two pages) asking the same thing at the same time: one call.
      const key = `${this.token}\n${accept ?? ''}\n${url}`;
      pending = this.flights.get(key);
      if (!pending) {
        pending = send();
        this.flights.set(key, pending);
        const sent = pending;
        const done = () => {
          if (this.flights.get(key) === sent) this.flights.delete(key);
        };
        pending.then(done, done);
      }
    } else {
      pending = send().finally(() => write && this.#written(repo));
    }
    const { status, ok, headers, text, cached } = await pending;
    if (method === 'GET' && missFor > 0) {
      if (status === 404) {
        this.missing.delete(url);
        if (this.writes.get(repo.toLowerCase()) === writesBefore) this.missing.set(url, Date.now() + missFor);
        if (this.missing.size > 2000) this.missing.delete(this.missing.keys().next().value);
      } else this.missing.delete(url);
    }
    // Parsed for each caller: one changing its data changes nothing for the others.
    let data = text;
    if (!raw && text) {
      try {
        data = JSON.parse(text);
      } catch {
        // keep the text (logs, raw files)
      }
    }
    if (cached) return { status: 200, data, headers, simulated: false, cached: true };
    if (ok || allow.includes(status)) return { status, data, headers, simulated: false };
    throw this.error(method, path, { status, headers }, data);
  }

  /** One HTTP exchange: { status, ok, headers, text, cached (answered 304, text kept) }. */
  async send(method, path, url, { body, accept }) {
    const headers = {
      accept: accept ?? 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': USER_AGENT,
    };
    const token = this.token;
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const kept = method === 'GET' && this.etags ? this.etags.get(url) : null;
    if (kept) headers['if-none-match'] = kept.etag;

    let response;
    let received = '';
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      // In the same try: the connection can be cut in the middle of the answer.
      if (response.status !== 304) received = await response.text();
    } catch (err) {
      const reason = err.name === 'TimeoutError' ? msg('délai dépassé') : err.cause?.code || err.message;
      throw new GitHubError(msg('GitHub injoignable ({reason})', { reason }), { method, path, notSent: NOT_SENT.has(err.cause?.code) });
    }

    this.noteQuota(response.headers);
    // Only the « core » quota (5 000 an hour): search and GraphQL have their own.
    if ((response.headers.get('x-ratelimit-resource') ?? 'core') === 'core') noteCall(token, response.status === 304, this.source);
    const cached = Boolean(response.status === 304 && kept);
    // A 304 gives the text kept.
    const text = cached ? this.etags.text(kept) : received;
    const etag = response.headers.get('etag');
    if (!cached && this.etags && method === 'GET' && response.status === 200 && etag) this.etags.set(url, etag, text);
    return { status: response.status, ok: response.ok, headers: response.headers, text, cached };
  }

  /** Refuses a call to a repository not named gladys-… (when onlyGladys is on). */
  guard(method, path) {
    if (!this.onlyGladys) return;
    let local = String(path);
    if (/^https?:\/\//.test(local)) {
      if (!this.apiUrl || !local.startsWith(this.apiUrl)) return; // another host (download links)
      local = local.slice(this.apiUrl.length);
    }
    // « .. », « \\ » and line breaks are resolved by fetch after this check: the call would reach
    // another repository than the one read below.
    const raw = local.split(/[?#]/)[0];
    if (/[\\\t\r\n]/.test(raw) || raw.split('/').some((part) => /^(?:\.|%2e){1,2}$/i.test(part))) {
      const err = new GitHubError(msg('Accès refusé par l’appli : adresse GitHub invalide.'), { status: 403, method, path });
      err.blocked = true;
      throw err;
    }
    if (/^\/repositories\//.test(local)) {
      throw new GitHubError(msg('Accès refusé par l’appli : appel par identifiant de dépôt non autorisé.'), { status: 403, method, path });
    }
    const match = /^\/repos\/([^/?#]+)\/([^/?#]+)/.exec(local);
    if (!match) return;
    const [, owner, repo] = match.map(decodeURIComponent);
    if (isGladysRepoName(repo) || this.allowRepos.has(`${owner}/${repo}`.toLowerCase())) return;
    const err = new GitHubError(msg('Accès refusé par l’appli : seuls les dépôts gladys-… sont autorisés ({repo}).', { repo: `${owner}/${repo}` }), { status: 403, method, path });
    err.blocked = true;
    throw err;
  }

  error(method, path, response, data) {
    const status = response.status;
    const apiMessage = typeof data === 'object' && data?.message ? data.message : '';
    const permission = describePermissions(
      response.headers.get('x-accepted-github-permissions') ||
        (status === 403 && /not accessible by (personal access|integration)/i.test(apiMessage) ? guessPermission(path) : null),
    );
    let message;
    if (status === 401) {
      message = msg('Jeton GitHub refusé (absent, expiré ou révoqué).');
    } else if (
      (status === 403 || status === 429) &&
      response.headers.get('x-ratelimit-remaining') === '0'
    ) {
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
      const limit = response.headers.get('x-ratelimit-limit');
      const per = response.headers.get('x-ratelimit-resource') === 'search' ? msg('par minute pour la recherche') : msg('par heure pour ce jeton');
      message = rateLimitMessage(limit, per, reset);
      return new GitHubError(message, { status, method, path, data, rateLimit: { resetAt: reset || null } });
    } else if ((status === 403 || status === 429) && (/secondary rate limit/i.test(apiMessage) || response.headers.get('retry-after'))) {
      // Too many writes close together (« secondary rate limit »): GitHub says how long to wait.
      const wait = Number(response.headers.get('retry-after')) || 60;
      message = msg("Limite secondaire de GitHub atteinte (trop d'actions rapprochées) : réessayez dans {seconds} s.", { seconds: wait });
      return new GitHubError(message, { status, method, path, data, retryAfter: wait });
    } else if ((status === 403 || status === 404) && permission) {
      message = permission;
    } else {
      const details =
        typeof data === 'object' && Array.isArray(data?.errors)
          ? data.errors.map((e) => e.message || e.code).filter(Boolean).join(', ')
          : '';
      const vars = { status, method, path, reply: apiMessage, details };
      if (apiMessage && details) message = msg('GitHub a répondu {status} à {method} {path} : {reply} ({details})', vars);
      else if (apiMessage) message = msg('GitHub a répondu {status} à {method} {path} : {reply}', vars);
      else if (details) message = msg('GitHub a répondu {status} à {method} {path} ({details})', vars);
      else message = msg('GitHub a répondu {status} à {method} {path}', vars);
    }
    return new GitHubError(message, { status, method, path, permission, data });
  }

  async get(path, opts) {
    return (await this.request('GET', path, opts)).data;
  }

  /** True when the resource exists (200), false on 404. */
  async exists(path) {
    const { status } = await this.request('GET', path, { allow: [404] });
    return status !== 404;
  }

  post(path, body, opts) {
    return this.request('POST', path, { ...opts, body });
  }

  put(path, body, opts) {
    return this.request('PUT', path, { ...opts, body });
  }

  patch(path, body, opts) {
    return this.request('PATCH', path, { ...opts, body });
  }

  delete(path, opts) {
    return this.request('DELETE', path, opts);
  }

  /**
   * GraphQL call; throws on errors (GitHub answers 200 with `errors`).
   * `partial`: what was read is returned even with errors (one repository not found among many).
   */
  async graphql(query, variables = {}, { partial = false } = {}) {
    const { data } = await this.request('POST', '/graphql', { body: { query, variables }, simulate: { data: {} } });
    if (data?.errors?.length && !(partial && data.data)) {
      throw new GitHubError(data.errors.map((e) => e.message).join(' ; '), { status: 200, method: 'POST', path: '/graphql' });
    }
    return data?.data ?? {};
  }

  /**
   * One file in many repositories, read together with GraphQL: READ_FILES_CHUNK
   * repositories per call, on GraphQL's own quota (not the 5 000 REST calls an hour).
   * @param {{ owner: string, repo: string, path: string, ref: string }[]} items
   * @returns {Promise<(string|null|undefined)[]>} for each item: the text, null (no such
   *   file on this branch), or undefined (not known: to be read with readFile).
   */
  async readFiles(items) {
    const out = new Array(items.length).fill(undefined);
    if (this.dryRun) return out;
    const allowed = [];
    items.forEach((item, i) => {
      try {
        this.guard('GET', `/repos/${item.owner}/${item.repo}`);
        if (item.ref && item.path) allowed.push(i);
      } catch {
        // refused by the app's rule: readFile says why
      }
    });
    for (let at = 0; at < allowed.length; at += READ_FILES_CHUNK) {
      const chunk = allowed.slice(at, at + READ_FILES_CHUNK);
      const variables = {};
      const fields = chunk.map((i, n) => {
        variables[`o${n}`] = items[i].owner;
        variables[`n${n}`] = items[i].repo;
        variables[`e${n}`] = `${items[i].ref}:${items[i].path}`;
        return `r${n}: repository(owner: $o${n}, name: $n${n}) { object(expression: $e${n}) { ... on Blob { text isTruncated } } }`;
      });
      const params = chunk.map((_, n) => `$o${n}: String!, $n${n}: String!, $e${n}: String!`).join(', ');
      let data;
      try {
        data = await this.graphql(`query(${params}) { ${fields.join(' ')} }`, variables, { partial: true });
      } catch {
        continue; // GraphQL refused or down: these are read one by one
      }
      chunk.forEach((i, n) => {
        const repo = data[`r${n}`];
        if (!repo) return; // not found, or not readable: readFile gives the real error
        if (repo.object === null) out[i] = null;
        else if (typeof repo.object?.text === 'string' && !repo.object.isTruncated) out[i] = repo.object.text;
      });
    }
    return out;
  }

  /**
   * Branches of many repositories, read together with GraphQL (READ_BRANCHES_CHUNK
   * repositories per call, on GraphQL's own quota). For each branch but the default
   * one: its last commit date, the commits it has that the default branch has not,
   * and its newest pull request.
   * @param {{ owner: string, repo: string, base: string }[]} items - base: default branch
   * @returns {Promise<(object|undefined)[]>} for each item: { total, branches: [{ name, date,
   *   ahead (null: not known), pr: { number, url, state: 'OPEN'|'MERGED'|'CLOSED' } | null,
   *   newer (true: commits pushed since its pull request was merged) }] },
   *   or undefined (not known: GraphQL refused, repository not found).
   */
  async readBranches(items) {
    const out = new Array(items.length).fill(undefined);
    if (this.dryRun) return out;
    const allowed = [];
    items.forEach((item, i) => {
      try {
        this.guard('GET', `/repos/${item.owner}/${item.repo}`);
        if (item.base) allowed.push(i);
      } catch {
        // refused by the app's rule
      }
    });
    for (let at = 0; at < allowed.length; at += READ_BRANCHES_CHUNK) {
      const chunk = allowed.slice(at, at + READ_BRANCHES_CHUNK);
      const variables = {};
      // compare: this branch as the base, the default branch as the head;
      // behindBy = commits of this branch that the default branch has not.
      const fields = chunk.map((i, n) => {
        variables[`o${n}`] = items[i].owner;
        variables[`n${n}`] = items[i].repo;
        variables[`d${n}`] = items[i].base;
        return `r${n}: repository(owner: $o${n}, name: $n${n}) { refs(refPrefix: "refs/heads/", first: ${BRANCHES_PER_REPO}) { totalCount nodes { name ` +
          `target { ... on Commit { oid committedDate } } compare(headRef: $d${n}) { behindBy } ` +
          'associatedPullRequests(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number url state headRefOid } } } } }';
      });
      const params = chunk.map((_, n) => `$o${n}: String!, $n${n}: String!, $d${n}: String!`).join(', ');
      let data;
      try {
        data = await this.graphql(`query(${params}) { ${fields.join(' ')} }`, variables, { partial: true });
      } catch {
        continue; // GraphQL refused or down: not known
      }
      chunk.forEach((i, n) => {
        const refs = data[`r${n}`]?.refs;
        if (!refs) return;
        const branches = (refs.nodes ?? [])
          .filter((b) => b && b.name !== items[i].base)
          .map((b) => {
            const { headRefOid, ...pr } = b.associatedPullRequests?.nodes?.[0] ?? {};
            const newer = pr.state === 'MERGED' && headRefOid && b.target?.oid && headRefOid !== b.target.oid;
            return {
              name: b.name,
              date: b.target?.committedDate ?? null,
              ahead: typeof b.compare?.behindBy === 'number' ? b.compare.behindBy : null,
              pr: pr.number ? pr : null,
              ...(newer ? { newer: true } : {}),
            };
          });
        out[i] = { total: Math.max(0, (refs.totalCount ?? branches.length + 1) - 1), branches };
      });
    }
    return out;
  }

  /**
   * Last push of many repositories (any branch: Claude's work, a merge, a new or deleted
   * branch), read together with GraphQL: 50 repositories per call, the cheapest query.
   * @param {{ owner: string, repo: string }[]} items
   * @returns {Promise<(number|undefined)[]>} for each item: the time (ms), or undefined (not known).
   */
  async reposPushedAt(items) {
    const out = new Array(items.length).fill(undefined);
    if (this.dryRun) return out;
    const allowed = [];
    items.forEach((item, i) => {
      try {
        this.guard('GET', `/repos/${item.owner}/${item.repo}`);
        allowed.push(i);
      } catch {
        // refused by the app's rule
      }
    });
    for (let at = 0; at < allowed.length; at += PUSHED_AT_CHUNK) {
      const chunk = allowed.slice(at, at + PUSHED_AT_CHUNK);
      const variables = {};
      const fields = chunk.map((i, n) => {
        variables[`o${n}`] = items[i].owner;
        variables[`n${n}`] = items[i].repo;
        return `r${n}: repository(owner: $o${n}, name: $n${n}) { pushedAt }`;
      });
      const params = chunk.map((_, n) => `$o${n}: String!, $n${n}: String!`).join(', ');
      let data;
      try {
        data = await this.graphql(`query(${params}) { ${fields.join(' ')} }`, variables, { partial: true });
      } catch {
        continue; // not known: read as before
      }
      chunk.forEach((i, n) => {
        const t = Date.parse(data[`r${n}`]?.pushedAt ?? '');
        if (Number.isFinite(t)) out[i] = t;
      });
    }
    return out;
  }

  /** Text content of a file, or null when it does not exist. */
  async readFile(owner, repo, path, ref, { missFor = 0 } = {}) {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const { status, data } = await this.request(
      'GET',
      `/repos/${owner}/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}${query}`,
      { allow: [404], missFor },
    );
    if (status === 404) return null;
    if (data?.encoding === 'base64') return Buffer.from(data.content, 'base64').toString('utf8');
    // Files over 1 MB: GitHub answers encoding « none » and an empty content (not the
    // file's): read through download_url.
    const tooBig = data?.encoding === 'none' || (data?.content === '' && Number(data?.size) > 0);
    if (!tooBig && typeof data?.content === 'string') return data.content;
    if (data?.download_url) {
      return (await this.request('GET', data.download_url, { raw: true, accept: '*/*' })).data;
    }
    return null;
  }
}
