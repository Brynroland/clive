/**
 * Phase 7: ScenePersistenceManager
 *
 * Atomic JSON persistence (`tmp` + `renameSync`, mode `0o600`) for scene
 * collections, automation rules, schedules, macros, and playlists.
 * Guarantees safe restart recovery (never auto-starts live streams unless
 * explicitly opted in).
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AutomationRule,
  AutoSwitchConfig,
  MacroDefinition,
  MediaPlaylistState,
  SceneCollection,
  ScheduleEntry,
} from './types.ts';

export interface PersistedSceneAutomationState {
  schemaVersion: 1;
  savedAt: number;
  activeCollectionId: string | null;
  collections: SceneCollection[];
  rules: AutomationRule[];
  schedules: ScheduleEntry[];
  macros: MacroDefinition[];
  autoSwitchConfig: AutoSwitchConfig | null;
  playlist: MediaPlaylistState | null;
}

export class ScenePersistenceManager {
  private readonly filePath: string | null;

  constructor(storagePath?: string | null) {
    this.filePath = storagePath ? path.resolve(storagePath) : null;
  }

  getFilePath(): string | null {
    return this.filePath;
  }

  load(): PersistedSceneAutomationState | null {
    if (!this.filePath || !fs.existsSync(this.filePath)) return null;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedSceneAutomationState>;
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
        return null;
      }
      return {
        schemaVersion: 1,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        activeCollectionId: typeof parsed.activeCollectionId === 'string' ? parsed.activeCollectionId : null,
        collections: Array.isArray(parsed.collections) ? parsed.collections : [],
        rules: Array.isArray(parsed.rules) ? parsed.rules : [],
        schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
        macros: Array.isArray(parsed.macros) ? parsed.macros : [],
        autoSwitchConfig: parsed.autoSwitchConfig && typeof parsed.autoSwitchConfig === 'object' ? parsed.autoSwitchConfig : null,
        playlist: parsed.playlist && typeof parsed.playlist === 'object' ? parsed.playlist : null,
      };
    } catch {
      return null;
    }
  }

  save(state: PersistedSceneAutomationState): boolean {
    if (!this.filePath) return false;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify({ ...state, schemaVersion: 1, savedAt: Date.now() }, null, 2);
      fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
      return true;
    } catch {
      return false;
    }
  }
}
