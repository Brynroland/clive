/**
 * Phase 7: AutomationRuleManager
 *
 * CRUD + duplicate + enable/disable for Trigger -> Condition -> Action rules.
 */

import crypto from 'node:crypto';
import type { AutomationAction, AutomationCondition, AutomationRule, AutomationTriggerType } from './../scenes/types.ts';

export class AutomationRuleManager {
  private readonly rules = new Map<string, AutomationRule>();

  constructor(initial: AutomationRule[] = []) {
    if (initial.length > 0) {
      for (const r of initial) this.rules.set(r.id, { ...r });
    } else {
      this.seedDefaults();
    }
  }

  private seedDefaults(): void {
    const now = Date.now();
    const defaults: AutomationRule[] = [
      {
        id: 'rule_stream_open_gfx',
        name: 'Show Opening Bug on Stream Start',
        enabled: true,
        priority: 60,
        trigger: { type: 'stream-started' },
        action: { type: 'show-graphic', targetId: 'gfx_logo_bug', bus: 'program' },
        lastTriggeredAt: null,
        triggerCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rule_stream_end_clear',
        name: 'Clear Graphics on Stream End',
        enabled: true,
        priority: 60,
        trigger: { type: 'stream-ended' },
        action: { type: 'clear-graphics', bus: 'program' },
        lastTriggeredAt: null,
        triggerCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rule_disconnect_fallback',
        name: 'Switch to Wide Fallback on Source Disconnect',
        enabled: true,
        priority: 90,
        trigger: { type: 'source-disconnected' },
        action: { type: 'switch-scene-program', targetId: 'scn_wide', transitionType: 'cut', durationMs: 0 },
        lastTriggeredAt: null,
        triggerCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const r of defaults) this.rules.set(r.id, r);
  }

  list(): AutomationRule[] {
    return Array.from(this.rules.values())
      .sort((a, b) => b.priority - a.priority)
      .map((r) => ({ ...r, trigger: { ...r.trigger }, action: { ...r.action } }));
  }

  get(id: string): AutomationRule | undefined {
    const found = this.rules.get(id);
    return found ? { ...found, trigger: { ...found.trigger }, action: { ...found.action } } : undefined;
  }

  create(input: {
    name: string;
    enabled?: boolean;
    priority?: number;
    trigger: { type: AutomationTriggerType; targetId?: string };
    condition?: AutomationCondition;
    action: AutomationAction;
  }): AutomationRule {
    const now = Date.now();
    const id = `rule_${crypto.randomBytes(5).toString('hex')}`;
    const rule: AutomationRule = {
      id,
      name: (input.name || 'Automation Rule').trim().slice(0, 80),
      enabled: input.enabled !== false,
      priority: Math.max(0, Math.min(100, Math.round(input.priority ?? 50))),
      trigger: { type: input.trigger.type, targetId: input.trigger.targetId },
      condition: input.condition ? { ...input.condition } : undefined,
      action: { ...input.action },
      lastTriggeredAt: null,
      triggerCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.rules.set(id, rule);
    return { ...rule };
  }

  update(id: string, patch: Partial<Omit<AutomationRule, 'id' | 'createdAt'>>): AutomationRule {
    const existing = this.rules.get(id);
    if (!existing) throw new Error(`Automation rule not found: ${id}`);
    const updated: AutomationRule = {
      ...existing,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 80) || existing.name : existing.name,
      priority: patch.priority !== undefined ? Math.max(0, Math.min(100, Math.round(patch.priority))) : existing.priority,
      trigger: patch.trigger ? { ...patch.trigger } : existing.trigger,
      action: patch.action ? { ...patch.action } : existing.action,
      updatedAt: Date.now(),
    };
    this.rules.set(id, updated);
    return { ...updated };
  }

  duplicate(id: string): AutomationRule {
    const existing = this.rules.get(id);
    if (!existing) throw new Error(`Automation rule not found: ${id}`);
    return this.create({
      name: `${existing.name} (Copy)`,
      enabled: false,
      priority: existing.priority,
      trigger: { ...existing.trigger },
      condition: existing.condition ? { ...existing.condition } : undefined,
      action: { ...existing.action },
    });
  }

  remove(id: string): boolean {
    return this.rules.delete(id);
  }

  markTriggered(id: string, nowMs: number = Date.now()): void {
    const r = this.rules.get(id);
    if (r) {
      r.lastTriggeredAt = nowMs;
      r.triggerCount++;
    }
  }
}
