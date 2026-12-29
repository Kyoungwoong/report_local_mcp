import { spawn } from 'node:child_process';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CALENDAR_BUNDLE_NAME, calendarBundlePath, PACKAGE_ROOT } from '../install.js';

/** Builds next to the target and swaps it in, so a failed build keeps the working bridge. */
export async function buildCalendarBridge(dataDirectory: string, packageRoot = PACKAGE_ROOT): Promise<string> {
  if (process.platform !== 'darwin') throw new Error('The Calendar bridge can only be built on macOS');
  const target = calendarBundlePath(dataDirectory, packageRoot);
  const staging = join(dirname(target), '.build');
  const staged = join(staging, CALENDAR_BUNDLE_NAME);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    await new Promise<void>((resolvePromise, reject) => {
      const child = spawn(process.execPath, [join(packageRoot, 'scripts', 'build-calendar.mjs'), staged], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolvePromise();
        else reject(new Error('Calendar bridge build failed. Install Xcode Command Line Tools with xcode-select --install.'));
      });
    });
    await rm(target, { recursive: true, force: true });
    await rename(staged, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return target;
}
