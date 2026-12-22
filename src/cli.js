// -----------------------------------------------------------------------------
// Emergency commands, run with the app STOPPED (both write state.json):
//   docker compose stop
//   docker compose run --rm external-integration-studio node src/cli.js users
//   docker compose run --rm external-integration-studio node src/cli.js reset <name>
//   docker compose start
//   docker compose run --rm external-integration-studio node src/cli.js backups
//   docker compose run --rm external-integration-studio node src/cli.js restore <file>
// "reset": new temporary password, 2nd factors removed, account re-enabled,
// sessions closed. The person then sets a new password and a 2nd factor.
// "restore": state.json replaced by a backup of /data/backups (the current one
// is copied first, as avant-restauration-….json.gz).
// -----------------------------------------------------------------------------

import { hashPassword, randomCode } from './auth/crypto.js';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Db } from './db.js';
import { msg } from './i18n.js';
import { Backups, settleRestored } from './ops/backup.js';

const [command, name] = process.argv.slice(2);
const dataDir = process.env.DATA_DIR || '/data';

function usage() {
  process.stdout.write(
    'Commandes (appli arrêtée) :\n' +
      '  node src/cli.js users          liste les comptes\n' +
      '  node src/cli.js reset <nom>    mot de passe temporaire, double authentification retirée\n' +
      '  node src/cli.js backups        liste les sauvegardes de /data/backups\n' +
      '  node src/cli.js restore <fichier>  remplace state.json par une sauvegarde\n',
  );
  process.exit(command ? 1 : 0);
}

// Backups first: they must work when state.json itself cannot be read any more.
if (command === 'backups' || (command === 'restore' && name)) {
  const backups = new Backups({ dataDir });
  try {
    if (command === 'backups') {
      const list = await backups.details();
      if (!list.length) process.stdout.write('Aucune sauvegarde.\n');
      for (const b of list) {
        process.stdout.write(`${b.name.padEnd(48)} ${String(Math.ceil(b.size / 1024)).padStart(7)} Ko  ${b.kind === 'safety' ? 'copie avant restauration' : 'quotidienne'}\n`);
      }
    } else {
      // Nothing planned starts again, and the sessions closed since then stay closed.
      const state = { ...settleRestored(await backups.read(name)), sessions: [] };
      const safety = await backups.safetyCopy();
      const file = join(dataDir, 'state.json');
      await writeFile(`${file}.cli.tmp`, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
      await rename(`${file}.cli.tmp`, file);
      process.stdout.write(
        `state.json restauré depuis ${name} (${state.integrations.length} intégrations).\n` +
          (safety ? `L’état d’avant est gardé : backups/${safety}\n` : '') +
          'Relancez l’appli : docker compose start\n',
      );
    }
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
  process.exit(0);
}

const db = await new Db(dataDir).load();
const users = db.read().users ?? [];

if (command === 'users') {
  if (!users.length) process.stdout.write('Aucun compte.\n');
  for (const u of users) {
    const mfa = [u.totp?.enabledAt ? 'appli' : null, u.passkeys?.length ? `${u.passkeys.length} clé(s)` : null].filter(Boolean);
    process.stdout.write(
      `${u.username.padEnd(20)} ${u.role.padEnd(7)} ${u.disabled ? 'désactivé ' : ''}2FA: ${mfa.join(', ') || 'aucune'}\n`,
    );
  }
} else if (command === 'reset' && name) {
  const user = users.find((u) => u.username.toLowerCase() === name.toLowerCase());
  if (!user) {
    process.stderr.write(`Compte « ${name} » introuvable.\n`);
    process.exit(1);
  }
  const password = `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`;
  const passwordHash = await hashPassword(password);
  await db.update((s) => {
    const u = s.users.find((x) => x.id === user.id);
    Object.assign(u, { passwordHash, mustChangePassword: true, disabled: false, totp: null, passkeys: [], recovery: [] });
    s.sessions = (s.sessions ?? []).filter((x) => x.userId !== user.id);
    s.audit = [
      { at: new Date().toISOString(), action: msg('Compte réinitialisé (ligne de commande)'), actor: 'cli', target: u.username, ip: null, ok: true },
      ...(s.audit ?? []),
    ].slice(0, 500);
  });
  process.stdout.write(
    `Compte « ${user.username} » réinitialisé.\nMot de passe temporaire : ${password}\n` +
      'À changer à la première connexion. Relancez l’appli : docker compose start\n',
  );
} else {
  usage();
}
