# PHANTOM MCP

Compare routing presets locally, then ask your coding agent why your requests went to Frontier. PHANTOM MCP runs the public Rust router in WebAssembly. Simulations need no account, provider key or inference calls.

Try asking “What happens after a build runs out of memory? Compare all three presets.” With local history enabled, try “How many of my last 300 requests stayed on Frontier because of a hold?”

## Add it to Claude Code with the plugin

Run these commands:

```sh
claude plugin marketplace add connortessaro/phantom-mcp
claude plugin install phantom@phantom
claude mcp list
```

`claude mcp list` shows `plugin:phantom:phantom` as connected. Inside a Claude Code session, `/plugin marketplace add connortessaro/phantom-mcp` and `/plugin install phantom@phantom` do the same.

## Add it to any other agent

You need Node.js 24 or later. Add a stdio MCP server named `phantom` with the command `npx` and the arguments `-y github:connortessaro/phantom-mcp#v2.1.0`. In an agent that reads an `mcpServers` JSON file, the entry is:

```json
{
  "mcpServers": {
    "phantom": {
      "command": "npx",
      "args": ["-y", "github:connortessaro/phantom-mcp#v2.1.0"]
    }
  }
}
```

For reproducible installs, use `github:connortessaro/phantom-mcp#v2.1.0` as the package argument. The first start downloads the server from GitHub, so it takes a few seconds longer.

## Tools

All tools are read-only. The server makes no network calls. Your agent may send tool results to its model provider.

| Tool | What it does |
| --- | --- |
| `phantom_list_topics` | Lists each topic's id, title and one-line summary |
| `phantom_read_topic` | Returns one topic as Markdown |
| `simulate_routing` | Compares synthetic tool sequences across all three presets. Returns each tier, reason, hold and available signals |
| `explain_algorithm` | Gives the scoring math, preset settings and exact router revision |
| `search_knowledge` | Finds matching passages in the guides |
| `explain_routing` | Explains the last 1–30 decisions in your local CLI log |
| `analyze_workload` | Counts Frontier calls, holds, failures, latency and measured tokens over up to 10,000 requests |

### Local history

The last two tools are off by default. To enable them, add `"env": {"PHANTOM_MCP_HISTORY": "1"}` beside `"args"` in your server configuration and restart the server. The server reads only the current and previous request logs under `~/.config/phantom/local` or your configured `PHANTOM_STATE_DIR/local`. It returns numeric usage, timing, routing reasons and preset details. It excludes prompts, responses, identifiers, account names, keys and model names.

A log can show that a hold kept a request on Frontier. It cannot tell you what another preset would have done on that exact history. Simulations use synthetic steps. The router score measures signal strength, not the probability of success.

## Topics

| Topic | What it covers |
| --- | --- |
| `overview` | What PHANTOM is, its parts, what you need and where the source lives |
| `router` | The tier router: signals, score, sensitivity presets, overrides and the Frontier hold |
| `request-flow` | One request from your agent to your provider, and every reason code |
| `cli` | Installing `phantom`, the workspace, commands, accounts and environment variables |
| `api` | The routes the CLI calls on PHANTOM, and the routes PHANTOM retired |
| `privacy` | Where keys live, what PHANTOM sees, the local request log and Improve AI model |

The topics live in [`topics/`](topics/).

## Develop

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

`npx` runs the committed `dist/` without building it, so commit the rebuilt `dist/` with every change to `src/`. A test fails when `dist/` differs from a fresh build.

When the router, the CLI or PHANTOM's API changes, update the matching file in `topics/`. Write only what PHANTOM already publishes: the open repositories, the site and the CLI's own help.

Apache-2.0 licensed.

## Keeping the simulator current

[reference.json](router/reference.json) records the exact [router](https://github.com/connortessaro/phantom) and [CLI](https://github.com/connortessaro/phantom-cli) revisions. CI runs the guide example, checks synthetic CLI logs and compares decisions with the native router. A daily job checks both upstream default branches and fails on drift.

To update, check out both reviewed revisions. Build the native router with `pnpm build` in its checkout. With the pinned Rust toolchain and `wasm32-unknown-unknown` target installed, run these commands in this repository.

```sh
pnpm build
node scripts/reference.mjs ../phantom ../phantom-cli --refresh
pnpm test
```

Review the changes to the preset table, examples and decision tests before committing the generated files under `router/`.
