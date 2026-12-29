# Installation

For normal use, install the npm package as described in the [README](../README.md#getting-started). This page covers a source checkout, moving from a checkout to the package, and updates.

## Requirements

- macOS 14 or newer
- Node.js 20.19 or newer
- pnpm 10.15.0 (source checkout only)
- Git
- Xcode Command Line Tools (`xcode-select --install`)
- Codex, Claude Code, Claude Desktop, or another stdio MCP client

## Install from source

```bash
git clone https://github.com/Kyoungwoong/report_local_mcp.git
cd report_local_mcp
corepack enable
corepack prepare pnpm@10.15.0 --activate
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

`dist/index.js` is the MCP entry point. `dist/native/LocalDevLogCalendarBridge.app` is built and ad-hoc signed locally; `dist` is intentionally not committed.

## Run the setup Doctor

```bash
pnpm run setup -- doctor
```

Doctor is read-only. It checks required tool versions, build artifacts, configuration, registered repository Hooks, MCP stdio `ping`, and any configured Notion or Calendar connection. It does not create the data directory, repair configuration, replace Hooks, request Calendar permission, or write external records.

The command exits with status 1 only when a required component is broken. Optional Notion or Calendar setup can be skipped, and configured optional integrations report warnings without making the core installation fail.

## Run guided local setup

After building, run:

```bash
pnpm run setup -- init
```

The assistant collects a timezone and zero or more Git repository paths, validates the proposed repositories, and prints a preview before changing local configuration or installing managed hooks. Declining the confirmation leaves both untouched. After applying the plan it runs Setup Doctor. Notion credentials and Apple Calendar permission are intentionally outside this flow.

## Connect an MCP client

Find absolute executable paths first:

```bash
command -v node
pwd
```

Use those values in the Codex or Claude examples in [Usage](usage.md#connect-from-codex). GUI applications may not inherit the PATH configured by a shell, so an absolute Node path is the safest choice.

## Register repositories

Build before registration because each installed hook points to the built collector in this checkout:

```bash
pnpm run setup -- init
pnpm run setup -- add /absolute/path/to/repository
pnpm run setup -- list
pnpm run setup -- remove /absolute/path/to/repository
```

Repeat `add` for additional repositories. If this checkout or the Node executable moves, remove and re-add the repositories so their hooks receive the new absolute paths.

Setup refuses to overwrite an existing `pre-push` hook and refuses external/shared `core.hooksPath` directories. It removes only an unchanged Local DevLog hook.

## Configure Notion

```bash
cp .env.example .env
```

Fill the token and the Database/Data Source IDs, share both databases with the integration, and run the read-only validation:

```bash
pnpm notion:validate
```

The required property schemas are listed in [Usage](usage.md#configure-notion). Validation never changes a schema or creates a page.

## Configure Apple Calendar

```bash
pnpm run setup -- calendar list
pnpm run setup -- calendar set <calendar-identifier>
```

The first command explicitly requests full Calendar access. Local DevLog needs full access to select a named Calendar and recover an existing event by marker. It never creates, renames, or deletes a Calendar.

The bridge uses a local ad-hoc signature. Rebuilding after code changes can make macOS treat it as new code and ask for permission again. A future prebuilt binary distribution would require a Developer ID signature, Hardened Runtime, and notarization; the source release does not provide such a binary.

## Move from a checkout to the npm package

1. In the checkout, run `pnpm run setup -- list`, then `pnpm run setup -- remove <repository>` for each registered repository.
2. Run `npm install -g local-devlog-mcp`.
3. If you use Notion, copy `.env` from the checkout to `~/Library/Application Support/local-devlog-mcp/.env`.
4. If you use the Calendar, run `local-devlog-mcp setup calendar build`, then `local-devlog-mcp setup calendar list`. macOS may ask for permission again.
5. Run `local-devlog-mcp setup add <repository>` for each repository, and register `local-devlog-mcp` in your MCP client in place of the checkout path.

Drafts, events and publication records stay in the data directory and are used by both.

## Update the npm package

Run `npm install -g local-devlog-mcp@latest`. Registered hooks, the Notion `.env` and the Calendar bridge stay in place.

## Upgrade a source checkout

Remove registered repository hooks before moving or replacing the checkout, update the source, rebuild, and re-add the repositories. Existing local JSON and external Notion/Calendar records are not deleted by an upgrade.

## Testing

In a source checkout:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm test:package
pnpm audit --audit-level moderate
```

Normal tests use temporary Git repositories and mock Notion/EventKit adapters. They do not touch the user's repositories or external data. Read-only/live and write integrations are explicit opt-ins:

```bash
pnpm test:notion:integration
pnpm test:calendar:integration
# Do not run test:calendar:write without reviewing its required preview and confirmation.
```
