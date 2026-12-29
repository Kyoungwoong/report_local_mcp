# Two-week roadmap

- Days 1–2: scaffold, config validation, tests, MCP client smoke test.
- Days 3–4: Git hook installer/uninstaller, append-only attempt collection, remote verification, test fixtures.
- Days 5–6: `get_daily_activity` and `get_pending_tasks` MCP tools; redact sensitive data.
- Day 7: draft save/read/edit/approval; enforce human approval.
- Days 8–9: Notion Tasks and Work Logs adapter, schema setup guide, idempotency.
- Days 10–11: Swift EventKit bridge, dedicated calendar, permissions, all-day summary events.
- Day 12: partial-failure recovery and duplicate protection.
- Days 13–14: clean macOS install test, README, demo, GitHub release.

## Acceptance
Clone, configure, register 2 repositories, collect push attempts without a daemon, ask MCP client to draft a daily log, review/approve, publish once to Notion and Calendar, safely retry without duplicates.

## Cut line
If calendar permissions delay delivery, release Notion-first beta and label Calendar incomplete. Do not misrepresent readiness.

## Current implementation

- Milestone 0: TypeScript build and stdio MCP connectivity complete.
- Milestone 1: repository registration, fail-open pre-push collection, remote verification, and daily activity complete.
- Milestone 2: versioned daily drafts, MCP Apps review UI, Elicitation-first approval, and fallback audit trail complete.
- Milestone 3: Notion authentication/schema validation, Tasks and Work Logs publication, Local ID deduplication, and per-item retry complete.
- Milestone 4: Swift EventKit bridge, explicit Calendar publication, duplicate recovery, and independent Notion/Calendar state implemented. Live Calendar write verification remains opt-in and must be explicitly approved.
- Milestone 4.1: one Work Log and one Calendar event per `workDate + timezone`, cross-Draft conflict detection, and post-approval activity warnings implemented.
- Milestone 5: v0.5.0 source-release documentation, clean-install validation, dependency security review, and macOS CI implemented. Live external writes remain explicit opt-in checks.
- Milestone 6 (v0.6.0): read-only setup Doctor for toolchain, build, configuration, Hook, stdio, Notion, and Calendar diagnostics implemented.
- Milestone 7 (v0.7.0): preview-first guided timezone and repository setup implemented; Notion secrets, Calendar permission, and external publication remain separate explicit steps. Public onboarding feedback collection is ongoing.
- Milestone 8 (v0.7.0): opt-in GitHub.com commit collection across current branches, merged with local daily evidence. Live verification is opt-in.
- Milestone 9 (v0.8.0): weekly reviews from approved daily entries, versioned approval and optional Notion publication. Live Weekly Reports verification is pending. See [TODO](../TODO.md).
- Milestone 10 (v0.9.0): npm package with an optional locally built Calendar bridge, published as `local-devlog-mcp`. See [ADR-0005](decisions/0005-npm-package.md).
- v0.8.1 adds weekly evidence from pending drafts and Git activity for missing days.
