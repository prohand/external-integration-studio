// -----------------------------------------------------------------------------
// Outbound HTTP helpers around the native fetch: timeout, generic User-Agent,
// readable errors. No personal data is ever sent in headers.
// -----------------------------------------------------------------------------

import { msg } from './i18n.js';

export const USER_AGENT = 'gladys-external-integration-studio';

export class HttpError extends Error {
  constructor(message, { status, url, body } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

const unreachable = (url, err) => {
  const reason = err.name === 'TimeoutError' ? msg('délai dépassé') : err.cause?.code || err.message;
  return new HttpError(msg('Impossible de joindre {host} ({reason})', { host: new URL(url).host, reason }), { url });
};

export async function httpRequest(url, { timeoutMs = 20_000, headers = {}, ...options } = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { 'user-agent': USER_AGENT, ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw unreachable(url, err);
  }
  return response;
}

export async function fetchText(url, options) {
  const response = await httpRequest(url, options);
  // The connection can be cut in the middle of the answer.
  const body = await response.text().catch((err) => {
    throw unreachable(url, err);
  });
  if (!response.ok) {
    throw new HttpError(msg('{host} a répondu {status}', { host: new URL(url).host, status: response.status }), {
      status: response.status,
      url,
      body: body.slice(0, 500),
    });
  }
  return body;
}

export async function fetchJson(url, options) {
  const text = await fetchText(url, { ...options, headers: { accept: 'application/json', ...options?.headers } });
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(msg('Réponse JSON invalide de {host}', { host: new URL(url).host }), { url });
  }
}
