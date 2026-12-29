# Changelog

All notable changes to this project are documented here.

## [0.9.0] - Unreleased

### Added

- Packaging for npm with a `local-devlog-mcp` command: it starts the MCP server, and `local-devlog-mcp setup` runs the setup commands without pnpm.
- `setup calendar build` builds the optional Calendar bridge, and `setup notion` validates the Notion connection.

### Changed

- An installed package reads the Notion `.env` and keeps the Calendar bridge in the local data directory, so package updates do not delete them. A source checkout is unchanged.
- Doctor checks pnpm only in a source checkout.
- Repository registration is allowed only from a source checkout or a global npm install. The directories of npx and pnpm installs can disappear, and hooks would stop working.

## [0.8.1] - 2026-12-21

- Weekly reviews can use pending drafts and Git evidence when approved days are missing. Source warnings and separate weekly approval remain visible.

## [0.8.0] - 2026-12-21

- Added weekly retrospectives from approved daily entries with dated evidence, revisions, explicit approval and optional Notion Weekly Reports publication.

## [0.7.0] - 2026-12-21

### Added

- Optional GitHub.com history across branches and computers, with author filtering, source coverage, PR links and draft evidence.

- Preview-first `pnpm run setup -- init` guidance for timezone and Git repository registration, followed by the read-only Setup Doctor.
- A public [v0.6.0 setup feedback issue](https://github.com/Kyoungwoong/report_local_mcp/issues/1) for collecting sanitized onboarding problems.

### Security

- Updated Vite to 7.3.8 and cross-spawn to 7.1.1.

## [0.6.0] - 2026-12-03

### Added

- Read-only `pnpm run setup -- doctor` diagnostics for required tools, build artifacts, configuration, registered Git Hooks, MCP stdio connectivity, and optional Notion/Calendar readiness.
- Actionable setup guidance with failure-aware exit codes and no permission requests or external writes.

### Changed

- Migrated GitHub Actions from the retired macOS 14 image to the supported macOS 15 image.
- Pinned patched transitive MCP SDK dependencies to clear known security advisories.

## [0.5.0] - 2026-10-25

### Added

- Public clone-and-build installation documentation for Codex, Claude Code, and Claude Desktop.
- macOS GitHub Actions checks for frozen installation, types, tests, build, dependency audit, and Calendar bridge signing.
- Installation, troubleshooting, and security guidance for local data and external publication.

### Changed

- Raised the minimum Node.js version to 20.19 and pinned pnpm 10.15.0.
- Updated security-sensitive runtime and test dependencies.
- Resolved the default Notion `.env` file relative to the checkout so GUI MCP hosts do not depend on their working directory.

## [0.4.1] - 2026-10-24

- Enforced one Notion Work Log and one Calendar event per work date and timezone.
- Added cross-draft conflict detection and post-approval Git activity warnings.

## [0.4.0] - 2026-10-24

- Added the Swift EventKit bridge and independent Apple Calendar publication state.

## [0.3.0] - 2026-10-24

- Added Notion schema validation, preview, explicit publication, and retry-safe deduplication.

## [0.2.0] - 2026-10-23

- Added versioned daily drafts, MCP Apps review, and explicit approval handling.

## [0.1.0] - 2026-10-23

- Added Git repository registration, fail-open pre-push collection, remote verification, and daily activity tools.
