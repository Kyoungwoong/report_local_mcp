# Troubleshooting

In a source checkout, use `pnpm run setup --` in place of `local-devlog-mcp setup`.

## Start with the setup Doctor

Run `local-devlog-mcp setup doctor`. It verifies the installation, stdio `ping`, registered Repository Hooks, and configured integrations without changing them. Follow its **Next actions** in order. A failed Doctor exits with status 1; optional unconfigured integrations are skipped.

## The MCP server appears to hang

That is normal when `node dist/index.js` is run directly: a stdio server waits for an MCP client on stdin and must not print diagnostics to stdout. Use the client's MCP status screen or call `ping` instead.

## The client cannot start Node

GUI clients often have a smaller PATH than Terminal. Run `command -v node` and use that absolute path in the MCP configuration. Then fully restart the client.

## Notion configuration is missing

Create `.env` in `~/Library/Application Support/local-devlog-mcp/`, or beside `package.json` in a source checkout. Confirm all names match [Usage](usage.md#configure-notion), then run `local-devlog-mcp setup notion`. The command reports authentication, object, and schema errors without printing the token.

## Notion schema validation fails

Local DevLog never repairs a schema. Compare the reported property names/types with [Usage](usage.md#configure-notion), update the database manually in Notion, and validate again. Database IDs and Data Source IDs are different values in the current API.

## Calendar permission is denied or not requested

Run `local-devlog-mcp setup calendar list` in Terminal. If permission was previously denied, enable **Local DevLog Calendar Bridge** (or the terminal/MCP host associated by macOS) under **System Settings → Privacy & Security → Calendars**, then retry. Rebuilding an ad-hoc signed bridge after a code change may require permission again.

## The selected Calendar disappeared

Run `local-devlog-mcp setup calendar list` and select an exact writable identifier again. Local DevLog does not guess by Calendar title and does not move or delete existing events.

## Repository setup refuses an existing hook

This is intentional. Local DevLog will not overwrite or automatically chain an arbitrary `pre-push` hook because stdin and exit behavior may change. Keep the existing hook and chain Local DevLog manually only if you understand both scripts, or explicitly replace it yourself before registration.

## Push succeeds but no event is recorded

Run `local-devlog-mcp setup list` and inspect the registered repository and hook paths. If Node or the installed package moved, remove and re-add the repository. Collector failures are fail-open and appear on stderr so telemetry never blocks a push.

## An event says UNKNOWN or REMOTE_MISMATCH

A pre-push hook records an attempt before Git knows whether the push will succeed. `REMOTE_MATCH` only means the requested ref currently agrees with the remote; it does not prove that a particular push command succeeded. Network errors, later pushes, deletions, and force pushes can produce uncertain results.

## Approval or publication asks for an exact phrase

The client does not support native MCP form Elicitation. Review the exact draft/version or publication preview before entering the phrase yourself. A model can reproduce fallback text, so this path has a weaker human-presence guarantee than native Elicitation.

## Duplicate publication is blocked

One Notion Work Log and one Calendar event are allowed for each `workDate + timezone`. Repeating the same publication is idempotent. A different approved Draft for an already published day returns a conflict and never overwrites the existing record.

## Resetting test data

Use `LOCAL_DEVLOG_DATA_DIR` with a dedicated temporary directory for testing. Do not point tests at `~/Library/Application Support/local-devlog-mcp` unless you intend to use real local state. Live Notion and Calendar integration tests are opt-in and are skipped by the normal test command.

## Reporting a problem

Sanitized installation and Doctor feedback is welcome in [GitHub issue #1](https://github.com/Kyoungwoong/report_local_mcp/issues/1). Never post tokens, `.env` contents, private repository URLs, or local activity data.
