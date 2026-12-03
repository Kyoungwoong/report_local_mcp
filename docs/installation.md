# Installation

Local DevLog MCP is a source-based macOS application. Clone it once, build it locally, and point an MCP client at the generated stdio server.

## Requirements

- macOS 14 or newer
- Node.js 20.19 or newer
- pnpm 10.15.0
- Git
- Xcode Command Line Tools (`xcode-select --install`)
- Codex, Claude Code, Claude Desktop, or another stdio MCP client

## Clean installation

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

On the development branch after v0.6.0, run:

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

Use those values in the Codex or Claude examples in the README. GUI applications may not inherit the PATH configured by a shell, so an absolute Node path is the safest choice.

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

The required property schemas are listed in the README. Validation never changes a schema or creates a page.

## Configure Apple Calendar

```bash
pnpm run setup -- calendar list
pnpm run setup -- calendar set <calendar-identifier>
```

The first command explicitly requests full Calendar access. Local DevLog needs full access to select a named Calendar and recover an existing event by marker. It never creates, renames, or deletes a Calendar.

The bridge uses a local ad-hoc signature. Rebuilding after code changes can make macOS treat it as new code and ask for permission again. A future prebuilt binary distribution would require a Developer ID signature, Hardened Runtime, and notarization; the source release does not provide such a binary.

## Upgrade

Remove registered repository hooks before moving or replacing the checkout, update the source, rebuild, and re-add the repositories. Existing local JSON and external Notion/Calendar records are not deleted by an upgrade.
