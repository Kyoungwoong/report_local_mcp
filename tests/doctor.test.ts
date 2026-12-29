import { constants } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../src/config/index.js';
import { hashHook } from '../src/git/hooks.js';
import {
  doctorExitCode,
  formatDoctorReport,
  runDoctor,
  type DoctorDependencies,
} from '../src/services/doctor.js';

const packageRoot = '/project';
const dataDirectory = '/data';
const repositoryPath = '/work/example';
const hookPath = '/work/example/.git/hooks/pre-push';
const hookContents = '#!/bin/sh\n# local-devlog-mcp managed pre-push hook v1\nexit 0\n';
const repositoryId = 'a'.repeat(64);

function healthyConfig(): AppConfig {
  return {
    version: 1,
    timezone: 'Asia/Seoul',
    repositories: [{
      id: repositoryId,
      name: 'example',
      path: repositoryPath,
      hookPath,
      hookHash: hashHook(hookContents),
      addedAt: '2026-12-03T00:00:00.000Z',
    }],
    calendar: { identifier: 'calendar-1', title: 'Development', sourceTitle: 'iCloud' },
  };
}

function commandResult(stdout = '', exitCode = 0) {
  return { exitCode, stdout, stderr: '' };
}

function healthyDependencies(overrides: Partial<DoctorDependencies> = {}): Partial<DoctorDependencies> {
  const accessible = new Set([
    join(packageRoot, 'dist/index.js'),
    join(packageRoot, 'dist/git/hook-runner.js'),
    join(packageRoot, 'dist/native/LocalDevLogCalendarBridge.app/Contents/MacOS/LocalDevLogCalendarBridge'),
    dataDirectory,
    join(dataDirectory, 'config.json'),
    hookPath,
  ]);
  return {
    platform: 'darwin',
    nodeVersion: '22.12.0',
    now: () => '2026-12-03T00:00:00.000Z',
    runCommand: async (command, args) => {
      if (command === 'sw_vers') return commandResult('14.7.1\n');
      if (command === 'pnpm') return commandResult('10.15.0\n');
      if (command === 'git') return commandResult('git version 2.47.0\n');
      if (command === 'xcode-select') return commandResult('/Library/Developer/CommandLineTools\n');
      if (command === '/usr/bin/codesign' && args[0] === '--verify') return commandResult();
      return commandResult('', 1);
    },
    canAccess: async (path, mode) => accessible.has(path)
      && (path !== hookPath || mode === constants.X_OK || mode === constants.R_OK),
    readText: async (path) => {
      if (path !== hookPath) throw new Error('unexpected path');
      return hookContents;
    },
    loadConfig: async () => healthyConfig(),
    inspectRepository: async () => ({
      id: repositoryId,
      name: 'example',
      path: repositoryPath,
      hookPath,
    }),
    probeNotion: async () => ({ configured: false, valid: false, message: 'Notion is not configured (optional).' }),
    probeCalendar: async () => ({ configured: true, valid: true, message: 'Apple Calendar is ready.' }),
    pingMcp: async () => undefined,
    ...overrides,
  };
}

describe('setup Doctor', () => {
  it('reports a healthy core installation and skips an optional unconfigured integration', async () => {
    const report = await runDoctor({ packageRoot, dataDirectory, dependencies: healthyDependencies() });

    expect(report.ok).toBe(true);
    expect(report.summary).toEqual({ pass: 14, warn: 0, fail: 0, skip: 1 });
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'mcp.ping', status: 'PASS' }),
      expect.objectContaining({ id: `repository.${repositoryId}`, status: 'PASS' }),
      expect.objectContaining({ id: 'integration.notion', status: 'SKIP' }),
      expect.objectContaining({ id: 'integration.calendar', status: 'PASS' }),
    ]));
    expect(doctorExitCode(report)).toBe(0);
  });

  it('does not require pnpm for an installed package and gives package commands', async () => {
    const installedRoot = join('/opt', 'node_modules', 'local-devlog-mcp');
    const accessible = new Set([
      join(installedRoot, 'dist/index.js'),
      join(installedRoot, 'dist/git/hook-runner.js'),
      dataDirectory,
      join(dataDirectory, 'config.json'),
    ]);
    const healthy = healthyDependencies();
    const report = await runDoctor({
      packageRoot: installedRoot,
      dataDirectory,
      dependencies: {
        ...healthy,
        canAccess: async (path) => accessible.has(path),
        runCommand: async (command, args) => {
          if (command === 'pnpm') throw new Error('pnpm must not run');
          return healthy.runCommand!(command, args);
        },
        loadConfig: async () => ({ version: 1, timezone: 'Asia/Seoul', repositories: [] }),
      },
    });

    expect(report.ok).toBe(true);
    expect(report.checks.map(({ id }) => id)).not.toContain('system.pnpm');
    expect(report.checks.find(({ id }) => id === 'build.calendar')).toMatchObject({
      status: 'WARN',
      actions: ['Run local-devlog-mcp setup calendar build on macOS with Xcode Command Line Tools installed.'],
    });
    expect(formatDoctorReport(report)).not.toContain('pnpm');
  });

  it('fails unsupported core versions and missing build artifacts without attempting MCP ping', async () => {
    const pingMcp = vi.fn(async () => undefined);
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({
        nodeVersion: '18.20.0',
        runCommand: async (command) => {
          if (command === 'sw_vers') return commandResult('13.6.0\n');
          if (command === 'pnpm') return commandResult('9.0.0\n');
          if (command === 'git') return commandResult('', 1);
          return commandResult('', 1);
        },
        canAccess: async () => false,
        loadConfig: async () => ({ version: 1, timezone: 'Asia/Seoul', repositories: [] }),
        pingMcp,
      }),
    });

    expect(report.ok).toBe(false);
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'system.platform', status: 'FAIL' }),
      expect.objectContaining({ id: 'system.node', status: 'FAIL' }),
      expect.objectContaining({ id: 'system.pnpm', status: 'FAIL' }),
      expect.objectContaining({ id: 'system.git', status: 'FAIL' }),
      expect.objectContaining({ id: 'build.server', status: 'FAIL' }),
      expect.objectContaining({ id: 'mcp.ping', status: 'SKIP' }),
    ]));
    expect(pingMcp).not.toHaveBeenCalled();
    expect(doctorExitCode(report)).toBe(1);
  });

  it('reports malformed configuration without replacing it', async () => {
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({ loadConfig: async () => { throw new Error('invalid schema'); } }),
    });

    expect(report.ok).toBe(false);
    expect(report.checks).toContainEqual(expect.objectContaining({
      id: 'config.schema',
      status: 'FAIL',
      message: 'config.json is invalid or unreadable.',
      actions: [`Inspect ${join(dataDirectory, 'config.json')}; Doctor will not replace it.`],
    }));
  });

  it('detects a modified Hook and preserves the file', async () => {
    const modified = `${hookContents}# changed elsewhere\n`;
    const readText = vi.fn(async () => modified);
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({ readText }),
    });

    expect(report.checks).toContainEqual(expect.objectContaining({
      id: `repository.${repositoryId}`,
      status: 'FAIL',
      message: 'The registered pre-push Hook was modified.',
    }));
    expect(readText).toHaveBeenCalledOnce();
  });

  it('reports a registered repository that disappeared without changing configuration', async () => {
    const loadConfiguration = vi.fn(async () => healthyConfig());
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({
        loadConfig: loadConfiguration,
        inspectRepository: async () => { throw new Error('missing'); },
      }),
    });

    expect(report.checks).toContainEqual(expect.objectContaining({
      id: `repository.${repositoryId}`,
      status: 'FAIL',
      message: `Repository or managed Hook is missing or inaccessible: ${repositoryPath}.`,
    }));
    expect(loadConfiguration).toHaveBeenCalledOnce();
  });

  it('keeps optional integration failures as warnings and never requests Calendar permission', async () => {
    const probeCalendar = vi.fn(async (_directory: string, requestPermission: false) => {
      expect(requestPermission).toBe(false);
      return {
        configured: true,
        valid: false,
        message: 'Apple Calendar is not ready (permission: DENIED).',
        actions: ['Enable Calendar permission.'],
      };
    });
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({
        probeNotion: async () => ({
          configured: true,
          valid: false,
          message: 'Notion validation failed (AUTHENTICATION_FAILED).',
          actions: ['Review Notion settings.'],
        }),
        probeCalendar,
      }),
    });

    expect(report.ok).toBe(true);
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'integration.notion', status: 'WARN' }),
      expect.objectContaining({ id: 'integration.calendar', status: 'WARN' }),
    ]));
    expect(probeCalendar).toHaveBeenCalledWith(dataDirectory, false);
    expect(doctorExitCode(report)).toBe(0);
  });

  it('fails a broken MCP ping and formats deduplicated next actions', async () => {
    const report = await runDoctor({
      packageRoot,
      dataDirectory,
      dependencies: healthyDependencies({ pingMcp: async () => { throw new Error('timeout'); } }),
    });
    const output = formatDoctorReport(report);

    expect(report.checks).toContainEqual(expect.objectContaining({ id: 'mcp.ping', status: 'FAIL' }));
    expect(output).toContain('Local DevLog Health Check');
    expect(output).toContain('✗ MCP stdio connection');
    expect(output).toContain('Summary:');
    expect(output).not.toContain('token=');
  });
});
