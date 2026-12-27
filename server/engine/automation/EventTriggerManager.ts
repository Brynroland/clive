/**
 * Phase 7: EventTriggerManager
 *
 * Event-driven rule dispatcher evaluating Trigger -> Condition -> Action rules
 * in priority order with deduplication and safety checks.
 */

import type { AutomationRuleManager } from './AutomationRuleManager.ts';
import type { AutomationSafetyManager } from './AutomationSafetyManager.ts';
import type { AutomationHistory } from './AutomationHistory.ts';
import type { ActionExecutor } from './ActionExecutor.ts';
import type { AutomationPrioritySource, AutomationTriggerType } from '../scenes/types.ts';

export class EventTriggerManager {
  private readonly rules: AutomationRuleManager;
  private readonly safety: AutomationSafetyManager;
  private readonly history: AutomationHistory;
  private readonly executor: ActionExecutor;
  private readonly getContext: () => { isLive: boolean; isRecording: boolean; programSceneId: string | null };

  constructor(deps: {
    rules: AutomationRuleManager;
    safety: AutomationSafetyManager;
    history: AutomationHistory;
    executor: ActionExecutor;
    getContext: () => { isLive: boolean; isRecording: boolean; programSceneId: string | null };
  }) {
    this.rules = deps.rules;
    this.safety = deps.safety;
    this.history = deps.history;
    this.executor = deps.executor;
    this.getContext = deps.getContext;
  }

  async emit(
    triggerType: AutomationTriggerType,
    targetId?: string,
    source: AutomationPrioritySource = triggerType === 'source-disconnected' ? 'safety-fallback' : 'media-event'
  ): Promise<{ matched: number; executed: number; errors: string[] }> {
    const check = this.safety.canExecute(source);
    if (!check.allowed) {
      this.history.record('info', source, `trigger:${triggerType}`, `Ignored: ${check.reason}`);
      return { matched: 0, executed: 0, errors: [] };
    }

    const dedupeKey = `${triggerType}:${targetId ?? '*'}`;
    if (!this.safety.claimEvent(dedupeKey)) {
      return { matched: 0, executed: 0, errors: [] };
    }

    const ctx = this.getContext();
    const candidates = this.rules.list().filter((r) => {
      if (!r.enabled || r.trigger.type !== triggerType) return false;
      if (r.trigger.targetId && targetId && r.trigger.targetId !== targetId) return false;
      if (r.condition?.onlyWhenLive && !ctx.isLive) return false;
      if (r.condition?.onlyWhenRecording && !ctx.isRecording) return false;
      if (r.condition?.activeSceneId && r.condition.activeSceneId !== ctx.programSceneId) return false;
      return true;
    });

    let executed = 0;
    const errors: string[] = [];
    for (const rule of candidates) {
      try {
        await this.executor.execute(rule.action, source);
        this.rules.markTriggered(rule.id);
        executed++;
        this.history.record('info', source, rule.action.type, `Rule "${rule.name}" executed.`, {
          ruleId: rule.id,
          trigger: triggerType,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Rule execution error.';
        errors.push(msg);
        this.history.record('error', source, rule.action.type, `Rule "${rule.name}" failed: ${msg}`, {
          ruleId: rule.id,
        });
      }
    }
    return { matched: candidates.length, executed, errors };
  }
}
