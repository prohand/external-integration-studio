// -----------------------------------------------------------------------------
// "Générer mon jeton" : runs the official `claude setup-token` on the server,
// so a Claude token can be made without a computer (the sign-in happens on
// any device, a phone for instance).
//
//   1. the Claude Code package is downloaded (npm) into DATA_DIR/claude-setup;
//   2. `claude setup-token` runs in a pseudo-terminal (`script`, util-linux):
//      it prints a sign-in link and waits for the code shown after sign-in;
//   3. the person opens the link, signs in, pastes the code in the web page;
//   4. the token printed by the command is saved, and the folder is DELETED
//      (also on cancel, error, timeout, and at startup for leftovers).
//
// One generation at a time. The command gets a minimal environment: never
// the GitHub token, the app password or anything else from the app.
// -----------------------------------------------------------------------------

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { log, redact } from './log.js';
import { msg } from './i18n.js';

export const CLAUDE_PACKAGE = '@anthropic-ai/claude-code@latest';
// Only a complete token: followed by something else (the output can arrive in pieces).
const TOKEN = /sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{20,}(?=[^A-Za-z0-9_-])/;
// Only links of Anthropic are shown to the user.
const SIGN_IN_URL = /https:\/\/(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\/[^\s\x07\x1b"'<>]+/;
const PASSTHROUGH_ENV = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
];

// A long-lived token of `claude setup-token`: "sk-ant-oat01-…".
const TOKEN_FORMAT = /^sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{20,}$/;

/** Why a pasted value is not a Claude token (null when it looks like one). */
export function claudeTokenProblem(value) {
  const text = String(value ?? '').trim();
  if (TOKEN_FORMAT.test(text)) return null;
  // Whole sentences (each one a text of its own for the translation).
  if (text.includes('#')) {
    return msg('Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ». Ce que vous avez collé ressemble au code affiché après la connexion (avec un « # ») : ce code n’est pas le jeton.');
  }
  if (/\s/.test(text)) {
    return msg('Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ». Il contient un espace ou un retour à la ligne : copiez-le en entier, sur une seule ligne.');
  }
  return msg('Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ».');
}

/** "sk-ant-oat01-…AbCd": enough to recognize a token, never enough to use it. */
export function claudeTokenHint(token) {
  const text = String(token ?? '');
  if (!text) return null;
  const prefix = /^sk-ant-[a-z0-9]+-/.exec(text)?.[0];
  return prefix ? `${prefix}…${text.slice(-4)}` : msg('(format inconnu, {count} caractères)', { count: text.length });
}

/** Terminal output -> plain text (colors, cursor moves, links removed). */
export function plainText(raw) {
  return String(raw)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC (links, titles)
    .replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, ' ') // CSI (colors, cursor)
    .replace(/\x1b[()*+][0-9A-Za-z]/g, '') // character sets ("(B" left in the messages)
    .replace(/\x1b[@-_]/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
}

/** The sign-in link: from the terminal hyperlink, else from the text. */
export function findSignInUrl(raw) {
  const osc = /\x1b\]8;[^;]*;([^\x07\x1b]+)/g;
  for (const m of String(raw).matchAll(osc)) {
    if (SIGN_IN_URL.test(m[1])) return m[1].match(SIGN_IN_URL)[0];
  }
  return plainText(raw).match(SIGN_IN_URL)?.[0] ?? null;
}

export const findToken = (raw) => plainText(raw).match(TOKEN)?.[0] ?? null;
export const asksForCode = (raw) => /Paste\s*code/i.test(plainText(raw));

/** Last readable lines of the output, for an error message. */
export function tail(raw) {
  const lines = plainText(raw)
    .split(/[\r\n]+/)
    .map((l) => l.replace(/\s+/g, ' ').replace(/[─│╭╮╰╯·✢✶✻✽*]+/g, '').trim())
    .filter((l) => l.length > 3);
  return redact(lines.slice(-3).join(' · ')).slice(0, 300);
}

export function childEnv(dir) {
  const env = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: join(dir, 'home'),
    // Not /tmp: in the container it is a tmpfs, that is memory.
    TMPDIR: join(dir, 'tmp'),
    TERM: 'xterm-256color',
    LANG: 'C.UTF-8',
    BROWSER: 'false', // no browser on a server: the link is shown instead
    DISABLE_AUTOUPDATER: '1',
    npm_config_cache: join(dir, 'npm-cache'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
  for (const name of PASSTHROUGH_ENV) if (process.env[name]) env[name] = process.env[name];
  return env;
}

const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Default steps; the tests replace them with a fake command. */
export const DEFAULT_STEPS = {
  install: (dir) => ({
    file: 'npm',
    args: ['install', '--prefix', dir, '--no-save', '--omit=dev', '--loglevel=error', CLAUDE_PACKAGE],
  }),
  command: (dir) => ({
    file: 'script',
    // util-linux `script`: a pseudo-terminal, as the command needs one.
    args: [
      '-q',
      '-f',
      '-c',
      `stty cols 2000 rows 50 2>/dev/null; exec ${shellQuote(join(dir, 'node_modules', '.bin', 'claude'))} setup-token`,
      '/dev/null',
    ],
  }),
  // « Tester le jeton » (claude-check.js): one short question, no terminal needed.
  check: (dir, { model } = {}) => ({
    file: join(dir, 'node_modules', '.bin', 'claude'),
    args: ['-p', 'Réponds seulement : OK', '--max-turns', '1', '--output-format', 'json', ...(model ? ['--model', model] : [])],
  }),
};

export class ClaudeTokenGenerator {
  /**
   * @param {object} o
   * @param {string} o.dataDir
   * @param {(job, token) => Promise<void>} o.onToken - saves the token
   */
  constructor({ dataDir, onToken, steps = DEFAULT_STEPS, timeoutMs = 10 * 60_000, codeTimeoutMs = 90_000, enterDelayMs = 400 }) {
    this.root = join(dataDir, 'claude-setup');
    this.onToken = onToken;
    this.steps = steps;
    this.timeoutMs = timeoutMs;
    this.codeTimeoutMs = codeTimeoutMs;
    this.enterDelayMs = enterDelayMs;
    this.job = null;
  }

  /** Leftovers of a generation stopped by a restart. */
  async cleanup() {
    await rm(this.root, { recursive: true, force: true, maxRetries: 3 }).catch((err) =>
      log.warn(msg('Dossier {dir} non supprimé : {error}', { dir: this.root, error: err.message })),
    );
  }

  active() {
    return this.job && ['installing', 'starting', 'waiting_code', 'checking'].includes(this.job.state) ? this.job : null;
  }

  view(job) {
    if (!job) return { state: 'idle' };
    return {
      state: job.state,
      target: job.target,
      url: job.state === 'waiting_code' || job.state === 'checking' ? job.url : null,
      error: job.error ?? null,
      startedAt: new Date(job.startedAt).toISOString(),
    };
  }

  /** Status for this person (another person's generation is not shown). */
  status(ownerId) {
    return this.job?.ownerId === ownerId ? this.view(this.job) : { state: 'idle', busy: Boolean(this.active()) };
  }

  /** Starts a generation. `target`: 'personal' (the person) or 'shared'. */
  start({ ownerId, username, target }) {
    const running = this.active();
    if (running && running.ownerId !== ownerId) {
      const err = new Error(msg('Une autre génération est en cours : réessayez dans quelques minutes.'));
      err.status = 409;
      throw err;
    }
    if (running) this.stop(running, 'cancelled');
    const job = {
      id: randomUUID(),
      ownerId,
      username,
      target,
      state: 'installing',
      url: null,
      error: null,
      startedAt: Date.now(),
      output: '',
      child: null,
    };
    job.dir = join(this.root, job.id);
    job.timer = setTimeout(() => this.fail(job, msg('Délai dépassé (10 minutes) : recommencez.')), this.timeoutMs);
    job.timer.unref?.();
    this.job = job;
    this.run(job).catch((err) => this.fail(job, err.message));
    return this.view(job);
  }

  async run(job) {
    await mkdir(join(job.dir, 'home'), { recursive: true, mode: 0o700 });
    await mkdir(join(job.dir, 'tmp'), { recursive: true, mode: 0o700 });
    if (job.state !== 'installing') {
      // Cancelled (or timed out) meanwhile: nothing downloaded, nothing left behind.
      await rm(job.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      return;
    }
    log.info(msg('Jeton Claude : téléchargement de Claude Code pour {username}', { username: job.username }));
    const install = this.steps.install(job.dir);
    await this.runInstall(job, install.file, install.args);
    if (job.state !== 'installing') return;

    job.state = 'starting';
    const command = this.steps.command(job.dir);
    const child = spawn(command.file, command.args, {
      cwd: job.dir,
      env: childEnv(job.dir),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true, // its own process group: killed as a whole
    });
    job.child = child;
    const onData = (chunk) => {
      job.output = (job.output + chunk.toString('utf8')).slice(-200_000);
      this.watch(job);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.stdin.on('error', () => {});
    child.on('error', (err) =>
      this.fail(job, err.code === 'ENOENT' ? msg('Commande « {command} » introuvable dans l’image.', { command: command.file }) : err.message),
    );
    child.on('exit', () => {
      job.child = null;
    });
    // « close », not « exit »: everything it wrote has been read.
    child.on('close', () => {
      // A token printed last, with nothing after it.
      const last = job.state === 'checking' ? findToken(`${job.output}\n`) : null;
      if (last) {
        this.succeed(job, last);
        return;
      }
      if (this.active() === job) {
        const output = tail(job.output);
        const said = output.trim() ? msg('La commande s’est arrêtée sans donner de jeton. {output}', { output }) : msg('La commande s’est arrêtée sans donner de jeton.');
        this.fail(job, said.trim());
      }
    });
  }

  /** Runs the install step (argument list, no shell); resolves when it succeeds. */
  runInstall(job, file, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(file, args, { cwd: job.dir, env: childEnv(job.dir), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      job.child = child;
      let output = '';
      const keep = (d) => {
        output = (output + d).slice(-20_000);
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.on('error', (err) =>
        reject(new Error(err.code === 'ENOENT' ? msg('Commande « {command} » introuvable.', { command: file }) : err.message)),
      );
      child.on('exit', () => {
        job.child = null;
      });
      child.on('close', (code) => {
        if (code === 0) resolve();
        else if (job.state === 'installing') {
          const out = tail(output);
          const said = out.trim() ? msg('Téléchargement de Claude Code impossible (npm, code {code}). {output}', { code, output: out }) : msg('Téléchargement de Claude Code impossible (npm, code {code}).', { code });
          reject(new Error(said.trim()));
        } else resolve();
      });
    });
  }

  watch(job) {
    if (job.state === 'starting') {
      const url = findSignInUrl(job.output);
      if (url && asksForCode(job.output)) {
        job.url = url;
        job.state = 'waiting_code';
        job.output = ''; // what comes next is the answer to the code
      }
      return;
    }
    if (job.state === 'checking') {
      const token = findToken(job.output);
      if (token) {
        this.succeed(job, token);
        return;
      }
      // Code refused: Claude Code waits for "Enter to retry"; say why at once.
      const refused = /OAuth error:\s*([\s\S]+?)\s*(?:Press Enter|Sign in again)/i.exec(plainText(job.output));
      if (refused) {
        const reason = refused[1].replace(/\s+/g, ' ').trim().slice(0, 200);
        this.fail(job, msg('Code refusé par Claude ({reason}). Recommencez la génération : nouveau lien, nouvelle connexion, puis collez le nouveau code (bouton « Copier le code »).', { reason }));
      }
    }
  }

  submitCode(ownerId, code) {
    const job = this.active();
    if (!job || job.ownerId !== ownerId) throw Object.assign(new Error(msg('Aucune génération en cours.')), { status: 409 });
    if (job.state !== 'waiting_code') throw Object.assign(new Error(msg('Pas encore prêt : attendez le lien de connexion.')), { status: 409 });
    const clean = String(code ?? '').trim();
    if (!/^[\x21-\x7e]{8,500}$/.test(clean)) {
      throw Object.assign(new Error(msg('Code invalide : copiez le code entier affiché après la connexion.')), { status: 400 });
    }
    job.state = 'checking';
    job.output = '';
    // The code, then Enter on its own: sent together, Claude Code takes the
    // whole chunk as pasted text and never sees Enter (it waits forever).
    job.child?.stdin.write(clean);
    job.enterTimer = setTimeout(() => {
      if (this.active() === job) job.child?.stdin.write('\r');
    }, this.enterDelayMs);
    job.enterTimer.unref?.();
    clearTimeout(job.codeTimer);
    job.codeTimer = setTimeout(
      () => {
        const output = tail(job.output);
        const said = output.trim() ? msg('Pas de jeton reçu après le code. {output}', { output }) : msg('Pas de jeton reçu après le code.');
        this.fail(job, said.trim());
      },
      this.codeTimeoutMs,
    );
    job.codeTimer.unref?.();
    return this.view(job);
  }

  cancel(ownerId) {
    const job = this.job;
    if (job && job.ownerId === ownerId) this.stop(job, 'cancelled');
    return this.status(ownerId);
  }

  async succeed(job, token) {
    if (this.active() !== job) return;
    job.state = 'saving';
    // The timeouts must not turn a token being saved into an error.
    clearTimeout(job.timer);
    clearTimeout(job.codeTimer);
    try {
      await this.onToken(job, token);
      this.stop(job, 'done');
      log.info(msg('Jeton Claude généré pour {username}', { username: job.username }));
    } catch (err) {
      this.stop(job, 'error', msg('Jeton reçu mais non enregistré : {error}', { error: err.message }));
    }
  }

  fail(job, message) {
    if (this.active() !== job && job.state !== 'saving') return;
    log.warn(msg('Jeton Claude : échec de la génération ({username}) : {error}', { username: job.username, error: redact(message) }));
    this.stop(job, 'error', message);
  }

  /** Stops the commands and deletes the downloaded folder. */
  stop(job, state, error) {
    job.state = state;
    if (error) job.error = redact(error);
    job.output = '';
    clearTimeout(job.timer);
    clearTimeout(job.codeTimer);
    clearTimeout(job.enterTimer);
    if (job.child?.pid) {
      try {
        process.kill(-job.child.pid, 'SIGKILL');
      } catch {
        job.child.kill('SIGKILL');
      }
    }
    job.child = null;
    job.removed = rm(job.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((err) =>
      log.warn(msg('Dossier {dir} non supprimé : {error}', { dir: job.dir, error: err.message })),
    );
  }

  /** Server shutdown: nothing left behind. */
  async close() {
    if (this.active()) this.stop(this.job, 'cancelled');
    await this.job?.removed;
  }
}
