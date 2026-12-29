# Local DevLog MCP

[![npm](https://img.shields.io/npm/v/local-devlog-mcp)](https://www.npmjs.com/package/local-devlog-mcp)
[![CI](https://github.com/Kyoungwoong/report_local_mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Kyoungwoong/report_local_mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[한국어](README.ko.md)

A macOS MCP server that turns your Git pushes into a daily work log. Your AI client writes the draft, you approve it, and it goes to Notion and Apple Calendar.

Nothing is published without your approval. There is no background process, and the server never calls an LLM API itself.

## How it works

1. A Git hook records each push attempt from the repositories you register. It never blocks a push.
2. You ask your agent for today's log, and it writes a draft from those records.
3. You review and approve the draft.
4. You confirm where to publish it: Notion, Apple Calendar, or both.

It can also write a weekly review, and include commits pushed to GitHub from other computers.

## Getting started

You need macOS 14 or later, Node.js 20.19 or later, and Git.

```bash
npm install -g local-devlog-mcp
local-devlog-mcp setup init
```

`setup init` asks for your timezone and the repositories to register. Install with npm globally, not with `npx` or pnpm: Git hooks need a path that stays in place.

**Claude Code**

```bash
claude mcp add --scope user local-devlog -- local-devlog-mcp
```

**Codex**

```bash
codex mcp add local-devlog -- local-devlog-mcp
```

For Claude Desktop, see [Connect from Claude](docs/usage.md#connect-from-claude).

## Example

Say you pushed to two repositories today, `shop-api` and `shop-web`.

**1. Ask for a draft**

> Write today's work log from my Git pushes. Group it by repository, and add what I should do next.

**2. Change what you want, then approve it**

> Leave out the test commit, and approve the draft.

**3. Publish it**

> Publish it to Notion and Apple Calendar.

The agent shows a preview and asks you to confirm before it publishes. The calendar gets one all-day event. Here is part of it. The server writes the headings in Korean; the rest is in the language of your draft.

```text
개발 일지 | 2026-12-29

하루 작업 요약
Made payments retry after a timeout, and added the order status to the order page.

Repository별 작업 내용
- shop-api · Retry payment timeouts
  Retries a timed-out payment request.
- shop-web · Show order status
  The order page now shows the current status.

다음 작업 목록
- Add the order status to the order list
```

More prompts to try:

| Goal | Prompt |
|---|---|
| Check your pushes | "What did I push yesterday, and is it on the remote now?" |
| Weekly review | "Write a review of this week, and mark the days that have no approved log." |
| Other computers | "Include the commits I pushed to GitHub from my other computer." ([setup](docs/usage.md#include-work-from-other-computers)) |

## Notion (optional)

Create a Notion integration and share your Tasks and Work Logs databases with it. The databases need [these properties](docs/usage.md#configure-notion). Put the values in `~/Library/Application Support/local-devlog-mcp/.env`:

```dotenv
NOTION_TOKEN=
NOTION_TASKS_DATABASE_ID=
NOTION_WORKLOGS_DATABASE_ID=
```

Check the connection:

```bash
local-devlog-mcp setup notion
```

## Apple Calendar (optional)

This needs Xcode Command Line Tools (`xcode-select --install`). Build the Calendar bridge, then choose a calendar:

```bash
local-devlog-mcp setup calendar build
local-devlog-mcp setup calendar list
local-devlog-mcp setup calendar set <calendar-identifier>
```

## More

- [Usage in detail](docs/usage.md): repositories, GitHub history, drafts, weekly reviews and local data
- [Installation](docs/installation.md): build from source, move to the package, and update
- [Troubleshooting](docs/troubleshooting.md), starting with `local-devlog-mcp setup doctor`
- [Changelog](CHANGELOG.md) and [planned work](TODO.md) (in Korean)

## Development

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## License

[MIT](LICENSE)
