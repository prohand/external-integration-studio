// -----------------------------------------------------------------------------
// Answers kept for the conditional GETs (ETag), saved to DATA_DIR: after a
// restart (update of the app…), the first pass over every repository is
// answered 304 (free) instead of costing the full GitHub quota again.
// Binary file (the answers are already compressed, never turned into one big
// string in the 192 MB heap), readable by the app user only. Each client's
// answers are kept with a fingerprint of its token: another token starts empty.
//
// Format: "GHC2", then records: u32 length + JSON { k: client, t: token
// fingerprint, u: url, e: etag }, u32 length + deflated text.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from './log.js';
import { msg } from './i18n.js';

export const GITHUB_CACHE_FILE = 'github-cache.bin';
const OLD_FILE = 'github-cache.json.gz'; // 0.21.0: one JSON string, too big for the heap
export const GITHUB_CACHE_SAVE_MS = 15 * 60_000;
const MAGIC = Buffer.from('GHC2');

/** Fingerprint of a token (never the token itself on disk). */
export const tokenFingerprint = (token) => createHash('sha256').update(String(token)).digest('hex').slice(0, 16);

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

/** Records of a file: key -> { token, entries: [[url, etag, data]] }. Stops at the first damaged record. */
export function parseCacheFile(buf) {
  const out = new Map();
  if (!buf || buf.length < MAGIC.length || !buf.subarray(0, MAGIC.length).equals(MAGIC)) return out;
  let at = MAGIC.length;
  while (at + 4 <= buf.length) {
    const metaLen = buf.readUInt32BE(at);
    if (at + 4 + metaLen + 4 > buf.length) break;
    let meta;
    try {
      meta = JSON.parse(buf.subarray(at + 4, at + 4 + metaLen).toString('utf8'));
    } catch {
      break;
    }
    at += 4 + metaLen;
    const dataLen = buf.readUInt32BE(at);
    if (at + 4 + dataLen > buf.length) break;
    // Copied: the answer does not keep the whole file in memory.
    const data = Buffer.from(buf.subarray(at + 4, at + 4 + dataLen));
    at += 4 + dataLen;
    if (typeof meta?.k !== 'string' || typeof meta.t !== 'string' || typeof meta.u !== 'string' || typeof meta.e !== 'string') continue;
    if (!out.has(meta.k)) out.set(meta.k, { token: meta.t, entries: [] });
    const client = out.get(meta.k);
    if (client.token === meta.t) client.entries.push([meta.u, meta.e, data]);
  }
  return out;
}

export class GithubCache {
  /** `keep(key)`: the answers of a client not seen since the start are still worth keeping (its person exists). */
  constructor(dataDir, { keep = () => true } = {}) {
    this.keep = keep;
    this.dir = dataDir || null;
    this.file = dataDir ? join(dataDir, GITHUB_CACHE_FILE) : null;
    this.saved = this.#read(); // key -> { token, entries }, until restored
    this.clients = new Map(); // key -> GitHub client
    this.saving = null;
  }

  #read() {
    if (!this.file) return new Map();
    try {
      return parseCacheFile(readFileSync(this.file));
    } catch (err) {
      if (err.code !== 'ENOENT') log.warn(msg('Réponses GitHub gardées illisibles ({file}), ignorées : {error}', { file: this.file, error: err.message }));
      return new Map();
    }
  }

  /** A new client: gets the answers saved for its key, if they were read with the same token. */
  attach(key, client) {
    this.clients.set(key, client);
    const saved = this.saved.get(key);
    this.saved.delete(key);
    if (saved && client.etags && client.token && saved.token === tokenFingerprint(client.token)) client.etags.restore(saved.entries);
  }

  /** Writes the answers when one client has new ones (atomic: temporary file + rename). */
  save() {
    this.saving ??= this.#save().finally(() => {
      this.saving = null;
    });
    return this.saving;
  }

  async #save() {
    if (!this.file) return false;
    const clients = [...this.clients].filter(([, c]) => c.etags && c.token);
    if (!clients.some(([, c]) => c.etags.dirty)) return false;
    const tmp = `${this.file}.tmp`;
    let handle;
    try {
      handle = await open(tmp, 'w', 0o600);
      await handle.write(MAGIC);
      // A person not seen since the restart: their answers stay in the file as they are.
      const waiting = [...this.saved].filter(([key]) => this.keep(key)).map(([key, { token, entries }]) => ({ key, token, entries }));
      const seen = clients.map(([key, client]) => {
        client.etags.dirty = false;
        return { key, token: tokenFingerprint(client.token), entries: client.etags.dump() };
      });
      for (const { key, token, entries } of [...seen, ...waiting]) {
        let chunk = [];
        for (const [url, etag, data] of entries) {
          const meta = Buffer.from(JSON.stringify({ k: key, t: token, u: url, e: etag }), 'utf8');
          chunk.push(u32(meta.length), meta, u32(data.length), data);
          if (chunk.length >= 400) {
            await handle.writev(chunk);
            chunk = [];
          }
        }
        if (chunk.length) await handle.writev(chunk);
      }
      await handle.close();
      handle = null;
      await rename(tmp, this.file);
      if (this.dir) await rm(join(this.dir, OLD_FILE), { force: true });
      return true;
    } catch (err) {
      await handle?.close().catch(() => {});
      for (const [, client] of clients) client.etags.dirty = true;
      log.warn(msg('Réponses GitHub non enregistrées : {error}', { error: err.message }));
      return false;
    }
  }
}
