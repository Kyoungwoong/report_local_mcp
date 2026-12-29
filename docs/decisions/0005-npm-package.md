# ADR-0005 — Distribute the server as an npm package

Accepted on 2026-12-29.

## Context

Installing requires cloning the repository, a pinned pnpm, and a build with Xcode Command Line Tools. The checkout also holds state that an npm update would delete: the Notion `.env` and the built Calendar bridge. Installed Git hooks store the absolute path of `dist/git/hook-runner.js`, so that path has to stay stable.

## Alternatives

- **Keep source-only releases.** No work, but every user needs a build toolchain even when they never use the Calendar.
- **`npx` as the main path.** Good for a server alone. The npx cache directory changes and can be removed, which would silently stop push collection because hooks are fail-open.
- **Ship a prebuilt Calendar bridge.** The easiest install, but distribution needs a Developer ID signature, Hardened Runtime and notarization.
- **An `.mcpb` desktop extension.** One-click for Claude Desktop only, and it does not provide the setup command that manages hooks.

## Decision

- Publish `local-devlog-mcp` for macOS and document `npm install -g`. The global package directory keeps its path across npm updates.
- Provide one command. `local-devlog-mcp` starts the stdio server and `local-devlog-mcp setup …` runs the existing setup commands. `dist/index.js` stays a valid server entry for existing registrations.
- Support global installs by npm only. Refuse to register repositories unless the package is under `<prefix>/lib/node_modules`. The real paths of npx, pnpm and project-local installs can change or disappear.
- Treat a package root directly under `node_modules` as an installed package. There, read the Notion `.env` from the data directory and keep the Calendar bridge in its `native/` folder. A source checkout keeps its current locations and behavior.
- Leave the Calendar bridge out of the package and ship its Swift source. `setup calendar build` compiles and ad-hoc signs it on the user's Mac, so the Calendar stays optional.

## Consequences

Git collection, drafts and Notion work without pnpm or Xcode. The Calendar still needs Xcode Command Line Tools and one extra command. The bridge survives package updates, so macOS permission is kept until the user rebuilds it, and a release that changes the bridge has to ask for a rebuild. Switching a repository from a checkout to the package requires removing and re-adding it. A change of the Node executable still requires that too.

Revisit if a notarized bridge becomes available, or if an `.mcpb` package is added.
