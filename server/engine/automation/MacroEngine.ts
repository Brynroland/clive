/**
 * Phase 7: MacroEngine
 *
 * Multi-step broadcast macro system with create/rename/duplicate/edit/delete/
 * import/export/execute/stop, per-step status reporting, and fail-safe abort
 * whenever a `critical: true` step fails.
 */

import crypto from 'node:crypto';
import type { AutomationAction, MacroDefinition, MacroExecutionResult, MacroStep } from './../scenes/types.ts';

export class MacroEngine {
  private readonly macros = new Map<string, MacroDefinition>();
  private activeAbortController: AbortController | null = null;
  private runningMacroId: string | null = null;

  constructor(initial: MacroDefinition[] = []) {
    if (initial.length > 0) {
      for (const m of initial) this.macros.set(m.id, this.clone(m));
    } else {
      this.seedDefaults();
    }
  }

  private seedDefaults(): void {
    const now = Date.now();
    const seeds: MacroDefinition[] = [
      {
        id: 'mac_start_program',
        name: 'START LIVE PROGRAM',
        description: 'Loads opening scene, shows station bug, and displays presenter lower third.',
        hotkey: 'Ctrl+Alt+1',
        steps: [
          {
            id: 'stp_1',
            label: 'Switch to Wide Opening Scene',
            action: { type: 'switch-scene-program', targetId: 'scn_wide', transitionType: 'fade', durationMs: 600 },
            delayBeforeMs: 0,
            critical: true,
          },
          {
            id: 'stp_2',
            label: 'Show Station Bug',
            action: { type: 'show-graphic', targetId: 'gfx_logo_bug', bus: 'program' },
            delayBeforeMs: 100,
            critical: false,
          },
          {
            id: 'stp_3',
            label: 'Show Host Lower Third',
            action: { type: 'show-lower-third', targetId: 'lt_presenter_1', bus: 'program' },
            delayBeforeMs: 150,
            critical: false,
          },
        ],
        lastRunAt: null,
        lastRunStatus: 'idle',
        lastRunError: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mac_end_program',
        name: 'END PROGRAM',
        description: 'Switches to standby scene, stops recording, and clears live graphics.',
        hotkey: 'Ctrl+Alt+9',
        steps: [
          {
            id: 'stp_e1',
            label: 'Switch to Standby Scene',
            action: { type: 'switch-scene-program', targetId: 'scn_standby', transitionType: 'fade', durationMs: 800 },
            delayBeforeMs: 0,
            critical: true,
          },
          {
            id: 'stp_e2',
            label: 'Clear Program Graphics',
            action: { type: 'clear-graphics', bus: 'program' },
            delayBeforeMs: 200,
            critical: false,
          },
          {
            id: 'stp_e3',
            label: 'Stop Recording',
            action: { type: 'stop-recording' },
            delayBeforeMs: 100,
            critical: false,
          },
        ],
        lastRunAt: null,
        lastRunStatus: 'idle',
        lastRunError: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const m of seeds) this.macros.set(m.id, m);
  }

  private clone(m: MacroDefinition): MacroDefinition {
    return {
      ...m,
      steps: m.steps.map((s) => ({ ...s, action: { ...s.action } })),
    };
  }

  list(): MacroDefinition[] {
    return Array.from(this.macros.values()).map((m) => this.clone(m));
  }

  get(id: string): MacroDefinition | undefined {
    const found = this.macros.get(id);
    return found ? this.clone(found) : undefined;
  }

  create(input: {
    name: string;
    description?: string;
    hotkey?: string | null;
    steps?: Array<Omit<MacroStep, 'id'> & { id?: string }>;
  }): MacroDefinition {
    const now = Date.now();
    const id = `mac_${crypto.randomBytes(5).toString('hex')}`;
    const steps: MacroStep[] = (input.steps || []).map((s) => ({
      id: s.id || `stp_${crypto.randomBytes(4).toString('hex')}`,
      label: (s.label || s.action.type).slice(0, 80),
      action: { ...s.action },
      delayBeforeMs: Math.max(0, Math.min(30_000, Math.round(s.delayBeforeMs || 0))),
      critical: Boolean(s.critical),
    }));
    const macro: MacroDefinition = {
      id,
      name: (input.name || 'Untitled Macro').trim().slice(0, 80),
      description: (input.description || '').slice(0, 240),
      hotkey: input.hotkey ?? null,
      steps,
      lastRunAt: null,
      lastRunStatus: 'idle',
      lastRunError: null,
      createdAt: now,
      updatedAt: now,
    };
    this.macros.set(id, macro);
    return this.clone(macro);
  }

  update(id: string, patch: Partial<Omit<MacroDefinition, 'id' | 'createdAt'>>): MacroDefinition {
    const existing = this.macros.get(id);
    if (!existing) throw new Error(`Macro not found: ${id}`);
    if (patch.name !== undefined) existing.name = patch.name.trim().slice(0, 80) || existing.name;
    if (patch.description !== undefined) existing.description = patch.description.slice(0, 240);
    if (patch.hotkey !== undefined) existing.hotkey = patch.hotkey || null;
    if (Array.isArray(patch.steps)) {
      existing.steps = patch.steps.map((s) => ({
        id: s.id || `stp_${crypto.randomBytes(4).toString('hex')}`,
        label: (s.label || s.action.type).slice(0, 80),
        action: { ...s.action },
        delayBeforeMs: Math.max(0, Math.min(30_000, Math.round(s.delayBeforeMs || 0))),
        critical: Boolean(s.critical),
      }));
    }
    existing.updatedAt = Date.now();
    return this.clone(existing);
  }

  duplicate(id: string): MacroDefinition {
    const existing = this.macros.get(id);
    if (!existing) throw new Error(`Macro not found: ${id}`);
    return this.create({
      name: `${existing.name} (Copy)`,
      description: existing.description,
      hotkey: null,
      steps: existing.steps.map((s) => ({
        label: s.label,
        action: { ...s.action },
        delayBeforeMs: s.delayBeforeMs,
        critical: s.critical,
      })),
    });
  }

  remove(id: string): boolean {
    return this.macros.delete(id);
  }

  exportMacro(id: string): MacroDefinition {
    const found = this.macros.get(id);
    if (!found) throw new Error(`Macro not found: ${id}`);
    return this.clone(found);
  }

  importMacro(raw: unknown): MacroDefinition {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Macro import must be a JSON object.');
    }
    const obj = raw as Record<string, unknown>;
    if (typeof obj.name !== 'string' || !obj.name.trim()) {
      throw new Error('Imported macro must include a name.');
    }
    const stepsRaw = Array.isArray(obj.steps) ? obj.steps : [];
    return this.create({
      name: obj.name,
      description: typeof obj.description === 'string' ? obj.description : '',
      hotkey: typeof obj.hotkey === 'string' ? obj.hotkey : null,
      steps: stepsRaw.slice(0, 50).map((s) => {
        const sr = s as Record<string, unknown>;
        return {
          label: typeof sr.label === 'string' ? sr.label : 'Step',
          action: sr.action as AutomationAction,
          delayBeforeMs: Number(sr.delayBeforeMs) || 0,
          critical: Boolean(sr.critical),
        };
      }),
    });
  }

  stopRunning(): boolean {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
      this.runningMacroId = null;
      return true;
    }
    return false;
  }

  async execute(
    id: string,
    runStep: (action: AutomationAction) => Promise<void>
  ): Promise<MacroExecutionResult> {
    const macro = this.macros.get(id);
    if (!macro) throw new Error(`Macro not found: ${id}`);
    if (this.runningMacroId) {
      throw new Error(`Another macro ("${this.runningMacroId}") is already running.`);
    }

    const startedAt = Date.now();
    const controller = new AbortController();
    this.activeAbortController = controller;
    this.runningMacroId = id;
    macro.lastRunStatus = 'running';
    macro.lastRunAt = startedAt;
    macro.lastRunError = null;

    const executedSteps: MacroExecutionResult['executedSteps'] = [];
    let overallStatus: MacroExecutionResult['status'] = 'succeeded';
    let overallError: string | null = null;

    try {
      for (const step of macro.steps) {
        if (controller.signal.aborted) {
          executedSteps.push({
            stepId: step.id,
            label: step.label,
            status: 'skipped',
            error: 'Cancelled by operator.',
            durationMs: 0,
          });
          overallStatus = 'aborted';
          overallError = 'Macro cancelled by operator.';
          continue;
        }
        if (overallStatus === 'aborted') {
          executedSteps.push({
            stepId: step.id,
            label: step.label,
            status: 'skipped',
            error: 'Skipped after critical step failure.',
            durationMs: 0,
          });
          continue;
        }

        if (step.delayBeforeMs > 0) {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, step.delayBeforeMs);
            controller.signal.addEventListener('abort', () => {
              clearTimeout(t);
              resolve();
            }, { once: true });
          });
        }

        const t0 = performance.now();
        try {
          await runStep(step.action);
          executedSteps.push({
            stepId: step.id,
            label: step.label,
            status: 'ok',
            durationMs: Math.round((performance.now() - t0) * 100) / 100,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Step execution failed.';
          executedSteps.push({
            stepId: step.id,
            label: step.label,
            status: 'failed',
            error: msg,
            durationMs: Math.round((performance.now() - t0) * 100) / 100,
          });
          if (step.critical) {
            overallStatus = 'aborted';
            overallError = `Critical step "${step.label}" failed: ${msg}`;
          } else {
            overallStatus = 'failed';
            overallError = overallError ?? `Step "${step.label}" failed: ${msg}`;
          }
        }
      }
    } finally {
      this.activeAbortController = null;
      this.runningMacroId = null;
    }

    const finishedAt = Date.now();
    macro.lastRunStatus = overallStatus;
    macro.lastRunError = overallError;
    macro.updatedAt = finishedAt;

    return {
      macroId: macro.id,
      macroName: macro.name,
      status: overallStatus,
      executedSteps,
      error: overallError,
      startedAt,
      finishedAt,
    };
  }
}
