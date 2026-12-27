// -----------------------------------------------------------------------------
// « Tester le jeton Claude » : checks a saved Claude token with the official
// Claude Code, the way the launches will use it.
//
//   1. the Claude Code package is downloaded (npm) into DATA_DIR/claude-check;
//   2. `claude -p "Réponds seulement : OK"` runs with the token in
//      CLAUDE_CODE_OAUTH_TOKEN (one turn, JSON output);
//   3. the answer says if the token works; the folder is DELETED (also on
//      cancel, error, timeout, and at startup for leftovers).
//
// One test at a time. The command gets a minimal environment: the token to
// test and the proxy settings, never the GitHub token or the app password.
// It uses a tiny part of the subscription of the token's owner.
// -----------------------------------------------------------------------------

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_STEPS, childEnv, tail } from './claude-setup.js';
import { log, redact } from './log.js';
import { msg } from './i18n.js';

const RUNNING = ['installing', 'running'];

/** The JSON result printed by `claude -p --output-format json` (last JSON line). */
export function parseResult(stdout) {
  const lines = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (const line of lines.reverse()) {
    try {
      const data = JSON.parse(line);
      if (data && typeof data === 'object' && 'is_error' in data) return data;
    } catch {
      // not the result line
    }
  }
  return null;
}

/** Plain French message for the usual refusals. */
function explain(text) {
  const t = String(text ?? '');
  if (/expired/i.test(t)) return msg('Jeton expiré : générez-en un nouveau. ({details})', { details: t });
  if (/invalid|unauthori[sz]ed|401|authentication|\/login/i.test(t)) {
    return msg('Jeton refusé par Claude (invalide ou révoqué) : générez-en un nouveau avec « claude setup-token » et collez la longue ligne qui commence par « sk-ant-oat01- » (pas le code affiché après la connexion). ({details})', { details: t });
  }
  if (/rate.?limit|usage limit|429/i.test(t)) return msg('Le jeton marche, mais la limite de l’abonnement est atteinte pour le moment. ({details})', { details: t });
  return t;
}

export class ClaudeTokenTester {
  /**
   * @param {object} o
   * @param {string} o.dataDir
   */
  constructor({ dataDir, steps = DEFAULT_STEPS, timeoutMs = 5 * 60_000 }) {
    this.root = join(dataDir, 'claude-check');
    this.steps = steps;
    this.timeoutMs = timeoutMs;
    this.job = null;
  }

  /** Leftovers of a test stopped by a restart. */
  async cleanup() {
    await rm(this.root, { recursive: true, force: true, maxRetries: 3 }).catch((err) =>
      log.warn(msg('Dossier {dir} non supprimé : {error}', { dir: this.root, error: err.message })),
    );
  }

  active() {
    return this.job && RUNNING.includes(this.job.state) ? this.job : null;
  }

  view(job) {
    if (!job) return { state: 'idle' };
    return {
      state: job.state,
      target: job.target,
      message: job.message ?? null,
      error: job.error ?? null,
      startedAt: new Date(job.startedAt).toISOString(),
    };
  }

  /** Status for this person (another person's test is not shown). */
  status(ownerId) {
    return this.job?.ownerId === ownerId ? this.view(this.job) : { state: 'idle', busy: Boolean(this.active()) };
  }

  /** Starts a test of `token`. `target`: 'personal' or 'shared' (shown back only). */
  start({ ownerId, username, target, token, model = '' }) {
    const running = this.active();
    if (running && running.ownerId !== ownerId) {
      throw Object.assign(new Error(msg('Un autre test est en cours : réessayez dans quelques minutes.')), { status: 409 });
    }
    if (running) this.stop(running, 'cancelled');
    const job = {
      id: randomUUID(),
      ownerId,
      username,
      target,
      token,
      model,
      state: 'installing',
      message: null,
      error: null,
      startedAt: Date.now(),
      child: null,
    };
    job.dir = join(this.root, job.id);
    job.timer = setTimeout(() => this.fail(job, msg('Délai dépassé (5 minutes) : vérifiez l’accès du serveur à Internet.')), this.timeoutMs);
    job.timer.unref?.();
    this.job = job;
    // stop() waits for the folders before deleting them (cancel right after start).
    job.ready = Promise.all(['home', 'tmp', 'work'].map((sub) => mkdir(join(job.dir, sub), { recursive: true, mode: 0o700 })));
    this.run(job).catch((err) => this.fail(job, err.message));
    return this.view(job);
  }

  async run(job) {
    await job.ready;
    if (job.state !== 'installing') return; // cancelled meanwhile: stop() deletes the folder
    log.info(msg('Test du jeton Claude : téléchargement de Claude Code pour {username}', { username: job.username }));
    const install = this.steps.install(job.dir);
    const installed = await this.runCommand(job, install.file, install.args, childEnv(job.dir));
    if (job.state !== 'installing') return;
    if (installed.code !== 0) {
      const output = tail(installed.output);
      const vars = { code: installed.code, output };
      this.fail(job, (output.trim() ? msg('Téléchargement de Claude Code impossible (npm, code {code}). {output}', vars) : msg('Téléchargement de Claude Code impossible (npm, code {code}).', vars)).trim());
      return;
    }

    job.state = 'running';
    const check = this.steps.check(job.dir, { model: job.model });
    const env = {
      ...childEnv(job.dir),
      CLAUDE_CODE_OAUTH_TOKEN: job.token,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    };
    const result = await this.runCommand(job, check.file, check.args, env, join(job.dir, 'work'));
    if (job.state !== 'running') return;
    const data = parseResult(result.stdout);
    if (data && !data.is_error) {
      const answer = String(data.result ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const vars = { model: job.model, answer };
      const said = job.model
        ? answer
          ? msg('Le jeton fonctionne avec le modèle {model} : Claude a répondu « {answer} ».', vars)
          : msg('Le jeton fonctionne avec le modèle {model} : Claude a répondu.', vars)
        : answer
          ? msg('Le jeton fonctionne : Claude a répondu « {answer} ».', vars)
          : msg('Le jeton fonctionne : Claude a répondu.', vars);
      this.stop(job, 'done', null, said);
      log.info(msg('Jeton Claude testé avec succès ({username}, {target})', { username: job.username, target: job.target }));
      return;
    }
    const why = data ? explain(data.result || data.subtype) : explain(tail(result.output)) || msg('Claude Code s’est arrêté (code {code}).', { code: result.code });
    this.fail(job, why);
  }

  /** Runs a command (argument list, no shell); resolves with its exit code and output. */
  runCommand(job, file, args, env, cwd = job.dir) {
    return new Promise((resolve, reject) => {
      const child = spawn(file, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      job.child = child;
      let output = '';
      let stdout = '';
      child.stdout.on('data', (d) => {
        stdout = (stdout + d).slice(-100_000);
        output = (output + d).slice(-20_000);
      });
      child.stderr.on('data', (d) => {
        output = (output + d).slice(-20_000);
      });
      child.on('error', (err) => reject(new Error(err.code === 'ENOENT' ? msg('Commande « {command} » introuvable.', { command: file }) : err.message)));
      child.on('exit', () => {
        job.child = null;
      });
      // « close », not « exit »: everything it wrote has been read.
      child.on('close', (code) => {
        resolve({ code, stdout, output });
      });
    });
  }

  cancel(ownerId) {
    const job = this.job;
    if (job && job.ownerId === ownerId && this.active() === job) this.stop(job, 'cancelled');
    return this.status(ownerId);
  }

  fail(job, message) {
    if (this.active() !== job) return;
    log.warn(msg('Test du jeton Claude en échec ({username}) : {error}', { username: job.username, error: redact(message) }));
    this.stop(job, 'error', message);
  }

  /** Stops the commands, forgets the token and deletes the downloaded folder. */
  stop(job, state, error, message) {
    job.state = state;
    if (error) job.error = redact(error);
    if (message) job.message = message;
    job.token = null;
    clearTimeout(job.timer);
    if (job.child?.pid) {
      try {
        process.kill(-job.child.pid, 'SIGKILL');
      } catch {
        job.child.kill('SIGKILL');
      }
    }
    job.child = null;
    job.removed = Promise.resolve(job.ready)
      .catch(() => {})
      .then(() => rm(job.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
      .catch((err) => log.warn(msg('Dossier {dir} non supprimé : {error}', { dir: job.dir, error: err.message })));
  }

  /** Server shutdown: nothing left behind. */
  async close() {
    if (this.active()) this.stop(this.job, 'cancelled');
    await this.job?.removed;
  }
}
