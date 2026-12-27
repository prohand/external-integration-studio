// -----------------------------------------------------------------------------
// « Affichage »: theme and language of this browser. The theme itself is set by
// theme.js, before the page is drawn.
// -----------------------------------------------------------------------------

import { h, icon } from './ui.js';
import { lang, setLang, t } from './i18n.js';
import { readPref, writePref } from './views/shared.js';

const THEMES = ['light', 'dark'];

/** 'light', 'dark', or '' (the one of the system). */
const themeChoice = () => (THEMES.includes(readPref('theme')) ? readPref('theme') : '');
const shownTheme = () => document.documentElement.dataset.theme;

function setTheme(value) {
  writePref('theme', value);
  window.dispatchEvent(new Event('eic:theme'));
}

/** Button of the menu: goes to the other theme. */
export function setupThemeSwitch() {
  const button = document.getElementById('theme-switch');
  if (!button) return;
  const draw = () => {
    const dark = shownTheme() === 'dark';
    const label = dark ? t('Passer au thème clair') : t('Passer au thème sombre');
    button.replaceChildren(icon(dark ? 'sun' : 'moon', 16));
    button.title = label;
    button.setAttribute('aria-label', label);
  };
  draw();
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  button.addEventListener('click', () => setTheme(shownTheme() === 'dark' ? 'light' : 'dark'));
}

/** One choice among a few, the current one in ink. */
function segmented(label, options, current, onpick) {
  const buttons = options.map(([value, text, iconName, attrs]) =>
    h('button', {
      class: 'seg-item',
      type: 'button',
      'aria-pressed': String(value === current()),
      onclick: () => {
        onpick(value);
        for (const [n, b] of buttons.entries()) b.setAttribute('aria-pressed', String(options[n][0] === current()));
      },
      ...attrs,
    }, iconName ? icon(iconName, 15) : null, text));
  return h('div', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    h('div', { class: 'seg seg-inline', role: 'group', 'aria-label': label }, buttons));
}

/** Réglages → Affichage. */
export function appearancePanel() {
  return h('section', { class: 'panel panel-wide appearance', id: 'reglages-affichage' },
    h('h2', {}, t('Affichage')),
    h('p', { class: 'muted small' }, t('Pour ce navigateur seulement, appliqué tout de suite.')),
    segmented(t('Thème'), [
      ['', t('Comme l’appareil'), 'contrast'],
      ['light', t('Clair'), 'sun'],
      ['dark', t('Sombre'), 'moon'],
    ], themeChoice, setTheme),
    segmented(t('Langue'), [
      ['fr', 'Français', null, { lang: 'fr' }],
      ['en', 'English', null, { lang: 'en' }],
    ], () => lang, setLang));
}
