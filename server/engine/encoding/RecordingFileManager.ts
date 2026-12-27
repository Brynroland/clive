import fs from 'node:fs';
import path from 'node:path';
import { probeMediaFile } from '../../mediaEngine.ts';
import type { DiskSpaceInfo, OutputContainer, RecordingLibraryEntry } from './types.ts';

const MEDIA_EXTENSIONS = new Set(['.mkv', '.mp4', '.mov', '.flv', '.webm']);
const LOW_SPACE_THRESHOLD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

function sanitizeBaseName(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 96);
  return cleaned || 'Brynetic_Production';
}

/**
 * Safe recording file library, pattern-based filename generator, path traversal
 * guard, and disk-space / write-permission monitor.
 */
export class RecordingFileManager {
  private readonly rootDir: string;
  private readonly ffprobeBin: string;

  constructor(rootDir: string, ffprobeBin = 'ffprobe') {
    this.rootDir = path.resolve(rootDir);
    this.ffprobeBin = ffprobeBin;
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  getRootDir(): string {
    return this.rootDir;
  }

  generateFileName(pattern: string | undefined, container: OutputContainer, now = new Date()): string {
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');

    const basePattern = (pattern?.trim() || 'Brynetic_Production_{YYYY}-{MM}-{DD}_{HH}{mm}{ss}')
      .replace(/\{YYYY\}/g, yyyy)
      .replace(/\{MM\}/g, mm)
      .replace(/\{DD\}/g, dd)
      .replace(/\{HH\}/g, hh)
      .replace(/\{mm\}/g, min)
      .replace(/\{ss\}/g, ss);

    return `${sanitizeBaseName(basePattern)}.${container}`;
  }

  resolveSafePath(fileName: string): string {
    const base = path.basename(fileName);
    if (!base || base !== fileName || base.includes('..') || base.includes('/') || base.includes('\\')) {
      throw new Error('Invalid recording filename.');
    }
    const resolved = path.resolve(this.rootDir, base);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error('Path traversal outside recordings directory is blocked.');
    }
    return resolved;
  }

  checkDiskSpace(): DiskSpaceInfo {
    let writable = false;
    let permissionError: string | null = null;
    try {
      fs.mkdirSync(this.rootDir, { recursive: true });
      fs.accessSync(this.rootDir, fs.constants.W_OK);
      writable = true;
    } catch (err) {
      permissionError = err instanceof Error ? err.message : 'Output directory is not writable.';
    }

    let totalBytes = 0;
    let freeBytes = 0;
    try {
      const stat = fs.statfsSync(this.rootDir);
      totalBytes = Number(stat.blocks) * Number(stat.bsize);
      freeBytes = Number(stat.bavail) * Number(stat.bsize);
    } catch {
      // Non-fatal on platforms lacking statfsSync support.
    }

    return {
      directory: this.rootDir,
      writable,
      totalBytes,
      freeBytes,
      usedBytes: Math.max(0, totalBytes - freeBytes),
      lowSpaceWarning: totalBytes > 0 && freeBytes < LOW_SPACE_THRESHOLD_BYTES,
      permissionError,
    };
  }

  async listLibrary(): Promise<RecordingLibraryEntry[]> {
    if (!fs.existsSync(this.rootDir)) return [];
    const dirents = fs.readdirSync(this.rootDir, { withFileTypes: true });
    const entries: RecordingLibraryEntry[] = [];

    for (const d of dirents) {
      if (!d.isFile()) continue;
      const ext = path.extname(d.name).toLowerCase();
      if (!MEDIA_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(this.rootDir, d.name);
      const stat = fs.statSync(fullPath);
      const probe = await probeMediaFile(this.ffprobeBin, fullPath).catch(() => null);
      entries.push({
        fileName: d.name,
        filePath: fullPath,
        format: ext.slice(1).toUpperCase(),
        sizeBytes: stat.size,
        durationSeconds: probe?.durationSeconds ?? 0,
        createdAt: stat.mtime.toISOString(),
        videoCodec: probe?.video.codec || null,
        audioCodec: probe?.audio.codec || null,
        resolution: probe?.video.present ? `${probe.video.width}x${probe.video.height}` : null,
        playable: Boolean(probe?.playable),
      });
    }

    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  renameRecording(oldName: string, newName: string): RecordingLibraryEntry {
    const src = this.resolveSafePath(oldName);
    if (!fs.existsSync(src)) throw new Error('Recording file not found.');
    const oldExt = path.extname(oldName);
    const cleaned = sanitizeBaseName(path.basename(newName, path.extname(newName))) + oldExt;
    const dst = this.resolveSafePath(cleaned);
    if (fs.existsSync(dst)) throw new Error('A recording with that name already exists.');
    fs.renameSync(src, dst);
    const stat = fs.statSync(dst);
    return {
      fileName: cleaned,
      filePath: dst,
      format: oldExt.slice(1).toUpperCase(),
      sizeBytes: stat.size,
      durationSeconds: 0,
      createdAt: stat.mtime.toISOString(),
      videoCodec: null,
      audioCodec: null,
      resolution: null,
      playable: true,
    };
  }

  deleteRecording(fileName: string): boolean {
    const target = this.resolveSafePath(fileName);
    if (!fs.existsSync(target)) return false;
    fs.unlinkSync(target);
    return true;
  }
}
