// -----------------------------------------------------------------------------
// Runs a list of steps of an integration (the launch, or the publication),
// one after the other, saves every state change in /data and pushes it live
// to the browser (SSE).
// -----------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { withSource } from '../github.js';
import { log, redact } from '../log.js';
import { ApiError } from '../web.js';
import { msg } from '../i18n.js';
import { STEPS } from './steps.js';

const MAX_LOG_LINES = 200;
const FINISHED = ['done', 'warning', 'skipped'];
// Fields owned by the runners: never overwritten by a step's draft.
const STEP_FIELDS = ['steps', 'publishSteps'];

export const channelOf = (id) => `launch:${id}`;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Writes into `target` only what changed from `before` to `after` (nested objects
 * compared key by key): what the rest of the app changed meanwhile is kept. A step
 * may run for minutes (store check, release), and its draft is a copy taken at its start.
 */
export function applyChanges(target, before, after) {
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    if (STEP_FIELDS.includes(key)) continue;
    const was = before?.[key];
    const now = after?.[key];
    if (!(key in (after ?? {}))) {
      if (key in (before ?? {})) delete target[key];
    } else if (isPlainObject(was) && isPlainObject(now) && isPlainObject(target[key])) {
      applyChanges(target[key], was, now);
    } else if (JSON.stringify(was) !== JSON.stringify(now)) {
      target[key] = structuredClone(now);
    }
  }
}

export function emptySteps(defs = STEPS) {
  return Object.fromEntries(
    defs.map((s) => [s.id, { status: 'todo', message: '', log: [], startedAt: null, finishedAt: null }]),
  );
}

/** Global state of a list of steps. */
export function overallStatus(integ, running = false, defs = STEPS, field = 'steps') {
  if (running) return 'running';
  const steps = defs.map((s) => ({ ...s, state: integ[field]?.[s.id] }));
  if (steps.some((s) => s.state?.status === 'error')) return 'error';
  if (steps.some((s) => s.state?.status === 'todo' || s.state?.status === 'running')) return 'todo';
  if (steps.some((s) => s.state?.status === 'warning')) return 'warning';
  return 'done';
}

export function stepEnabled(step, integ) {
  return !step.option || integ.actions?.[step.option] !== false;
}

export class Runner {
  /**
   * @param {object} opts
   * @param {import('../db.js').Db} opts.db
   * @param {import('../sse.js').Hub} opts.hub
   * @param {(integ, log) => Promise<object>} opts.context - builds the step context
   * @param {string} [opts.source] - label of the GitHub calls of the steps (Réglages, « Qui utilise les appels GitHub ? »)
   */
  constructor({ db, hub, context, steps = STEPS, field = 'steps', label = msg('Ce lancement'), source = msg('lancements') }) {
    this.db = db;
    this.source = source;
    this.hub = hub;
    this.context = context;
    this.steps = steps;
    this.field = field;
    this.label = label;
    this.active = new Map(); // id -> promise
    this.lines = new Map(); // id -> { step, lines }: journal of the step running (saved once it is over)
    this.decorate = (view) => view; // adds the other runner's summary
    this.busy = () => null; // the other runner: a message when it is running for this integration
    this.onChange = null; // replaces publish() when set
  }

  find(id) {
    const integ = this.db.state.integrations.find((i) => i.id === id);
    if (!integ) throw new ApiError(404, msg('Intégration introuvable.'));
    return structuredClone(integ); // this one only: a copy of the whole state is slow with many integrations
  }

  /** Status and steps of this runner for one integration. */
  summary(integ) {
    if (!integ[this.field]) return { status: null, stepList: [] };
    return {
      status: overallStatus(integ, this.active.has(integ.id), this.steps, this.field),
      stepList: this.steps.map((s) => ({
        id: s.id,
        title: s.title,
        essential: Boolean(s.essential),
        ...integ[this.field][s.id],
        // Running: its lines so far (a page opened or reloaded meanwhile shows them).
        ...(this.lines.get(integ.id)?.step === s.id ? { log: this.lines.get(integ.id).lines.slice(-MAX_LOG_LINES) } : {}),
      })),
    };
  }

  /** Public view of a launch (no secret is ever stored in it). */
  view(integ) {
    return this.decorate({ ...integ, ...this.summary(integ) }, integ);
  }

  publish(id) {
    if (this.onChange) return this.onChange(id);
    this.hub.publish(channelOf(id), 'launch', this.view(this.find(id)));
    return undefined;
  }

  /** Starts over with fresh steps (a new publication). */
  async reset(id, fields = {}) {
    await this.patchInteg(id, (integ) => {
      Object.assign(integ, fields);
      integ[this.field] = emptySteps(this.steps);
    });
  }

  async create(fields) {
    const integ = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      links: {},
      ...fields,
      steps: emptySteps(),
    };
    await this.db.update((state) => {
      state.integrations.push(integ);
    });
    return integ;
  }

  async patchInteg(id, mutate) {
    await this.db.update((state) => {
      const integ = state.integrations.find((i) => i.id === id);
      if (integ) mutate(integ);
    });
  }

  async patchStep(id, stepId, changes) {
    await this.patchInteg(id, (integ) => {
      integ[this.field][stepId] = { ...integ[this.field][stepId], ...changes };
    });
    this.publish(id);
  }

  /** Log line, one whole sentence per runner (« {label} {id} » could not be matched back in English: the label has spaces). */
  #interrupted(id) {
    if (this.field === 'publishSteps') return msg('Cette publication {id} interrompu', { id });
    return msg('Ce lancement {id} interrompu', { id });
  }

  /**
   * Runs every step not done yet, starting at index `from` (always run).
   * `resumed`: that step was cut by a restart and goes on by itself (`ctx.resumed`), nobody asked for it.
   */
  start(id, from = 0, { resumed = false } = {}) {
    if (this.active.has(id)) throw new ApiError(409, msg('{label} est déjà en cours.', { label: this.label }));
    const promise = this.run(id, from, resumed)
      .catch((err) => log.error(this.#interrupted(id), { error: err.message }))
      .finally(() => {
        this.active.delete(id);
        this.lines.delete(id);
        try {
          this.publish(id);
        } catch {
          // forgotten meanwhile: nobody to tell (an error here would stop the whole server)
        }
      });
    this.active.set(id, promise);
    this.publish(id);
    return promise;
  }

  /** "Relancer" button: runs this step again, then the ones never run or in error. */
  retry(id, stepId, options) {
    const index = this.steps.findIndex((s) => s.id === stepId);
    if (index < 0) throw new ApiError(404, msg('Étape inconnue.'));
    const other = this.busy(id);
    if (other) throw new ApiError(409, other);
    const integ = this.find(id);
    if (!integ[this.field]) throw new ApiError(409, msg('Rien à relancer.'));
    const blocking = this.steps.slice(0, index).find(
      (s) => s.essential && !FINISHED.includes(integ[this.field][s.id]?.status) && stepEnabled(s, integ),
    );
    if (blocking) {
      throw new ApiError(409, msg('Il faut d’abord réussir l’étape « {step} ».', { step: blocking.title }));
    }
    return this.start(id, index, options);
  }

  async run(id, from, resumed = false) {
    const shared = {}; // kept from one step to the next (the reference repository, read once)
    for (let i = from; i < this.steps.length; i += 1) {
      const step = this.steps[i];
      let integ = this.find(id);
      // A step in error is never passed over: the next ones count on it.
      if (i > from && !['todo', 'error'].includes(integ[this.field][step.id].status)) continue;

      if (!stepEnabled(step, integ)) {
        await this.patchStep(id, step.id, {
          status: 'skipped',
          message: msg('Désactivée dans le formulaire.'),
          finishedAt: new Date().toISOString(),
        });
        continue;
      }

      const lines = [];
      this.lines.set(id, { step: step.id, lines });
      const addLine = (message, level = 'info') => {
        const entry = { t: new Date().toISOString(), level, message: redact(String(message)) };
        lines.push(entry);
        this.hub.publish(channelOf(id), 'log', { step: step.id, ...entry });
      };
      await this.patchStep(id, step.id, {
        status: 'running',
        message: msg('En cours…'),
        log: [],
        startedAt: new Date().toISOString(),
        finishedAt: null,
      });

      integ = this.find(id);
      const draft = structuredClone(integ);
      let saved = structuredClone(integ); // what the store holds of this step's work
      const saveInteg = () =>
        this.patchInteg(id, (target) => {
          applyChanges(target, saved, draft);
          saved = structuredClone(draft);
        });
      let outcome;
      try {
        const ctx = await this.context(draft, addLine);
        ctx.saveInteg = saveInteg;
        ctx.shared = shared;
        ctx.resumed = resumed && i === from;
        if (ctx.resumed) addLine(msg('Reprise automatique après un redémarrage de l’appli'));
        const result = (await withSource(this.source, () => step.run(ctx))) ?? {};
        outcome = { status: result.status ?? 'done', message: result.message ?? '', data: result.data };
      } catch (err) {
        addLine(err.message, 'error');
        outcome = { status: step.essential ? 'error' : 'warning', message: redact(err.message) };
      }
      // The step's work and its result in one write of the state.
      await this.patchInteg(id, (target) => {
        applyChanges(target, saved, draft);
        target[this.field][step.id] = {
          ...target[this.field][step.id],
          ...outcome,
          log: lines.slice(-MAX_LOG_LINES),
          finishedAt: new Date().toISOString(),
        };
      });
      this.lines.delete(id);
      this.publish(id);
      if (outcome.status === 'error') return;
    }
  }

  /**
   * After a restart, steps left "running" are marked as interrupted: [{ id, step, startedAt }].
   * Nothing is run again here: a restored backup goes through it too (see resumePublications).
   */
  async recover() {
    return this.db.update((state) => {
      const cut = [];
      for (const integ of state.integrations) {
        for (const [stepId, step] of Object.entries(integ[this.field] ?? {})) {
          if (step.status === 'running') {
            cut.push({ id: integ.id, step: stepId, startedAt: step.startedAt ?? null });
            step.status = 'error';
            step.message = msg('Interrompue par un redémarrage de l’appli : relancez-la.');
          }
        }
      }
      return cut;
    });
  }
}
