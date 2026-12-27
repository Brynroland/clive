/**
 * Phase 7: ScheduleManager
 *
 * Time-based broadcast scheduling with local time zone default + validated IANA
 * time zone override, one-time & repeat day-of-week schedules, and safe
 * missed-schedule recovery after restart (NEVER auto-starts live streaming on
 * restart unless explicitly enabled by the operator).
 */

import crypto from 'node:crypto';
import type { ScheduleEntry } from './../scenes/types.ts';

export function getSystemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getLocalClockParts(nowMs: number, timeZone: string): { dateIso: string; hhmm: string; dayOfWeek: number } {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dateIso: `${map.year}-${map.month}-${map.day}`,
    hhmm: `${hour}:${map.minute}`,
    dayOfWeek: weekdayMap[map.weekday] ?? 0,
  };
}

export class ScheduleManager {
  private readonly schedules = new Map<string, ScheduleEntry>();
  private readonly lastFiredMinute = new Map<string, string>();

  constructor(initial: ScheduleEntry[] = []) {
    for (const s of initial) {
      this.schedules.set(s.id, { ...s, daysOfWeek: [...(s.daysOfWeek || [])] });
    }
  }

  list(): ScheduleEntry[] {
    return Array.from(this.schedules.values())
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((s) => ({ ...s, daysOfWeek: [...s.daysOfWeek] }));
  }

  get(id: string): ScheduleEntry | undefined {
    const found = this.schedules.get(id);
    return found ? { ...found, daysOfWeek: [...found.daysOfWeek] } : undefined;
  }

  create(input: {
    name: string;
    enabled?: boolean;
    mode?: 'one-time' | 'repeat';
    startTime: string;
    endTime?: string | null;
    dateIso?: string | null;
    daysOfWeek?: number[];
    timeZone?: string;
    sceneId?: string | null;
    graphicAction?: ScheduleEntry['graphicAction'];
    mediaAction?: ScheduleEntry['mediaAction'];
    autoRecord?: boolean;
    autoStream?: boolean;
    allowAutoStreamOnRestart?: boolean;
  }): ScheduleEntry {
    if (!/^\d{2}:\d{2}$/.test(input.startTime)) {
      throw new Error('Schedule startTime must use HH:mm (24-hour) format.');
    }
    const tz = input.timeZone && isValidTimeZone(input.timeZone) ? input.timeZone : getSystemTimeZone();
    const now = Date.now();
    const id = `sch_${crypto.randomBytes(5).toString('hex')}`;
    const entry: ScheduleEntry = {
      id,
      name: (input.name || 'Scheduled Action').trim().slice(0, 80),
      enabled: input.enabled !== false,
      mode: input.mode === 'repeat' ? 'repeat' : 'one-time',
      startTime: input.startTime,
      endTime: input.endTime && /^\d{2}:\d{2}$/.test(input.endTime) ? input.endTime : null,
      dateIso: input.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.dateIso) ? input.dateIso : null,
      daysOfWeek: Array.isArray(input.daysOfWeek)
        ? input.daysOfWeek.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : [0, 1, 2, 3, 4, 5, 6],
      timeZone: tz,
      sceneId: input.sceneId ?? null,
      graphicAction: input.graphicAction ?? null,
      mediaAction: input.mediaAction ?? null,
      autoRecord: Boolean(input.autoRecord),
      autoStream: Boolean(input.autoStream),
      // Broadcast safety invariant: never auto-start streaming after restart by default
      allowAutoStreamOnRestart: Boolean(input.allowAutoStreamOnRestart),
      status: 'pending',
      lastExecutedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.schedules.set(id, entry);
    return { ...entry, daysOfWeek: [...entry.daysOfWeek] };
  }

  update(id: string, patch: Partial<Omit<ScheduleEntry, 'id' | 'createdAt'>>): ScheduleEntry {
    const existing = this.schedules.get(id);
    if (!existing) throw new Error(`Schedule not found: ${id}`);
    if (patch.startTime !== undefined && !/^\d{2}:\d{2}$/.test(patch.startTime)) {
      throw new Error('startTime must use HH:mm format.');
    }
    const updated: ScheduleEntry = {
      ...existing,
      ...patch,
      timeZone: patch.timeZone && isValidTimeZone(patch.timeZone) ? patch.timeZone : existing.timeZone,
      daysOfWeek: Array.isArray(patch.daysOfWeek) ? [...patch.daysOfWeek] : existing.daysOfWeek,
      updatedAt: Date.now(),
    };
    this.schedules.set(id, updated);
    return { ...updated, daysOfWeek: [...updated.daysOfWeek] };
  }

  remove(id: string): boolean {
    this.lastFiredMinute.delete(id);
    return this.schedules.delete(id);
  }

  /**
   * Detects one-time schedules whose window passed while the app was closed.
   * Marks them `missed` safely instead of blindly firing streams on startup.
   */
  reconcileMissedOnStartup(nowMs: number = Date.now()): ScheduleEntry[] {
    const missed: ScheduleEntry[] = [];
    for (const s of this.schedules.values()) {
      if (!s.enabled || s.mode !== 'one-time' || s.status !== 'pending' || !s.dateIso) continue;
      const nowParts = getLocalClockParts(nowMs, s.timeZone);
      const isPast = s.dateIso < nowParts.dateIso || (s.dateIso === nowParts.dateIso && s.startTime < nowParts.hhmm);
      if (isPast && !s.allowAutoStreamOnRestart) {
        s.status = 'missed';
        s.updatedAt = nowMs;
        missed.push({ ...s, daysOfWeek: [...s.daysOfWeek] });
      }
    }
    return missed;
  }

  /**
   * Returns schedules due at `nowMs` (deduped once per minute per schedule).
   */
  collectDue(nowMs: number = Date.now()): ScheduleEntry[] {
    const due: ScheduleEntry[] = [];
    for (const s of this.schedules.values()) {
      if (!s.enabled || s.status === 'missed' || s.status === 'completed') continue;
      const parts = getLocalClockParts(nowMs, s.timeZone);
      const minuteKey = `${parts.dateIso} ${parts.hhmm}`;
      if (this.lastFiredMinute.get(s.id) === minuteKey) continue;

      const timeMatches = s.startTime === parts.hhmm;
      if (!timeMatches) continue;

      const dayMatches =
        s.mode === 'one-time'
          ? !s.dateIso || s.dateIso === parts.dateIso
          : s.daysOfWeek.includes(parts.dayOfWeek);
      if (!dayMatches) continue;

      this.lastFiredMinute.set(s.id, minuteKey);
      s.lastExecutedAt = nowMs;
      s.status = s.mode === 'one-time' ? 'completed' : 'running';
      s.updatedAt = nowMs;
      due.push({ ...s, daysOfWeek: [...s.daysOfWeek] });
    }
    return due;
  }
}
