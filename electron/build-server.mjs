import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');
const outFile = path.join(outDir, 'server.cjs');

fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: outFile,
  // vite is only imported when NODE_ENV !== 'production' (never used in desktop mode)
  // bufferutil and utf-8-validate are optional native ws addons
  external: ['vite', 'bufferutil', 'utf-8-validate', 'fsevents'],
  sourcemap: false,
  minify: false,
  logLevel: 'info',
});

console.log(`Bundled desktop server -> ${path.relative(rootDir, outFile)}`);
