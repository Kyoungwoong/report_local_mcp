# Architecture — MVP

`git push` -> `pre-push` hook (attempt only) -> local JSON -> on-demand MCP stdio -> AI client summarizes -> draft stored -> human approves -> Notion + Apple Calendar adapters.

- No always-on MCP or daemon.
- No embedded LLM API. Codex/Claude or another compatible client provides the AI.
- Pre-push cannot confirm success; verify remote refs later and mark uncertain events.
- One TypeScript package; small Swift EventKit helper for macOS Calendar.
- Store versioned JSON state under `~/Library/Application Support/local-devlog-mcp`, never inside tracked repositories.
- Per-repository hooks are fail-open. Existing or externally shared hooks paths are refused rather than overwritten or guessed at.
- A package installed by npm keeps the Notion `.env` and the Calendar bridge in that same directory; a source checkout keeps them in the checkout ([ADR-0005](decisions/0005-npm-package.md)).
- Event writes use deterministic IDs, a writer lock, and atomic file replacement.
- External writes require persisted approval and per-target idempotency records.
- Future Slack/KakaoTalk are separate delivery concerns, not part of MVP.

## Optional GitHub sources

The journal Mac reads the authenticated user's commits from explicitly registered GitHub.com repositories on demand. Each branch is resolved to a tip SHA before pagination. Completed histories are cached atomically by repository ID, account ID, tip, date and timezone. Incomplete scans report coverage separately. No remote history is written to the Hook event store.

Remote-only event IDs hash a source namespace, GitHub repository identity and SHA. Same-day matches on standard GitHub SSH/HTTPS remotes reuse the local event ID and retain its independent verification. Branch membership, PR links and commit evidence participate in the daily fingerprint. The server snapshots GitHub evidence on draft revisions so approved previews can resolve repository names even after removal. Git timestamps cannot establish device, push success or hours worked.

## Draft state
PENDING <-> REJECTED -> APPROVED -> (future: Notion SYNCED/FAILED, Calendar SYNCED/FAILED).

- One logical draft exists per work date and timezone. Edits append immutable, monotonically numbered revisions using optimistic version checks.
- The MCP client LLM writes proposed text, while the server validates that every work item links to captured Git events and records whether those sources have a current remote match.
- Approval does not create a new content version. It freezes the exact version with its timestamp, method, and source-change warnings; approved content cannot be edited.
- Native MCP form Elicitation is the preferred human boundary. Clients without it must provide a draft/version-specific phrase, whose weaker trust guarantee is retained in `approvalMethod`.
- The MCP App is a self-contained optional view over the same Tools. It has no direct storage or network access, and clients without Apps support retain full JSON/text behavior.
- Approval must be explicit from the human, not inferred from model text. No external publication is permitted merely because a Tool was invoked.

## Weekly retrospectives

[ADR-0003](decisions/0003-weekly-reviews.md) defines the Monday and timezone identity. [ADR-0004](decisions/0004-weekly-evidence.md) adds pending drafts and Git evidence for gaps with separate provenance. The MCP client summarizes, and the server verifies cited dates and versions. Each weekly report has its own approval and publication receipt. Approval and publication never trigger changes to daily records.

## Notion publication

- Database containers and Data Sources are resolved separately using the pinned `2026-03-11` Notion API. Schema validation is read-only and never repairs user databases.
- Preview binds the approved draft version, selected Next Actions, generated Work Logs, and a fingerprint. Publishing rejects a changed or unreviewed preview.
- Publication requires a second explicit Elicitation confirmation because draft approval alone does not authorize an external write.
- One Work Log is created per `workDate + timezone`. Its deterministic daily Local ID is independent of Draft ID; Tasks retain per-Draft/action IDs.
- All Work Items are grouped by Repository in the single Work Log body. A different Draft claiming an already-published daily identity returns a conflict instead of creating or updating a page.
- Before creation, the adapter queries the daily Local ID and Date property so a crash between the remote write and local persistence remains recoverable without duplication.
- `notion-publications.json` tracks each target item independently as PENDING, SYNCED, or FAILED. Retry skips synced items and retries failed or locally uncertain items.
- Detailed Work Item text is page body content; database properties retain compact searchable metadata. Tokens, diffs, and local repository paths are never published.

## Apple Calendar publication

- A signed Swift CLI app bundle is the only EventKit boundary. TypeScript sends one JSON request on stdin and receives one JSON response on stdout; diagnostics use stderr.
- macOS 14 full Calendar access is required because target selection and idempotent lookup need reads. Permission is requested only by an explicit setup or Tool input.
- Configuration stores one EventKit calendar identifier plus cached display metadata. If the identifier disappears after a full sync, the user must select it again; title matching is never guessed.
- Preview freezes the approved Draft version, all-day date/timezone, target Calendar, body, available Notion Work Log links, and fingerprint. Publishing requires a second explicit Elicitation confirmation.
- `calendar-publications.json` is independent from Notion state. A deterministic `workDate + timezone` marker in event notes permits recovery when EventKit succeeds before local persistence and blocks a different Draft from creating a second daily event.
- Deleted or moved events are surfaced as `MISSING` or `MOVED`. A later explicitly confirmed publication creates a replacement in the configured Calendar and never edits or deletes the moved event.
- New Git activity after approval is surfaced as a warning. Published content is immutable in the MVP; amendment is a future explicit workflow.
