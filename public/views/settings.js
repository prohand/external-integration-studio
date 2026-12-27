// -----------------------------------------------------------------------------
// Settings page.
// -----------------------------------------------------------------------------

import { api, ask, downloadFile, errorBox, field, formatDate, guardLeave, h, hasUnsaved, loading, navId, notify, notifyError, pageHead, replaceAddress, scrollHint, setView, skeleton, statTiles } from '../ui.js';
import { authDisabled, claudeGenerator, claudeTester, isAdmin, withPassword } from '../auth.js';
import { forumAccount } from '../forum-account.js';
import { pushSection } from '../push.js';
import { renderChecks, state } from './shared.js';
import { hm, num, quotaRow } from './quota.js';
import { appearancePanel } from '../appearance.js';
import { closeStream } from './dev.js';
import { locale, t, tn, tParts, ts } from '../i18n.js';

// --- settings ------------------------------------------------------------------------------

/** Tabs with something to save. */
const FORM_TABS = new Set(['jetons', 'depots', 'claude', 'auto', 'forum', 'alertes']);

function secretField(label, name, isSet, hint, values) {
  const kept = isSet ? t('Réglé : laissez vide pour le garder') : t('Non réglé');
  const input = h('input', {
    type: 'password',
    autocomplete: 'off',
    placeholder: kept,
    oninput: (e) => {
      // Typed then erased: nothing sent (the server clears an empty secret; « Effacer » asks for that).
      if (e.target.value) values[name] = e.target.value;
      else delete values[name];
      input.placeholder = kept;
    },
  });
  const clear = h(
    'button',
    {
      class: 'button small',
      type: 'button',
      disabled: !isSet,
      onclick: () => {
        values[name] = null;
        input.value = '';
        input.placeholder = t('Sera effacé à l’enregistrement');
      },
    },
    t('Effacer'),
  );
  return field(h('span', {}, `${label} `, h('span', { class: `badge ${isSet ? 'st-done' : ''}` }, isSet ? t('réglé') : t('non réglé'))), h('span', { class: 'row' }, input, clear), { hint });
}

/** Réglages → Claude: the saved turns, model and effort written into claude.yml of the repositories already launched. */
function applyClaudeBox() {
  const result = h('div');
  return h('div', { class: 'field' },
    h('span', { class: 'field-label' }, t('Dépôts déjà lancés')),
    h('span', { class: 'muted small' }, t('Les réglages ci-dessus ne valent que pour les prochains dépôts. Ce bouton les écrit aussi dans le claude.yml de chaque dépôt déjà lancé (un commit par dépôt), et autorise les Actions à ouvrir les pull requests de Claude là où c’était bloqué. Enregistrez d’abord.')),
    h('div', {}, h('button', {
      class: 'button small',
      type: 'button',
      onclick: async (e) => {
        const button = e.currentTarget;
        if (!(await ask(t('Mettre à jour le nombre de tours, le modèle et l’effort de Claude dans tous les dépôts déjà lancés, et autoriser les Actions à ouvrir ses pull requests ?')))) return;
        button.disabled = true;
        result.replaceChildren(loading(t('Mise à jour des dépôts…')));
        try {
          const r = await api('settings/claude/apply', { method: 'POST' });
          const labels = { updated: t('mis à jour'), unchanged: t('déjà à jour'), skipped: t('ignoré'), error: t('erreur') };
          result.replaceChildren(
            r.results.length
              ? h('ul', { class: 'list' }, r.results.map((x) =>
                  h('li', {},
                    h('span', { class: 'list-main' }, h('strong', {}, x.repo), h('span', { class: 'muted small' }, ` ${ts(x.message)}`)),
                    h('span', { class: `badge ${x.status === 'updated' || x.status === 'unchanged' ? 'st-done' : x.status === 'error' ? 'st-error' : ''}` }, labels[x.status] ?? x.status))))
              : h('p', { class: 'muted small' }, t('Aucun dépôt lancé avec Claude.')),
          );
        } catch (err) {
          result.replaceChildren(errorBox(err.message));
        }
        button.disabled = false;
      },
    }, t('Appliquer aux dépôts déjà lancés'))),
    result,
  );
}

/** "Tester le jeton GitHub": each right probed without changing anything. */
function tokenCheckBox() {
  const result = h('div');
  const run = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    result.replaceChildren(loading(t('Test du jeton…')));
    try {
      const r = await api('github/check', { method: 'POST', body: { target: 'shared' } });
      result.replaceChildren(
        r.login
          ? h(
              'p',
              { class: 'small' },
              t('Compte du jeton : {login} · type : {type}', { login: r.login, type: r.tokenType === 'autre' ? t('autre') : r.tokenType }),
              r.expiresAt ? ` · ${t('expire le {date}', { date: formatDate(r.expiresAt) })}` : ` · ${t('sans date d’expiration')}`,
            )
          : '',
        h('div', { class: `alert ${r.ok ? 'alert-ok' : 'alert-warn'}` }, ts(r.message)),
        r.permissions?.length
          ? renderChecks(
              r.permissions.map((p) => ({
                ok: p.status === 'ok' ? true : p.status === 'missing' ? false : null,
                label: `${ts(p.label)}${p.level ? ` (${p.level === 'write' ? t('lecture et écriture') : t('lecture')})` : ''}`,
                message: ts(p.note) ?? t('sert à {use}', { use: ts(p.use) }),
              })),
            )
          : '',
      );
    } catch (err) {
      result.replaceChildren(errorBox(err.message));
    }
    button.disabled = false;
  };
  return h(
    'section',
    { class: 'panel panel-wide', id: 'reglages-test' },
    h('h2', {}, t('Tester le jeton GitHub commun')),
    h('p', { class: 'muted small' }, t('Chaque droit est essayé sur un de vos dépôts avec une requête invalide : rien n’est modifié.')),
    h('button', { class: 'button', type: 'button', onclick: run }, t('Tester le jeton GitHub commun')),
    result,
  );
}


/** « 30/11 01:19 » */
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const shortDateTime = (iso) => new Date(iso).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

/**
 * « Quotas GitHub »: the three quotas of the token, then who used the REST calls
 * (last hour, by source). count: taken from the 5 000 an hour; free: « nothing
 * changed » answers (304), not counted.
 */
function githubPanel(s) {
  const calls = s.githubCalls ?? [];
  const total = calls.reduce((sum, c) => ({ count: sum.count + c.count, free: sum.free + c.free }), { count: 0, free: 0 });
  // Counted in memory: a restart (update) starts from zero. Said while it is less than an hour old.
  const recent = s.startedAt && Date.now() - new Date(s.startedAt).getTime() < 3600_000;
  const table = calls.length
    ? h('div', { class: 'table-wrap' },
        h('table', { class: 'table table-compact calls-table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('Origine')), h('th', { scope: 'col' }, t('Comptés')), h('th', { scope: 'col' }, t('Gratuits')))),
          h('tbody', {}, calls.map((c) => h('tr', {}, h('td', {}, capital(ts(c.source))), h('td', {}, num(c.count)), h('td', { class: 'muted' }, c.free ? num(c.free) : '—')))),
          h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, t('Total')), h('th', {}, num(total.count)), h('th', {}, num(total.free))))))
    : null;
  return h('section', { class: 'panel quota-panel', id: 'reglages-quotas' },
    h('h2', {}, t('Quotas GitHub')),
    h('p', { class: 'muted small' }, t('Votre jeton. Sous 500 appels restants, les boucles automatiques attendent la remise à zéro : vos clics passent d’abord.')),
    quotaRow(t('Appels REST (par heure)'), s.githubQuota),
    quotaRow(t('Lectures groupées GraphQL (par heure)'), s.githubQuotas?.graphql, t('Manifestes et branches de Mes intégrations, import.')),
    quotaRow(t('Recherche (par minute)'), s.githubQuotas?.search, t('Suivi des issues et pull requests, Dependabot.')),
    h('details', { class: 'calls-details' },
      h('summary', {},
        h('strong', {}, `${t('Qui utilise les appels REST ?')} `),
        h('span', { class: 'muted small' }, calls.length ? t('{counted} comptés · {free} gratuits, dernière heure', { counted: num(total.count), free: num(total.free) }) : t('aucun appel pour l’instant'))),
      h('p', { class: 'muted small' },
        tParts('{counted} : pris sur les 5 000 appels par heure. {free} : GitHub a répondu « rien n’a changé » (code 304), ce n’est pas compté.', {
          counted: h('strong', {}, t('Comptés')),
          free: h('strong', {}, t('Gratuits')),
        }),
        ' ',
        t('Les appels faits avant un redémarrage de l’appli, ou par d’autres outils avec le même jeton, sont déduits des « restants » mais ne sont pas dans ce tableau.'),
        recent ? ` ${t('Compté depuis le redémarrage de l’appli à {time}.', { time: hm(s.startedAt) })}` : ''),
      table));
}

/** « expire dans 3 jours », for a tile. */
export function expiryLabel(view) {
  if (!view) return null;
  if (view.days < 0 || new Date(view.expiresAt).getTime() <= Date.now()) return t('expiré');
  return view.days < 1 ? t('expire aujourd’hui') : tn(view.days, 'expire dans {n} jour', 'expire dans {n} jours');
}

/** « Sauvegardes »: the copies of state.json kept on the server, each with « Restaurer ». */
function backupsPanel(nav) {
  const host = h('div', {}, loading());
  const size = (bytes) => (bytes >= 1024 * 1024 ? t('{size} Mo', { size: (bytes / 1024 / 1024).toFixed(1) }) : t('{size} Ko', { size: Math.max(1, Math.round(bytes / 1024)) }));
  const draw = async () => {
    let data;
    try {
      data = await api('backups');
    } catch (err) {
      host.replaceChildren(errorBox(err.message));
      return;
    }
    const restore = (item) => async (e) => {
      const button = e.currentTarget;
      const sure = await ask(
        t('Remplacer tout l’état de l’appli par la sauvegarde du {date} ?', { date: formatDate(item.at) }) + '\n' +
          t('Intégrations, réglages, jetons et comptes reviennent à cette date : ce qui a été fait depuis dans l’appli est oublié (rien n’est changé sur GitHub).') + '\n' +
          t('L’état actuel est copié d’abord : il restera dans cette liste (« avant restauration »).'),
        { ok: t('Restaurer'), danger: true, title: t('Restaurer une sauvegarde') },
      );
      if (!sure) return;
      button.disabled = true;
      try {
        const done = await api('backups/restore', { method: 'POST', body: { name: item.name } });
        notify(tn(
          done.integrations,
          'Sauvegarde restaurée : {n} intégration. L’état d’avant est gardé ({copy}).',
          'Sauvegarde restaurée : {n} intégrations. L’état d’avant est gardé ({copy}).',
          { copy: done.safety ?? t('aucune copie') },
        ), { tone: 'ok', sticky: true });
        state.status = await api('status').catch(() => state.status);
        state.dashboard = null;
        if (nav === navId()) showSettings();
      } catch (err) {
        notify(err.message, { tone: 'error' });
        button.disabled = false;
      }
    };
    const download = (item) => async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        await withPassword((body) => downloadFile('backups/download', item.name, { method: 'POST', body: { ...body, name: item.name } }));
      } catch (err) {
        notifyError(err.message);
      }
      button.disabled = false;
    };
    host.replaceChildren(
      data.items.length
        ? h('ul', { class: 'list' }, data.items.map((item) =>
            h('li', {},
              h('span', { class: 'list-main' },
                h('strong', {}, formatDate(item.at)),
                h('span', { class: 'muted small' }, ` ${size(item.size)} · ${item.kind === 'safety' ? t('état d’avant une restauration') : t('sauvegarde quotidienne')}`)),
              h('span', { class: 'row' },
                h('button', { class: 'button small', type: 'button', 'aria-label': t('Télécharger la sauvegarde du {date}', { date: formatDate(item.at) }), onclick: download(item) }, t('Télécharger')),
                h('button', { class: 'button small', type: 'button', 'aria-label': t('Restaurer la sauvegarde du {date}', { date: formatDate(item.at) }), onclick: restore(item) }, t('Restaurer'))))))
        : h('p', { class: 'muted small' }, data.keep ? t('Aucune sauvegarde pour l’instant : la première est écrite au démarrage.') : t('Sauvegardes désactivées (BACKUP_KEEP=0).')),
    );
  };
  draw();
  return h('section', { class: 'panel panel-wide', id: 'reglages-sauvegardes' },
    h('h2', {}, t('Sauvegardes')),
    h('p', { class: 'muted small' },
      t('Une copie de tout l’état de l’appli (state.json) par jour, sur le même disque. « Restaurer » remet l’appli à cette date.'),
      ' ',
      t('Refusé pendant un lancement, une publication ou un lot. Appli qui ne démarre plus : « node src/cli.js restore <fichier> » (voir le README).')),
    h('p', { class: 'muted small' }, h('strong', {}, `${t('Un fichier téléchargé contient les jetons et les comptes de l’appli :')} `),
      t('gardez-le dans un endroit sûr, ne l’envoyez à personne. Le mot de passe est redemandé si votre connexion n’est pas récente.')),
    host);
}

export async function showSettings() {
  const nav = navId();
  closeStream();
  guardLeave(null); // drawn again after a save: nothing left to save
  setView(pageHead({ title: t('Réglages communs') }), skeleton('form'));
  let settings;
  try {
    // The status too: its GitHub calls and quotas change all the time (read at login otherwise).
    [settings, state.status] = await Promise.all([api('settings'), api('status').catch(() => state.status)]);
  } catch (err) {
    if (nav === navId()) setView(pageHead({ title: t('Réglages communs') }), errorBox(err.message));
    return;
  }
  if (nav !== navId()) return; // another page opened meanwhile
  const s = state.status;
  const admin = isAdmin();
  const values = {};
  let saving = false;
  guardLeave(() => !saving && Object.keys(values).length > 0);
  // Back to what the server has: no longer a change.
  const setValue = (name, value) => {
    if (value === String(settings[name] ?? '')) delete values[name];
    else values[name] = value;
  };
  const text = (name, props = {}) =>
    h('input', {
      type: 'text',
      value: settings[name] ?? '',
      oninput: (e) => {
        setValue(name, e.target.value);
      },
      ...props,
    });
  const choice = (name, options) =>
    h('select', {
      onchange: (e) => {
        setValue(name, e.target.value);
      },
    }, options.map(([value, label]) => h('option', { value, selected: settings[name] === value }, label)));
  const message = h('div');

  // Save bar along the bottom of the screen: says whether something changed.
  const saveText = h('span', { class: 'save-bar-text muted small' }, t('Aucune modification'));
  const saveButton = h('button', { class: 'button button-primary', type: 'submit', disabled: true }, t('Enregistrer'));
  const saveBar = h('div', { class: 'save-bar' }, saveText, saveButton);
  const changed = () => {
    const n = Object.keys(values).length;
    saveText.textContent = n ? tn(n, '{n} réglage modifié : pensez à enregistrer', '{n} réglages modifiés : pensez à enregistrer') : t('Aucune modification');
    saveBar.classList.toggle('is-dirty', n > 0);
    saveButton.disabled = !n;
    showSaveBar();
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    message.replaceChildren();
    saveButton.disabled = true;
    saving = true;
    try {
      await api('settings', { method: 'PUT', body: values });
      state.status = await api('status');
      state.dashboard = null;
      notify(t('Réglages enregistrés.'), { tone: 'ok' });
      if (nav === navId()) showSettings(); // another page may have been opened meanwhile
    } catch (err) {
      saving = false;
      if (nav !== navId()) notifyError(err.message); // left while it was saving
      message.replaceChildren(errorBox(err.message));
      saveButton.disabled = false;
    }
  };
  // [key in the address, label, blocks shown]
  const tabs = [
    ['jetons', t('Jetons communs'), ['reglages-jetons', 'reglages-test']],
    ['depots', t('Nouveaux dépôts'), ['reglages-depots']],
    ['claude', 'Claude', ['reglages-claude']],
    ['auto', t('Automatisation'), ['reglages-auto']],
    ['forum', t('Forum'), ['reglages-forum']],
    ['alertes', t('Alertes'), ['reglages-alertes']],
    ...(s.githubTokenSet || s.githubQuota || s.githubCalls?.length ? [['quotas', t('Quotas GitHub'), ['reglages-quotas']]] : []),
    ...(admin ? [['sauvegardes', t('Sauvegardes'), ['reglages-sauvegardes']]] : []),
    ['affichage', t('Affichage'), ['reglages-affichage']],
  ];
  const alertResult = h('div');
  const testAlert = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    alertResult.replaceChildren(loading(t('Envoi…')));
    try {
      await api('alerts/test', { method: 'POST' });
      alertResult.replaceChildren(h('div', { class: 'alert alert-ok' }, t('Alerte d’essai envoyée : vérifiez qu’elle est bien arrivée.')));
    } catch (err) {
      alertResult.replaceChildren(errorBox(err.message));
    }
    button.disabled = false;
  };
  // One tab at a time; the save bar counts the changes of all of them.
  let current = null;
  const start = h('div', { class: 'tabs-start' });
  const tabButtons = tabs.map(([key, label]) =>
    h('button', { class: 'seg-item', type: 'button', dataset: { settingsTab: key }, onclick: () => select(key, true) }, label));
  const tabBar = h('div', { class: 'settings-tabs' },
    h('div', { class: 'seg', role: 'group', 'aria-label': t('Sections des réglages') }, tabButtons));
  const showSaveBar = () => { saveBar.hidden = !FORM_TABS.has(current) && !Object.keys(values).length; };
  const select = (key, clicked = false) => {
    current = tabs.some(([k]) => k === key) ? key : tabs[0][0];
    for (const [k, , ids] of tabs) {
      for (const id of ids) {
        const block = document.getElementById(id);
        if (block) block.hidden = k !== current;
      }
    }
    for (const b of tabButtons) b.setAttribute('aria-pressed', String(b.dataset.settingsTab === current));
    showSaveBar();
    // Phones: the tabs scroll sideways, the chosen one in sight.
    scrollHint(tabBar.firstChild);
    if (!clicked) return;
    replaceAddress(current === tabs[0][0] ? '#/reglages' : `#/reglages/${current}`);
    if (start.getBoundingClientRect().top < 0) start.scrollIntoView({ block: 'start' });
  };

  setView(
    pageHead({
      title: t('Réglages communs'),
      intro: [
        t('Valables pour toute l’appli et tous les comptes. Seuls les administrateurs les modifient.'),
        authDisabled()
          ? null
          : [
              ' ',
              ...tParts('Vos réglages à vous (mot de passe, double authentification, jeton Claude, compte du forum) sont dans {link}.', {
                link: h('a', { href: '#/compte' }, t('Mon compte')),
              }),
            ],
      ],
    }),
    statTiles([
      // The end of the token this person uses (theirs, else the common one), when GitHub said it.
      { label: t('Jeton GitHub commun'), value: settings.githubTokenSet ? t('Réglé') : t('Non réglé'), tone: s.tokens?.github?.soon ? 'warn' : settings.githubTokenSet ? 'ok' : undefined,
        hint: s.githubTokenSource === 'shared' ? expiryLabel(s.tokens?.github) : null },
      authDisabled()
        ? { label: t('Jeton Claude'), value: settings.claudeTokenSet ? t('Réglé') : t('Non réglé'), tone: s.tokens?.claude?.soon ? 'warn' : settings.claudeTokenSet ? 'ok' : undefined, hint: expiryLabel(s.tokens?.claude) }
        : null,
      { label: t('Mode simulation'), value: s.dryRun ? t('Oui') : t('Non'), tone: s.dryRun ? 'warn' : undefined, hint: s.dryRun ? t('DRY_RUN : rien n’est créé') : null },
      s.backup
        ? {
            label: t('Sauvegarde'),
            value: !s.backup.keep ? t('Désactivée') : s.backup.error ? t('En échec') : s.backup.lastAt ? shortDateTime(s.backup.lastAt) : t('Pas encore faite'),
            hint: !s.backup.keep ? 'BACKUP_KEEP=0' : s.backup.error ? ts(s.backup.error) : tn(s.backup.keep, '{n} gardée', '{n} gardées'),
            tone: s.backup.error ? 'warn' : s.backup.keep && s.backup.lastAt ? 'ok' : undefined,
          }
        : null,
      { label: t('Cache des sources'), value: `${s.cacheMinutes} min`, hint: 'tracker, store, forum' },
      { label: t('Version'), value: s.version },
    ]),
    start,
    tabBar,
    admin ? null : h('div', { class: 'alert alert-info' }, t('Lecture seule : seuls les administrateurs modifient les réglages et les jetons.')),
    h(
      'form',
      { class: 'launch-form settings-form', onsubmit: onSubmit, oninput: changed, onchange: changed, onclick: () => setTimeout(changed), inert: !admin },
      // Shared tokens apart: the settings below them count for every launch, whatever the token.
      h(
        'fieldset',
        { id: 'reglages-jetons' },
        h('legend', {}, t('Jetons communs')),
        h('p', { class: 'muted small' },
          authDisabled()
            ? t('Les jetons utilisés par l’appli.')
            : t('Le jeton GitHub commun sert aux personnes qui n’ont pas mis le leur dans « Mon compte ». Pour Claude, pas de jeton commun : chacun met le sien.')),
        h('h3', { class: 'settings-sub' }, 'GitHub'),
        secretField(
          t('Jeton GitHub commun'),
          'githubToken',
          settings.githubTokenSet,
          t('github_pat_… (fine-grained) ou ghp_… (classique : nécessaire pour accepter les invitations et voir les dépôts en collaboration). Les droits sont listés dans le README. Jamais réaffiché.') +
            (settings.githubTokenHint ? ` ${t('Enregistré : {hint}.', { hint: settings.githubTokenHint })}` : ''),
          values,
        ),
        field(t('Compte ou organisation cible (commun)'), text('owner', { placeholder: t('ex. mon-compte') }), {
          hint: t('Vide = le compte du jeton GitHub utilisé.'),
        }),
        h('h3', { class: 'settings-sub' }, t('Claude (abonnement Pro, Max, Team ou Enterprise)')),
        // Accounts on: no Claude token shared between people (each one has their own, Mon compte).
        authDisabled()
          ? [
              secretField(
                t('Jeton Claude'),
                'claudeToken',
                settings.claudeTokenSet,
                t('Le jeton de votre propre abonnement (« claude setup-token », la ligne qui commence par sk-ant-oat01-). Un abonnement Claude ne se partage pas entre plusieurs personnes. Jamais réaffiché.') +
                  (settings.claudeTokenHint ? ` ${t('Enregistré : {hint}.', { hint: settings.claudeTokenHint })}` : ''),
                values,
              ),
              settings.claudeTokenBadFormat
                ? h('div', { class: 'alert alert-error' }, t('Le jeton enregistré ({hint}) n’a pas le format d’un jeton Claude (sk-ant-oat01-…) : remplacez-le.', { hint: settings.claudeTokenHint }))
                : null,
              admin && settings.claudeTokenSet ? claudeTester({ target: 'shared' }) : null,
              admin ? claudeGenerator({ target: 'shared', onDone: () => nav === navId() && !hasUnsaved() && showSettings() }) : null,
            ]
          : h('p', { class: 'alert alert-info small' },
              tParts('Pas de jeton Claude commun : les conditions d’Anthropic ne permettent pas de partager un abonnement entre plusieurs personnes. Chacun met le jeton de son propre abonnement dans {link}. Un dépôt qui a encore un ancien jeton commun : « Jeton Claude » dans Mes intégrations le remplace par le vôtre.', {
                link: h('a', { href: '#/compte' }, t('Mon compte → Claude')),
              })),
      ),
      h(
        'fieldset',
        { id: 'reglages-depots' },
        h('legend', {}, t('Nouveaux dépôts')),
        h('p', { class: 'muted small' }, t('Pour tous les lancements, quel que soit le jeton GitHub utilisé.')),
        field(t('Dépôt de référence (CI et options du dépôt)'), text('referenceRepo', { placeholder: t('ex. mon-compte/gladys-mon-integration'), spellcheck: 'false' }), {
          hint: t('Facultatif. Vide = CI du modèle et config/repo-settings.json. Sinon, chaque nouveau dépôt reprend de ce dépôt : workflows (.github/workflows), Dependabot, options de fusion, sécurité, permissions des Actions et étiquettes. Le jeton GitHub doit pouvoir le lire. Modifiable à chaque lancement.'),
        }),
        field(t('Topics en plus'), text('extraTopics', { placeholder: t('ex. domotique, zigbee') }), {
          hint: t('Ajoutés aux dépôts, en plus de gladys-assistant-integration.'),
        }),
        field(t('Collaborateurs invités sur chaque nouveau dépôt'), text('collaborators', { placeholder: t('ex. guim31, cicoub13'), spellcheck: 'false' }), {
          hint: t('Comptes GitHub, séparés par des virgules. Chacun reçoit une invitation à accepter (par e-mail ou sur GitHub). Vide = personne.'),
        }),
        field(t('Droit des collaborateurs'), choice('collaboratorPermission', [
          ['pull', t('Lecture')],
          ['triage', t('Tri (issues et pull requests)')],
          ['push', t('Écriture (recommandé)')],
          ['maintain', t('Maintenance')],
          ['admin', t('Administration')],
        ]), {
          hint: t('Ne compte que pour un dépôt d’organisation : sur un compte personnel, GitHub donne toujours le droit d’écriture.'),
        }),
        field(t('Langue des textes publiés sur GitHub'), choice('githubLang', [
          ['fr', t('Français')],
          ['en', t('Anglais')],
        ]), {
          hint: t('README, CLAUDE.md, issues, pull requests, commits et messages à Claude des dépôts lancés à partir de maintenant. La documentation garde ses 4 langues (docs/fr.md, en.md, de.md, es.md). Les annonces du forum restent en français : le tracker de la communauté repère les réservations grâce à « Je prends ».'),
        }),
        field(t('Suivi des nouveaux dépôts (Watch)'), choice('watch', [
          ['custom', t('Issues et pull requests (proche de « Personnalisé »)')],
          ['all', t('Toute l’activité')],
          ['participating', t('Participation et @mentions seulement')],
          ['ignore', t('Ignorer')],
        ]), {
          hint: t('Ne s’applique qu’avec un jeton classique (ghp_…) : avec un jeton fine-grained (github_pat_…), GitHub ne permet pas de régler le suivi, il se fait à la main (rappel dans « Mes intégrations »). Le choix « Personnalisé » de GitHub n’existe pas dans son API ; « Issues et pull requests » s’en approche : dépôt en « participation seulement » et abonnement à chaque nouvelle issue et pull request (vérifié toutes les 30 minutes).'),
        }),
      ),
      h(
        'fieldset',
        { id: 'reglages-claude' },
        h('legend', {}, 'Claude'),
        h('p', { class: 'muted small' }, t('Pour toutes les intégrations, quel que soit le jeton Claude utilisé (le vôtre ou le commun).')),
        field(
          t('Nombre de tours maximum par exécution'),
          h('input', {
            type: 'number',
            min: 1,
            max: 200,
            value: settings.claudeMaxTurns ?? '',
            placeholder: '100',
            oninput: (e) => {
              setValue('claudeMaxTurns', e.target.value);
            },
          }),
          { hint: t('Pour ménager les limites de l’abonnement.') },
        ),
        field(t('Modèle de Claude'), choice('claudeModel', [
          ['', t('Par défaut de l’abonnement')],
          ['fable', t('Fable (le plus puissant)')],
          ['opus', 'Opus'],
          ['sonnet', t('Sonnet (bon équilibre)')],
          ['haiku', t('Haiku (le plus léger, économise l’abonnement)')],
        ]), {
          hint: t('Pour les dépôts lancés à partir de maintenant (inscrit dans leur workflow claude.yml). Un modèle que l’abonnement ne propose pas fait échouer Claude : « Tester le jeton Claude » utilise ce modèle et le signale.'),
        }),
        field(t('Effort de Claude'), choice('claudeEffort', [
          ['', t('Par défaut')],
          ['low', t('Faible (rapide, économe)')],
          ['medium', t('Moyen')],
          ['high', t('Élevé')],
          ['xhigh', t('Très élevé')],
          ['max', t('Maximum (lent, consomme beaucoup)')],
        ]), {
          hint: t('Plus l’effort est élevé, plus Claude réfléchit avant d’agir, et plus il consomme les limites de l’abonnement.'),
        }),
        admin ? applyClaudeBox() : null,
      ),
      h('fieldset', { id: 'reglages-auto' }, h('legend', {}, t('Automatisation')),
        field(t('Fin du développement'), choice('autoPublish', [
          ['merge', t('Tout automatique : fusion des pull requests à CI verte, puis publication')],
          ['publish', t('Publication automatique dès que vous fusionnez la pull request')],
          ['off', t('Manuelle (bouton « Publier »)')],
        ]), {
          hint: t('Vérifié toutes les 5 minutes. Tout automatique : quand Claude a fini, l’appli ouvre sa pull request et lance la CI ; si la CI échoue, elle demande à Claude de corriger (3 fois au plus) ; si elle est verte, elle fusionne, puis publie (contrôle du store, release, topic, store) et annonce la sortie. Les pull requests de Dependabot à CI verte sont aussi fusionnées.') +
            ` ${t('Une intégration peut avoir son propre choix : page Suivi, onglet Développement.')}`,
        }),
      ),
      h('fieldset', { id: 'reglages-forum' }, h('legend', {}, t('Forum Gladys')),
        field(t('Annonces sur le forum'), choice('forumAnnounce', [
          ['auto', t('Automatiques')],
          ['manual', t('Manuelles (depuis « Mes intégrations »)')],
        ]), {
          hint: t('Automatiques : le message « Je prends : » (avec la liste) est posté avant les lancements, une fois les noms vérifiés ; le message « … sont sorties » est posté à la fin des publications (pour un lot : quand toutes ses intégrations sont publiées). Il faut que la personne qui lance ait connecté son compte du forum ; sinon, les messages attendent dans « Mes intégrations ».'),
        }),
        field(t('Sujet des intégrations (lien)'), text('forumTopic', { placeholder: s.forumTopicUrl, spellcheck: 'false' }), {
          hint: h('span', {},
            tParts('Le sujet où sont listées les idées et où chacun écrit « Je prends … ». Il est lu pour savoir si une intégration est déjà prise, et l’appli y poste ses annonces. Vide = valeur par défaut. Actuel : {link}.', {
              link: h('a', { href: s.forumTopicUrl, target: '_blank', rel: 'noopener noreferrer' }, s.forumTopicUrl),
            })),
        }),
        // Accounts turned off (NO_PASSWORD): no « Mon compte », the forum account is here.
        authDisabled() ? forumAccount({ showTopic: false, onChange: async () => { state.status = await api('status'); } }) : null,
      ),
      h('fieldset', { id: 'reglages-alertes' }, h('legend', {}, t('Alertes')),
        h('p', { class: 'muted small' },
          t('Un message est envoyé hors de l’appli quand quelque chose demande votre attention : Claude arrêté sur une erreur ou sur la limite de l’abonnement, CI encore en échec après 3 demandes de correction, publication en échec, quota GitHub presque épuisé, sauvegarde en échec, jeton GitHub ou Claude qui expire dans moins de 7 jours. La même alerte part une fois par jour au plus. Les mêmes alertes arrivent aussi en notification sur les appareils où elles sont activées (Mon compte → Notifications).')),
        secretField(
          t('Adresse des alertes'),
          'alertUrl',
          settings.alertUrlSet,
          settings.alertUrlHint
            ? t('ntfy : l’adresse du sujet (ex. https://ntfy.sh/mon-sujet). Webhook : son adresse complète. Jamais réaffichée (réglée : {hint}). « Effacer » pour ne plus recevoir d’alerte.', { hint: settings.alertUrlHint })
            : t('ntfy : l’adresse du sujet (ex. https://ntfy.sh/mon-sujet). Webhook : son adresse complète. Jamais réaffichée. Vide = pas d’alerte.'),
          values,
        ),
        field(t('Langue des journaux et des alertes'), choice('serverLang', [
          ['fr', t('Français')],
          ['en', t('Anglais')],
        ]), {
          hint: t('Journaux du serveur (docker compose logs) et alertes envoyées hors de l’appli. Les notifications sur les appareils suivent la langue de chaque appareil.'),
        }),
        field(t('Format'), choice('alertFormat', [
          ['ntfy', 'ntfy'],
          ['json', t('Webhook JSON (Slack, Mattermost, Discord, autre)')],
        ]), {
          hint: t('Webhook JSON : une requête POST avec les champs title, message, link, et text / content (le message entier).'),
        }),
        secretField(
          t('Jeton des alertes'),
          'alertToken',
          settings.alertTokenSet,
          t('Facultatif : envoyé dans l’en-tête « Authorization: Bearer … » (sujet ntfy protégé, webhook avec jeton).'),
          values,
        ),
        admin
          ? h('div', {},
              h('button', { class: 'button', type: 'button', disabled: !settings.alertUrlSet, onclick: testAlert }, t('Envoyer une alerte d’essai')),
              settings.alertUrlSet ? null : h('span', { class: 'muted small' }, ` ${t('Enregistrez d’abord l’adresse.')}`),
              alertResult)
          : null,
        // Accounts turned off (NO_PASSWORD): no « Mon compte », the notifications of this device are here.
        authDisabled() ? [h('h3', { class: 'settings-sub' }, t('Notifications sur cet appareil')), pushSection()] : null,
      ),
      message,
      saveBar,
    ),
    tokenCheckBox(),
    s.githubTokenSet || s.githubQuota || s.githubCalls?.length ? githubPanel(s) : null,
    admin ? backupsPanel(nav) : null,
    appearancePanel(),
  );
  // A value the browser refuses (number of turns…) in a tab not shown: that tab.
  document.querySelector('.settings-form')?.addEventListener('invalid', (e) => {
    const block = e.target.closest('fieldset')?.id;
    const tab = tabs.find(([, , ids]) => ids.includes(block));
    if (tab && tab[0] !== current) select(tab[0], true);
  }, true);
  // #/reglages/quotas…: that tab (kept after a save too).
  select(/^#\/reglages\/([\w-]+)/.exec(location.hash)?.[1]);
}
