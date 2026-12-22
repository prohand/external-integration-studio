// -----------------------------------------------------------------------------
// Polls GitHub every 20 s for the integrations whose "Développement" page is
// open (SSE channel "dev:<id>"), and pushes the changes. Nothing runs when no
// page is open. A page left open where nothing moves is read less often
// (see pollEvery): a forgotten tab does not send 1 000 requests an hour.
// -----------------------------------------------------------------------------

import { withSource } from '../github.js';
import { msg } from '../i18n.js';
import { log } from '../log.js';
import { devSnapshot, ensureBranchCi } from './dev.js';

export const DEV_POLL_MS = 20_000;
export const devChannel = (id) => `dev:${id}`;

/**
 * One poll every how many ticks, after `same` polls in a row without any change:
 * every tick while something runs (Claude, CI) or changed in the last 3 minutes
 * (9 polls at 20 s), then 1 in 3 (every minute), then 1 in 15 (every 5 minutes)
 * after about 15 minutes.
 */
export function pollEvery(same, busy) {
  if (busy || same < 9) return 1;
  return same < 21 ? 3 : 15;
}

/** Something is running in this snapshot: Claude, or the CI. */
const busyIn = (snap) =>
  Boolean(snap && ((snap.claudeRun && snap.claudeRun.status !== 'completed') || (snap.ci && !['completed', 'none'].includes(snap.ci.status))));

export class DevMonitor {
  /** ghFor(integ): GitHub client with the token of whoever launched it (or `gh` for all). */
  constructor({ hub, findInteg, gh, ghFor, intervalMs = DEV_POLL_MS }) {
    this.hub = hub;
    this.findInteg = findInteg;
    this.ghFor = ghFor ?? (() => gh);
    this.intervalMs = intervalMs;
    this.extra = null; // async (integ) => fields of the app added to each snapshot
    this.timers = new Map(); // id -> interval
    this.last = new Map(); // id -> { snap, key }
    this.memo = new Map(); // id -> per-integration memory
    this.running = new Map(); // id -> pending poll
    this.quiet = new Map(); // id -> { same: polls in a row without change, skipped: ticks since the last poll }
    hub.onChange((channel, count) => {
      if (!channel.startsWith('dev:')) return;
      const id = channel.slice(4);
      // Someone opens the page: back to the full rhythm.
      if (count > 0) this.quiet.delete(id);
      if (count > 0) this.watch(id);
      else this.unwatch(id);
    });
  }

  watch(id) {
    if (this.timers.has(id)) return;
    this.timers.set(
      id,
      setInterval(() => this.tick(id), this.intervalMs),
    );
    this.poll(id);
  }

  unwatch(id) {
    clearInterval(this.timers.get(id));
    this.timers.delete(id);
    this.quiet.delete(id);
  }

  /** Timer: polls, less often when nothing has changed for a while. */
  tick(id) {
    const quiet = this.quiet.get(id);
    if (quiet && quiet.skipped + 1 < pollEvery(quiet.same, busyIn(this.last.get(id)?.snap))) {
      quiet.skipped += 1;
      return null;
    }
    return this.poll(id);
  }

  stopAll() {
    for (const id of [...this.timers.keys()]) this.unwatch(id);
  }

  /** Polls now (one poll at a time per integration). */
  poll(id) {
    if (this.running.has(id)) return this.running.get(id);
    const promise = withSource(msg('page Développement ouverte'), () => this.#poll(id)).finally(() => this.running.delete(id));
    this.running.set(id, promise);
    return promise;
  }

  async #poll(id) {
    const integ = this.findInteg(id);
    if (!integ) return null;
    let snap;
    try {
      if (integ.simulate) {
        snap = { updatedAt: new Date().toISOString(), simulated: true, alerts: [], activity: [] };
      } else {
        if (!this.memo.has(id)) this.memo.set(id, {});
        const memo = this.memo.get(id);
        const gh = this.ghFor(integ);
        snap = await devSnapshot(gh, integ, memo);
        if (await ensureBranchCi(gh, integ, snap, memo)) {
          snap.ci = { ...snap.ci, status: 'requested' };
          snap.activity.unshift({
            t: new Date().toISOString(),
            kind: 'ci',
            text: msg('CI lancée sur {branch} ({sha})', { branch: snap.branch, sha: snap.ci.headSha.slice(0, 7) }),
            url: null,
          });
        }
        Object.assign(snap, await this.extra?.(integ));
      }
    } catch (err) {
      log.warn(msg('Suivi du développement {id} : {error}', { id, error: err.message }));
      this.hub.publish(devChannel(id), 'dev-error', { message: err.message, at: new Date().toISOString() });
      return this.last.get(id)?.snap ?? null;
    }
    const { updatedAt, ...rest } = snap;
    const key = JSON.stringify(rest);
    const same = this.last.get(id)?.key === key;
    this.quiet.set(id, { same: same ? (this.quiet.get(id)?.same ?? 0) + 1 : 0, skipped: 0 });
    if (!same) {
      this.last.set(id, { snap, key });
      this.hub.publish(devChannel(id), 'dev', snap);
    } else {
      this.last.get(id).snap.updatedAt = updatedAt;
      this.hub.publish(devChannel(id), 'dev-ping', { updatedAt });
    }
    return snap;
  }

  /** Last snapshot, or a fresh one. */
  async latest(id) {
    return this.last.get(id)?.snap ?? this.poll(id);
  }

  /** After an action (message, PR…), look again a few seconds later. */
  soon(id, ms = 4000) {
    this.quiet.delete(id); // something was just done: full rhythm again
    setTimeout(() => this.poll(id), ms).unref?.();
  }
}
