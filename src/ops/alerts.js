// -----------------------------------------------------------------------------
// Alerts sent outside the app (Réglages → Alertes), when something needs a
// person: Claude stopped, CI still failing, GitHub quota almost spent, backup
// failed. Two formats:
//   - ntfy: the address of a topic (https://ntfy.sh/my-topic, or a self-hosted
//     server); sent as ntfy's JSON message (title and text in UTF-8);
//   - json: any webhook taking a JSON POST. The fields `text` and `content`
//     carry the whole message, so Slack, Mattermost and Discord webhooks work.
// The same alert (same key) is sent once a day at most. Title and message are
// written in French (msg()), sent in the language of Réglages → Alertes (`lang`).
// The alert also goes to the phones and browsers subscribed to the notifications
// (see push.js): those of the people it is for (`to`), the administrators by default.
// -----------------------------------------------------------------------------

import { USER_AGENT } from '../http.js';
import { log } from '../log.js';
import { msg, translate } from '../i18n.js';

const AGAIN_AFTER_MS = 24 * 3600_000;
const KEPT_MS = 7 * 24 * 3600_000;

/** Body and address of one alert, for a format. */
export function alertRequest(format, target, { title, message, link }) {
  const url = new URL(target);
  if (format === 'ntfy') {
    const parts = url.pathname.split('/').filter(Boolean);
    const topic = parts.pop();
    if (!topic) throw new Error(msg('adresse ntfy sans sujet (ex. https://ntfy.sh/mon-sujet)'));
    url.pathname = `/${parts.join('/')}`;
    return { url: url.toString(), body: { topic: decodeURIComponent(topic), title, message, ...(link ? { click: link } : {}), tags: ['warning'] } };
  }
  const text = `${title}\n${message}${link ? `\n${link}` : ''}`;
  return { url: url.toString(), body: { app: 'external-integration-studio', title, message, link: link ?? null, text, content: text, at: new Date().toISOString() } };
}

export class Alerts {
  /**
   * @param {object} o
   * @param {import('../db.js').Db} o.db
   * @param {() => { url: string, format: string, token: string }} o.target - '' url = alerts off
   * @param {() => string} [o.lang] - language of the alerts sent to the address: 'fr' or 'en'
   */
  constructor({ db, target, lang = () => 'fr', timeoutMs = 10_000, push = null }) {
    this.db = db;
    this.target = target;
    this.lang = lang;
    // { has(to) -> boolean, send(alert, to, key) -> devices reached }: notifications of the app (PWA).
    this.push = push;
    this.timeoutMs = timeoutMs;
    this.hookLate = new Set(); // keys the devices got while the alert address did not answer
    this.sent = 0;
    this.failed = 0;
  }

  get enabled() {
    return Boolean(this.target().url);
  }

  /** Sends now; throws with the reason when the service refuses. */
  async send(alert) {
    const { url, format, token } = this.target();
    if (!url) throw new Error(msg('Aucune adresse d’alerte réglée.'));
    const lang = this.lang();
    const request = alertRequest(format, url, { ...alert, title: translate(lang, alert.title), message: translate(lang, alert.message) });
    let response;
    try {
      response = await fetch(request.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT, ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(request.body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch (err) {
      throw new Error(msg('service d’alerte injoignable ({reason})', { reason: err.name === 'TimeoutError' ? msg('délai dépassé') : err.cause?.code || err.message }));
    }
    if (!response.ok) throw new Error(msg('le service d’alerte a répondu {status}', { status: response.status }));
  }

  /**
   * Sends the alert `key` unless it was sent in the last 24 hours, to the alert address
   * (when set) and to the devices of `to` (user ids; the administrators by default). Never throws:
   * a failed alert is logged (and counted), the work around it goes on.
   * Returns true when sent.
   */
  async notify(key, alert, { to } = {}) {
    const hook = this.enabled;
    const devices = Boolean(this.push?.has(to));
    if (!hook && !devices) return false;
    const last = this.db.state.alertsSent?.[key];
    const again = last && Date.now() - new Date(last).getTime() < AGAIN_AFTER_MS;
    // Already said to the devices, not to the address (it was down): only the address again.
    const late = again && hook && this.hookLate.has(key);
    if (again && !late) return false;
    let delivered = false;
    if (hook) {
      try {
        await this.send(alert);
        delivered = true;
        this.sent += 1;
        this.hookLate.delete(key);
      } catch (err) {
        this.failed += 1;
        this.hookLate.add(key);
        log.warn(msg('Alerte non envoyée ({title}) : {error}', { title: alert.title, error: err.message }));
      }
    }
    if (devices && !late && (await this.push.send(alert, to, key).catch(() => 0)) > 0) delivered = true;
    if (!delivered) return false;
    await this.db
      .update((state) => {
        const kept = Object.entries(state.alertsSent ?? {}).filter(([, at]) => Date.now() - new Date(at).getTime() < KEPT_MS);
        state.alertsSent = { ...Object.fromEntries(kept), [key]: new Date().toISOString() };
      })
      .catch(() => {});
    log.info(msg('Alerte envoyée : {title}', { title: alert.title }));
    return true;
  }

  /** The cause is over: the same alert may be sent again at once next time. */
  async clear(key) {
    this.hookLate.delete(key);
    if (!this.db.state.alertsSent?.[key]) return;
    await this.db.update((state) => {
      if (state.alertsSent) delete state.alertsSent[key];
    });
  }
}
