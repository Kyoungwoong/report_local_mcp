# Codex instructions — Local DevLog MCP

Read `RULES.md`, `docs/architecture.md`, and `docs/roadmap.md` before editing. Consult the relevant `.agents/skills/*/SKILL.md` when working in that area.

## Goal
Ship a usable, macOS-first, single-user, open-source MVP in 14 focused development days. Multiple repositories; Git `pre-push` attempt signals; AI client summarizes a day; explicit user approval; Notion Tasks/Work Logs and Apple Calendar output. Slack/KakaoTalk are **future only**.

## Non-negotiable
- Never call a pre-push event a confirmed successful push. Validate remote state and surface uncertainty.
- Do not run a background daemon or call an LLM API in the MVP. The MCP client provides the model.
- No Notion/Calendar writes without a persisted, explicitly approved draft; MCP tool calls are not approval by themselves.
- Never overwrite existing Git hooks without permission. Preserve hook chains and uninstall safely.
- No secrets in source, logs, Git diffs forwarded to models, or tests.
- `stdio` MCP protocol: stdout is protocol only; diagnostics go to stderr.
- Do not implement Slack/KakaoTalk, a web UI, multi-user support, or an extensible plugin framework.
- Add tests for each feature, especially failed pushes, duplicate publication, malformed config, and approval checks.
- At the end of each milestone report changes, commands run, test results, risks, and next step.

## Workflow
Implement one milestone at a time. Explain the smallest plan before coding. Prefer simple modules over premature abstractions. Do not claim an integration works until validated on macOS with required permissions.

## Required development records

For every feature, fix, refactor, dependency change, release or workflow change, create or update a task entry in `docs/devlog/YYYY-MM-DD.md` using the work date in Asia/Seoul. Append distinct tasks under separate headings. Continue an existing entry for the same task and link earlier entries when work spans days. Read-only questions and status checks need no entry.

1. **Before coding** record the problem, intended outcome and acceptance criteria.
2. **During implementation** explain how the change works, why this approach was chosen, and which components or interfaces changed. For each issue, capture the symptom, reproduction or evidence, confirmed cause, attempted fixes and outcome. Label hypotheses and unresolved questions. If no issue occurred, say so briefly.
3. **Before handoff or commit** record verification commands, observed results, skipped checks, remaining risks and the next action. Link relevant ADRs, issues, commits or CI runs when available. Include the record with the change and link it in the handoff. Never invent results or require a new commit solely to reference its own hash.

For durable decisions about data models, collection, approval, security, external services or architecture, add the next numbered `docs/decisions/NNNN-short-title.md`. Include date, status, context, alternatives and tradeoffs, decision, consequences and when to revisit. Link the ADR from the task entry. Supersede an accepted decision with a linked new ADR and preserve the original rationale.

Keep entries concise and safe for a public repository. Omit credentials, private repository names, personal paths, raw logs, diffs and user activity. Use [the v0.7.0 entry](docs/devlog/2026-12-21.md) as a format example.
