import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { CalendarAdapter } from '../adapters/calendar.js';
import { githubTokenKey } from '../adapters/github.js';
import { getDataDirectory, GithubRepositorySchema, loadConfig, saveConfig } from '../config/index.js';
import { assertStableInstall, calendarBinaryPath, installCommands, PACKAGE_ROOT as packageRoot } from '../install.js';
import { buildCalendarBridge } from '../services/calendar-build.js';
import { doctorExitCode, formatDoctorReport, runDoctor } from '../services/doctor.js';
import { addRepository, removeRepository, updateTimezone } from '../services/repositories.js';
import { runSetupInit } from '../services/setup-init.js';

const commands = installCommands();
const runnerPath = resolve(packageRoot, 'dist/git/hook-runner.js');
const dataDirectory = getDataDirectory();

function usage(): void {
  process.stdout.write(`Local DevLog MCP setup\n\n`);
  process.stdout.write(`  ${commands.setup} github add|remove <owner/repo>\n`);
  process.stdout.write(`  ${commands.setup} init\n`);
  process.stdout.write(`  ${commands.setup} add <repository> [repository...]\n`);
  process.stdout.write(`  ${commands.setup} remove <repository> [repository...]\n`);
  process.stdout.write(`  ${commands.setup} list\n`);
  process.stdout.write(`  ${commands.setup} doctor\n`);
  process.stdout.write(`  ${commands.setup} timezone <IANA timezone>\n`);
  process.stdout.write(`  ${commands.setup} notion\n`);
  process.stdout.write(`  ${commands.setup} calendar build\n`);
  process.stdout.write(`  ${commands.setup} calendar list\n`);
  process.stdout.write(`  ${commands.setup} calendar set <calendar-identifier>\n`);
  process.stdout.write(`  ${commands.setup} calendar clear\n`);
}

async function configureCalendar(args: string[]): Promise<void> {
  const action = args[0];
  if (!['build', 'list', 'set', 'clear'].includes(action ?? '')) {
    throw new Error('calendar requires build, list, set <calendar-identifier>, or clear');
  }
  if (action === 'build') {
    if (args.length !== 1) throw new Error('calendar build takes no arguments');
    process.stderr.write(`Calendar bridge built at ${await buildCalendarBridge(dataDirectory)}.\n`);
    return;
  }
  const config = await loadConfig(dataDirectory);
  if (action === 'clear') {
    if (args.length !== 1) throw new Error('calendar clear takes no identifier');
    const { calendar: _removed, ...next } = config;
    await saveConfig(next, dataDirectory);
    process.stderr.write('Calendar selection cleared. Existing events were not changed.\n');
    return;
  }
  if (process.platform === 'darwin') {
    await access(calendarBinaryPath(dataDirectory)).catch(() => {
      throw new Error(`The Calendar bridge is not built. Run ${commands.buildCalendar} first.`);
    });
  }
  const adapter = new CalendarAdapter(dataDirectory);
  const validation = await adapter.validateConnection(true);
  const calendars = validation.calendars;
  if (action === 'list') {
    if (args.length !== 1) throw new Error('calendar list takes no identifier');
    process.stdout.write(`${JSON.stringify({
      authorizationStatus: validation.authorizationStatus,
      configured: validation.configured,
      calendars,
    }, null, 2)}\n`);
    return;
  }
  if (validation.authorizationStatus !== 'FULL_ACCESS') {
    throw new Error(`Calendar full access is required (${validation.authorizationStatus})`);
  }
  if (args.length !== 2) throw new Error('calendar set requires exactly one calendar identifier');
  const selected = calendars.find(({ identifier }) => identifier === args[1]);
  if (!selected) throw new Error('Calendar identifier was not found');
  if (!selected.allowsContentModifications) throw new Error('Selected Calendar is read-only');
  await saveConfig({
    ...config,
    calendar: {
      identifier: selected.identifier,
      title: selected.title,
      sourceTitle: selected.sourceTitle,
    },
  }, dataDirectory);
  process.stderr.write(`Calendar set to ${selected.title} (${selected.sourceTitle}).\n`);
}

async function main(args: string[]): Promise<void> {
  if (args[0] === '--') args = args.slice(1);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    usage();
    return;
  }
  const command = ['github', 'init', 'add', 'remove', 'list', 'doctor', 'timezone', 'notion', 'calendar'].includes(args[0] ?? '') ? args[0] : 'add';
  const values = command === args[0] ? args.slice(1) : args;

  if (command === 'github') {
    const [action, name] = values;
    if (values.length !== 2 || !['add', 'remove'].includes(action!) || !GithubRepositorySchema.safeParse(name).success) {
      throw new Error('Expected github add|remove owner/repo');
    }
    const config = await loadConfig(dataDirectory);
    const names = new Set(config.githubRepositories?.map(value => value.toLowerCase()));
    if (action === 'add') names.add(name!.toLowerCase());
    else names.delete(name!.toLowerCase());
    await saveConfig({ ...config, githubRepositories: [...names] }, dataDirectory);
    if (action === 'add') process.stderr.write(`Optional repository token environment variable: ${githubTokenKey(name!)}\n`);
    process.stderr.write('GitHub sources: ' + [...names].join(', ') + '\n');
    return;
  }

  if (command === 'notion') {
    if (values.length !== 0) throw new Error('notion takes no arguments');
    await import('./validate-notion.js');
    return;
  }

  if (command === 'init') {
    if (values.length !== 0) throw new Error('init takes no arguments');
    assertStableInstall();
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const result = await runSetupInit({
        packageRoot,
        dataDirectory,
        nodePath: process.execPath,
        runnerPath,
        io: {
          ask: (question) => readline.question(question),
          write: (message) => process.stdout.write(message),
        },
      });
      process.exitCode = result.exitCode;
    } finally {
      readline.close();
    }
    return;
  }

  if (command === 'calendar') {
    await configureCalendar(values);
    return;
  }

  if (command === 'list') {
    const config = await loadConfig(dataDirectory);
    process.stdout.write(`${JSON.stringify({ dataDirectory, ...config }, null, 2)}\n`);
    return;
  }
  if (command === 'doctor') {
    if (values.length !== 0) throw new Error('doctor takes no arguments');
    const report = await runDoctor({ packageRoot, dataDirectory });
    process.stdout.write(formatDoctorReport(report));
    process.exitCode = doctorExitCode(report);
    return;
  }
  if (command === 'timezone') {
    if (values.length !== 1) throw new Error('timezone requires exactly one IANA timezone');
    await updateTimezone(values[0]!, dataDirectory);
    process.stderr.write(`Timezone set to ${values[0]}.\n`);
    return;
  }
  if (values.length === 0) throw new Error(`${command} requires at least one repository path`);

  if (command === 'add') {
    assertStableInstall();
    await access(runnerPath).catch(() => {
      throw new Error(`Built hook runner not found at ${runnerPath}. Run ${commands.build} first.`);
    });
    for (const repositoryPath of values) {
      const result = await addRepository(repositoryPath, {
        dataDirectory,
        nodePath: process.execPath,
        runnerPath,
      });
      process.stderr.write(`${result.duplicate ? 'Already registered' : 'Registered'} ${result.repository.path} (${result.hookStatus}).\n`);
    }
    return;
  }

  for (const repositoryPath of values) {
    const result = await removeRepository(repositoryPath, dataDirectory);
    process.stderr.write(`${result.removed ? 'Removed' : 'Not registered'} ${repositoryPath} (${result.hookStatus}).\n`);
  }
}

export async function runSetup(args: string[]): Promise<void> {
  try {
    await main(args);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown setup error';
    process.stderr.write(`local-devlog-mcp setup: ${message}\n`);
    process.exitCode = 1;
  }
}
