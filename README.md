# PHANTOM MCP

Compare routing presets on a synthetic build or inspect recent model switches. PHANTOM uses the public [Rust router](https://github.com/connortessaro/phantom) in WebAssembly. You can simulate a task without a provider key or an inference call.

## Connect

Add this Streamable HTTP server to your MCP client.

```json
{
  "mcpServers": {
    "phantom": {
      "type": "http",
      "url": "https://phantom.codes/mcp"
    }
  }
}
```

For Claude Code, you can install the plugin instead.

```sh
claude plugin marketplace add connortessaro/phantom-mcp
claude plugin install phantom@phantom
claude mcp list
```

Try asking “Compare Balanced and Strict after a build runs out of memory. Which preset returns to Standard when the build succeeds?”

## Tools

| Tool | What you can do |
| --- | --- |
| `simulate_routing` | Compare tiers, reasons and Frontier holds for up to 24 synthetic steps. |
| `explain_routing` | Inspect up to 30 routing decisions, newest first. |
| `analyze_workload` | Count Frontier requests, holds, failures and measured tokens. Check median latency. |

## Sharing is off by default

The hosted server offers simulation by default. It accepts step names such as `read` and `timeout`. It cannot open files on your computer.

To enable the two history tools, add `"headers": {"X-Phantom-Share-History": "1"}` beside `"url"` and reconnect. Remove the header to switch them off. The header enables the tools. You choose which records to send on each call.

To review five recent decisions on your computer, run this command with Node.js 24 or later.

```sh
PHANTOM_MCP_HISTORY=1 npx -y github:connortessaro/phantom-mcp#v3.0.0 --export-history 5
```

The command prints filtered JSON to your terminal. Review the output before supplying it as tool arguments. Share up to 500 records for a workload report. Keep raw logs private.

The hosted tools accept tiers, known reason codes, presets, hold counts, success flags, token counts, timing and tool counts. They reject extra fields, including prompts, replies, identifiers, model names, accounts and keys. PHANTOM processes the records for that request without saving them or using them for training. The hosting platform may keep request metadata. Your agent may send inputs and results to its model provider.

## Run on your computer

For local analysis, configure a stdio server with command `npx`, arguments `["-y", "github:connortessaro/phantom-mcp#v3.0.0"]` and environment `{"PHANTOM_MCP_HISTORY":"1"}`. This grants the local server read access to the two most recent CLI request logs. It sends no history to PHANTOM. Omit the variable to disable access. The local workload limit is 10,000 requests.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

Commit rebuilt `dist/` files with source changes. Installations use them directly.

[reference.json](router/reference.json) pins the router and CLI. Build the native router in its checkout, then run `node scripts/reference.mjs ../phantom ../phantom-cli` here to compare decisions, presets and the CLI log fixture. CI checks both upstream branches daily.

To update the pins, check out the reviewed revisions, install the router’s pinned toolchain and `wasm32-unknown-unknown`, then append `--refresh` to the comparison command. Review the changes in `router/` and rerun the tests.

## License

The [MIT license](LICENSE) covers the PHANTOM MCP server and plugin.
The bundled WebAssembly router includes Apache 2.0 code from NVIDIA NeMo Switchyard.
Keep the [router license](router/LICENSE) and [notice](router/NOTICE) with the binary.
