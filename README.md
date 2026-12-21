# Local DevLog MCP

Local DevLog MCP is a macOS-first, single-user MCP server that turns Git push attempts from multiple repositories into one reviewable daily development log. The MCP client supplies the AI; this project does not call an external LLM API or run a background daemon.

**Source version v0.8.1.** The implemented workflow is Git collection → AI-proposed Daily Draft → explicit approval → one Notion Work Log and one Apple Calendar all-day event per work date and timezone.

## How it works

```text
git push
  → fail-open pre-push hook (attempt signal only)
  → local atomic JSON storage
  → on-demand stdio MCP server
  → client LLM proposes one Daily Draft
  → user reviews and approves an exact version
  → separately confirmed Notion and/or Calendar publication
```

Push collection works while the MCP server is stopped. A captured event is never presented as proof that a push succeeded: later remote verification returns `REMOTE_MATCH`, `REMOTE_MISMATCH`, or `UNKNOWN`.

## Features

- Multiple Git repositories with safe, idempotent registration and removal.
- Existing `pre-push` hook protection and fail-open collection.
- Credential-redacted push-attempt metadata, deterministic IDs, writer locks, and atomic JSON replacement.
- Date and timezone-based Git activity queries with remote-state verification.
- Versioned Daily Drafts with optimistic edits, immutable approved versions, MCP Apps review UI, and Elicitation-first approval.
- Read-only Notion authentication/schema validation and retry-safe publication.
- One Repository-grouped Notion Work Log per `workDate + timezone`; selected Next Actions become individual Tasks.
- Swift EventKit bridge for one all-day Apple Calendar event per daily identity.
- Independent Notion and Calendar states, duplicate prevention, and partial-failure recovery.

Not implemented: Slack, KakaoTalk, a web UI, multi-user support, a background daemon, or embedded LLM calls.

## Requirements

- macOS 14 or newer
- Node.js 20.19 or newer
- pnpm 10.15.0
- Git
- Xcode Command Line Tools
- A stdio MCP client such as Codex, Claude Code, or Claude Desktop
- Optional: a Notion integration and writable Tasks/Work Logs databases

## Install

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

The build produces `dist/index.js`, the self-contained MCP App, and an ad-hoc signed Calendar bridge. See [Installation](docs/installation.md) for the clean-install and upgrade checklist.

## Diagnose an installation

Run the read-only Doctor after building or whenever setup stops working:

```bash
pnpm run setup -- doctor
```

Doctor checks the supported macOS, Node.js, pnpm, Git, Xcode tools, built server and Calendar bridge, local configuration, registered repositories and managed Hooks, stdio `ping`, and configured Notion/Calendar connections. It never installs software, changes configuration or Hooks, requests Calendar permission, or writes to Notion or Calendar.

`FAIL` results make the command exit with status 1. Optional integrations that are not configured are `SKIP`; configured integration problems and non-core tool differences are `WARN` and keep exit status 0. Follow the deduplicated **Next actions** printed at the end.

## Guided local setup

Run the guided setup assistant to preview local changes before applying them:

```bash
pnpm run setup -- init
```

It prompts for an IANA timezone and any Git repositories to register, validates them without writing, shows the exact local changes, and applies them only after confirmation. It then runs the read-only Doctor. The assistant never asks for Notion secrets, requests Calendar permission, or publishes external records; those integrations remain separate explicit steps.

## Connect from Codex

Use absolute paths. `command -v node` prints the Node executable and `pwd` prints the checkout path.

```bash
codex mcp add local-devlog -- /absolute/path/to/node /absolute/path/to/report_local_mcp/dist/index.js
codex mcp list
```

Codex CLI and the Codex IDE extension share MCP configuration. In the TUI, run `/mcp`, then ask Codex to call `ping`; a healthy server returns `pong`. A project-scoped alternative is `.codex/config.toml`:

```toml
[mcp_servers.local-devlog]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/report_local_mcp/dist/index.js"]
cwd = "/absolute/path/to/report_local_mcp"
```

ChatGPT web/desktop does not read local Codex MCP configuration. See the current [Codex MCP documentation](https://developers.openai.com/codex/extend/mcp).

## Connect from Claude

Claude Code:

```bash
claude mcp add --scope user local-devlog -- /absolute/path/to/node /absolute/path/to/report_local_mcp/dist/index.js
claude mcp list
```

Run `/mcp` inside Claude Code to inspect the connection and tools.

For a source checkout in Claude Desktop, edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "local-devlog": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/path/to/report_local_mcp/dist/index.js"
      ]
    }
  }
}
```

Fully quit and reopen Claude Desktop, then inspect Local MCP servers/Connectors and call `ping`. Anthropic recommends packaged desktop extensions for one-click distribution; v0.8.1 is a clone-and-build source release, not an `.mcpb` package.

MCP Apps and native form Elicitation depend on host support. Every Tool still returns structured JSON and text fallback when the UI is unavailable.

## Register Git repositories

Build first because installed hooks use absolute paths to Node and `dist/git/hook-runner.js`:

```bash
pnpm run setup -- init
pnpm run setup -- add /absolute/path/to/repository-one /absolute/path/to/repository-two
pnpm run setup -- list
pnpm run setup -- timezone Asia/Seoul
pnpm run setup -- remove /absolute/path/to/repository-one
```

Use `pnpm run setup`, including `run`: pnpm 10 reserves `pnpm setup` for pnpm itself.

Use `init` for guided first-time setup or the individual commands for scripting and later changes. Setup validates each Git repository and prevents duplicate registration. It respects repository-local `core.hooksPath`, refuses external/shared hook paths, and refuses to overwrite an existing `pre-push`. Removal verifies the exact installed hook hash and never deletes a modified or third-party hook. Moving this checkout or changing the Node executable requires removing and re-adding registered repositories.

## Include work from other computers

Register a GitHub.com repository on the Mac that writes your journal. No checkout or Hook is needed on that Mac for remote history. Other computers only need to push their commits to GitHub.

```bash
gh auth login --hostname github.com
pnpm run setup -- github add OWNER/REPO
pnpm run setup -- list
```

Skip login if already authenticated. Ensure the MCP host can find `gh`. For narrower access, set a fine-grained token in the MCP process environment using the repository-specific variable printed by `github add`, or `LOCAL_DEVLOG_GITHUB_TOKEN` for all registered sources. Precedence is repository variable, shared variable, then GitHub CLI. Grant Contents read access and optionally Pull requests read access on selected repositories. Only GET requests are sent to api.github.com. Registration saves the name locally and checks access on the next activity query.

Ask your client to call `get_daily_activity` for a date and report `githubCoverage` before drafting. It checks every current branch and includes commits whose GitHub author ID matches the authenticated account. Unlinked authors, unpublished work and commits unreachable after deletion or force pushes can be missed. No computer identity is inferred.

- `REMOTE_COMMIT` uses the Git committer timestamp in the journal timezone. A branch lists where the commit is reachable today. PR links are optional context.
- `LOCAL_PUSH_ATTEMPT` uses Hook time. Matching GitHub evidence is attached within the same day. A commit made yesterday and pushed today can appear on both dates for different reasons.
- `PARTIAL` or `UNKNOWN` means coverage is incomplete. Check permissions, rate limits and network access, then retry. A query budgets 25 seconds across repositories and 150 requests per repository. Large histories may need repeated queries. PR lookup warnings alone do not invalidate commit coverage.

Use `pnpm run setup -- github remove OWNER/REPO` to stop future queries. Local `github-cache/` stores filtered commit summaries by account, repository, head and day. Entries are reused for five minutes and may remain on disk until manually removed. Drafts retain their evidence. Treat private commit titles and branch names as data shared with your MCP client.

For an optional read-only check, run `RUN_GITHUB_INTEGRATION=1 GITHUB_TEST_REPOSITORY=OWNER/REPO GITHUB_TEST_DATE=YYYY-MM-DD pnpm vitest run tests/github.test.ts` with real values.

## Configure Notion

Create a Notion internal integration, share the Tasks and Work Logs databases with it, and copy the example:

```bash
cp .env.example .env
```

```dotenv
NOTION_TOKEN=
NOTION_TASKS_DATABASE_ID=
NOTION_TASKS_DATA_SOURCE_ID=
NOTION_WORKLOGS_DATABASE_ID=
NOTION_WORKLOGS_DATA_SOURCE_ID=
```

Database IDs identify the parent containers; Data Source IDs identify the query/create targets in the current Notion API. Providing both is recommended. The loader also accepts one usable ID per target and reports legacy Database fields that contain Data Source IDs.

Required Tasks properties:

| Property | Type | Required option |
| --- | --- | --- |
| Name | title | — |
| Due Date | date | — |
| Local Id | rich_text | — |
| Status | select | TODO |
| Priority | select | MEDIUM |

Required Work Logs properties:

| Property | Type |
| --- | --- |
| Name | title |
| Date | date |
| Repository | url |
| Summary | rich_text |
| Local ID | rich_text |

Validate without writing:

```bash
pnpm notion:validate
```

The API version is pinned to `2026-03-11`. Validation never edits a schema or creates a page.

## Configure Apple Calendar

```bash
pnpm build
pnpm run setup -- calendar list
pnpm run setup -- calendar set <calendar-identifier>
```

`calendar list` is the explicit full-access permission request. Select only an existing writable Calendar; Local DevLog never creates, renames, or deletes a Calendar. If denied, enable access under **System Settings → Privacy & Security → Calendars** and retry.

The bridge is built from source and ad-hoc signed. Its Info.plist contains `NSCalendarsFullAccessUsageDescription`, and it targets macOS 14. Rebuilding after a code change may require permission again because an ad-hoc code identity is tied to that build. See [Installation](docs/installation.md) for signing and future notarized-binary requirements.

## Daily development log workflow

1. Ask the MCP client to call `get_daily_activity` for a real local date and summarize only the returned Git evidence.
2. Save the proposal with `save_daily_draft`, including its `sourceFingerprint` and source event IDs. Saving does not approve anything.
3. Review with `get_daily_draft` or `list_daily_drafts`; edit with `update_daily_draft` and the current `expectedVersion`.
4. Explicitly approve one `draftId` and `version` through `approve_daily_draft`.
5. Preview and separately authorize either external target.

Approved drafts are immutable. New Git activity after approval produces `sourceChangedAfterApproval`; v0.8.1 does not automatically amend already published records.

### Publish to Notion

1. Call `preview_notion_publication` with the approved version and zero-based `selectedNextActionIndexes`.
2. Review the single Work Log, selected Tasks, Local IDs, and `previewFingerprint`.
3. Explicitly confirm `publish_to_notion` with the same selection and fingerprint.
4. Check `get_notion_publication_status` and retry only failed items when necessary.

All Work Items are grouped by Repository in one Work Log body. Only selected Next Actions become Tasks. Approval alone never publishes.

### Publish to Apple Calendar

1. Optionally call `validate_calendar_connection` with `requestPermission: false`.
2. Call `preview_calendar_publication` for the exact approved version.
3. Review the Calendar, all-day date, body, Notion links, and `previewFingerprint`.
4. Explicitly confirm `publish_to_calendar` with the same fingerprint.
5. Check `get_calendar_publication_status`.

The event uses the Draft's IANA timezone and never treats Git timestamps as work hours. Notion and Calendar publication states are independent.

## Duplicate prevention

The daily identity is `workDate + timezone`, not the Draft ID. A day can have:

- one Notion Work Log containing every Repository's approved Work Items;
- one Apple Calendar all-day event;
- any explicitly selected Next Action Tasks.

Retrying the same Draft adopts or skips existing records. A different Draft for an already published daily identity returns `DAILY_PUBLICATION_CONFLICT`; Local DevLog never silently overwrites or deletes the existing record.

## Weekly retrospectives

Ask your MCP client: “이번 주 일지와 일지가 없는 날의 Git 기록을 구분해서 프로젝트별 성과, 기술적 고민과 해결 과정, 설계 근거, 미완료 작업, 다음 주 계획과 면접 사례를 정리해 줘. 근거 날짜를 적고 초안으로 저장해 줘.”

1. Call `get_weekly_review` with any `date` in the Monday–Sunday week. The configured timezone is the default. Prefer approved daily entries. Pending drafts are labeled `PENDING`. For days through today without either, `GIT` evidence comes from local attempts and configured GitHub repositories. Rejected text is excluded. `missingDates` has no usable evidence and `unknownDates` flags gaps with incomplete GitHub coverage. Do not infer inactivity or task completion.
2. The client model writes the seven sections from the returned evidence. Call `save_weekly_review` with date, timezone, sourceFingerprint, expectedVersion (0 for creation, current version for edits) and content. Each section is an array of `{"text":"…","dates":["2026-12-21"]}`. Use empty arrays for unsupported claims. The keys are `achievements`, `projects`, `problems`, `decisions`, `unfinished`, `nextWeek`, and `interview`. The server verifies cited dates. Review the claims yourself.
3. Inspect the Markdown and source warnings. Call `approve_weekly_review` with date, timezone, id and version after explicit approval. Refresh and revise if weekly evidence changed. An approved week is immutable even if another day is approved later.
4. Optionally share a dedicated **Weekly Reports** data source with the Notion integration. Set `NOTION_TOKEN` and `NOTION_WEEKLY_REPORTS_DATA_SOURCE_ID` in the environment or .env. Required properties are **Name** (title), **Week Start** (date), and **Local ID** (rich text). Preview checks these properties without modifying the schema.
5. Call `preview_weekly_notion_publication` with the same identity. Review the destination and full page. After separate consent, pass the identity and previewFingerprint to `publish_weekly_to_notion`. Clients without form elicitation must ask the user to type the exact returned phrase for each action. This fallback cannot verify human presence.

Weekly revisions and publication receipts live under `weekly/` in the local data directory. If a write response was lost, preview again to locate the page by Local ID. If the status remains UNCERTAIN, inspect Notion before reconciling the receipt. The server blocks another create while the outcome is unknown.

See the [development TODO](TODO.md) for upcoming work.

## Security and local data

The default data directory is:

```text
~/Library/Application Support/local-devlog-mcp/
```

It contains `config.json`, `events.json`, `drafts.json`, `notion-publications.json`, and `calendar-publications.json`. `LOCAL_DEVLOG_DATA_DIR` overrides this location for isolated tests. Files are written with restrictive permissions and atomic replacement; no Git diffs are stored.

The Notion token remains in the ignored `.env` file or process environment. Remote URLs and commit subjects are redacted for common credentials before persistence. stdio stdout is reserved for MCP protocol messages; diagnostics use stderr.

MCP Tools validate input with Zod and external writes require a persisted approved Draft, exact version, matching preview fingerprint, and a second confirmation. Native Elicitation is the strongest supported boundary. On clients without it, the exact-phrase fallback cannot prove human presence because an AI client can reproduce text; review the stored `approvalMethod` and enter publication confirmations yourself.

## Testing

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm audit --audit-level moderate
```

Normal tests use temporary Git repositories and mock Notion/EventKit adapters. They do not touch the user's repositories or external data. Read-only/live and write integrations are explicit opt-ins:

```bash
pnpm test:notion:integration
pnpm test:calendar:integration
# Do not run test:calendar:write without reviewing its required preview and confirmation.
```

## FAQ

- **Why is a successful `git push` not marked as proven?** The hook runs before Git knows the outcome. Later remote equality is evidence about current ref state, not proof of which command changed it.
- **Why did setup reject my hook?** Automatic chaining could change stdin and exit behavior, so existing hooks are protected.
- **Why is the MCP command silent?** A stdio server waits for a client; silence is expected.
- **Why did Calendar permission appear again?** The locally ad-hoc signed bridge changed after rebuilding.
- **Can the project update an already published day?** Not in v0.8.1; use a future explicit amendment workflow.
- **Where are detailed fixes?** See [Troubleshooting](docs/troubleshooting.md).

## Project status and license

See [Architecture](docs/architecture.md), [Roadmap](docs/roadmap.md), and [Changelog](CHANGELOG.md). Sanitized installation and Doctor feedback is welcome in [GitHub issue #1](https://github.com/Kyoungwoong/report_local_mcp/issues/1); never post tokens, `.env` contents, private repository URLs, or local activity data. Slack and KakaoTalk remain future ideas only.

Licensed under the MIT License; see [LICENSE](LICENSE).
