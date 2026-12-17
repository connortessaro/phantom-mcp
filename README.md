# Phantom MCP

Phantom MCP lets a coding agent manage your Phantom workspace. The agent can read the balance, spend and recent usage. It can create, change, rotate and revoke keys, get a billing link, list and revoke management access, and delete the workspace.

The Phantom CLI runs the server with `phantom mcp`. You can add it to Claude Code with the plugin, or to any agent as a stdio server.

## Before you start

1. Install the Phantom CLI, version 1.11.0 or later:

   ```sh
   curl -fsSL https://phantom.codes/install | sh
   ```

2. Run `phantom login` and finish the sign-in in your browser.

## Add it to Claude Code with the plugin

Run these commands:

```sh
claude plugin marketplace add connortessaro/phantom-mcp
claude plugin install phantom@phantom
claude mcp list
```

`claude mcp list` shows `plugin:phantom:phantom: phantom mcp - ✔ Connected`. Inside a Claude Code session, `/plugin marketplace add connortessaro/phantom-mcp` and `/plugin install phantom@phantom` do the same.

## Add it to any other agent

Add a stdio MCP server named `phantom` with the command `phantom` and the argument `mcp`. In an agent that reads an `mcpServers` JSON file, the entry is:

```json
{
  "mcpServers": {
    "phantom": {
      "command": "phantom",
      "args": ["mcp"]
    }
  }
}
```

## Tools

Read only:

| Tool | What it does |
| --- | --- |
| `phantom_get_balance` | Credit left, credit held for requests in flight, and whether billing is set up |
| `phantom_list_keys` | Each key's name, prefix, spend and limits, without the secret |
| `phantom_get_spend` | Spend over a date range, this month by default, by key, model and day |
| `phantom_list_recent_usage` | Up to 50 recent requests: model, why the router chose it, tokens and cost. No prompt or answer text |
| `phantom_list_management_access` | Each computer signed in with `phantom login`, and any recovery credentials |

Changes:

| Tool | What it does |
| --- | --- |
| `phantom_create_key` | Create a key, with an optional lifetime spend limit |
| `phantom_update_key_controls` | Rename a key, or change its lifetime, per-period and per-minute spend limits |
| `phantom_get_billing_link` | A Stripe link to add a payment method or open the billing portal |

Destructive, and cannot be undone:

| Tool | What it does |
| --- | --- |
| `phantom_rotate_key` | Replace a key's secret. The old secret stops working at once |
| `phantom_revoke_key` | Revoke a key for good |
| `phantom_revoke_management_access` | Revoke one computer's management access. Revoking your own signs this computer out until you run `phantom login` again |
| `phantom_delete_workspace` | Delete the workspace and stop all its keys. The agent must pass the exact workspace name, and the server refuses while the workspace bills, holds credit or has a request or payment in flight |

Set your agent to ask you before it calls one of these four. They carry MCP's `destructiveHint` annotation, but each agent's own permission settings control whether it asks.

`phantom_create_key` and `phantom_rotate_key` return the new secret to the agent, once. The server never gives the agent the Phantom key or the management token that `phantom login` saved.

## If the server does not connect

Run `phantom mcp` in a terminal. When it cannot start, it prints the reason and exits.

- `no_management_session`: run `phantom logout`, then `phantom login`.
- `Unknown command: mcp`: your `phantom` is older than 1.11.0. Run the install command again.

The agent starts the first `phantom` on its own PATH. If `phantom mcp` works in your terminal but not in the agent, check that the agent's PATH finds the same `phantom`.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

The Phantom CLI installs this package from a git commit and does not build it. Commit the rebuilt `dist/` with every change to `src/`.

Apache-2.0 licensed.
