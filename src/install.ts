import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const CALENDAR_BUNDLE_NAME = 'LocalDevLogCalendarBridge.app';

/** An installed npm package sits directly under node_modules. Anything else is a source checkout. */
export function isInstalledPackage(packageRoot = PACKAGE_ROOT): boolean {
  return basename(dirname(packageRoot)) === 'node_modules';
}

/** Files inside an installed package are replaced on update, so user-owned files live in the data directory. */
export function calendarBundlePath(dataDirectory: string, packageRoot = PACKAGE_ROOT): string {
  return isInstalledPackage(packageRoot)
    ? join(dataDirectory, 'native', CALENDAR_BUNDLE_NAME)
    : join(packageRoot, 'dist', 'native', CALENDAR_BUNDLE_NAME);
}

export function calendarBinaryPath(dataDirectory: string, packageRoot = PACKAGE_ROOT): string {
  return join(calendarBundlePath(dataDirectory, packageRoot), 'Contents', 'MacOS', 'LocalDevLogCalendarBridge');
}

export function notionEnvFilePath(dataDirectory: string, packageRoot = PACKAGE_ROOT): string {
  return join(isInstalledPackage(packageRoot) ? dataDirectory : packageRoot, '.env');
}

export type InstallCommands = {
  setup: string;
  build: string;
  buildCalendar: string;
  validateNotion: string;
};

export function installCommands(packageRoot = PACKAGE_ROOT): InstallCommands {
  return isInstalledPackage(packageRoot)
    ? {
      setup: 'local-devlog-mcp setup',
      build: 'npm install -g local-devlog-mcp',
      buildCalendar: 'local-devlog-mcp setup calendar build',
      validateNotion: 'local-devlog-mcp setup notion',
    }
    : {
      setup: 'pnpm run setup --',
      build: 'pnpm build',
      buildCalendar: 'pnpm build',
      validateNotion: 'pnpm notion:validate',
    };
}

/** Hooks store absolute paths, and an npx cache directory can disappear without notice. */
export function assertStableInstall(packageRoot = PACKAGE_ROOT): void {
  if (packageRoot.split(sep).includes('_npx')) {
    throw new Error('Git hooks cannot point into the npx cache. Run npm install -g local-devlog-mcp, then local-devlog-mcp setup.');
  }
}
