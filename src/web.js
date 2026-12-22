// -----------------------------------------------------------------------------
// HTTP plumbing on node:http: tiny router, JSON bodies and responses (gzip),
// reverse-proxy aware client info, static files.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { msg } from './i18n.js';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export class Router {
  constructor() {
    this.routes = [];
  }

  /**
   * `path` may contain ":param" segments, e.g. "/api/launches/:id".
   * `options`: { public } (no login needed), { role } (minimum role),
   * { restricted } (allowed before the password change / 2nd factor setup).
   */
  add(method, path, handler, options = {}) {
    const names = [];
    const pattern = path.replace(/:([a-zA-Z]+)/g, (_, name) => {
      names.push(name);
      return '([^/]+)';
    });
    this.routes.push({ method, regex: new RegExp(`^${pattern}$`), names, handler, options });
    return this;
  }

  get(path, handler, options) {
    return this.add('GET', path, handler, options);
  }

  post(path, handler, options) {
    return this.add('POST', path, handler, options);
  }

  put(path, handler, options) {
    return this.add('PUT', path, handler, options);
  }

  delete(path, handler, options) {
    return this.add('DELETE', path, handler, options);
  }

  match(method, path) {
    let pathMatched = false;
    for (const route of this.routes) {
      const m = route.regex.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = {};
      try {
        route.names.forEach((name, i) => {
          params[name] = decodeURIComponent(m[i + 1]);
        });
      } catch {
        return { badRequest: true }; // "%zz": not a valid URL
      }
      return { handler: route.handler, params, options: route.options };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }
}

/**
 * Client info. Behind a trusted reverse proxy (TRUST_PROXY=true), the client
 * address is the LAST X-Forwarded-For entry: the one the proxy appended. The
 * entries before it come from the client and can be anything.
 */
export function clientInfo(req, trustProxy) {
  const last = (h) => String(req.headers[h] ?? '').split(',').map((v) => v.trim()).filter(Boolean).at(-1) ?? '';
  const fromProxy = (h) => (trustProxy ? last(h) : '');
  return {
    ip: fromProxy('x-forwarded-for') || req.socket.remoteAddress || '',
    proto: fromProxy('x-forwarded-proto') || (req.socket.encrypted ? 'https' : 'http'),
    host: fromProxy('x-forwarded-host') || req.headers.host || '',
  };
}

/** Host name of a Host header ("[::1]:3000" -> "::1", "a.b:80" -> "a.b"). */
export function hostName(header) {
  const value = String(header ?? '').trim().toLowerCase();
  if (value.startsWith('[')) return value.slice(1, value.indexOf(']'));
  return value.replace(/:\d+$/, '');
}

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;

/**
 * DNS rebinding guard: IP addresses and localhost are accepted, a domain name
 * only when listed in ALLOWED_HOSTS ("*.example.org" allows subdomains).
 */
export function isHostAllowed(header, allowedHosts = []) {
  const host = hostName(header);
  if (!host) return false;
  if (host === 'localhost' || IPV4.test(host) || host.includes(':')) return true;
  return allowedHosts.some((rule) =>
    rule.startsWith('*.') ? host.endsWith(rule.slice(1)) && host.length > rule.length - 1 : host === rule,
  );
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy':
    "default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; " +
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

export function send(req, res, status, body, headers = {}) {
  let payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const out = { ...SECURITY_HEADERS, 'cache-control': 'no-store', ...headers };
  if (!out['content-type']) out['content-type'] = 'application/json; charset=utf-8';
  if (
    payload.length > 2048 &&
    /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) &&
    /json|text|javascript|css|html/.test(out['content-type'])
  ) {
    payload = gzipSync(payload);
    out['content-encoding'] = 'gzip';
    out.vary = 'Accept-Encoding';
  }
  out['content-length'] = Buffer.byteLength(payload);
  res.writeHead(status, out);
  res.end(req.method === 'HEAD' ? undefined : payload);
}

// A request body must arrive within this time (the server has no global request timeout:
// the live streams stay open): a client sending one byte a minute does not hold a connection.
export const BODY_TIMEOUT_MS = 30_000;

export async function readJsonBody(req, limit = 1_000_000, timeoutMs = BODY_TIMEOUT_MS) {
  const chunks = [];
  let size = 0;
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    req.destroy();
  }, timeoutMs);
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new ApiError(413, msg('Requête trop volumineuse.'));
      chunks.push(chunk);
    }
  } catch (err) {
    if (late) throw new ApiError(408, msg('Requête trop lente.'));
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (late) throw new ApiError(408, msg('Requête trop lente.'));
  if (!size) return {};
  if (!/application\/json/.test(String(req.headers['content-type'] ?? ''))) {
    throw new ApiError(415, msg('Le corps de la requête doit être du JSON.'));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, msg('JSON invalide.'));
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

/** If-None-Match: a list is possible, and a proxy that compresses turns "x" into W/"x". */
export function etagMatches(header, etag) {
  return String(header ?? '')
    .split(',')
    .some((value) => value.trim().replace(/^W\//, '') === etag);
}

/** Serves a file of `root`; `index.html` gets a <base href> matching BASE_PATH. */
export async function serveStatic(req, res, root, path, basePath) {
  const rel = path === '/' || path === '' ? 'index.html' : path.replace(/^\/+/, '');
  const file = normalize(join(root, rel));
  if (!file.startsWith(root + sep) || !MIME[extname(file)]) return false;
  let content;
  try {
    content = await readFile(file);
  } catch {
    return false;
  }
  if (rel === 'index.html') {
    content = content
      .toString('utf8')
      .replace(/<base href="[^"]*"\s*\/?>/, `<base href="${basePath}/" />`);
  }
  // The page and its code (HTML, JS modules, CSS) are checked again on every load
  // (ETag, 304 when unchanged): after an update, no old screen against a new server.
  // Fonts and images, which do not change with the code, are kept a day.
  const revalidate = /\.(html|js|css|webmanifest)$/.test(file);
  const etag = `"${createHash('sha1').update(content).digest('base64url')}"`;
  if (revalidate && etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { etag, 'cache-control': 'no-cache' });
    res.end();
    return true;
  }
  send(req, res, 200, content, {
    'content-type': MIME[extname(file)],
    'cache-control': revalidate ? 'no-cache' : 'public, max-age=86400',
    etag,
  });
  return true;
}
