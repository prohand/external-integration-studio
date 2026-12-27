// -----------------------------------------------------------------------------
// « Statistiques » page: what the app knows of its integrations, in numbers.
// -----------------------------------------------------------------------------

import { locale, t, tn } from '../i18n.js';
import { api, emptyState, errorBox, h, icon, navId, pageHead, setView, skeleton, statTiles } from '../ui.js';
import { closeStream } from './dev.js';

const num = (n) => Number(n).toLocaleString(locale);

/** « 6 h », « 1,5 jour », « 12 jours ». */
export function duration(hours) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 48) return t('{n} h', { n: num(Math.round(hours * 10) / 10) });
  const days = Math.round((hours / 24) * 10) / 10;
  return t('{n} jours', { n: num(days) });
}

const MONTH = new Intl.DateTimeFormat(locale, { month: 'short' });
const MONTH_LONG = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
const dateOf = (month) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1);

const SERIES = [
  { key: 'launched', label: t('Lancées'), one: t('lancée') },
  { key: 'published', label: t('Publiées'), one: t('publiée') },
];

/** Launches and publications of the last 12 months: two bars a month, a legend, the table under it. */
function monthsChart(months) {
  const max = Math.max(1, ...months.flatMap((m) => [m.launched, m.published]));
  // A round top for the scale: 4 lines at most.
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * Math.ceil(max / step);
  const tip = h('div', { class: 'chart-tip', role: 'status', hidden: true });
  const show = (m) => () => {
    tip.replaceChildren(
      h('strong', {}, MONTH_LONG.format(dateOf(m.month))),
      ...SERIES.map((s, n) => h('span', { class: 'chart-tip-line' }, h('span', { class: `chart-key series-${n + 1}`, 'aria-hidden': 'true' }), t('{label} : {n}', { label: s.label, n: num(m[s.key]) }))),
    );
    tip.hidden = false;
  };
  const bar = (m, s, n) => {
    const el = h('span', { class: `chart-bar series-${n + 1}${m[s.key] ? '' : ' is-zero'}` });
    el.style.setProperty('--v', String((m[s.key] / top) * 100)); // CSSOM: allowed by the CSP
    return el;
  };
  const ticks = [];
  for (let v = top; v >= 0; v -= step) ticks.push(v);
  return h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart-legend' },
      SERIES.map((s, n) => h('span', { class: 'chart-legend-item' }, h('span', { class: `chart-key series-${n + 1}`, 'aria-hidden': 'true' }), s.label))),
    h('div', { class: 'chart-plot', onmouseleave: () => { tip.hidden = true; } },
      h('div', { class: 'chart-scale', 'aria-hidden': 'true' }, ticks.map((v) => h('span', {}, num(v)))),
      h('div', { class: 'chart-columns' },
        months.map((m) =>
          h('button', {
            class: 'chart-column',
            type: 'button',
            'aria-label': t('{month} : {launched}, {published}', {
              month: MONTH_LONG.format(dateOf(m.month)),
              launched: tn(m.launched, '{n} lancée', '{n} lancées'),
              published: tn(m.published, '{n} publiée', '{n} publiées'),
            }),
            onmouseenter: show(m),
            onfocus: show(m),
            onblur: () => { tip.hidden = true; },
          },
            h('span', { class: 'chart-bars' }, SERIES.map((s, n) => bar(m, s, n))),
            // Phones: 12 columns leave room for one letter.
            h('span', { class: 'chart-label', 'aria-hidden': 'true' },
              h('span', { class: 'chart-label-long' }, MONTH.format(dateOf(m.month)).replace('.', '')),
              h('span', { class: 'chart-label-short' }, MONTH.format(dateOf(m.month)).charAt(0).toUpperCase()))))),
    ),
    tip,
    h('details', { class: 'chart-table' },
      h('summary', {}, t('Voir les chiffres')),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table table-compact' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('Mois')), SERIES.map((s) => h('th', { scope: 'col' }, s.label)))),
          h('tbody', {}, [...months].reverse().map((m) =>
            h('tr', {}, h('th', { scope: 'row' }, MONTH_LONG.format(dateOf(m.month))), SERIES.map((s) => h('td', {}, num(m[s.key]))))))))),
  );
}

export async function showStats() {
  const nav = navId();
  closeStream();
  let load;
  const refresh = h('button', { class: 'button', type: 'button', onclick: () => load() }, icon('refresh'), t('Actualiser'));
  const head = () => pageHead({
    title: t('Statistiques'),
    intro: t('Calculées avec ce que l’appli sait déjà de ses intégrations : aucun appel à GitHub. Les durées, la CI et les relances ne comptent que les intégrations lancées ici (pas les dépôts importés).'),
    actions: [refresh],
  });
  load = async () => {
    setView(head(), skeleton('tiles'));
    let s;
    try {
      s = await api('stats');
    } catch (err) {
      if (nav === navId()) setView(head(), errorBox(err.message));
      return;
    }
    if (nav !== navId()) return; // another page opened meanwhile
    const totals = s.totals;
    if (!totals.integrations) {
      setView(head(), emptyState('inbox', t('Pas encore de chiffres'), t('Lancez ou importez une intégration : les statistiques se remplissent toutes seules.')));
      return;
    }
    const d = s.duration;
    setView(
      head(),
      statTiles([
        {
          label: t('Intégrations'),
          value: num(totals.integrations),
          hint: `${tn(totals.launched, '{n} lancée ici', '{n} lancées ici', { n: num(totals.launched) })} · ${tn(totals.imported, '{n} importée', '{n} importées', { n: num(totals.imported) })}`,
        },
        { label: t('Publiées'), value: num(totals.published), tone: totals.published ? 'ok' : undefined },
        { label: t('En développement'), value: num(totals.developing), hint: totals.stopped ? t('dont {n} où Claude s’est arrêté', { n: num(totals.stopped) }) : null, tone: totals.stopped ? 'warn' : undefined },
        { label: t('Mises à jour demandées'), value: num(totals.updates), hint: t('« Demander à Claude »') },
      ], { big: true }),
      h('section', { class: 'panel panel-wide' },
        h('h2', {}, t('Lancements et publications, 12 derniers mois')),
        monthsChart(s.months)),
      h('section', { class: 'panel panel-wide' },
        h('h2', {}, t('Du lancement à la publication')),
        d.count
          ? [statTiles([
              { label: t('Durée médiane'), value: duration(d.medianHours), hint: tn(d.count, 'sur {n} intégration', 'sur {n} intégrations', { n: num(d.count) }) },
              { label: t('Durée moyenne'), value: duration(d.meanHours) },
              { label: t('La plus rapide'), value: duration(d.fastestHours) },
              { label: t('La plus lente'), value: duration(d.slowestHours) },
            ], { big: true }),
            d.approximate
              ? h('p', { class: 'muted small' }, tn(
                  d.approximate,
                  'Pour {n} intégration publiée avant la version 0.35, la date de première publication n’était pas notée : c’est celle de la dernière version qui compte.',
                  'Pour {n} intégrations publiées avant la version 0.35, la date de première publication n’était pas notée : c’est celle de la dernière version qui compte.',
                  { n: num(d.approximate) },
                ))
              : null]
          : h('p', { class: 'muted' }, t('Aucune intégration lancée ici n’est encore publiée.'))),
      h('section', { class: 'panel panel-wide' },
        h('h2', {}, t('Claude et la CI')),
        statTiles([
          {
            label: t('CI verte du premier coup'),
            value: s.ci.rate === null ? '—' : t('{n} %', { n: num(s.ci.rate) }),
            hint: s.ci.count ? tn(s.ci.count, '{first} sur {n} publiée', '{first} sur {n} publiées', { first: num(s.ci.firstTry), n: num(s.ci.count) }) : t('aucune publication suivie'),
            tone: s.ci.rate === null ? undefined : s.ci.rate >= 70 ? 'ok' : 'warn',
          },
          { label: t('Corrections demandées'), value: num(s.ci.fixAsks), hint: t('après une CI en échec') },
          { label: t('Relances de Claude'), value: num(s.claude.resumes), hint: s.claude.perIntegration === null ? null : t('{n} par intégration en moyenne', { n: num(s.claude.perIntegration) }) },
          { label: t('Intégrations relancées'), value: num(s.claude.resumed), hint: s.claude.integrations ? tn(s.claude.integrations, 'sur {n} suivie', 'sur {n} suivies', { n: num(s.claude.integrations) }) : null },
        ], { big: true }),
        h('p', { class: 'muted small' }, t('Comptées par la fin automatique du développement : une relance quand Claude s’arrête avant la fin (limite de tours ou d’abonnement), une correction quand la CI de sa pull request échoue.'))),
      s.people.length > 1
        ? h('section', { class: 'panel panel-wide' },
            h('h2', {}, t('Par personne')),
            h('div', { class: 'table-wrap' },
              h('table', { class: 'table table-compact' },
                h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('Personne')), h('th', { scope: 'col' }, t('Lancées')), h('th', { scope: 'col' }, t('Publiées')))),
                h('tbody', {}, s.people.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.username), h('td', {}, num(p.launched)), h('td', {}, num(p.published))))))))
        : null,
    );
  };
  return load();
}
