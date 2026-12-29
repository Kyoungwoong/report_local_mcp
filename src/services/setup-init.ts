import { access } from 'node:fs/promises';
import { isValidTimeZone, loadConfig } from '../config/index.js';
import {
  doctorExitCode,
  formatDoctorReport,
  runDoctor,
  type DoctorReport,
} from './doctor.js';
import { installCommands, notionEnvFilePath } from '../install.js';
import {
  addRepository,
  inspectRepository,
  updateTimezone,
  type RepositoryDetails,
} from './repositories.js';

export type SetupInitIO = {
  ask(question: string): Promise<string>;
  write(message: string): void;
};

export type SetupInitOptions = {
  packageRoot: string;
  dataDirectory: string;
  nodePath: string;
  runnerPath: string;
  io: SetupInitIO;
  doctor?: typeof runDoctor;
};

export type SetupInitResult = {
  status: 'APPLIED' | 'CANCELLED';
  timezone: string;
  registeredRepositories: string[];
  doctorReport?: DoctorReport;
  exitCode: number;
};

function confirmed(value: string): boolean {
  return ['y', 'yes'].includes(value.trim().toLowerCase());
}

export async function runSetupInit(options: SetupInitOptions): Promise<SetupInitResult> {
  const commands = installCommands(options.packageRoot);
  const config = await loadConfig(options.dataDirectory);
  options.io.write('Local DevLog guided setup\n\n');
  options.io.write('This flow changes only local configuration and managed Git pre-push hooks.\n');
  options.io.write('Notion secrets and Apple Calendar permissions are configured separately.\n\n');

  const timezoneInput = (await options.io.ask(`Timezone [${config.timezone}]: `)).trim();
  const timezone = timezoneInput || config.timezone;
  if (!isValidTimeZone(timezone)) throw new Error(`Invalid IANA timezone: ${timezone}`);

  const selected: RepositoryDetails[] = [];
  while (true) {
    const repositoryInput = (await options.io.ask('Git repository path (blank when finished): ')).trim();
    if (!repositoryInput) break;
    const repository = await inspectRepository(repositoryInput);
    const alreadyConfigured = config.repositories.some(({ id }) => id === repository.id);
    const alreadySelected = selected.some(({ id }) => id === repository.id);
    if (alreadyConfigured || alreadySelected) {
      options.io.write(`Already included: ${repository.path}\n`);
      continue;
    }
    selected.push(repository);
  }

  if (selected.length > 0) {
    await access(options.runnerPath).catch(() => {
      throw new Error(`Built hook runner not found at ${options.runnerPath}. Run ${commands.build} first.`);
    });
  }

  options.io.write('\nSetup preview (no changes have been made):\n');
  options.io.write(`- Timezone: ${config.timezone}${timezone === config.timezone ? ' (unchanged)' : ` -> ${timezone}`}\n`);
  if (selected.length === 0) {
    options.io.write('- Repositories: no new repositories\n');
  } else {
    for (const repository of selected) options.io.write(`- Register repository: ${repository.path}\n`);
  }
  options.io.write('- Notion: unchanged\n');
  options.io.write('- Apple Calendar: unchanged; no permission request\n\n');

  const apply = await options.io.ask('Apply this local setup? [y/N]: ');
  if (!confirmed(apply)) {
    options.io.write('Setup cancelled; no changes were made.\n');
    return {
      status: 'CANCELLED',
      timezone: config.timezone,
      registeredRepositories: [],
      exitCode: 0,
    };
  }

  const registeredRepositories: string[] = [];
  for (const repository of selected) {
    const result = await addRepository(repository.path, {
      dataDirectory: options.dataDirectory,
      nodePath: options.nodePath,
      runnerPath: options.runnerPath,
    });
    registeredRepositories.push(result.repository.path);
    options.io.write(`Registered ${result.repository.path} (${result.hookStatus}).\n`);
  }
  if (timezone !== config.timezone) await updateTimezone(timezone, options.dataDirectory);

  options.io.write('\nRunning read-only Setup Doctor...\n');
  const report = await (options.doctor ?? runDoctor)({
    packageRoot: options.packageRoot,
    dataDirectory: options.dataDirectory,
  });
  options.io.write(formatDoctorReport(report));
  options.io.write('\nOptional integrations remain manual:\n');
  options.io.write(`- Notion: configure ${notionEnvFilePath(options.dataDirectory, options.packageRoot)}, then run ${commands.validateNotion}\n`);
  options.io.write(`- Calendar: run ${commands.setup} calendar list, then calendar set <identifier>\n`);

  return {
    status: 'APPLIED',
    timezone,
    registeredRepositories,
    doctorReport: report,
    exitCode: doctorExitCode(report),
  };
}
