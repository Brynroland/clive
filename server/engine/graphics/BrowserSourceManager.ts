/**
 * Phase 6: BrowserSourceManager
 *
 * Manages sandboxed HTML5 / remote URL browser overlay sources without exposing
 * Node.js APIs. Validates remote URLs (blocks javascript:, data:, file:, SSRF
 * metadata IPs) and confines local HTML files strictly inside `baseDir`.
 */

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import type { BrowserSourceConfig, GraphicsBus } from './types.ts';

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

function isPrivateOrMetadataIp(hostname: string): boolean {
  const version = net.isIP(hostname);
  if (version === 4) {
    const parts = hostname.split('.').map(Number);
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local / cloud metadata
    if (parts[0] === 0) return true;
  }
  if (version === 6) {
    const lower = hostname.toLowerCase();
    if (lower.startsWith('fe80:') || lower === '::') return true;
  }
  return false;
}

export class BrowserSourceManager {
  private readonly sources = new Map<string, BrowserSourceConfig>();
  private readonly baseDir: string;

  constructor(baseDir: string = process.cwd()) {
    this.baseDir = path.resolve(baseDir);
  }

  validateRemoteUrl(rawUrl: string): string {
    if (!rawUrl || typeof rawUrl !== 'string') {
      throw new Error('Browser source URL is required.');
    }
    const trimmed = rawUrl.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Invalid browser source URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Blocked browser source protocol "${parsed.protocol}". Only http: and https: are allowed.`);
    }
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_HOSTNAMES.has(host) || isPrivateOrMetadataIp(host)) {
      throw new Error('Blocked restricted host for browser source.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Embedded credentials are not allowed in browser source URLs.');
    }
    return parsed.toString();
  }

  validateLocalHtmlPath(rawPath: string): string {
    if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
      throw new Error('Invalid local HTML path.');
    }
    if (/^(javascript|data|vbscript|file):/i.test(rawPath.trim())) {
      throw new Error('Unsafe URI scheme rejected for local HTML browser source.');
    }
    const resolved = path.isAbsolute(rawPath)
      ? path.resolve(rawPath)
      : path.resolve(this.baseDir, rawPath);
    const prefix = this.baseDir.endsWith(path.sep) ? this.baseDir : this.baseDir + path.sep;
    if (!resolved.startsWith(prefix)) {
      throw new Error('Local HTML path escapes the allowed workspace directory.');
    }
    const ext = path.extname(resolved).toLowerCase();
    if (ext !== '.html' && ext !== '.htm') {
      throw new Error('Local browser source must be an .html or .htm file.');
    }
    if (fs.existsSync(resolved)) {
      const real = fs.realpathSync(resolved);
      const realBase = fs.existsSync(this.baseDir) ? fs.realpathSync(this.baseDir) : this.baseDir;
      const realPrefix = realBase.endsWith(path.sep) ? realBase : realBase + path.sep;
      if (!real.startsWith(realPrefix)) {
        throw new Error('Local HTML symlink escapes the allowed workspace directory.');
      }
      return real;
    }
    return resolved;
  }

  create(input: {
    name: string;
    mode: 'url' | 'local-html';
    url?: string;
    localFilePath?: string;
    width?: number;
    height?: number;
    allowNavigation?: boolean;
  }): BrowserSourceConfig {
    const now = Date.now();
    let validatedUrl: string | undefined;
    let validatedPath: string | undefined;
    let status: BrowserSourceConfig['status'] = 'ready';
    let error: string | null = null;

    if (input.mode === 'url') {
      validatedUrl = this.validateRemoteUrl(input.url || '');
    } else if (input.mode === 'local-html') {
      validatedPath = this.validateLocalHtmlPath(input.localFilePath || '');
      if (!fs.existsSync(validatedPath)) {
        status = 'error';
        error = `Local HTML file not found: ${path.basename(validatedPath)}`;
      }
    } else {
      throw new Error('Browser source mode must be "url" or "local-html".');
    }

    const id = `brw_${crypto.randomBytes(6).toString('hex')}`;
    const config: BrowserSourceConfig = {
      id,
      name: (input.name || 'Browser Overlay').trim().slice(0, 80),
      mode: input.mode,
      url: validatedUrl,
      localFilePath: validatedPath,
      width: Math.max(120, Math.min(3840, Math.round(Number(input.width) || 1280))),
      height: Math.max(80, Math.min(2160, Math.round(Number(input.height) || 720))),
      visible: true,
      previewVisible: false,
      programVisible: false,
      // Strict sandbox: never pair allow-scripts with allow-same-origin for untrusted content.
      sandboxPolicy: 'allow-scripts',
      allowNavigation: Boolean(input.allowNavigation),
      lastRefreshAt: now,
      status,
      error,
      createdAt: now,
      updatedAt: now,
    };
    this.sources.set(id, config);
    return { ...config };
  }

  list(): BrowserSourceConfig[] {
    return Array.from(this.sources.values()).map((s) => ({ ...s }));
  }

  get(id: string): BrowserSourceConfig | undefined {
    const found = this.sources.get(id);
    return found ? { ...found } : undefined;
  }

  refresh(id: string): BrowserSourceConfig {
    const found = this.sources.get(id);
    if (!found) throw new Error(`Browser source not found: ${id}`);
    if (found.status === 'disposed') throw new Error('Cannot refresh a disposed browser source.');
    if (found.mode === 'local-html' && found.localFilePath) {
      const exists = fs.existsSync(found.localFilePath);
      found.status = exists ? 'ready' : 'error';
      found.error = exists ? null : `Local HTML file missing: ${path.basename(found.localFilePath)}`;
    } else {
      found.status = 'ready';
      found.error = null;
    }
    found.lastRefreshAt = Date.now();
    found.updatedAt = found.lastRefreshAt;
    return { ...found };
  }

  setBusVisible(id: string, bus: GraphicsBus, visible: boolean): BrowserSourceConfig {
    const found = this.sources.get(id);
    if (!found) throw new Error(`Browser source not found: ${id}`);
    if (bus === 'preview') found.previewVisible = visible;
    else found.programVisible = visible;
    found.visible = found.previewVisible || found.programVisible;
    found.updatedAt = Date.now();
    return { ...found };
  }

  update(
    id: string,
    patch: Partial<Pick<BrowserSourceConfig, 'name' | 'url' | 'localFilePath' | 'width' | 'height' | 'allowNavigation'>>
  ): BrowserSourceConfig {
    const found = this.sources.get(id);
    if (!found) throw new Error(`Browser source not found: ${id}`);
    if (patch.name !== undefined) found.name = patch.name.trim().slice(0, 80) || found.name;
    if (patch.url !== undefined && found.mode === 'url') {
      found.url = this.validateRemoteUrl(patch.url);
    }
    if (patch.localFilePath !== undefined && found.mode === 'local-html') {
      found.localFilePath = this.validateLocalHtmlPath(patch.localFilePath);
    }
    if (patch.width !== undefined) found.width = Math.max(120, Math.min(3840, Math.round(Number(patch.width) || found.width)));
    if (patch.height !== undefined) found.height = Math.max(80, Math.min(2160, Math.round(Number(patch.height) || found.height)));
    if (patch.allowNavigation !== undefined) found.allowNavigation = Boolean(patch.allowNavigation);
    found.updatedAt = Date.now();
    return { ...found };
  }

  dispose(id: string): boolean {
    const found = this.sources.get(id);
    if (!found) return false;
    found.status = 'disposed';
    found.previewVisible = false;
    found.programVisible = false;
    found.visible = false;
    found.updatedAt = Date.now();
    return this.sources.delete(id);
  }

  disposeAll(): void {
    this.sources.clear();
  }
}
