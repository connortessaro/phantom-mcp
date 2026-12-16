# Phantom for Claude Code

Ask your agent to manage your Phantom keys, spend and billing. It does what the dashboard at phantom.codes/keys does, so you don't open the dashboard.

## Install

1. Install the Phantom CLI and sign in once, or clone and build [phantom-mcp](https://github.com/connortessaro/phantom-mcp) so `phantom-mcp` is on your PATH.
2. In Claude Code, run `/plugin marketplace add connortessaro/phantom-mcp`, then `/plugin install phantom@phantom`.

## What to ask

- "What did I spend this week, by model?"
- "Make a key called CI with a $20 limit and put it in .env."
- "Rotate my laptop key."
- "Revoke the keys I made last month."
- "Give me the link to add a card."

See the repository README for the full tool list and safety notes.
