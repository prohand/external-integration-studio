// -----------------------------------------------------------------------------
// Automatic backup of state.json (the whole state of the app): one compressed
// copy a day in DATA_DIR/backups, the last BACKUP_KEEP kept (14 by default,
// 0 = off). Same disk as the data: it protects from a damaged file or a wrong
// move, not from the loss of the disk (copy the folder elsewhere for that).
// -----------------------------------------------------------------------------

import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGzip, gunzip } from 'node:zlib';
import { msg } from '../i18n.js';

const gunzipAsync = promisify(gunzip);

export const BACKUP_DIR = 'backups';
export const BACKUP_CHECK_MS = 3600_000;
const NAME = /^state-(\d{4}-\d{2}-\d{2})\.json\.gz$/;
// Copy of the state made just before a restoration (« Restaurer »): the way back.
const SAFETY = /^avant-restauration-(\d{4}-\d{2}-\d{2})-(\d{6})\.json\.gz$/;
const SAFETY_KEEP = 3;
// A state.json of hundreds of integrations weighs a few MB: far below this.
const MAX_STATE_BYTES = 200 * 1024 * 1024;

/** True when `state` looks like a state.json of the app (never a random JSON file). */
export function isState(state) {
  return Boolean(
    state &&
      typeof state === 'object' &&
      !Array.isArray(state) &&
      Array.isArray(state.integrations) &&
      state.settings &&
      typeof state.settings === 'object' &&
      state.secrets &&
      typeof state.secrets === 'object',
  );
}

/** "2026-11-30" in the time zone of the server (TZ). */
export function localDay(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/**
 * A state read from a backup, made quiet: what it was about to do on GitHub is not started
 * again days later. Planned batches are cancelled (as « Annuler le lot »), a batch cut in
 * the middle is over, the queued « Demander à Claude » and followed « Terminer » are dropped.
 */
export function settleRestored(state, now = new Date().toISOString()) {
  const neverStarted = (integ) => Object.values(integ.steps ?? {}).every((step) => step.status === 'todo');
  const forgotten = new Set();
  for (const batch of state.batches ?? []) {
    if (batch.status === 'scheduled') {
      for (const id of batch.ids ?? []) forgotten.add(id);
      Object.assign(batch, { status: 'cancelled', finishedAt: now });
    } else if (batch.status === 'running') Object.assign(batch, { status: 'done', finishedAt: now });
  }
  state.integrations = (state.integrations ?? []).filter((i) => !(forgotten.has(i.id) && neverStarted(i)));
  state.reservations = (state.reservations ?? []).filter((r) => !forgotten.has(r.integrationId));
  for (const integ of state.integrations) {
    delete integ.featuresQueued;
    if (integ.featuresFinish) delete integ.featuresFinish.follow;
    // Not taken for a publication cut by a restart, which goes on by itself at startup.
    for (const step of Object.values(integ.publishSteps ?? {})) {
      if (step.status !== 'running') continue;
      step.status = 'error';
      step.message = msg('Interrompue par un redémarrage de l’appli : relancez-la.');
    }
  }
  return state;
}

export class Backups {
  constructor({ dataDir, keep = 14, now = () => new Date() }) {
    this.source = join(dataDir, 'state.json');
    this.dir = join(dataDir, BACKUP_DIR);
    this.keep = keep;
    this.now = now;
    this.lastAt = null; // ms, last backup written or found
    this.lastError = null;
  }

  /** Names of the backups, oldest first. */
  async list() {
    const names = await readdir(this.dir).catch((err) => (err.code === 'ENOENT' ? [] : Promise.reject(err)));
    return names.filter((n) => NAME.test(n)).sort();
  }

  /** The backups and the copies made before a restoration, newest first: [{ name, kind, day, size, at }]. */
  async details() {
    const names = await readdir(this.dir).catch((err) => (err.code === 'ENOENT' ? [] : Promise.reject(err)));
    const out = [];
    for (const name of names) {
      const kind = NAME.test(name) ? 'daily' : SAFETY.test(name) ? 'safety' : null;
      if (!kind) continue;
      const info = await stat(join(this.dir, name)).catch(() => null);
      if (!info?.isFile()) continue;
      out.push({ name, kind, day: (NAME.exec(name) ?? SAFETY.exec(name))[1], size: info.size, at: new Date(info.mtimeMs).toISOString() });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name));
  }

  /** The file of the backup `name`, as it is on disk (compressed): to keep it elsewhere. */
  async file(name) {
    if (!NAME.test(String(name)) && !SAFETY.test(String(name))) throw new Error(msg('Nom de sauvegarde inconnu.'));
    try {
      return await readFile(join(this.dir, name));
    } catch (err) {
      throw new Error(err.code === 'ENOENT' ? msg('Sauvegarde {name} introuvable.', { name }) : msg('Sauvegarde {name} illisible ({error}).', { name, error: err.message }));
    }
  }

  /** The state kept in the backup `name`. Throws (in French) when it is not a backup of the app. */
  async read(name) {
    if (!NAME.test(String(name)) && !SAFETY.test(String(name))) throw new Error(msg('Nom de sauvegarde inconnu.'));
    let text;
    try {
      text = (await gunzipAsync(await readFile(join(this.dir, name)), { maxOutputLength: MAX_STATE_BYTES })).toString('utf8');
    } catch (err) {
      throw new Error(err.code === 'ENOENT' ? msg('Sauvegarde {name} introuvable.', { name }) : msg('Sauvegarde {name} illisible ({error}).', { name, error: err.message }));
    }
    let state;
    try {
      state = JSON.parse(text);
    } catch {
      throw new Error(msg('Sauvegarde {name} illisible : ce n’est pas du JSON.', { name }));
    }
    if (!isState(state)) throw new Error(msg('Sauvegarde {name} refusée : ce n’est pas un état de l’appli.', { name }));
    return state;
  }

  /** Copy of the current state.json, made just before a restoration; the last 3 are kept. Returns its name. */
  async safetyCopy() {
    if (!(await stat(this.source).catch(() => null))) return null;
    const now = this.now();
    const p = (n) => String(n).padStart(2, '0');
    const name = `avant-restauration-${localDay(now)}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.json.gz`;
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = join(this.dir, `${name}.tmp`);
    await pipeline(createReadStream(this.source), createGzip(), createWriteStream(tmp, { mode: 0o600 }));
    await rename(tmp, join(this.dir, name));
    const copies = (await readdir(this.dir)).filter((n) => SAFETY.test(n)).sort();
    for (const old of copies.slice(0, Math.max(0, copies.length - SAFETY_KEEP))) await rm(join(this.dir, old), { force: true });
    return name;
  }

  /**
   * Writes today's backup when it is not there yet, then removes the oldest
   * ones. Returns the name of the file written, or null (already done, off,
   * or nothing to save yet).
   */
  async run() {
    if (!this.keep) return null;
    try {
      const name = `state-${localDay(this.now())}.json.gz`;
      const existing = await this.list();
      let written = null;
      if (!existing.includes(name) && (await stat(this.source).catch(() => null))) {
        await mkdir(this.dir, { recursive: true, mode: 0o700 });
        const tmp = join(this.dir, `${name}.tmp`);
        // state.json is replaced by a rename: the copy is always a whole file.
        await pipeline(createReadStream(this.source), createGzip(), createWriteStream(tmp, { mode: 0o600 }));
        await rename(tmp, join(this.dir, name));
        written = name;
        existing.push(name);
        existing.sort();
      }
      for (const old of existing.slice(0, Math.max(0, existing.length - this.keep))) await rm(join(this.dir, old), { force: true });
      if (existing.length) this.lastAt = written ? Date.now() : (this.lastAt ?? (await stat(join(this.dir, existing.at(-1))).then((s) => s.mtimeMs, () => null)));
      this.lastError = null;
      return written;
    } catch (err) {
      this.lastError = err.message;
      throw err;
    }
  }
}
