import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import type { DoctorReport } from '../src/services/doctor.js';
import { inspectRepository } from '../src/services/repositories.js';
import { runSetupInit, type SetupInitIO } from '../src/services/setup-init.js';

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];
const sourceRunner = resolve('src/git/hook-runner.ts');
const tsxExecutable = resolve('node_modules/.bin/tsx');

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'local-devlog-init-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function createRepository(parent: string): Promise<string> {
  const repository = join(parent, 'working copy');
  await mkdir(repository);
  await execFileAsync('git', ['init', '-b', 'main'], { cwd: repository });
  return repository;
}

function scriptedIO(answers: string[]): { io: SetupInitIO; output: () => string } {
  const messages: string[] = [];
  return {
    io: {
      ask: vi.fn(async () => {
        const answer = answers.shift();
        if (answer === undefined) throw new Error('Test prompt received no scripted answer');
        return answer;
      }),
      write: (message) => messages.push(message),
    },
    output: () => messages.join(''),
  };
}

function healthyDoctorReport(): DoctorReport {
  return {
    ok: true,
    checkedAt: '2026-12-03T00:00:00.000Z',
    checks: [],
    summary: { pass: 0, warn: 0, fail: 0, skip: 0 },
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('guided setup init', () => {
  it('previews and applies timezone and repository setup before running Doctor', async () => {
    const root = await temporaryDirectory();
    const dataDirectory = join(root, 'data');
    const repository = await createRepository(root);
    const scripted = scriptedIO(['America/Los_Angeles', repository, '', 'yes']);
    const doctor = vi.fn(async () => healthyDoctorReport());

    const result = await runSetupInit({
      packageRoot: resolve('.'),
      dataDirectory,
      nodePath: tsxExecutable,
      runnerPath: sourceRunner,
      io: scripted.io,
      doctor,
    });

    const config = await loadConfig(dataDirectory);
    const details = await inspectRepository(repository);
    expect(result.status).toBe('APPLIED');
    expect(result.exitCode).toBe(0);
    expect(config.timezone).toBe('America/Los_Angeles');
    expect(config.repositories.map(({ path }) => path)).toEqual([details.path]);
    expect(await readFile(details.hookPath, 'utf8')).toContain('local-devlog-mcp managed pre-push hook');
    expect(doctor).toHaveBeenCalledOnce();
    expect(scripted.output()).toContain('Setup preview (no changes have been made)');
    expect(scripted.output()).toContain('Apple Calendar: unchanged; no permission request');
  });

  it('does not write configuration or install a hook when confirmation is declined', async () => {
    const root = await temporaryDirectory();
    const dataDirectory = join(root, 'data');
    const repository = await createRepository(root);
    const details = await inspectRepository(repository);
    const scripted = scriptedIO(['', repository, '', 'no']);
    const doctor = vi.fn(async () => healthyDoctorReport());

    const result = await runSetupInit({
      packageRoot: resolve('.'),
      dataDirectory,
      nodePath: tsxExecutable,
      runnerPath: sourceRunner,
      io: scripted.io,
      doctor,
    });

    expect(result.status).toBe('CANCELLED');
    expect((await loadConfig(dataDirectory)).repositories).toEqual([]);
    await expect(readFile(details.hookPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(doctor).not.toHaveBeenCalled();
  });

  it('rejects an invalid timezone before inspecting or changing repositories', async () => {
    const root = await temporaryDirectory();
    const dataDirectory = join(root, 'data');
    const scripted = scriptedIO(['Not/A-Timezone']);

    await expect(runSetupInit({
      packageRoot: resolve('.'),
      dataDirectory,
      nodePath: tsxExecutable,
      runnerPath: sourceRunner,
      io: scripted.io,
      doctor: async () => healthyDoctorReport(),
    })).rejects.toThrow('Invalid IANA timezone');
    expect(await loadConfig(dataDirectory)).toEqual({ version: 1, timezone: 'Asia/Seoul', repositories: [] });
  });
});
