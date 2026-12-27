// -----------------------------------------------------------------------------
// Accounts, browser side: login page (password, authenticator app, passkey,
// recovery code), first setup, "Mon compte" and "Utilisateurs" pages.
// -----------------------------------------------------------------------------

import { api, ask, copyText, errorBox, field, formatDate, h, icon, leaveOk, loading, navId, notify, pageHead, setAuthView, setLoggedOutHandler, setView, skeleton, statTiles } from './ui.js';
import { qrSvg } from './qr.js';
import { locale, t, tn, tParts, ts } from './i18n.js';
import { forumAccount } from './forum-account.js';
import { pushSection } from './push.js';
import { state } from './views/shared.js';

const auth = { me: null, onReady: null, onLeave: null };

export const currentUser = () => auth.me?.user ?? null;
export const isAdmin = () => currentUser()?.role === 'admin';
export const authDisabled = () => Boolean(auth.me?.authDisabled);

// Role names: the server sends them in French (roleLabel), shown here from the role key.
const ROLE_LABELS = { admin: t('Administrateur'), member: t('Membre'), viewer: t('Lecteur') };
const roleLabel = (role, label) => ROLE_LABELS[role] ?? label ?? role;

// --- base64url <-> bytes, WebAuthn calls ------------------------------------------

function toBytes(text) {
  const b64 = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function toB64url(buffer) {
  let bin = '';
  for (const byte of new Uint8Array(buffer)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const passkeysPossible = () => window.isSecureContext && 'PublicKeyCredential' in window;

const PASSKEY_HELP = t('Les clés d’accès demandent une adresse en HTTPS avec un nom de domaine (ou http://localhost). Passez par votre reverse proxy pour les utiliser.');

function webauthnError(err) {
  if (err?.name === 'NotAllowedError') return t('Opération annulée ou délai dépassé.');
  if (err?.name === 'InvalidStateError') return t('Cette clé d’accès est déjà enregistrée sur cet appareil.');
  if (err?.name === 'SecurityError') return PASSKEY_HELP;
  return err?.message || t('Erreur de la clé d’accès.');
}

async function createPasskey(options) {
  const publicKey = {
    ...options,
    challenge: toBytes(options.challenge),
    user: { ...options.user, id: toBytes(options.user.id) },
    excludeCredentials: options.excludeCredentials.map((c) => ({ ...c, id: toBytes(c.id) })),
  };
  const cred = await navigator.credentials.create({ publicKey });
  return {
    id: cred.id,
    rawId: toB64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: toB64url(cred.response.clientDataJSON),
      attestationObject: toB64url(cred.response.attestationObject),
      transports: cred.response.getTransports?.() ?? [],
    },
  };
}

async function getPasskey(options) {
  const publicKey = {
    ...options,
    challenge: toBytes(options.challenge),
    allowCredentials: options.allowCredentials.map((c) => ({ ...c, id: toBytes(c.id) })),
  };
  const cred = await navigator.credentials.get({ publicKey });
  const r = cred.response;
  return {
    id: cred.id,
    rawId: toB64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: toB64url(r.clientDataJSON),
      authenticatorData: toB64url(r.authenticatorData),
      signature: toB64url(r.signature),
      userHandle: r.userHandle ? toB64url(r.userHandle) : null,
    },
  };
}

// --- small dialogs ----------------------------------------------------------------

/** Asks the current password in a modal. Resolves to the password, or null. */
function askPassword(message = t('Confirmez avec votre mot de passe.')) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const dialog = h(
      'dialog',
      { class: 'modal' },
      h(
        'form',
        { method: 'dialog' },
        h('h2', {}, t('Confirmation')),
        h('p', {}, message),
        field(t('Mot de passe actuel'), input),
        h(
          'div',
          { class: 'form-actions' },
          // Not a submit button: Enter in the field must confirm (the first submit button of a form gets it).
          h('button', { class: 'button', type: 'button', onclick: () => dialog.close('cancel') }, t('Annuler')),
          h('button', { class: 'button button-primary', type: 'submit', value: 'ok' }, t('Confirmer')),
        ),
      ),
    );
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok' ? input.value : null);
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  });
}

/** Calls `fn(body)`; if the server asks for the password, asks it and retries. */
export async function withPassword(fn) {
  try {
    return await fn({});
  } catch (err) {
    if (!err.details?.needPassword) throw err;
    const password = await askPassword();
    if (password === null) return null;
    return fn({ password });
  }
}

/** Shows the recovery codes once, with copy and download buttons. */
function recoveryBox(codes, { onDone, doneLabel = t('J’ai mis mes codes en lieu sûr') } = {}) {
  const text = `${t('Codes de secours — External Integration Studio ({user})', { user: currentUser()?.username ?? '' })}\n` +
    `${t('Chaque code ne sert qu’une fois.')}\n\n` + codes.join('\n') + '\n';
  const download = h('a', { class: 'button small', download: t('codes-de-secours.txt') }, t('Télécharger (.txt)'));
  download.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  return h(
    'div',
    { class: 'alert alert-warn recovery' },
    h('strong', {}, t('Codes de secours : notez-les maintenant, ils ne seront plus affichés.')),
    h('p', { class: 'small' }, t('Ils remplacent la double authentification si vous perdez votre téléphone ou votre clé. Chaque code ne sert qu’une fois.')),
    h('ul', { class: 'codes' }, codes.map((c) => h('li', {}, h('code', {}, c)))),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          class: 'button small',
          type: 'button',
          onclick: async (e) => {
            const button = e.currentTarget;
            if (await copyText(text)) button.textContent = t('Copié');
            else notify(t('Copie refusée par le navigateur : sélectionnez le texte et copiez-le à la main.'), { tone: 'warn' });
          },
        },
        t('Copier'),
      ),
      download,
      onDone ? h('button', { class: 'button button-primary small', type: 'button', onclick: onDone }, doneLabel) : null,
    ),
  );
}

// --- start, login, setup -----------------------------------------------------------

async function refreshMe() {
  auth.me = await api('auth/me');
  return auth.me;
}

function setLoggedOut(loggedOut) {
  document.body.classList.toggle('logged-out', loggedOut);
}

/** Top bar: user name, account link, logout; "Utilisateurs" for admins. */
function renderUserBox() {
  const box = document.getElementById('user-box');
  const usersLink = document.querySelector('[data-nav="users"]');
  if (usersLink) usersLink.hidden = !isAdmin() || authDisabled();
  if (!box) return;
  const user = currentUser();
  if (!user || authDisabled()) {
    box.replaceChildren();
    return;
  }
  box.replaceChildren(
    h(
      'a',
      { href: '#/compte', class: 'user-link', 'data-nav': 'account', title: t('Mon compte ({role})', { role: roleLabel(user.role, user.roleLabel) }) },
      h('span', { class: 'user-avatar', 'aria-hidden': 'true' }, user.username.charAt(0).toUpperCase()),
      h('span', { class: 'user-name' }, user.username),
    ),
    h(
      'button',
      { class: 'button small user-logout', type: 'button', title: t('Déconnexion'), 'aria-label': t('Déconnexion'), onclick: logout },
      icon('logout', 15),
      h('span', { class: 'user-logout-label' }, t('Déconnexion')),
    ),
  );
}

async function logout() {
  if (!(await leaveOk())) return;
  auth.onLeave?.(); // live streams closed, the pending answers not drawn
  await api('auth/logout', { method: 'POST' }).catch(() => {});
  auth.me = null;
  location.hash = '#/';
  showLogin();
}

/**
 * Entry point: decides between setup, login, forced steps and the app.
 * `onReady` starts the app once the user is fully logged in; `onLeave` clears what
 * the app shows at logout (or when the session expires).
 */
export async function authStart(onReady, onLeave) {
  if (onReady) auth.onReady = onReady;
  if (onLeave) auth.onLeave = onLeave;
  setLoggedOutHandler(() => {
    if (auth.me?.user) {
      auth.me = null;
      auth.onLeave?.();
      showLogin(t('Session expirée : reconnectez-vous.'));
    }
  });
  try {
    await refreshMe();
  } catch (err) {
    setAuthView(errorBox(err.message));
    return;
  }
  if (auth.me.needsSetup) return showSetup();
  if (!auth.me.user) return showLogin();
  if (auth.me.access !== 'full') return showForced();
  setLoggedOut(false);
  renderUserBox();
  return auth.onReady?.();
}

async function loggedIn(result) {
  if (result?.recoveryLeft !== undefined && result.recoveryLeft <= 3) {
    notify(t('Il vous reste {n} code(s) de secours : générez-en de nouveaux dans « Mon compte ».', { n: result.recoveryLeft }), { tone: 'warn' });
  }
  return authStart();
}

function authCard(title, ...children) {
  setLoggedOut(true);
  renderUserBox();
  setAuthView(
    h(
      'section',
      { class: 'auth-card' },
      h('img', { class: 'auth-logo', src: 'favicon.svg', alt: '', width: 44, height: 44 }),
      h('h1', {}, title),
      ...children,
    ),
  );
}

function showLogin(notice) {
  const error = h('div');
  const username = h('input', { type: 'text', autocomplete: 'username webauthn', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });

  const fail = (err) => error.replaceChildren(errorBox(err.message ?? String(err)));

  // `onError`: where to show the error (the second-factor page has its own box).
  const passkeyLogin = async (button, ticket, onError = fail) => {
    error.replaceChildren();
    button.disabled = true;
    try {
      const options = await api('auth/passkey/options', { method: 'POST', body: ticket ? { ticket } : {} });
      let credential;
      try {
        credential = await getPasskey(options);
      } catch (err) {
        throw new Error(webauthnError(err));
      }
      await loggedIn(await api('auth/passkey/login', { method: 'POST', body: { credential } }));
    } catch (err) {
      onError(err);
      button.disabled = false;
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    error.replaceChildren();
    const submit = e.target.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const result = await api('auth/login', { method: 'POST', body: { username: username.value, password: password.value } });
      if (result.mfa) return showSecondFactor(result.mfa, passkeyLogin);
      await loggedIn(result);
    } catch (err) {
      fail(err);
      submit.disabled = false;
    }
    return undefined;
  };

  const passkeyButton = h('button', { class: 'button button-wide', type: 'button', onclick: (e) => passkeyLogin(e.currentTarget) }, icon('key'), t('Se connecter avec une clé d’accès'));

  authCard(
    t('Connexion'),
    notice ? h('div', { class: 'alert alert-warn' }, notice) : null,
    h(
      'form',
      { class: 'auth-form', onsubmit: onSubmit },
      field(t('Nom d’utilisateur'), username),
      field(t('Mot de passe'), password),
      error,
      h('button', { class: 'button button-primary button-wide', type: 'submit' }, t('Se connecter')),
    ),
    h('p', { class: 'auth-sep' }, t('ou')),
    passkeysPossible() ? passkeyButton : h('p', { class: 'muted small' }, PASSKEY_HELP),
  );
  username.focus();
}

function showSecondFactor({ ticket, methods }, passkeyLogin) {
  const error = h('div');
  const fail = (err) => error.replaceChildren(errorBox(err.message));
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9 ]{6,7}', maxlength: 7, required: true, class: 'otp' });
  const recovery = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', required: true, placeholder: 'xxxxx-xxxxx' });

  const submit = (path, body) => async (e) => {
    e.preventDefault();
    error.replaceChildren();
    const button = e.target.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await loggedIn(await api(path, { method: 'POST', body: { ticket, ...body() } }));
    } catch (err) {
      fail(err);
      button.disabled = false;
      if (/mot de passe/.test(err.raw ?? err.message)) setTimeout(() => showLogin(err.message), 1500); // raw: the server writes in French
    }
  };

  const recoveryForm = h(
    'form',
    { class: 'auth-form', hidden: methods.includes('totp') || methods.includes('passkey'), onsubmit: submit('auth/login/recovery', () => ({ code: recovery.value })) },
    field(t('Code de secours'), recovery, { hint: t('Un des 10 codes notés à l’activation. Il ne servira qu’une fois.') }),
    h('button', { class: 'button button-primary button-wide', type: 'submit' }, t('Valider')),
  );

  authCard(
    t('Double authentification'),
    methods.includes('totp')
      ? h(
          'form',
          { class: 'auth-form', onsubmit: submit('auth/login/totp', () => ({ code: code.value })) },
          field(t('Code de l’application d’authentification'), code, { hint: t('6 chiffres, renouvelés toutes les 30 secondes.') }),
          h('button', { class: 'button button-primary button-wide', type: 'submit' }, t('Valider')),
        )
      : null,
    methods.includes('passkey')
      ? [
          methods.includes('totp') ? h('p', { class: 'auth-sep' }, t('ou')) : null,
          passkeysPossible()
            ? h('button', { class: 'button button-wide', type: 'button', onclick: (e) => { error.replaceChildren(); passkeyLogin(e.currentTarget, ticket, fail); } }, icon('key'), t('Utiliser ma clé d’accès'))
            : h('p', { class: 'muted small' }, PASSKEY_HELP),
        ]
      : null,
    error,
    recoveryForm,
    methods.includes('recovery') && recoveryForm.hidden
      ? h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); recoveryForm.hidden = false; e.target.remove(); recovery.focus(); } }, t('Utiliser un code de secours')))
      : null,
    h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); showLogin(); } }, t('← Retour'))),
  );
  if (methods.includes('totp')) code.focus();
}

function showSetup() {
  const error = h('div');
  const code = h('input', { type: 'text', autocomplete: 'off', required: true, spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX' });
  const username = h('input', { type: 'text', autocomplete: 'username', required: true, value: 'admin' });
  const password = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 12 });
  const confirmPw = h('input', { type: 'password', autocomplete: 'new-password', required: true });
  authCard(
    t('Première installation'),
    h('p', {}, t('Créez le compte administrateur. Le code d’installation est affiché dans les journaux du conteneur :')),
    h('pre', { class: 'cmd' }, 'docker compose logs external-integration-studio | grep installation'),
    h(
      'form',
      {
        class: 'auth-form',
        onsubmit: async (e) => {
          e.preventDefault();
          error.replaceChildren();
          if (password.value !== confirmPw.value) return error.replaceChildren(errorBox(t('Les deux mots de passe sont différents.')));
          try {
            await loggedIn(await api('auth/setup', { method: 'POST', body: { code: code.value, username: username.value, password: password.value } }));
          } catch (err) {
            error.replaceChildren(errorBox(err.message));
          }
          return undefined;
        },
      },
      field(t('Code d’installation'), code),
      field(t('Nom d’utilisateur'), username),
      field(t('Mot de passe'), password, { hint: t('12 caractères minimum. Une phrase de plusieurs mots est idéale.') }),
      field(t('Confirmer le mot de passe'), confirmPw),
      error,
      h('button', { class: 'button button-primary button-wide', type: 'submit' }, t('Créer le compte')),
    ),
  );
  code.focus();
}

/** Logged in, but the password must change or a 2nd factor must be added first. */
async function showForced() {
  setLoggedOut(true);
  renderUserBox();
  const logoutLink = h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); logout(); } }, t('Se déconnecter')));
  if (auth.me.access === 'password') {
    return authCard(
      t('Nouveau mot de passe'),
      h('p', {}, t('Votre mot de passe est temporaire : choisissez-en un nouveau pour continuer.')),
      passwordForm(() => authStart()),
      logoutLink,
    );
  }
  const account = await api('account');
  return authCard(
    t('Double authentification'),
    h('p', {}, t('Elle est obligatoire sur cette appli : ajoutez au moins une méthode pour continuer.')),
    mfaSection(account, { onChange: () => authStart(), forced: true }),
    logoutLink,
  );
}

// --- my account ---------------------------------------------------------------------

function passwordForm(onDone) {
  const error = h('div');
  const current = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 12 });
  const confirmPw = h('input', { type: 'password', autocomplete: 'new-password', required: true });
  return h(
    'form',
    {
      class: 'auth-form',
      onsubmit: async (e) => {
        e.preventDefault();
        error.replaceChildren();
        if (next.value !== confirmPw.value) return error.replaceChildren(errorBox(t('Les deux mots de passe sont différents.')));
        try {
          await api('account/password', { method: 'POST', body: { current: current.value, password: next.value } });
          error.replaceChildren(h('div', { class: 'alert alert-ok' }, t('Mot de passe changé. Vos autres sessions sont fermées.')));
          e.target.reset();
          onDone?.();
        } catch (err) {
          error.replaceChildren(errorBox(err.message));
        }
        return undefined;
      },
    },
    field(t('Mot de passe actuel'), current),
    field(t('Nouveau mot de passe'), next, { hint: t('12 caractères minimum, sans votre nom d’utilisateur.') }),
    field(t('Confirmer'), confirmPw),
    error,
    h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, t('Changer le mot de passe'))),
  );
}

/** `onStop`: not started after all (password not given, or refused). */
function totpSetup(box, onEnabled, onStop) {
  const error = h('div');
  box.replaceChildren(loading());
  withPassword((body) => api('account/totp/setup', { method: 'POST', body }))
    .then((setup) => {
      if (!setup) {
        onStop();
        return box.replaceChildren();
      }
      const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7, required: true, class: 'otp', 'aria-label': t('Code à 6 chiffres de l’application') });
      box.replaceChildren(
        h(
          'div',
          { class: 'totp-setup' },
          h('ol', {},
            h('li', {}, t('Ouvrez votre application d’authentification (Aegis, 2FAS, Google Authenticator, Bitwarden, 1Password…).')),
            h('li', {}, t('Scannez ce QR code, ou entrez la clé à la main.')),
            h('li', {}, t('Tapez le code à 6 chiffres affiché par l’application.')),
          ),
          h('div', { class: 'qr' }, qrSvg(setup.uri, { label: t('QR code à scanner avec l’application d’authentification') })),
          h('p', { class: 'small' }, `${t('Clé :')} `, h('code', { class: 'secret' }, setup.secret.replace(/(.{4})/g, '$1 ').trim())),
          h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); location.href = setup.uri; } }, t('Ouvrir dans l’application (sur ce téléphone)'))),
          h(
            'form',
            {
              class: 'row',
              onsubmit: async (e) => {
                e.preventDefault();
                error.replaceChildren();
                try {
                  const result = await api('account/totp/enable', { method: 'POST', body: { code: code.value } });
                  onEnabled(result);
                } catch (err) {
                  error.replaceChildren(errorBox(err.message));
                }
              },
            },
            code,
            h('button', { class: 'button button-primary', type: 'submit' }, t('Valider le code')),
          ),
          error,
        ),
      );
      code.focus();
      return undefined;
    })
    .catch((err) => {
      onStop();
      box.replaceChildren(errorBox(err.message));
    });
}

/** Second factors: authenticator app, passkeys, recovery codes. */
function mfaSection(account, { onChange, forced = false }) {
  const out = h('div', { class: 'mfa' });
  const message = h('div');
  const done = (result) => {
    if (result?.recoveryCodes) {
      out.replaceChildren(recoveryBox(result.recoveryCodes, { onDone: onChange, doneLabel: forced ? t('Continuer') : t('OK') }));
    } else onChange();
  };
  const run = async (fn) => {
    message.replaceChildren();
    try {
      const result = await fn();
      if (result !== null) done(result);
    } catch (err) {
      message.replaceChildren(errorBox(err.message));
    }
  };

  // Authenticator app.
  const totpBox = h('div');
  const totp = h(
    'div',
    { class: 'mfa-method' },
    h('div', { class: 'mfa-head' },
      h('h3', {}, t('Application d’authentification')),
      account.totp ? h('span', { class: 'badge st-done' }, t('activée')) : h('span', { class: 'badge' }, t('non activée')),
    ),
    h('p', { class: 'muted small' }, t('Un code à 6 chiffres sur votre téléphone, renouvelé toutes les 30 secondes.')),
    account.totp
      ? h('button', {
          class: 'button small',
          type: 'button',
          onclick: async () => {
            if (!(await ask(t('Retirer l’application d’authentification ?'), { ok: t('Retirer'), danger: true }))) return;
            run(() => withPassword((body) => api('account/totp/disable', { method: 'POST', body })));
          },
        }, t('Retirer'))
      : h('button', {
          class: 'button button-primary small',
          type: 'button',
          onclick: (e) => {
            const button = e.currentTarget;
            button.hidden = true;
            totpSetup(totpBox, done, () => { button.hidden = false; });
          },
        }, t('Activer')),
    totpBox,
  );

  // Passkeys.
  const name = h('input', { type: 'text', placeholder: t('Nom (ex. Téléphone, YubiKey)'), 'aria-label': t('Nom de la clé d’accès'), maxlength: 60 });
  const addPasskey = async (button) => {
    button.disabled = true;
    await run(async () => {
      const options = await withPassword((body) => api('account/passkeys/options', { method: 'POST', body }));
      if (!options) return null;
      let credential;
      try {
        credential = await createPasskey(options);
      } catch (err) {
        throw new Error(webauthnError(err));
      }
      return api('account/passkeys', { method: 'POST', body: { credential, name: name.value } });
    });
    button.disabled = false;
  };
  const passkeys = h(
    'div',
    { class: 'mfa-method' },
    h('div', { class: 'mfa-head' },
      h('h3', {}, t('Clés d’accès (passkeys)')),
      h('span', { class: `badge ${account.passkeys ? 'st-done' : ''}` }, account.passkeys ? t('{n} enregistrée(s)', { n: account.passkeys }) : t('aucune')),
    ),
    h('p', { class: 'muted small' }, t('Empreinte, visage, code PIN du téléphone ou clé de sécurité (YubiKey…). Protège contre l’hameçonnage, et permet de se connecter sans mot de passe.')),
    account.passkeyList.length
      ? h('ul', { class: 'list' }, account.passkeyList.map((p) =>
          h('li', {},
            h('span', { class: 'list-main' }, h('strong', {}, p.name), p.backedUp ? h('span', { class: 'badge badge-info' }, t('synchronisée')) : null,
              h('span', { class: 'muted small' }, ` ${t('ajoutée le {date}', { date: formatDate(p.createdAt) })}${p.lastUsedAt ? `, ${t('utilisée le {date}', { date: formatDate(p.lastUsedAt) })}` : ''}`)),
            h('span', { class: 'row' },
              h('button', { class: 'button small', type: 'button', onclick: () => {
                const value = prompt(t('Nouveau nom de la clé d’accès :'), p.name);
                if (value) run(() => api(`account/passkeys/${encodeURIComponent(p.id)}`, { method: 'PUT', body: { name: value } }));
              } }, t('Renommer')),
              h('button', { class: 'button small', type: 'button', onclick: async () => {
                if (!(await ask(t('Supprimer la clé d’accès « {name} » ? Pensez à la retirer aussi de l’appareil.', { name: p.name }), { ok: t('Supprimer'), danger: true }))) return;
                run(() => withPassword((body) => api(`account/passkeys/${encodeURIComponent(p.id)}/delete`, { method: 'POST', body })));
              } }, t('Supprimer')),
            ),
          )))
      : null,
    passkeysPossible()
      ? h('div', { class: 'row' }, name, h('button', { class: 'button button-primary small', type: 'button', onclick: (e) => addPasskey(e.currentTarget) }, t('Ajouter une clé d’accès')))
      : h('p', { class: 'alert alert-warn small' }, PASSKEY_HELP),
  );

  // Recovery codes.
  const recovery = account.mfa
    ? h(
        'div',
        { class: 'mfa-method' },
        h('div', { class: 'mfa-head' },
          h('h3', {}, t('Codes de secours')),
          h('span', { class: `badge ${account.recoveryLeft > 3 ? 'st-done' : 'badge-warn'}` }, t('{n} restant(s)', { n: account.recoveryLeft })),
        ),
        h('p', { class: 'muted small' }, t('Pour vous connecter si vous perdez votre téléphone ou votre clé. Générer de nouveaux codes annule les anciens.')),
        h('button', {
          class: 'button small',
          type: 'button',
          onclick: async () => {
            if (!(await ask(t('Générer 10 nouveaux codes ? Les anciens ne marcheront plus.'), { ok: t('Générer') }))) return;
            run(() => withPassword((body) => api('account/recovery', { method: 'POST', body })));
          },
        }, t('Générer de nouveaux codes')),
      )
    : null;

  out.append(totp, passkeys, recovery ?? '', message);
  return out;
}

const UA_RULES = [
  [/Edg\//, 'Edge'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const OS_RULES = [
  [/Android/, 'Android'],
  [/iPhone|iPad/, 'iOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
];

function describeUa(ua) {
  const browser = UA_RULES.find(([re]) => re.test(ua))?.[1];
  const os = OS_RULES.find(([re]) => re.test(ua))?.[1];
  if (browser && os) return t('{browser} sur {os}', { browser, os });
  return browser || os || (ua ? ua.slice(0, 40) : t('Inconnu'));
}

const SETUP_STEPS = {
  installing: t('1/3 · Téléchargement de Claude Code sur le serveur (environ 1 minute)…'),
  starting: t('2/3 · Démarrage de la connexion…'),
  checking: t('Vérification du code…'),
  saving: t('Enregistrement du jeton…'),
};

const LOST_MAX = 10; // readings lost in a row before giving up (about 15 seconds)
/** No answer, or the server starting again: the work goes on there, the next reading says where it is. */
const passing = (err) => !err.status || err.status >= 500;

/**
 * « Générer le jeton ici »: the official `claude setup-token` runs on the
 * server; the person signs in on any device (QR code for a phone) and pastes
 * the code. Claude Code is deleted from the server at the end.
 * `target`: 'personal' (Mon compte) or 'shared' (Réglages, administrators).
 */
export function claudeGenerator({ target, onDone }) {
  const box = h('div', { class: 'generator' });
  let timer = null;
  let lastState = null;
  let lost = 0;

  const stopPolling = () => {
    clearInterval(timer);
    timer = null;
  };
  const call = async (path, body, { polling = false } = {}) => {
    try {
      const status = await api(path, { method: body === undefined ? 'GET' : 'POST', body });
      lost = 0;
      return status;
    } catch (err) {
      if (polling && !timer) return null; // stopped meanwhile
      if (polling && passing(err) && (lost += 1) < LOST_MAX) return null;
      stopPolling();
      render({ state: 'error', error: err.message });
      return null;
    }
  };
  const poll = () => {
    if (timer) return;
    timer = setInterval(async () => {
      if (!box.isConnected) return stopPolling();
      const status = await call('claude-token/generate', undefined, { polling: true });
      if (status && status.state !== lastState) render(status);
      return undefined;
    }, 1500);
  };
  const cancelButton = () =>
    h('button', {
      class: 'button small',
      type: 'button',
      onclick: async () => {
        stopPolling();
        await call('claude-token/generate/cancel', {});
        render({ state: 'idle' });
      },
    }, t('Annuler'));

  function render(status) {
    lastState = status.state;
    const { state } = status;
    if (state === 'idle' || state === 'cancelled') {
      stopPolling();
      box.replaceChildren(
        h('button', {
          class: 'button button-primary small',
          type: 'button',
          disabled: status.busy,
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            const started = await call('claude-token/generate', { target });
            if (started) {
              render(started);
              poll();
            }
          },
        }, icon('key'), t('Générer le jeton ici (sans ordinateur)')),
        h('p', { class: 'muted small' },
          status.busy
            ? t('Une autre génération est en cours : réessayez dans quelques minutes.')
            : t('Le serveur télécharge Claude Code le temps de la génération (environ 400 Mo, supprimés à la fin). Vous vous connectez à Claude sur n’importe quel appareil, un téléphone par exemple.')),
      );
      return;
    }
    if (SETUP_STEPS[state]) {
      box.replaceChildren(h('div', { class: 'gen-step' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), SETUP_STEPS[state]), cancelButton());
      poll();
      return;
    }
    if (state === 'waiting_code') {
      const code = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'none', placeholder: t('Collez le code affiché après la connexion'), required: true });
      const error = h('div');
      box.replaceChildren(
        h('ol', { class: 'gen-list' },
          h('li', {}, t('Ouvrez ce lien et connectez-vous à votre compte Claude (Pro, Max, Team ou Enterprise) :'),
            h('div', { class: 'row' },
              h('a', { class: 'button button-primary small', href: status.url, target: '_blank', rel: 'noopener noreferrer' }, t('Se connecter à Claude')),
              h('button', {
                class: 'button small',
                type: 'button',
                onclick: async (e) => {
                  const button = e.currentTarget;
                  if (await copyText(status.url)) button.textContent = t('Lien copié');
                  else notify(t('Copie refusée par le navigateur : ouvrez le lien, ou scannez le QR code.'), { tone: 'warn' });
                },
              }, t('Copier le lien')),
            ),
            h('details', { class: 'gen-qr' }, h('summary', {}, t('Ou scannez ce QR code avec votre téléphone')), h('div', { class: 'qr' }, qrSvg(status.url, { size: 200, label: t('QR code du lien de connexion à Claude') })))),
          h('li', {}, t('Après la connexion, Claude affiche un code : copiez-le et collez-le ici.'),
            h('form', {
              class: 'row',
              onsubmit: async (e) => {
                e.preventDefault();
                error.replaceChildren();
                try {
                  render(await api('claude-token/generate/code', { method: 'POST', body: { code: code.value.trim() } }));
                } catch (err) {
                  error.replaceChildren(errorBox(err.message));
                }
              },
            }, code, h('button', { class: 'button button-primary small', type: 'submit' }, t('Valider')))),
        ),
        error,
        cancelButton(),
      );
      poll();
      return;
    }
    stopPolling();
    if (state === 'done') {
      box.replaceChildren(h('div', { class: 'alert alert-ok' }, t('Jeton Claude enregistré. Claude Code a été supprimé du serveur.')));
      setTimeout(() => onDone?.(), 1500);
      return;
    }
    // error
    box.replaceChildren(
      errorBox(ts(status.error) || t('La génération a échoué.')),
      h('p', { class: 'small' }, t('Autre solution : sur n’importe quel ordinateur ou serveur Linux, lancez :')),
      h('pre', { class: 'cmd' }, 'docker run --rm -it node:22 npx -y @anthropic-ai/claude-code@latest setup-token'),
      h('p', { class: 'muted small' }, t('puis collez le jeton affiché à la fin dans le champ ci-dessus.')),
      h('button', { class: 'button small', type: 'button', onclick: () => render({ state: 'idle' }) }, t('Réessayer')),
    );
  }

  // On load, only a generation still running is picked up again (not the
  // end of an earlier one).
  call('claude-token/generate').then((status) => {
    if (!status) return;
    render(['done', 'error', 'cancelled'].includes(status.state) ? { state: 'idle', busy: status.busy } : status);
  });
  return box;
}

const TEST_STEPS = {
  installing: t('1/2 · Téléchargement de Claude Code sur le serveur (environ 1 minute)…'),
  running: t('2/2 · Question envoyée à Claude avec le jeton…'),
};

/**
 * « Tester le jeton Claude »: the official Claude Code runs on the server
 * with the saved token and asks Claude a one-word question. Claude Code is
 * deleted from the server at the end.
 * `target`: 'personal' (Mon compte) or 'shared' (Réglages, administrators).
 */
export function claudeTester({ target }) {
  const box = h('div', { class: 'generator' });
  let timer = null;
  let lastState = null;
  let lost = 0;

  const stopPolling = () => {
    clearInterval(timer);
    timer = null;
  };
  const call = async (path, body, { polling = false } = {}) => {
    try {
      const status = await api(path, { method: body === undefined ? 'GET' : 'POST', body });
      lost = 0;
      return status;
    } catch (err) {
      if (polling && !timer) return null; // stopped meanwhile
      if (polling && passing(err) && (lost += 1) < LOST_MAX) return null;
      stopPolling();
      render({ state: 'error', error: err.message });
      return null;
    }
  };
  const poll = () => {
    if (timer) return;
    timer = setInterval(async () => {
      if (!box.isConnected) return stopPolling();
      const status = await call('claude-token/test', undefined, { polling: true });
      if (status && status.state !== lastState) render(status);
      return undefined;
    }, 1500);
  };
  const startButton = (label, disabled = false) =>
    h('button', {
      class: 'button small',
      type: 'button',
      disabled,
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        const started = await call('claude-token/test', { target });
        if (started) {
          render(started);
          poll();
        }
      },
    }, icon('flask'), label);

  function render(status) {
    lastState = status.state;
    const { state } = status;
    if (TEST_STEPS[state]) {
      box.replaceChildren(
        h('div', { class: 'gen-step' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), TEST_STEPS[state]),
        h('button', {
          class: 'button small',
          type: 'button',
          onclick: async () => {
            stopPolling();
            render(await call('claude-token/test/cancel', {}) ?? { state: 'idle' });
          },
        }, t('Annuler')),
      );
      poll();
      return;
    }
    stopPolling();
    if (state === 'done') {
      box.replaceChildren(h('div', { class: 'alert alert-ok' }, ts(status.message) || t('Le jeton fonctionne.')), startButton(t('Tester à nouveau')));
      return;
    }
    if (state === 'error') {
      box.replaceChildren(errorBox(ts(status.error) || t('Le test a échoué.')), startButton(t('Tester à nouveau')));
      return;
    }
    // idle, cancelled
    box.replaceChildren(
      startButton(t('Tester le jeton Claude'), status.busy),
      h('p', { class: 'muted small' },
        status.busy
          ? t('Un autre test est en cours : réessayez dans une minute.')
          : t('Le serveur télécharge Claude Code (supprimé à la fin) et pose une question très courte à Claude avec ce jeton. Environ 1 minute ; utilise un tout petit peu de l’abonnement.')),
    );
  }

  // On load, only a test still running is picked up again.
  call('claude-token/test').then((status) => {
    if (!status) return;
    render(['done', 'error', 'cancelled'].includes(status.state) ? { state: 'idle', busy: status.busy } : status);
  });
  return box;
}

/** Personal GitHub token and target account: this person's launches use them. */
function githubSection(account, refresh) {
  const message = h('div');
  const result = h('div');
  const token = h('input', {
    type: 'password',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: account.githubTokenSet ? t('Réglé ({hint}) : collez-en un autre pour le remplacer', { hint: account.githubTokenHint }) : 'github_pat_…',
    'aria-label': t('Jeton GitHub personnel'),
  });
  const owner = h('input', { type: 'text', value: account.githubOwner, spellcheck: 'false', placeholder: t('Vide = le compte du jeton (ou le compte commun)') });
  // The page is drawn again after a save: what is typed in the other field is saved with it.
  const save = async (body) => {
    message.replaceChildren();
    const typed = {
      ...(token.value.trim() ? { token: token.value.trim() } : {}),
      ...(owner.value.trim() !== (account.githubOwner ?? '') ? { owner: owner.value.trim() } : {}),
    };
    try {
      await api('account/github', { method: 'PUT', body: { ...typed, ...body } });
      refresh();
    } catch (err) {
      message.replaceChildren(errorBox(err.message));
    }
  };
  const check = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    result.replaceChildren(loading(t('Test du jeton…')));
    try {
      const r = await api('github/check', { method: 'POST', body: { target: 'personal' } });
      result.replaceChildren(
        r.login ? h('p', { class: 'small' }, `${t('Compte du jeton : {login} · type : {type}', { login: r.login, type: r.tokenType === 'autre' ? t('autre') : r.tokenType })}${r.expiresAt ? ` · ${t('expire le {date}', { date: formatDate(r.expiresAt) })}` : ''}`) : '',
        h('div', { class: `alert ${r.ok ? 'alert-ok' : 'alert-warn'}` }, ts(r.message)),
        r.permissions?.length
          ? h('ul', { class: 'list' }, r.permissions.map((p) =>
              h('li', {},
                h('span', { class: 'list-main' }, `${p.status === 'ok' ? '✓' : p.status === 'missing' ? '✗' : '?'} ${ts(p.label)}`),
                h('span', { class: 'muted small' }, ts(p.note) ?? t('sert à {use}', { use: ts(p.use) })))))
          : '',
      );
    } catch (err) {
      result.replaceChildren(errorBox(err.message));
    }
    button.disabled = false;
  };
  const status = account.githubTokenSet
    ? h('div', { class: 'alert alert-ok' }, t('Vos lancements utilisent votre propre jeton GitHub ({hint}).', { hint: account.githubTokenHint }))
    : account.sharedGithubToken
      ? h('div', { class: 'alert alert-info' }, t('Aucun jeton personnel : vos lancements utilisent le jeton GitHub commun (Réglages).'))
      : h('div', { class: 'alert alert-warn' }, t('Aucun jeton GitHub : ni personnel, ni commun. Les lancements réels sont impossibles.'));
  return h(
    'div',
    { class: 'mfa-method' },
    h('div', { class: 'mfa-head' },
      h('h3', {}, t('Jeton GitHub personnel')),
      h('span', { class: `badge ${account.githubTokenSet ? 'st-done' : ''}` }, account.githubTokenSet ? t('réglé') : t('non réglé')),
    ),
    h('p', { class: 'muted small' },
      t('Facultatif. Un jeton fine-grained (github_pat_…) avec les droits listés dans le README. Les dépôts que vous lancez sont créés avec ce jeton, et leur suivi (Claude, publication) l’utilise ensuite. Jamais réaffiché.')),
    status,
    h('div', { class: 'row' },
      token,
      h('button', { class: 'button button-primary small', type: 'button', onclick: () => token.value.trim() && save({ token: token.value.trim() }) }, t('Enregistrer')),
      account.githubTokenSet
        ? h('button', { class: 'button small', type: 'button', onclick: async () => (await ask(t('Effacer votre jeton GitHub ? Vos lancements utiliseront le jeton commun.'), { ok: t('Effacer'), danger: true })) && save({ token: null }) }, t('Effacer'))
        : null,
    ),
    h('label', { class: 'field' },
      h('span', { class: 'field-label' }, t('Compte ou organisation cible')),
      h('span', { class: 'row' }, owner, h('button', { class: 'button small', type: 'button', onclick: () => save({ owner: owner.value.trim() }) }, t('Enregistrer')))),
    message,
    h('button', { class: 'button small', type: 'button', onclick: check }, t('Tester le jeton GitHub que j’utilise')),
    result,
  );
}

/** Personal Claude token: launches by this person use their own subscription. */
function claudeSection(account, refresh) {
  const message = h('div');
  const input = h('input', {
    type: 'password',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: account.claudeTokenSet ? t('Réglé : collez-en un autre pour le remplacer') : t('Collez le jeton de « claude setup-token »'),
    'aria-label': t('Jeton Claude personnel'),
  });
  const save = async (token) => {
    message.replaceChildren();
    try {
      await api('account/claude-token', { method: 'PUT', body: { token } });
      refresh();
    } catch (err) {
      message.replaceChildren(errorBox(err.message));
    }
  };
  const status = account.claudeTokenBadFormat
    ? h('div', { class: 'alert alert-error' },
        t('Le jeton enregistré ({hint}) n’a pas le format d’un jeton Claude : Claude le refusera.', { hint: account.claudeTokenHint }),
        ' ',
        t('Un jeton commence par « sk-ant-oat01- » (la longue ligne affichée à la fin de « claude setup-token ») ; le code affiché après la connexion n’est pas le jeton. Remplacez-le ci-dessous.'))
    : account.claudeTokenSet
    ? h('div', { class: 'alert alert-ok' }, t('Vos lancements utilisent votre propre abonnement Claude. Jeton enregistré : {hint}.', { hint: account.claudeTokenHint }))
    : h('div', { class: 'alert alert-warn' }, t('Aucun jeton : Claude ne travaillera pas sur vos lancements. Il n’y a pas de jeton commun : chacun utilise son propre abonnement Claude.'));
  return h(
    'div',
    { class: 'mfa-method' },
    h('div', { class: 'mfa-head' },
      h('h3', {}, t('Jeton Claude personnel')),
      h('span', { class: `badge ${account.claudeTokenSet ? 'st-done' : ''}` }, account.claudeTokenSet ? t('réglé') : t('non réglé')),
    ),
    h('p', { class: 'muted small' },
      t('Abonnement Pro, Max, Team ou Enterprise : pas de clé API, pas de facturation à l’usage. Le jeton est valable 1 an. Il est enregistré dans chaque dépôt que vous lancez (secret CLAUDE_CODE_OAUTH_TOKEN) et n’est jamais réaffiché.')),
    status,
    account.claudeTokenSet ? claudeTester({ target: 'personal' }) : null,
    claudeGenerator({ target: 'personal', onDone: refresh }),
    h('p', { class: 'muted small' }, tParts('Ou, si vous avez déjà un jeton (commande {cmd} sur un ordinateur), collez-le ici :', { cmd: h('code', {}, 'claude setup-token') })),
    h('div', { class: 'row' },
      input,
      h('button', { class: 'button button-primary small', type: 'button', onclick: () => input.value.trim() && save(input.value.trim()) }, t('Enregistrer')),
      account.claudeTokenSet
        ? h('button', { class: 'button small', type: 'button', onclick: async () => (await ask(t('Effacer votre jeton Claude ? Les dépôts déjà lancés gardent le leur.'), { ok: t('Effacer'), danger: true })) && save(null) }, t('Effacer'))
        : null,
    ),
    message,
  );
}

// How a session was opened: the server sends it in French; known values shown translated.
const SESSION_METHODS = {
  'mot de passe': t('mot de passe'),
  'mot de passe + application': t('mot de passe + application'),
  'mot de passe + code de secours': t('mot de passe + code de secours'),
  'mot de passe + clé d’accès': t('mot de passe + clé d’accès'),
  'clé d’accès': t('clé d’accès'),
  installation: t('installation'),
};

function sessionsSection(account, refresh) {
  const message = h('div');
  const act = async (path) => {
    try {
      await api(path, { method: 'POST' });
      refresh();
    } catch (err) {
      message.replaceChildren(errorBox(err.message));
    }
  };
  return h(
    'div',
    {},
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-stack' },
      h('thead', {}, h('tr', {}, h('th', {}, t('Appareil')), h('th', {}, t('Adresse IP')), h('th', {}, t('Connexion')), h('th', {}, t('Dernière activité')), h('th', {}, ''))),
      h('tbody', {}, account.sessionList.map((s) =>
        h('tr', {},
          h('td', { 'data-label': t('Appareil') }, h('span', {}, describeUa(s.userAgent), s.current ? [' ', h('span', { class: 'badge st-done' }, t('cette session'))] : null)),
          h('td', { 'data-label': t('Adresse IP') }, h('code', {}, s.ip || '?')),
          h('td', { 'data-label': t('Connexion') }, formatDate(s.createdAt), h('div', { class: 'muted small' }, SESSION_METHODS[s.method] ?? s.method)),
          h('td', { 'data-label': t('Dernière activité') }, formatDate(s.lastSeenAt)),
          h('td', { class: s.current ? 'td-empty' : 'td-actions' }, s.current ? null : h('button', { class: 'button small', type: 'button', onclick: () => act(`account/sessions/${encodeURIComponent(s.id)}/revoke`) }, t('Fermer'))),
        ))),
    )),
    account.sessionList.length > 1
      ? h('button', { class: 'button small', type: 'button', onclick: () => act('account/sessions/revoke-others') }, t('Fermer toutes les autres sessions'))
      : null,
    message,
  );
}

/** End of the token this person uses, when known: a line, in orange in its last 7 days. */
function tokenEnd(kind, view) {
  if (!view) return null;
  const over = view.days < 0 || new Date(view.expiresAt).getTime() <= Date.now();
  const when = new Date(view.expiresAt).toLocaleDateString(locale);
  const left = view.days < 1 ? t('aujourd’hui') : tn(view.days, 'dans {n} jour', 'dans {n} jours');
  const text = over
    ? t('Le jeton {kind} utilisé a expiré le {when} : remplacez-le.', { kind, when })
    : kind === 'Claude'
      ? t('Le jeton {kind} utilisé expire le {when} ({left}) : un jeton Claude dure un an.', { kind, when, left })
      : t('Le jeton {kind} utilisé expire le {when} ({left}).', { kind, when, left });
  return view.soon ? h('div', { class: `alert ${over ? 'alert-error' : 'alert-warn'}` }, text, ` ${t('Une alerte part chaque jour d’ici là.')}`) : h('p', { class: 'muted small' }, text);
}

export async function showAccount() {
  if (authDisabled()) {
    return setView(pageHead({ title: t('Mon compte') }), h('div', { class: 'alert alert-info' }, t('Comptes désactivés (NO_PASSWORD=true) : c’est le reverse proxy qui authentifie.')));
  }
  const head = pageHead({ title: t('Mon compte'), intro: t('Vos réglages à vous : sécurité, jetons GitHub et Claude, compte du forum et sessions.') });
  const nav = navId();
  setView(head, skeleton('form'));
  let account;
  try {
    account = await api('account');
  } catch (err) {
    return nav === navId() ? setView(head, errorBox(err.message)) : undefined;
  }
  if (nav !== navId()) return undefined; // another page opened meanwhile
  const refresh = async () => {
    await refreshMe().catch(() => {});
    // The personal tokens change what the other pages offer (launch, Claude…).
    state.status = await api('status').catch(() => state.status);
    renderUserBox();
    if (nav === navId()) showAccount();
  };
  return setView(
    head,
    statTiles([
      { label: t('Utilisateur'), value: account.username },
      { label: t('Rôle'), value: roleLabel(account.role, account.roleLabel) },
      { label: t('Double authentification'), value: account.mfa ? t('Active') : t('Inactive'), tone: account.mfa ? 'ok' : 'warn' },
      { label: t('Dernière connexion'), value: account.lastLoginAt ? formatDate(account.lastLoginAt) : '—' },
    ]),
    h('section', { class: 'panel' }, h('h2', {}, t('Double authentification')),
      !account.mfa ? h('div', { class: 'alert alert-warn' }, t('Aucune double authentification : votre compte n’est protégé que par le mot de passe.')) : null,
      mfaSection(account, { onChange: refresh })),
    account.role === 'viewer' ? null : h('section', { class: 'panel' }, h('h2', {}, 'GitHub'), tokenEnd('GitHub', state.status?.tokens?.github), githubSection(account, refresh)),
    account.role === 'viewer' ? null : h('section', { class: 'panel' }, h('h2', {}, 'Claude'), tokenEnd('Claude', state.status?.tokens?.claude), claudeSection(account, refresh)),
    account.role === 'viewer'
      ? null
      : h('section', { class: 'panel' }, h('h2', {}, t('Forum Gladys')), forumAccount(),
          h('p', { class: 'muted small' }, t('Les lancements sont annoncés par lot, dans un seul message « Je prends : » du sujet des intégrations candidates, préparé et posté depuis « Mes intégrations ».'))),
    h('section', { class: 'panel' }, h('h2', {}, t('Notifications')), pushSection()),
    h('section', { class: 'panel' }, h('h2', {}, t('Mot de passe')), passwordForm()),
    h('section', { class: 'panel' }, h('h2', {}, t('Sessions ouvertes')), sessionsSection(account, refresh)),
  );
}

// --- users (administrators) -----------------------------------------------------------

export async function showUsers(notice) {
  if (authDisabled()) {
    return setView(pageHead({ title: t('Utilisateurs') }), h('div', { class: 'alert alert-info' }, t('Comptes désactivés (NO_PASSWORD=true).')));
  }
  if (!isAdmin()) return setView(pageHead({ title: t('Utilisateurs') }), errorBox(t('Réservé aux administrateurs.')));
  const head = pageHead({ title: t('Utilisateurs'), intro: t('Comptes, rôles, règles de sécurité et journal des actions sensibles.') });
  const nav = navId();
  setView(head, skeleton('form'));
  let data;
  let audit;
  try {
    [data, audit] = await Promise.all([api('users'), api('users/audit')]);
  } catch (err) {
    return nav === navId() ? setView(head, notice ? h('div', { class: 'notice' }, notice) : null, errorBox(err.message)) : undefined;
  }
  if (nav !== navId()) return undefined; // another page opened meanwhile
  const me = currentUser();
  const message = h('div', { class: 'notice' }, notice ?? null);
  const redraw = (note) => (nav === navId() ? showUsers(note) : undefined);
  // The page is redrawn after each change: the notice goes into the new one.
  const showTempPassword = (username, password) => {
    // Another page opened meanwhile: shown only once, so in a notice that stays.
    if (nav !== navId()) return notify(`${t('Mot de passe temporaire de {username} :', { username })} ${password}`, { tone: 'warn', sticky: true });
    return redraw(
      h('div', { class: 'alert alert-ok' },
        `${t('Mot de passe temporaire de {username} :', { username })} `, h('code', { class: 'secret' }, password),
        h('div', { class: 'small' }, t('Transmettez-le par un canal sûr. Il devra être changé à la première connexion. Il ne sera plus affiché.'))),
    );
  };
  // `undo`: refused, the field goes back to what the server has.
  const act = async (fn, after, undo) => {
    message.replaceChildren();
    try {
      const result = await fn();
      if (after) after(result);
      else redraw();
    } catch (err) {
      undo?.();
      message.replaceChildren(errorBox(err.message));
    }
  };

  // Security policy.
  const requireMfa = h('input', {
    type: 'checkbox',
    checked: data.security.requireMfa,
    onchange: (e) => act(() => api('security', { method: 'PUT', body: { requireMfa: e.target.checked } }), null, () => { e.target.checked = data.security.requireMfa; }),
  });

  // New user.
  const username = h('input', { type: 'text', required: true, autocomplete: 'off', spellcheck: 'false' });
  const role = h('select', {}, data.roles.map((r) => h('option', { value: r.key, selected: r.key === 'member' }, roleLabel(r.key, r.label))));
  const password = h('input', { type: 'password', autocomplete: 'new-password', placeholder: t('Vide = généré') });
  const createForm = h(
    'form',
    {
      class: 'user-create',
      onsubmit: (e) => {
        e.preventDefault();
        act(
          () => api('users', { method: 'POST', body: { username: username.value, role: role.value, password: password.value || undefined } }),
          (result) => {
            if (result.password) showTempPassword(result.user.username, result.password);
            else redraw(h('div', { class: 'alert alert-ok' }, t('Compte {username} créé (mot de passe temporaire à changer à la première connexion).', { username: result.user.username })));
          },
        );
      },
    },
    field(t('Nom d’utilisateur'), username),
    field(t('Rôle'), role),
    field(t('Mot de passe temporaire'), password),
    h('button', { class: 'button button-primary', type: 'submit' }, t('Créer')),
  );

  const userRow = (u) => {
    const self = u.id === me?.id;
    const roleSelect = h(
      'select',
      { 'aria-label': t('Rôle de {username}', { username: u.username }), onchange: (e) => act(() => api(`users/${u.id}`, { method: 'PUT', body: { role: e.target.value } }), null, () => { e.target.value = u.role; }) },
      data.roles.map((r) => h('option', { value: r.key, selected: r.key === u.role }, roleLabel(r.key, r.label))),
    );
    const mfa = [u.totp ? t('appli') : null, u.passkeys ? t('{n} clé(s)', { n: u.passkeys }) : null].filter(Boolean).join(' + ');
    const menu = h(
      'details',
      { class: 'menu' },
      h('summary', { class: 'button small' }, t('Actions')),
      h('div', { class: 'menu-items' },
        // Its own password: in « Mon compte » (a reset closes the session before the new one is read).
        self ? null : h('button', { type: 'button', onclick: async () => {
          if (await ask(t('Réinitialiser le mot de passe de {username} ? Un mot de passe temporaire sera généré.', { username: u.username }), { ok: t('Réinitialiser') })) {
            act(() => api(`users/${u.id}/password`, { method: 'POST', body: {} }), (r) => showTempPassword(u.username, r.password));
          }
        } }, t('Réinitialiser le mot de passe')),
        h('button', { type: 'button', disabled: !u.mfa, onclick: async () => {
          if (await ask(t('Retirer la double authentification de {username} (appli, clés d’accès, codes de secours) ?', { username: u.username }), { ok: t('Retirer'), danger: true })) act(() => api(`users/${u.id}/reset-mfa`, { method: 'POST' }));
        } }, t('Réinitialiser la double authentification')),
        h('button', { type: 'button', disabled: !u.sessions, onclick: () => act(() => api(`users/${u.id}/sessions/revoke`, { method: 'POST' })) }, t('Fermer ses sessions')),
        self ? null : h('button', { type: 'button', onclick: () => act(() => api(`users/${u.id}`, { method: 'PUT', body: { disabled: !u.disabled } })) }, u.disabled ? t('Réactiver') : t('Désactiver')),
        self ? null : h('button', { type: 'button', class: 'danger', onclick: async () => {
          if (await ask(t('Supprimer définitivement le compte {username} ?', { username: u.username }), { ok: t('Supprimer'), danger: true })) act(() => api(`users/${u.id}`, { method: 'DELETE' }));
        } }, t('Supprimer')),
      ),
    );
    return h('tr', { class: u.disabled ? 'row-disabled' : null },
      h('td', { class: 'td-title' }, h('strong', {}, u.username), self ? h('span', { class: 'muted small' }, ` ${t('(vous)')}`) : null,
        u.disabled ? [' ', h('span', { class: 'badge badge-warn' }, t('désactivé'))] : null,
        u.mustChangePassword ? [' ', h('span', { class: 'badge' }, t('mot de passe temporaire'))] : null),
      h('td', { 'data-label': t('Rôle') }, roleSelect),
      h('td', { 'data-label': t('Double auth.') }, mfa ? h('span', { class: 'badge st-done' }, mfa) : h('span', { class: `badge ${data.security.requireMfa ? 'badge-warn' : ''}` }, t('aucune'))),
      h('td', { 'data-label': t('Dernière connexion') }, u.lastLoginAt ? formatDate(u.lastLoginAt) : '—', u.sessions ? h('div', { class: 'muted small' }, t('{n} session(s)', { n: u.sessions })) : null),
      h('td', { class: 'td-actions' }, menu),
    );
  };

  return setView(
    head,
    h('section', { class: 'panel' },
      h('label', { class: 'check-line' }, requireMfa, ` ${t('Double authentification obligatoire pour tous')}`),
      h('p', { class: 'muted small' }, t('Les comptes sans double authentification devront en ajouter une à leur prochaine connexion avant de pouvoir utiliser l’appli.')),
    ),
    message,
    h('section', { class: 'panel' },
      h('h2', {}, t('Comptes')),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table table-stack' },
          h('thead', {}, h('tr', {}, h('th', {}, t('Utilisateur')), h('th', {}, t('Rôle')), h('th', {}, t('Double auth.')), h('th', {}, t('Dernière connexion')), h('th', {}, ''))),
          h('tbody', {}, data.users.map(userRow)),
        )),
      h('p', { class: 'muted small' }, t('Administrateur : tout, dont les jetons et les comptes. Membre : lance et publie des intégrations. Lecteur : consulte seulement.')),
    ),
    h('section', { class: 'panel' }, h('h2', {}, t('Nouveau compte')), createForm),
    h('section', { class: 'panel' },
      h('h2', {}, t('Journal')),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table table-compact table-stack' },
          h('thead', {}, h('tr', {}, h('th', {}, t('Action')), h('th', {}, t('Date')), h('th', {}, t('Par')), h('th', {}, t('Compte visé')), h('th', {}, 'IP'))),
          h('tbody', {}, audit.entries.map((e) =>
            h('tr', { class: e.ok ? null : 'row-fail' },
              h('td', { class: 'td-title' }, ts(e.action)),
              h('td', { 'data-label': t('Date') }, formatDate(e.at)),
              h('td', { 'data-label': t('Par'), class: e.actor ? null : 'td-empty' }, e.actor ?? ''),
              h('td', { 'data-label': t('Compte visé'), class: e.target ? null : 'td-empty' }, e.target ?? ''),
              h('td', { 'data-label': 'IP', class: e.ip ? null : 'td-empty' }, e.ip ? h('code', {}, e.ip) : ''),
            ))),
        )),
    ),
  );
}
