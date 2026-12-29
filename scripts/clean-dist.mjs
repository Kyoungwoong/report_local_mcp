import { readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep dist/native: it is never packed, and rebuilding it makes macOS ask for Calendar permission again.
const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const entries = await readdir(dist).catch(() => []);
await Promise.all(entries.filter((name) => name !== 'native')
  .map((name) => rm(resolve(dist, name), { recursive: true, force: true })));
