# Phantom MCP

The Model Context Protocol server for Phantom. It lets a coding agent do what the dashboard at [phantom.codes/keys](https://phantom.codes/keys) does: read balance, spend and usage, create and manage keys, get billing links, list and revoke management access, and delete the workspace.

Apache-2.0 licensed.

## Install

Clone and build (no npm registry needed):

```sh
git clone https://github.com/connortessaro/phantom-mcp.git
cd phantom-mcp
pnpm install --frozen-lockfile
pnpm build
pnpm link --global   # or run `node /path/to/phantom-mcp/dist/cli.mjs`
```

The server reads the management session saved by `phantom login` from the Phantom CLI (`PHANTOM_STATE_DIR`, normally `~/.config/phantom`), with `PHANTOM_BASE_URL` selecting the site. You can also point it at a session written by the CLI on the same computer; run `phantom login` once, then start `phantom-mcp`.

Configure any stdio MCP client to run `phantom-mcp`.

## Claude Code plugin

The `plugins/phantom` folder in this repo is a Claude Code plugin. Add this repository as a marketplace and install the plugin:

```text
/plugin marketplace add connortessaro/phantom-mcp
/plugin install phantom@phantom
```

The plugin runs `phantom-mcp` from your PATH.

## Tools

| Tool | What it does |
| --- | --- |
| `phantom_get_balance` | Credit left, billing state, and money held for requests in flight |
| `phantom_list_keys` | Your keys with spend and limits |
| `phantom_create_key` | Makes a key and returns its secret once |
| `phantom_update_key_controls` | Renames a key or changes its limits |
| `phantom_rotate_key` | Replaces a key's secret and returns the new one |
| `phantom_revoke_key` | Stops a key for good |
| `phantom_get_spend` | Spend by key, model and day over a date range |
| `phantom_list_recent_usage` | The latest requests with model, tokens and cost |
| `phantom_get_billing_link` | A Stripe link to add a card or manage billing |
| `phantom_list_management_access` | Computers and browsers that can manage the workspace |
| `phantom_revoke_management_access` | Signs one of them out |
| `phantom_delete_workspace` | Deletes the workspace (requires the workspace name) |

## Development

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

See [LICENSE](LICENSE).
