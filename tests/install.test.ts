import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertStableInstall,
  calendarBundlePath,
  installCommands,
  isInstalledPackage,
  notionEnvFilePath,
  PACKAGE_ROOT,
} from '../src/install.js';

const checkout = resolve('/work/report_local_mcp');
const installed = resolve('/opt/lib/node_modules/local-devlog-mcp');
const npxCache = resolve('/home/.npm/_npx/0a1b/node_modules/local-devlog-mcp');
const unstable = [
  npxCache,
  resolve('/pnpm/global/5/.pnpm/local-devlog-mcp@0.9.0/node_modules/local-devlog-mcp'),
  resolve('/pnpm/store/v11/links/@/local-devlog-mcp/0.9.0/0a1b/node_modules/local-devlog-mcp'),
  resolve('/work/app/node_modules/local-devlog-mcp'),
];
const data = resolve('/data');

describe('installation layout', () => {
  it('treats this repository as a source checkout', () => {
    expect(PACKAGE_ROOT).toBe(resolve('.'));
    expect(isInstalledPackage()).toBe(false);
  });

  it('keeps checkout files in place', () => {
    expect(calendarBundlePath(data, checkout)).toBe(join(checkout, 'dist/native/LocalDevLogCalendarBridge.app'));
    expect(notionEnvFilePath(data, checkout)).toBe(join(checkout, '.env'));
    expect(installCommands(checkout).setup).toBe('pnpm run setup --');
  });

  it('keeps user files outside an installed package, which npm replaces on update', () => {
    expect(calendarBundlePath(data, installed)).toBe(join(data, 'native/LocalDevLogCalendarBridge.app'));
    expect(notionEnvFilePath(data, installed)).toBe(join(data, '.env'));
    expect(Object.values(installCommands(installed)).join(' ')).not.toContain('pnpm');
  });

  it('allows hooks only from a checkout or a global npm install', () => {
    for (const path of unstable) {
      expect(() => assertStableInstall(path), path).toThrow('npm install -g local-devlog-mcp');
    }
    expect(() => assertStableInstall(installed)).not.toThrow();
    expect(() => assertStableInstall(checkout)).not.toThrow();
  });
});
