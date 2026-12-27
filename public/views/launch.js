// -----------------------------------------------------------------------------
// Launch form of one idea, or of an idea of your own (no tracker key: empty form).
// -----------------------------------------------------------------------------

import { api, ask, errorBox, field, formatDate, h, loading, navId, newNav, pageHead, setView, skeleton } from '../ui.js';
import { authDisabled, currentUser } from '../auth.js';
import { applyDraft, DRAFT_DAYS, draftKey, dropDraft, readDraft, saveDraft } from './drafts.js';
import { categoryLabel, debounce, defaultRepoName, openLaunched, renderChecks, state } from './shared.js';
import { SPEC_TEMPLATES } from './spec-templates.js';
import { closeStream } from './dev.js';
import { t, tn, tParts, ts } from '../i18n.js';

// --- launch form ---------------------------------------------------------------------

const LANGS = [
  { key: 'fr', label: t('Français') },
  { key: 'en', label: t('Anglais') },
  { key: 'de', label: t('Allemand') },
  { key: 'es', label: t('Espagnol') },
];

export async function showLaunch(key) {
  const nav = navId();
  closeStream();
  setView(skeleton('form', t('Préparation du formulaire…'), { shown: true }));
  let prefill;
  try {
    prefill = await api(`prefill?idea=${encodeURIComponent(key)}`);
  } catch (err) {
    if (nav === navId()) setView(errorBox(err.message));
    return;
  }
  if (nav !== navId()) return; // another page opened meanwhile
  const s = state.status;
  let form = {
    displayName: prefill.displayName,
    repoName: prefill.repoName,
    repoEdited: false,
    description: { ...prefill.description },
    categories: new Set(prefill.categories),
    keywords: prefill.keywords.join(', '),
    spec: prefill.spec ?? '',
    actions: Object.fromEntries(s.options.map((o) => [o.key, o.default !== false])),
    referenceRepo: s.referenceRepo ?? '',
    simulate: s.dryRun || !s.realLaunch,
  };
  if (!s.claudeTokenSet) form.actions.claude = false;

  // Draft: written at each change, forgotten when the form is as it was given or launched.
  const simulateLocked = s.dryRun || !s.realLaunch;
  const storeKey = draftKey(currentUser()?.username, key);
  const snapshot = () => ({ ...form, categories: [...form.categories] });
  const given = JSON.stringify(snapshot());
  let launched = false;
  const keep = () => {
    if (launched) return;
    if (JSON.stringify(snapshot()) === given) dropDraft(storeKey);
    else saveDraft(storeKey, snapshot());
  };
  const draft = readDraft(storeKey);
  if (draft) form = applyDraft(form, draft.form, { categories: s.categories.map((c) => c.key), simulateLocked, claudeReady: s.claudeTokenSet });

  const errors = {};
  const errorEl = (name) => {
    errors[name] = h('span', { class: 'field-error', role: 'alert' });
    return errors[name];
  };
  const showErrors = (details = {}) => {
    for (const [name, el] of Object.entries(errors)) el.textContent = ts(details[name]) ?? '';
    // An error in a folded field: unfold the "Avancé" block.
    if (Object.keys(details).some((k) => k !== 'displayName' && k !== 'repoName')) advanced.open = true;
  };

  // Name + repository + live check.
  const owner = prefill.owner;
  const preview = h('div', { class: 'preview' });
  const checkBox = h('div', { class: 'check-box' }, loading(t('Vérification du nom…')));
  // State of the name next to the preview: ✓ free, ✗ taken, … being checked.
  let nameState = { tone: 'wait', text: t('Vérification…') };
  const renderPreview = () => {
    const repo = form.repoName || '…';
    preview.replaceChildren(
      owner
        ? h(
            'div',
            { class: 'preview-card' },
            h('span', { class: `name-state name-${nameState.tone}` }, nameState.text),
            h(
              'dl',
              { class: 'facts' },
              h('dt', {}, t('Dépôt')),
              h('dd', {}, h('code', {}, `github.com/${owner}/${repo}`)),
              h('dt', {}, t('Image')),
              h('dd', {}, h('code', {}, `ghcr.io/${owner}/${repo}:1.0.0`.toLowerCase())),
            ),
          )
        : h(
            'p',
            { class: 'alert alert-warn' },
            tParts('Compte GitHub cible inconnu : réglez-le dans {link}.', {
              link: h('a', { href: '#/reglages' }, t('Réglages')),
            }),
          ),
    );
  };
  let checkSeq = 0;
  const runCheck = debounce(async () => {
    const seq = ++checkSeq;
    const setState = (tone, text) => {
      nameState = { tone, text };
      renderPreview();
    };
    if (!form.displayName.trim() || !form.repoName.trim()) {
      setState('wait', t('Saisissez un nom'));
      checkBox.replaceChildren(h('p', { class: 'muted' }, t('Saisissez un nom.')));
      return;
    }
    setState('wait', t('Vérification…'));
    checkBox.replaceChildren(loading(t('Vérification du nom…')));
    try {
      const params = new URLSearchParams({ displayName: form.displayName, repoName: form.repoName, ideaKey: key });
      const report = await api(`check-name?${params}`);
      if (seq !== checkSeq) return;
      if (report.conflicts) setState('bad', `✗ ${t('Nom déjà pris')}`);
      else if (report.unknown || report.mentions) setState('warn', `⚠ ${t('Nom libre, à vérifier')}`);
      else setState('ok', `✓ ${t('Nom libre')}`);
      // All free: the badge and the list below already say it, no third « Nom libre ».
      const allFree = !report.conflicts && !report.unknown && !report.mentions;
      checkBox.replaceChildren(...[
        allFree ? null : h(
          'p',
          {
            class: report.conflicts
              ? 'alert alert-error'
              : report.unknown || report.mentions
                ? 'alert alert-warn'
                : 'alert alert-ok',
          },
          report.conflicts
            ? t('Ce nom est déjà pris.')
            : report.unknown
              ? t('Nom libre, mais une source n’a pas pu être vérifiée.')
              : report.mentions
                ? t('Nom libre, mais cité sur le forum : lisez ces messages avant de lancer (quelqu’un l’a peut-être pris).')
                : t('Nom libre partout.'),
        ),
        renderChecks(report.checks),
      ].filter(Boolean));
    } catch (err) {
      if (seq === checkSeq) {
        setState('warn', `⚠ ${t('Vérification impossible')}`);
        checkBox.replaceChildren(errorBox(err.message));
      }
    }
  }, 600);

  const repoInput = h('input', {
    type: 'text',
    value: form.repoName,
    required: true,
    spellcheck: 'false',
    autocomplete: 'off',
    oninput: (e) => {
      form.repoName = e.target.value.trim();
      form.repoEdited = true;
      renderPreview();
      runCheck();
    },
  });
  const nameInput = h('input', {
    type: 'text',
    value: form.displayName,
    required: true,
    maxlength: 30, // store rule (manifest.name)
    oninput: (e) => {
      form.displayName = e.target.value;
      if (!form.repoEdited) {
        form.repoName = defaultRepoName(form.displayName);
        repoInput.value = form.repoName;
      }
      renderPreview();
      runCheck();
    },
  });

  // Descriptions with counters.
  const descInputs = {};
  const counter = (lang) => {
    const el = h('span', { class: 'counter small' });
    const update = () => {
      const n = (form.description[lang] ?? '').trim().length;
      el.textContent = `${n} / 100`;
      el.classList.toggle('counter-bad', n < 10 || n > 100);
    };
    update();
    return { el, update };
  };
  const descFields = LANGS.map(({ key: lang, label }) => {
    const c = counter(lang);
    descInputs[lang] = h('input', {
      type: 'text',
      value: form.description[lang] ?? '',
      maxlength: 120,
      oninput: (e) => {
        form.description[lang] = e.target.value;
        c.update();
      },
    });
    descInputs[lang].counter = c;
    return field(h('span', {}, t('Description ({lang})', { lang: label }), ' ', c.el), descInputs[lang], { error: errorEl(`description.${lang}`) });
  });
  const copyEnglish = h(
    'button',
    {
      class: 'button small',
      type: 'button',
      onclick: () => {
        for (const { key: lang } of LANGS) {
          if (!form.description[lang]?.trim()) {
            form.description[lang] = form.description.en ?? '';
            descInputs[lang].value = form.description[lang];
            descInputs[lang].counter.update();
          }
        }
        keep();
      },
    },
    t('Copier l’anglais dans les champs vides'),
  );

  // Categories (1 to 3).
  const catBoxes = [];
  const catCount = h('span', { class: 'counter small' });
  const syncCats = () => {
    catCount.textContent = `${form.categories.size} / 3`;
    for (const box of catBoxes) box.disabled = !box.checked && form.categories.size >= 3;
  };
  const categories = h(
    'div',
    { class: 'grid-checks' },
    s.categories.map((c) => {
      const box = h('input', {
        type: 'checkbox',
        value: c.key,
        checked: form.categories.has(c.key),
        onchange: (e) => {
          if (e.target.checked) form.categories.add(c.key);
          else form.categories.delete(c.key);
          syncCats();
        },
      });
      catBoxes.push(box);
      return h('label', { class: 'check-line' }, box, ` ${categoryLabel(c.key)}`);
    }),
  );
  syncCats();

  // Automatic actions.
  const options = h(
    'div',
    { class: 'options' },
    s.options.map((o) => {
      const disabledReason =
        o.key === 'claude' && !s.claudeTokenSet ? t('aucun jeton Claude ({where})', { where: authDisabled() ? t('Réglages') : t('Mon compte') }) : null;
      return h(
        'label',
        { class: 'check-line' },
        h('input', {
          type: 'checkbox',
          checked: form.actions[o.key],
          disabled: Boolean(disabledReason),
          onchange: (e) => {
            form.actions[o.key] = e.target.checked;
          },
        }),
        ` ${ts(o.label)}`,
        disabledReason ? h('span', { class: 'muted small' }, ` — ${disabledReason}`) : null,
      );
    }),
  );

  const simulate = h(
    'label',
    { class: 'check-line' },
    h('input', {
      type: 'checkbox',
      checked: form.simulate,
      disabled: simulateLocked,
      onchange: (e) => {
        form.simulate = e.target.checked;
      },
    }),
    ` ${t('Simulation : dérouler toutes les étapes sans rien créer')}`,
    simulateLocked
      ? h(
          'span',
          { class: 'muted small' },
          s.dryRun ? ` — ${t('imposée (DRY_RUN=true)')}` : ` — ${t('imposée : lancement réel désactivé')}`,
        )
      : null,
  );

  const formError = h('div');
  const submit = h('button', { class: 'button button-primary', type: 'submit' }, t('Lancer'));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (
      !form.simulate &&
      !(await ask(
        form.actions.claude
          ? t('Lancer pour de vrai ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec ses réglages, son issue de suivi et Claude.', { repo: `${owner ?? '?'}/${form.repoName}` })
          : t('Lancer pour de vrai ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec ses réglages, son issue de suivi.', { repo: `${owner ?? '?'}/${form.repoName}` }),
        { ok: t('Lancer') },
      ))
    ) {
      return;
    }
    submit.disabled = true;
    submit.textContent = t('Lancement…');
    const nav = navId();
    formError.replaceChildren();
    showErrors();
    try {
      const launch = await api('launches', {
        method: 'POST',
        body: {
          ideaKey: key || null,
          displayName: form.displayName,
          repoName: form.repoName,
          description: form.description,
          categories: [...form.categories],
          keywords: form.keywords,
          spec: form.spec,
          actions: form.actions,
          referenceRepo: form.referenceRepo,
          simulate: form.simulate,
          // Generic descriptions kept: Claude is asked to write real ones.
          autoFilled: ['fr', 'de', 'es'].some((l) => form.description[l] === prefill.description[l]),
        },
      });
      launched = true;
      dropDraft(storeKey);
      state.dashboard = null; // reservations may have changed
      openLaunched(nav, `#/suivi/${launch.id}`, form.displayName);
    } catch (err) {
      showErrors(err.details);
      formError.replaceChildren(errorBox(err.message));
      submit.disabled = false;
      submit.textContent = t('Lancer');
    }
  };

  // An idea of your own: nothing filled, the descriptions and the specification are to write.
  const ownIdea = !prefill.idea;
  const specArea = h('textarea', {
    rows: 8,
    oninput: (e) => {
      form.spec = e.target.value;
    },
  }, form.spec);
  const advanced = h(
    'details',
    { class: 'advanced', open: ownIdea || Boolean(draft) },
    h('summary', {}, t('Avancé : descriptions, catégories, mots-clés, cahier des charges, options')),
    h(
      'fieldset',
      {},
      h('legend', {}, t('Description du store (10 à 100 caractères)')),
      descFields,
      copyEnglish,
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, h('span', {}, t('Catégories (1 à 3)'), ' '), catCount),
      categories,
      errorEl('categories'),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, t('Mots-clés et cahier des charges')),
      field(
        t('Mots-clés (séparés par des virgules)'),
        h('input', {
          type: 'text',
          value: form.keywords,
          oninput: (e) => {
            form.keywords = e.target.value;
          },
        }),
        {
          hint: t('Facultatif. Avec des mots-clés, le manifeste demande Gladys {version} minimum (règle du store).', { version: s.keywordsMinGladys }),
          error: errorEl('keywords'),
        },
      ),
      // A model to start from: a frame by kind of integration, to fill in.
      field(
        t('Modèle de cahier des charges'),
        h('select', {
          onchange: async (e) => {
            const select = e.currentTarget;
            const model = SPEC_TEMPLATES.find((m) => m.key === select.value);
            select.value = '';
            if (!model) return;
            if (form.spec.trim() && !(await ask(t('Remplacer le cahier des charges déjà écrit par ce modèle ?'), { ok: t('Remplacer') }))) return;
            form.spec = model.text;
            specArea.value = model.text;
            keep();
            specArea.focus();
          },
        }, h('option', { value: '' }, t('Choisir un modèle…')), SPEC_TEMPLATES.map((m) => h('option', { value: m.key }, m.label))),
        { hint: t('Facultatif : remplit le cahier des charges avec un plan à compléter (les « … » sont à remplacer).') },
      ),
      field(
        t('Cahier des charges'),
        specArea,
        {
          hint: ownIdea
            ? t('Ce que l’intégration doit faire (appareils, service, API, lien vers sa documentation) : c’est ce que Claude suit. Ajouté à CLAUDE.md (section « Objectif ») et à l’issue de suivi.')
            : t('Ajouté à CLAUDE.md (section « Objectif ») et à l’issue de suivi.'),
          error: errorEl('spec'),
        },
      ),
    ),
    h('fieldset', {}, h('legend', {}, t('Actions automatiques')),
      field(
        t('Dépôt de référence (CI et options du dépôt)'),
        h('input', {
          type: 'text',
          value: form.referenceRepo,
          placeholder: t('ex. mon-compte/gladys-mon-integration'),
          autocomplete: 'off',
          spellcheck: 'false',
          oninput: (e) => {
            form.referenceRepo = e.target.value.trim();
          },
        }),
        {
          hint: t('Vide = CI du modèle et config/repo-settings.json. Sinon, les workflows, Dependabot, les options de fusion, la sécurité, les permissions des Actions et les étiquettes sont copiés depuis ce dépôt. Valeur par défaut : page Réglages.'),
          error: errorEl('referenceRepo'),
        },
      ),
      options, simulate),
  );

  setView(
    pageHead({
      back: { href: '#/', label: t('Tableau de bord') },
      title: ownIdea ? t('Nouvelle intégration') : t('Lancer {name}', { name: prefill.displayName || t('une intégration') }),
      intro: ownIdea
        ? t('Une idée hors du tracker : remplissez le nom, les descriptions, les catégories et le cahier des charges. Le nom est vérifié comme pour une idée du tracker (store, forum, GitHub).')
        : prefill.idea?.description || null,
    }),
    draft
      ? h('div', { class: 'alert alert-info draft-note', role: 'status' },
          h('span', {}, h('strong', {}, `${t('Brouillon repris.')} `),
            tn(DRAFT_DAYS, 'Ce que vous aviez saisi le {date} est de nouveau là : gardé {n} jour dans ce navigateur, jusqu’au lancement.', 'Ce que vous aviez saisi le {date} est de nouveau là : gardé {n} jours dans ce navigateur, jusqu’au lancement.', { date: formatDate(draft.at) })),
          h('button', {
            class: 'button small',
            type: 'button',
            onclick: async () => {
              if (!(await ask(t('Repartir de zéro ? Ce que vous avez saisi dans ce formulaire est effacé.'), { ok: t('Repartir de zéro'), danger: true }))) return;
              launched = true; // nothing written again by this form
              dropDraft(storeKey);
              newNav();
              showLaunch(key);
            },
          }, t('Repartir de zéro')))
      : null,
    h(
      'form',
      { class: 'launch-form', onsubmit: onSubmit, oninput: keep, onchange: keep, novalidate: true },
      h(
        'fieldset',
        {},
        h('legend', {}, t('Nom')),
        field(t('Nom affiché dans Gladys'), nameInput, { error: errorEl('displayName') }),
        field(t('Nom du dépôt GitHub'), repoInput, {
          hint: t('Commence obligatoirement par gladys- (l’appli ne travaille que sur ces dépôts).'),
          error: errorEl('repoName'),
        }),
        preview,
        checkBox,
      ),
      h(
        'p',
        { class: 'muted small' },
        ownIdea
          ? t('Remplissez aussi le bloc Avancé ci-dessous : descriptions (4 langues), 1 à 3 catégories et le cahier des charges que Claude suivra.')
          : t('Le reste est rempli depuis le tracker. Claude rédige ensuite les vraies descriptions fr, de et es.'),
      ),
      // The options come before the button: they are seen before launching.
      advanced,
      formError,
      h('div', { class: 'form-actions launch-actions' }, submit),
    ),
  );
  renderPreview();
  runCheck();
}
