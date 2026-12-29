import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { CalendarAdapter, CalendarAdapterError } from '../adapters/calendar.js';
import { NotionAdapter, NotionAdapterError } from '../adapters/notion.js';
import { loadConfig, type AppConfig } from '../config/index.js';
import { getDefaultNotionEnvFilePath, loadNotionEnvironment } from '../config/notion.js';
import { hashHook } from '../git/hooks.js';
import { calendarBinaryPath, calendarBundlePath, installCommands, isInstalledPackage } from '../install.js';
import { inspectRepository, type RepositoryDetails } from './repositories.js';

export type DoctorStatus = 'PASS' | 'WARN' | 'FAIL' | 'SKIP';

export type DoctorCheck = {
  id: string;
  label: string;
  status: DoctorStatus;
  message: string;
  actions: string[];
};

export type DoctorSummary = Record<Lowercase<DoctorStatus>, number>;

export type DoctorReport = {
  ok: boolean;
  checkedAt: string;
  checks: DoctorCheck[];
  summary: DoctorSummary;
};

type CommandResult = { exitCode: number; stdout: string; stderr: string };
type IntegrationProbe = { configured: boolean; valid: boolean; message: string; actions?: string[] };

export type DoctorDependencies = {
  platform: NodeJS.Platform;
  nodeVersion: string;
  now: () => string;
  runCommand: (command: string, args: string[]) => Promise<CommandResult>;
  canAccess: (path: string, mode: number) => Promise<boolean>;
  readText: (path: string) => Promise<string>;
  loadConfig: (dataDirectory: string) => Promise<AppConfig>;
  inspectRepository: (path: string) => Promise<RepositoryDetails>;
  probeNotion: () => Promise<IntegrationProbe>;
  probeCalendar: (dataDirectory: string, requestPermission: false) => Promise<IntegrationProbe>;
  pingMcp: (serverPath: string, packageRoot: string, dataDirectory: string) => Promise<void>;
};

export type DoctorOptions = {
  packageRoot: string;
  dataDirectory: string;
  dependencies?: Partial<DoctorDependencies>;
};

function execute(command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolvePromise) => {
    execFile(command, args, {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      resolvePromise({
        exitCode: typeof error?.code === 'number' ? error.code : error ? 1 : 0,
        stdout,
        stderr,
      });
    });
  });
}

async function canAccess(path: string, mode: number): Promise<boolean> {
  try {
    await access(path, mode);
    return true;
  } catch {
    return false;
  }
}

function inheritedEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

async function pingMcp(serverPath: string, packageRoot: string, dataDirectory: string): Promise<void> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: packageRoot,
    env: { ...inheritedEnvironment(), LOCAL_DEVLOG_DATA_DIR: dataDirectory },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'local-devlog-doctor', version: '1.0.0' });
  try {
    await client.connect(transport, { timeout: 5_000 });
    const result = z.object({
      isError: z.boolean().optional(),
      content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
    }).parse(await client.callTool({ name: 'ping', arguments: {} }, undefined, { timeout: 5_000 }));
    if (result.isError || result.content[0]?.text !== 'pong') {
      throw new Error('ping did not return pong');
    }
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function notionConfigured(environment: NodeJS.ProcessEnv, envFilePath: string): Promise<boolean> {
  if (Object.entries(environment).some(([key, value]) => key.startsWith('NOTION_') && Boolean(value))) return true;
  try {
    const contents = await readFile(envFilePath, 'utf8');
    return /^\s*(?:export\s+)?NOTION_[A-Z0-9_]+\s*=\s*.+$/m.test(contents);
  } catch {
    return false;
  }
}

async function probeNotion(): Promise<IntegrationProbe> {
  const commands = installCommands();
  const envFilePath = getDefaultNotionEnvFilePath();
  if (!await notionConfigured(process.env, envFilePath)) {
    return { configured: false, valid: false, message: 'Notion is not configured (optional).' };
  }
  try {
    const environment = await loadNotionEnvironment(process.env, envFilePath);
    const validation = await new NotionAdapter(environment).validateConnection();
    if (!validation.valid) {
      const mismatchCount = validation.tasks.mismatches.length + validation.workLogs.mismatches.length;
      return {
        configured: true,
        valid: false,
        message: `Notion authenticated, but ${mismatchCount} schema mismatch(es) were found.`,
        actions: [`Compare the Tasks and Work Logs properties with README.md, then run ${commands.validateNotion}.`],
      };
    }
    return {
      configured: true,
      valid: true,
      message: `Notion authentication and schemas are valid (${validation.apiVersion}).`,
    };
  } catch (error) {
    const code = error instanceof NotionAdapterError ? error.code : 'NOTION_CONFIG_ERROR';
    return {
      configured: true,
      valid: false,
      message: `Notion validation failed (${code}).`,
      actions: [`Review the names in ${envFilePath} and database sharing, then run ${commands.validateNotion}.`],
    };
  }
}

async function probeCalendar(dataDirectory: string, requestPermission: false): Promise<IntegrationProbe> {
  const commands = installCommands();
  try {
    const validation = await new CalendarAdapter(dataDirectory).validateConnection(requestPermission);
    if (!validation.configurationPresent) {
      return {
        configured: false,
        valid: false,
        message: `Apple Calendar is not configured (optional; permission: ${validation.authorizationStatus}).`,
      };
    }
    if (!validation.valid) {
      return {
        configured: true,
        valid: false,
        message: `Apple Calendar is not ready (permission: ${validation.authorizationStatus}).`,
        actions: [`Run ${commands.setup} calendar list, then select a writable Calendar.`],
      };
    }
    return {
      configured: true,
      valid: true,
      message: `Apple Calendar is ready: ${validation.configured?.title ?? 'configured Calendar'}.`,
    };
  } catch (error) {
    const code = error instanceof CalendarAdapterError ? error.code : 'CALENDAR_VALIDATION_ERROR';
    return {
      configured: true,
      valid: false,
      message: `Apple Calendar validation failed (${code}).`,
      actions: [`Run ${commands.buildCalendar}, then ${commands.setup} calendar list.`],
    };
  }
}

function defaultDependencies(): DoctorDependencies {
  return {
    platform: process.platform,
    nodeVersion: process.versions.node,
    now: () => new Date().toISOString(),
    runCommand: execute,
    canAccess,
    readText: (path) => readFile(path, 'utf8'),
    loadConfig,
    inspectRepository,
    probeNotion,
    probeCalendar,
    pingMcp,
  };
}

function versionParts(value: string): number[] | null {
  const match = value.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function versionAtLeast(value: string, minimum: string): boolean {
  const actual = versionParts(value);
  const required = versionParts(minimum);
  if (!actual || !required) return false;
  for (let index = 0; index < 3; index += 1) {
    if (actual[index]! > required[index]!) return true;
    if (actual[index]! < required[index]!) return false;
  }
  return true;
}

function check(
  id: string,
  label: string,
  status: DoctorStatus,
  message: string,
  actions: string[] = [],
): DoctorCheck {
  return { id, label, status, message, actions };
}

function summarize(checks: DoctorCheck[]): DoctorSummary {
  const summary: DoctorSummary = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const item of checks) summary[item.status.toLowerCase() as Lowercase<DoctorStatus>] += 1;
  return summary;
}

async function checkPnpm(deps: DoctorDependencies): Promise<DoctorCheck> {
  const pnpmResult = await deps.runCommand('pnpm', ['--version']);
  const pnpmVersion = pnpmResult.stdout.trim();
  if (pnpmResult.exitCode !== 0 || !versionParts(pnpmVersion)) {
    return check('system.pnpm', 'pnpm', 'FAIL', 'pnpm is unavailable.', [
      'Run corepack enable and corepack prepare pnpm@10.15.0 --activate.',
    ]);
  }
  if (!versionAtLeast(pnpmVersion, '10.15.0')) {
    return check('system.pnpm', 'pnpm', 'FAIL', `pnpm ${pnpmVersion} is older than 10.15.0.`, [
      'Run corepack prepare pnpm@10.15.0 --activate.',
    ]);
  }
  if (pnpmVersion !== '10.15.0') {
    return check('system.pnpm', 'pnpm', 'WARN', `pnpm ${pnpmVersion} is active; this release pins 10.15.0.`, [
      'For reproducible installs, run corepack prepare pnpm@10.15.0 --activate.',
    ]);
  }
  return check('system.pnpm', 'pnpm', 'PASS', `${pnpmVersion}.`);
}

export async function runDoctor(options: DoctorOptions): Promise<DoctorReport> {
  const deps = { ...defaultDependencies(), ...options.dependencies };
  const checks: DoctorCheck[] = [];
  const packageRoot = resolve(options.packageRoot);
  const dataDirectory = resolve(options.dataDirectory);
  const serverPath = join(packageRoot, 'dist', 'index.js');
  const hookRunnerPath = join(packageRoot, 'dist', 'git', 'hook-runner.js');
  const calendarBundle = calendarBundlePath(dataDirectory, packageRoot);
  const calendarBinary = calendarBinaryPath(dataDirectory, packageRoot);
  const packaged = isInstalledPackage(packageRoot);
  const commands = installCommands(packageRoot);

  if (deps.platform !== 'darwin') {
    checks.push(check('system.platform', 'Operating system', 'FAIL', 'Local DevLog supports macOS 14 or newer.', [
      'Run Local DevLog on macOS 14 or newer.',
    ]));
  } else {
    const result = await deps.runCommand('sw_vers', ['-productVersion']);
    const version = result.stdout.trim();
    checks.push(versionAtLeast(version, '14.0')
      ? check('system.platform', 'Operating system', 'PASS', `macOS ${version}.`)
      : check('system.platform', 'Operating system', 'FAIL', `macOS ${version || 'version unknown'} is unsupported.`, [
        'Upgrade to macOS 14 or newer.',
      ]));
  }

  checks.push(versionAtLeast(deps.nodeVersion, '20.19.0')
    ? check('system.node', 'Node.js', 'PASS', `${deps.nodeVersion}.`)
    : check('system.node', 'Node.js', 'FAIL', `Node.js ${deps.nodeVersion} is unsupported.`, [
      'Install Node.js 20.19 or newer.',
    ]));

  if (!packaged) checks.push(await checkPnpm(deps));

  const gitResult = await deps.runCommand('git', ['--version']);
  checks.push(gitResult.exitCode === 0
    ? check('system.git', 'Git', 'PASS', gitResult.stdout.trim() || 'Git is available.')
    : check('system.git', 'Git', 'FAIL', 'Git is unavailable.', ['Install Git or Xcode Command Line Tools.']));

  const xcodeResult = deps.platform === 'darwin'
    ? await deps.runCommand('xcode-select', ['-p'])
    : { exitCode: 1, stdout: '', stderr: '' };
  checks.push(xcodeResult.exitCode === 0
    ? check('system.xcode', 'Xcode Command Line Tools', 'PASS', 'Xcode Command Line Tools are available.')
    : check('system.xcode', 'Xcode Command Line Tools', 'WARN', 'Xcode Command Line Tools are unavailable; Calendar builds will fail.', [
      'Run xcode-select --install.',
    ]));

  const serverBuilt = await deps.canAccess(serverPath, constants.R_OK);
  checks.push(serverBuilt
    ? check('build.server', 'MCP server build', 'PASS', 'dist/index.js is readable.')
    : check('build.server', 'MCP server build', 'FAIL', 'dist/index.js is missing or unreadable.', [`Run ${commands.build}.`]));

  const hookRunnerBuilt = await deps.canAccess(hookRunnerPath, constants.R_OK);
  checks.push(hookRunnerBuilt
    ? check('build.hook-runner', 'Git Hook Runner build', 'PASS', 'The built Hook Runner is readable.')
    : check('build.hook-runner', 'Git Hook Runner build', 'FAIL', 'The built Hook Runner is missing or unreadable.', [`Run ${commands.build}.`]));

  const calendarBuilt = await deps.canAccess(calendarBinary, constants.R_OK | constants.X_OK);
  if (!calendarBuilt) {
    checks.push(check('build.calendar', 'Calendar Bridge build', 'WARN', 'The optional Calendar Bridge is missing or not executable.', [
      `Run ${commands.buildCalendar} on macOS with Xcode Command Line Tools installed.`,
    ]));
  } else {
    const codesign = await deps.runCommand('/usr/bin/codesign', ['--verify', '--deep', '--strict', calendarBundle]);
    checks.push(codesign.exitCode === 0
      ? check('build.calendar', 'Calendar Bridge build', 'PASS', 'The Calendar Bridge is executable and its signature verifies.')
      : check('build.calendar', 'Calendar Bridge build', 'WARN', 'The Calendar Bridge signature did not verify.', [`Run ${commands.buildCalendar}.`]));
  }

  const dataDirectoryPresent = await deps.canAccess(dataDirectory, constants.R_OK | constants.W_OK);
  checks.push(dataDirectoryPresent
    ? check('config.data-directory', 'Local data directory', 'PASS', `Readable and writable: ${dataDirectory}.`)
    : check('config.data-directory', 'Local data directory', 'WARN', `Not created or not accessible: ${dataDirectory}.`, [
      'Register a repository or set a timezone to create the local configuration.',
    ]));

  const configPath = join(dataDirectory, 'config.json');
  const configPresent = await deps.canAccess(configPath, constants.R_OK);
  let config: AppConfig | undefined;
  try {
    config = await deps.loadConfig(dataDirectory);
    checks.push(configPresent
      ? check('config.schema', 'Configuration', 'PASS', `Configuration is valid; timezone is ${config.timezone}.`)
      : check('config.schema', 'Configuration', 'WARN', `No persisted config.json; defaults use ${config.timezone}.`, [
        `Run ${commands.setup} timezone <IANA timezone> or register a repository.`,
      ]));
  } catch {
    checks.push(check('config.schema', 'Configuration', 'FAIL', 'config.json is invalid or unreadable.', [
      `Inspect ${configPath}; Doctor will not replace it.`,
    ]));
  }

  if (config) {
    const count = config.repositories.length + (config.githubRepositories?.length ?? 0);
    if (count === 0) {
      checks.push(check('repositories.registered', 'Registered repositories', 'WARN', 'No Git repositories are registered.', [
        `Run ${commands.setup} add /absolute/path/to/repository.`,
      ]));
    } else {
      const noun = count === 1 ? 'repository' : 'repositories';
      checks.push(check('repositories.registered', 'Registered repositories', 'PASS', `${count} ${noun} registered.`));
    }
    for (const repository of config.repositories) {
      const label = `Repository ${repository.name}`;
      try {
        const inspected = await deps.inspectRepository(repository.path);
        if (inspected.id !== repository.id || inspected.hookPath !== repository.hookPath) {
          checks.push(check(`repository.${repository.id}`, label, 'FAIL', 'The repository identity or active Hook path changed.', [
            `Review ${repository.path}, then remove and re-add the registration if it moved.`,
          ]));
          continue;
        }
        const hookContents = await deps.readText(repository.hookPath);
        const executable = await deps.canAccess(repository.hookPath, constants.X_OK);
        if (hashHook(hookContents) !== repository.hookHash) {
          checks.push(check(`repository.${repository.id}`, label, 'FAIL', 'The registered pre-push Hook was modified.', [
            `Review ${repository.hookPath}; Doctor will not replace or remove it.`,
          ]));
        } else if (!executable) {
          checks.push(check(`repository.${repository.id}`, label, 'FAIL', 'The managed pre-push Hook is not executable.', [
            `Review ${repository.hookPath}, then remove and re-add the repository.`,
          ]));
        } else {
          checks.push(check(`repository.${repository.id}`, label, 'PASS', `Repository and managed Hook are healthy: ${repository.path}.`));
        }
      } catch {
        checks.push(check(`repository.${repository.id}`, label, 'FAIL', `Repository or managed Hook is missing or inaccessible: ${repository.path}.`, [
          'Review the path; Doctor will not change the registration or Hook.',
        ]));
      }
    }
  }

  if (serverBuilt) {
    try {
      await deps.pingMcp(serverPath, packageRoot, dataDirectory);
      checks.push(check('mcp.ping', 'MCP stdio connection', 'PASS', 'The built server responded with pong.'));
    } catch {
      checks.push(check('mcp.ping', 'MCP stdio connection', 'FAIL', 'The built server did not respond correctly to ping.', [
        `Run ${commands.build}, then retry Doctor and inspect MCP client diagnostics.`,
      ]));
    }
  } else {
    checks.push(check('mcp.ping', 'MCP stdio connection', 'SKIP', 'Skipped because the built server is unavailable.'));
  }

  const notion = await deps.probeNotion();
  checks.push(!notion.configured
    ? check('integration.notion', 'Notion', 'SKIP', notion.message)
    : notion.valid
      ? check('integration.notion', 'Notion', 'PASS', notion.message)
      : check('integration.notion', 'Notion', 'WARN', notion.message, notion.actions));

  if (!calendarBuilt) {
    checks.push(check('integration.calendar', 'Apple Calendar', 'SKIP', 'Skipped because the Calendar Bridge is unavailable.'));
  } else {
    const calendar = await deps.probeCalendar(dataDirectory, false);
    checks.push(!calendar.configured
      ? check('integration.calendar', 'Apple Calendar', 'SKIP', calendar.message)
      : calendar.valid
        ? check('integration.calendar', 'Apple Calendar', 'PASS', calendar.message)
        : check('integration.calendar', 'Apple Calendar', 'WARN', calendar.message, calendar.actions));
  }

  const summary = summarize(checks);
  return { ok: summary.fail === 0, checkedAt: deps.now(), checks, summary };
}

export function formatDoctorReport(report: DoctorReport): string {
  const symbols: Record<DoctorStatus, string> = { PASS: '✓', WARN: '!', FAIL: '✗', SKIP: '-' };
  const lines = ['Local DevLog Health Check', ''];
  for (const item of report.checks) lines.push(`${symbols[item.status]} ${item.label}: ${item.message}`);
  const actions = [...new Set(report.checks.flatMap(({ actions: values }) => values))];
  if (actions.length > 0) {
    lines.push('', 'Next actions:');
    actions.forEach((action, index) => lines.push(`${index + 1}. ${action}`));
  }
  lines.push(
    '',
    `Summary: ${report.summary.pass} passed, ${report.summary.warn} warning(s), ${report.summary.fail} failed, ${report.summary.skip} skipped`,
  );
  return `${lines.join('\n')}\n`;
}

export function doctorExitCode(report: DoctorReport): 0 | 1 {
  return report.ok ? 0 : 1;
}
