// -----------------------------------------------------------------------------
// State of GitHub and Claude, read from their public status pages (Statuspage
// API, no account). Only what this app uses counts: an incident on claude.ai or
// Copilot says nothing about a launch or Claude's work in a repository.
// -----------------------------------------------------------------------------

import { fetchJson } from '../http.js';
import { msg } from '../i18n.js';

/** Components the app relies on, by service (names as on the status pages). */
export const RELEVANT = {
  // API calls, Claude's runs and the CI (Actions), pushes, issues and pull requests, images (ghcr.io).
  github: [/^API Requests$/, /^Actions$/, /^Git Operations$/, /^Issues$/, /^Pull Requests$/, /^Packages$/, /^Webhooks$/],
  // claude-code-action runs Claude Code, which calls the API.
  claude: [/^Claude Code$/, /^Claude API\b/],
};

// Worst first; « incident »: an incident is open on a used component, its status not changed (yet).
const ORDER = ['major_outage', 'partial_outage', 'degraded_performance', 'incident', 'under_maintenance', 'operational'];

/**
 * State of one service: { level, url, components: [{ name, status }], incidents: [{ name, impact, status, url, updatedAt, components }] }.
 * level: operational | under_maintenance | incident | degraded_performance | partial_outage | major_outage.
 */
export async function fetchServiceStatus(baseUrl, patterns, { timeoutMs } = {}) {
  const data = await fetchJson(`${baseUrl}/api/v2/summary.json`, { timeoutMs });
  if (!Array.isArray(data?.components)) throw new Error(msg('Format inattendu de la page d’état (summary.json sans "components").'));
  const used = (c) => !c.group && patterns.some((p) => p.test(String(c.name ?? '')));
  const components = data.components.filter(used).map((c) => ({ name: c.name, status: c.status }));
  const touching = (list) => (list ?? []).filter(used).map((c) => c.name);
  const open = [
    ...(data.incidents ?? []).filter((i) => i.status !== 'resolved' && i.status !== 'postmortem').map((i) => [i, 'incident']),
    ...(data.scheduled_maintenances ?? []).filter((m) => m.status === 'in_progress').map((m) => [m, 'under_maintenance']),
  ];
  const statuses = components.map((c) => c.status);
  const incidents = open
    .map(([i, level]) => ({ level, name: i.name, impact: i.impact, status: i.status, url: i.shortlink ?? `${baseUrl}`, updatedAt: i.updated_at, components: touching(i.components) }))
    .filter((i) => i.components.length)
    .map(({ level: raised, ...incident }) => {
      statuses.push(raised); // a planned maintenance is not an incident
      return incident;
    });
  const level = ORDER.find((s) => statuses.includes(s)) ?? 'operational';
  return { level, url: data.page?.url ?? baseUrl, components, incidents };
}
