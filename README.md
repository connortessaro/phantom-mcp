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
