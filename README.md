# Phantom MCP

Phantom MCP lets your coding agent answer questions about Phantom: its System One model, the tier router and its score, how one request travels from your agent to your provider, what each routing reason means, the Phantom CLI, the API the CLI calls, and where your keys and data go.

The server reads Markdown that ships with it. It makes no network calls, needs no key and saves nothing.

## Add it to Claude Code with the plugin

Run these commands:

```sh
claude plugin marketplace add connortessaro/phantom-mcp
claude plugin install phantom@phantom
claude mcp list
```

`claude mcp list` shows `plugin:phantom:phantom` as connected. Inside a Claude Code session, `/plugin marketplace add connortessaro/phantom-mcp` and `/plugin install phantom@phantom` do the same.

## Add it to any other agent

You need Node.js 24 or later. Add a stdio MCP server named `phantom` with the command `npx` and the arguments `-y github:connortessaro/phantom-mcp`. In an agent that reads an `mcpServers` JSON file, the entry is:

```json
{
  "mcpServers": {
    "phantom": {
      "command": "npx",
      "args": ["-y", "github:connortessaro/phantom-mcp"]
    }
  }
}
```

The first start downloads the server from GitHub, so it takes a few seconds longer.

## Tools

Both tools only read.

| Tool | What it does |
| --- | --- |
| `phantom_list_topics` | Lists each topic's id, title and one-line summary |
| `phantom_read_topic` | Returns one topic as Markdown |

## Topics

| Topic | What it covers |
| --- | --- |
| `overview` | What Phantom is, its parts, what you need and where the source lives |
| `router` | The tier router: signals, score, sensitivity presets, overrides and the Frontier hold |
| `request-flow` | One request from your agent to your provider, and every reason code |
| `cli` | Installing `phantom`, the workspace, commands, accounts and environment variables |
| `api` | The routes the CLI calls on Phantom AI, and the routes Phantom retired |
| `privacy` | Where keys live, what Phantom AI sees, the local request log and Improve AI model |

The topics live in [`topics/`](topics/).

## Develop

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

`npx` runs the committed `dist/` without building it, so commit the rebuilt `dist/` with every change to `src/`. A test fails when `dist/` differs from a fresh build.

When the router, the CLI or Phantom AI's API changes, update the matching file in `topics/`. Write only what Phantom already publishes: the open repositories, the site and the CLI's own help.

Apache-2.0 licensed.
