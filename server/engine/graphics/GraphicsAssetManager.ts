/**
 * Phase 6: GraphicsAssetManager
 *
 * Manages local graphics assets (PNG/JPG/WebP/GIF/WebM/MOV/HTML) with strict
 * path-traversal confinement, size validation, metadata caching, and optional
 * ffprobe alpha-channel detection. Never spawns through a shell.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import type { GraphicsAsset } from './types.ts';

const execFileAsync = promisify(execFile);

const ALLOWED_EXT_MAP: Record<string, { mime: string; kind: GraphicsAsset['kind']; defaultAlpha: boolean }> = {
  '.png': { mime: 'image/png', kind: 'png', defaultAlpha: true },
  '.jpg': { mime: 'image/jpeg', kind: 'image', defaultAlpha: false },
  '.jpeg': { mime: 'image/jpeg', kind: 'image', defaultAlpha: false },
  '.webp': { mime: 'image/webp', kind: 'image', defaultAlpha: true },
  '.gif': { mime: 'image/gif', kind: 'gif', defaultAlpha: true },
  '.webm': { mime: 'video/webm', kind: 'video-alpha', defaultAlpha: false },
  '.mov': { mime: 'video/quicktime', kind: 'video-alpha', defaultAlpha: false },
  '.mp4': { mime: 'video/mp4', kind: 'stinger', defaultAlpha: false },
  '.html': { mime: 'text/html', kind: 'html', defaultAlpha: true },
};

const ALPHA_PIX_FMTS = /(rgba|argb|abgr|bgra|yuva|gbra|pal8|ya8|ya16)/i;
const MAX_ASSET_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

export interface AssetRegistrationOptions {
  name?: string;
  filePath: string;
  kindOverride?: GraphicsAsset['kind'];
  probeMedia?: boolean;
}

export class GraphicsAssetManager {
  private readonly baseDir: string;
  private readonly assets = new Map<string, GraphicsAsset>();
  private readonly ffprobeBin: string;

  constructor(baseDir: string = process.cwd(), ffprobeBin: string = 'ffprobe') {
    this.baseDir = path.resolve(baseDir);
    this.ffprobeBin = ffprobeBin;
  }

  getBaseDir(): string {
    return this.baseDir;
  }

  /**
   * Resolves a user-supplied path strictly within `this.baseDir`.
   * Rejects traversal sequences (`..`), null bytes, or escapes via symlink.
   */
  resolveConfinedPath(rawPath: string): string {
    if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
      throw new Error('Invalid asset path.');
    }
    const candidate = path.isAbsolute(rawPath)
      ? path.resolve(rawPath)
      : path.resolve(this.baseDir, rawPath);
    const prefix = this.baseDir.endsWith(path.sep) ? this.baseDir : this.baseDir + path.sep;
    if (candidate !== this.baseDir && !candidate.startsWith(prefix)) {
      throw new Error('Asset path escapes the allowed workspace directory.');
    }
    if (fs.existsSync(candidate)) {
      const real = fs.realpathSync(candidate);
      const realBase = fs.existsSync(this.baseDir) ? fs.realpathSync(this.baseDir) : this.baseDir;
      const realPrefix = realBase.endsWith(path.sep) ? realBase : realBase + path.sep;
      if (real !== realBase && !real.startsWith(realPrefix)) {
        throw new Error('Asset symlink target escapes the allowed workspace directory.');
      }
      return real;
    }
    return candidate;
  }

  /**
   * Validates and probes an existing local file, registering it in the asset cache.
   */
  async registerAsset(options: AssetRegistrationOptions): Promise<GraphicsAsset> {
    const resolved = this.resolveConfinedPath(options.filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Asset file not found: ${path.basename(resolved)}`);
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new Error('Asset path must point to a regular file.');
    }
    if (stat.size <= 0) {
      throw new Error('Asset file is empty.');
    }
    if (stat.size > MAX_ASSET_SIZE_BYTES) {
      throw new Error('Asset file exceeds maximum allowed size (250 MB).');
    }

    const ext = path.extname(resolved).toLowerCase();
    const spec = ALLOWED_EXT_MAP[ext];
    if (!spec) {
      throw new Error(`Unsupported graphics asset extension: ${ext || '(none)'}`);
    }

    let width: number | undefined;
    let height: number | undefined;
    let pixelFormat: string | undefined;
    let hasAlpha = spec.defaultAlpha;

    if (options.probeMedia !== false && ext !== '.html') {
      const probed = await this.probeMediaInfo(resolved);
      if (probed) {
        width = probed.width;
        height = probed.height;
        pixelFormat = probed.pixelFormat;
        hasAlpha = probed.hasAlpha;
      }
    }

    const id = `asset_${crypto.randomBytes(6).toString('hex')}`;
    const asset: GraphicsAsset = {
      id,
      name: (options.name || path.basename(resolved)).trim().slice(0, 120),
      filePath: resolved,
      mimeType: spec.mime,
      kind: options.kindOverride || spec.kind,
      sizeBytes: stat.size,
      width,
      height,
      pixelFormat,
      hasAlpha,
      cachedAt: Date.now(),
    };
    this.assets.set(id, asset);
    return asset;
  }

  async probeMediaInfo(
    resolvedPath: string
  ): Promise<{ width?: number; height?: number; pixelFormat?: string; hasAlpha: boolean } | null> {
    try {
      const { stdout } = await execFileAsync(
        this.ffprobeBin,
        [
          '-v', 'error',
          '-select_streams', 'v:0',
          '-show_entries', 'stream=width,height,pix_fmt',
          '-of', 'json',
          resolvedPath,
        ],
        { timeout: 6000, windowsHide: true }
      );
      const parsed = JSON.parse(stdout || '{}');
      const stream = Array.isArray(parsed.streams) ? parsed.streams[0] : undefined;
      if (!stream) return null;
      const pixFmt = typeof stream.pix_fmt === 'string' ? stream.pix_fmt : undefined;
      return {
        width: typeof stream.width === 'number' ? stream.width : undefined,
        height: typeof stream.height === 'number' ? stream.height : undefined,
        pixelFormat: pixFmt,
        hasAlpha: pixFmt ? ALPHA_PIX_FMTS.test(pixFmt) : false,
      };
    } catch {
      return null;
    }
  }

  list(): GraphicsAsset[] {
    return Array.from(this.assets.values());
  }

  get(id: string): GraphicsAsset | undefined {
    return this.assets.get(id);
  }

  remove(id: string): boolean {
    return this.assets.delete(id);
  }

  getTotalCachedBytes(): number {
    let total = 0;
    for (const a of this.assets.values()) {
      total += a.sizeBytes;
    }
    return total;
  }

  clear(): void {
    this.assets.clear();
  }
}
