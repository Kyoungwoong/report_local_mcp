#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PACKAGE_ROOT } from '../install.js';

const USAGE = `Local DevLog MCP

  local-devlog-mcp                  Start the MCP server on stdio
  local-devlog-mcp setup [command]  Configure repositories, Notion and Calendar
  local-devlog-mcp --version
`;

const [command, ...args] = process.argv.slice(2);

if (command === undefined) {
  await import('../index.js');
} else if (command === 'setup') {
  const { runSetup } = await import('./setup.js');
  await runSetup(args);
} else if (command === '--version' || command === '-v') {
  const { version } = JSON.parse(await readFile(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string };
  process.stdout.write(`${version}\n`);
} else if (command === '--help' || command === '-h') {
  process.stdout.write(USAGE);
} else {
  process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 1;
}
