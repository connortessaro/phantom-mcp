# Phantom MCP

Control your AI inference that is through the Phantom gateway.

## Copy this prompt to your AI agent

```text
Set up the Phantom MCP server for me.

1. Clone https://github.com/connortessaro/phantom-mcp and build it:
   git clone https://github.com/connortessaro/phantom-mcp.git
   cd phantom-mcp
   pnpm install --frozen-lockfile
   pnpm build
2. Make `phantom-mcp` available on your PATH (for example `pnpm link --global`, or point your MCP config at `node /path/to/phantom-mcp/dist/cli.mjs`).
3. Make sure there is a saved Phantom management session: if `phantom login` has not been run on this computer, run it and finish the browser sign-in.
4. Add a stdio MCP server named `phantom` to the coding agent you are, with command `phantom-mcp` and no arguments.
5. Tell me it is ready and show me one thing you can now do.
```

Apache-2.0 licensed.
