// Packs the built project, installs the tarball into an empty prefix, and uses it as a user would. Run a build first.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const mac = process.platform === 'darwin';
const work = mkdtempSync(join(tmpdir(), 'local-devlog-package-'));
const prefix = join(work, 'prefix');
const data = join(work, 'data');
// A developer's own Notion settings must not reach the installed command.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NOTION_')));
const env = { ...inherited, LOCAL_DEVLOG_DATA_DIR: data, npm_config_cache: join(work, 'cache') };
const windows = process.platform === 'win32';
// npm is a .cmd file on Windows, which needs a shell. Every argument here is a fixed string or a temporary path.
const npm = (...args) => execFileSync('npm', args, { cwd: root, env, encoding: 'utf8', shell: windows, stdio: ['ignore', 'pipe', 'inherit'] });
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const step = (name) => process.stdout.write(`ok - ${name}\n`);

try {
  const [packed] = JSON.parse(npm('pack', '--json', '--pack-destination', work));
  const files = packed.files.map(({ path }) => path);
  for (const required of [
    'dist/cli/main.js', 'dist/index.js', 'dist/git/hook-runner.js', 'dist/apps/daily-draft.html',
    'native/calendar-bridge/main.swift', 'native/calendar-bridge/Info.plist', 'scripts/build-calendar.mjs', 'LICENSE', 'README.md',
  ]) assert(files.includes(required), `${required} is missing from the package`);
  for (const path of files) {
    assert(/^(dist|native\/calendar-bridge)\/|^(scripts\/build-calendar\.mjs|LICENSE|README(\.ko)?\.md|package\.json)$/.test(path), `${path} must not be packed`);
    assert(!path.startsWith('dist/native/'), `${path} must not be packed`);
  }
  step(`package holds ${files.length} expected files`);

  const tarball = join(work, packed.filename);
  // The package is limited to macOS. --force lets the platform-neutral checks run elsewhere.
  const install = () => npm('install', '--global', '--prefix', prefix, '--no-audit', '--no-fund', ...(mac ? [] : ['--force']), tarball);
  install();
  const packageRoot = join(prefix, windows ? 'node_modules' : 'lib/node_modules', 'local-devlog-mcp');
  const command = mac ? [join(prefix, 'bin/local-devlog-mcp')] : [process.execPath, join(packageRoot, 'dist/cli/main.js')];
  const run = (...args) => spawnSync(command[0], [...command.slice(1), ...args], { cwd: work, env, encoding: 'utf8' });
  const succeed = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, `${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
    return result;
  };

  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(succeed('--version').stdout.trim(), version);
  assert.equal(run('unknown').status, 1);
  assert.doesNotMatch(succeed('setup', '--help').stdout, /pnpm/);
  const notionCheck = run('setup', 'notion');
  assert.equal(notionCheck.status, 1);
  assert.equal(JSON.parse(notionCheck.stderr).envFile, join(data, '.env'));
  step('command starts');

  const client = new Client({ name: 'package-check', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: command[0], args: command.slice(1), cwd: work, env, stderr: 'inherit' }));
  assert.equal(client.getServerVersion()?.version, version);
  assert.equal((await client.callTool({ name: 'ping', arguments: {} })).content[0].text, 'pong');
  await client.close();
  step('MCP server answers ping');

  const repository = join(work, 'working copy');
  mkdirSync(repository);
  git(repository, 'init', '--quiet', '--initial-branch', 'main');
  const cached = spawnSync('npm', ['exec', '--yes', ...(mac ? [] : ['--force']), `--package=${tarball}`, '--', 'local-devlog-mcp', 'setup', 'add', windows ? `"${repository}"` : repository], {
    cwd: work, env, encoding: 'utf8', shell: windows,
  });
  assert.equal(cached.status, 1);
  assert.match(cached.stderr, /Git hooks need a path that stays in place/);
  step('registration from the npx cache is refused');

  if (!mac) {
    process.stdout.write('skipped - hooks, Doctor and the Calendar bridge need macOS\n');
  } else {
    const remote = join(work, 'remote.git');
    git(work, 'init', '--quiet', '--bare', remote);
    git(repository, 'remote', 'add', 'origin', remote);
    succeed('setup', 'timezone', 'Asia/Seoul');
    succeed('setup', 'add', repository);
    const pushAndRecord = (subject) => {
      git(repository, '-c', 'user.name=Package Check', '-c', 'user.email=check@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', subject);
      git(repository, 'push', '--quiet', 'origin', 'main');
      assert(readFileSync(join(data, 'events.json'), 'utf8').includes(subject), `${subject} was not recorded`);
    };
    pushAndRecord('push before reinstall');
    step('a push from a registered repository is recorded');

    const notion = join(data, '.env');
    writeFileSync(notion, '# kept across updates\n');
    succeed('setup', 'calendar', 'build');
    const bundle = join(data, 'native/LocalDevLogCalendarBridge.app');
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
    const built = statSync(bundle).ino;
    install();
    assert.equal(statSync(bundle).ino, built);
    assert.equal(readFileSync(notion, 'utf8'), '# kept across updates\n');
    pushAndRecord('push after reinstall');
    step('the Calendar bridge builds, and it, the Notion settings and the hook survive a reinstall');

    const doctor = succeed('setup', 'doctor').stdout;
    assert.match(doctor, /✓ Calendar Bridge build/);
    assert.match(doctor, /✓ Repository working copy/);
    assert.match(doctor, /✓ MCP stdio connection/);
    assert.doesNotMatch(doctor, /pnpm/);
    step('Doctor passes');
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
