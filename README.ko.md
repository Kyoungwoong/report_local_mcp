# Local DevLog MCP

[![npm](https://img.shields.io/npm/v/local-devlog-mcp)](https://www.npmjs.com/package/local-devlog-mcp)
[![CI](https://github.com/Kyoungwoong/report_local_mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Kyoungwoong/report_local_mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md)

Git push 기록을 하루치 업무 일지로 만들어 주는 macOS용 MCP 서버입니다. AI 클라이언트가 초안을 쓰고, 내가 승인하면 Notion과 Apple 캘린더에 기록합니다.

승인하지 않은 내용은 발행되지 않습니다. 백그라운드에서 계속 도는 프로그램이 없고, 서버가 LLM API를 직접 부르지도 않습니다.

## 동작 방식

1. 등록한 저장소에서 push할 때마다 Git Hook이 시도를 기록합니다. push를 막는 일은 없습니다.
2. 에이전트에게 오늘 일지를 부탁하면 그 기록으로 초안을 씁니다.
3. 초안을 검토하고 승인합니다.
4. Notion, Apple 캘린더, 또는 둘 다에 발행할지 확인합니다.

주간 회고도 쓸 수 있고, 다른 컴퓨터에서 GitHub에 push한 커밋도 포함할 수 있습니다.

## 시작하기

macOS 14 이상, Node.js 20.19 이상, Git이 필요합니다.

```bash
npm install -g local-devlog-mcp
local-devlog-mcp setup init
```

`setup init`은 시간대와 등록할 저장소를 물어봅니다. `npx`나 pnpm이 아니라 npm으로 전역 설치하세요. Git Hook에는 바뀌지 않는 경로가 필요합니다.

**Claude Code**

```bash
claude mcp add --scope user local-devlog -- local-devlog-mcp
```

**Codex**

```bash
codex mcp add local-devlog -- local-devlog-mcp
```

Claude Desktop은 [Connect from Claude](docs/usage.md#connect-from-claude)(영어)를 참고하세요.

그다음 에이전트에게 이렇게 부탁하세요.

- "오늘 Git 활동으로 업무 일지를 써 줘."
- "이 초안을 승인하고 Notion에 발행해 줘."
- "이번 주 회고를 써 줘."

## Notion (선택)

Notion 통합을 만들고 Tasks와 Work Logs 데이터베이스를 공유하세요. 데이터베이스에는 [이 속성들](docs/usage.md#configure-notion)(영어)이 필요합니다. 값은 `~/Library/Application Support/local-devlog-mcp/.env`에 넣습니다.

```dotenv
NOTION_TOKEN=
NOTION_TASKS_DATABASE_ID=
NOTION_WORKLOGS_DATABASE_ID=
```

연결을 확인합니다.

```bash
local-devlog-mcp setup notion
```

## Apple 캘린더 (선택)

Xcode Command Line Tools가 필요합니다(`xcode-select --install`). 캘린더 연동 프로그램을 빌드한 뒤 캘린더를 고르세요.

```bash
local-devlog-mcp setup calendar build
local-devlog-mcp setup calendar list
local-devlog-mcp setup calendar set <calendar-identifier>
```

## 더 보기

자세한 문서는 영어로 되어 있습니다.

- [자세한 사용법](docs/usage.md): 저장소, GitHub 기록, 초안, 주간 회고, 로컬 데이터
- [설치](docs/installation.md): 소스로 빌드하기, 패키지로 옮기기, 업데이트
- [문제 해결](docs/troubleshooting.md): `local-devlog-mcp setup doctor`부터 실행하세요
- [변경 기록](CHANGELOG.md)과 [앞으로 할 일](TODO.md)(한국어)

## 개발

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## 라이선스

[MIT](LICENSE)
