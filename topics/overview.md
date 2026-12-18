# What PHANTOM is

PHANTOM is a System One model for coding agents. For each request your agent makes, PHANTOM picks Standard or Frontier, and the PHANTOM CLI sends the request to the model you chose for that tier.

## The idea

A coding task has routine steps, such as reading files, small edits and running tests, and hard ones, such as a bug that survives three fixes or a build that keeps failing. You pick a cheaper model for Standard and a stronger one for Frontier. PHANTOM runs the routine steps on Standard and moves the hard ones up to Frontier, then back down when the work turns routine again. It decides from the agent's recent tool calls with fixed rules, so the pick itself costs no model call.

## The parts

| Part | Where it runs | What it does |
| --- | --- | --- |
| PHANTOM CLI (`phantom`) | Your computer | Starts your agent, runs a local router the agent talks to, asks PHANTOM for each request's tier, and sends the request to your provider with your key |
| PHANTOM's server | `https://phantom.codes/v1` | Picks the tier (`POST /v1/tier`). It calls no model and never receives your provider keys |
| The tier router | Inside PHANTOM's server | Scores the agent's recent tool calls. The algorithm is open source |

## What you need

- The PHANTOM CLI, on macOS or Linux (arm64 or x64): `curl -fsSL https://phantom.codes/install | sh`
- A coding agent: Claude Code, Codex, OpenCode or pi.
- At least one account for the models:
  - a ChatGPT plan, with `phantom settings chatgpt login`
  - a Z.ai GLM Coding Plan key (Z.ai allows the plan only in the tools it lists, so you use it here at your own risk)
  - an API key for Anthropic, OpenAI, OpenRouter, DeepSeek, the Vercel AI Gateway or any other provider in the models.dev catalog

Claude and GitHub Copilot subscriptions don't work. A Claude API key does.

You don't need a PHANTOM account. PHANTOM costs nothing extra: you pay your provider for what you use.

## Source code

| Repository | License | What it holds |
| --- | --- | --- |
| [connortessaro/phantom](https://github.com/connortessaro/phantom) | Apache-2.0 | The tier router: scoring rules, Rust library and Node bindings |
| [connortessaro/phantom-cli](https://github.com/connortessaro/phantom-cli) | Apache-2.0 | The CLI and its terminal workspace |
| [connortessaro/phantom-mcp](https://github.com/connortessaro/phantom-mcp) | Apache-2.0 | This information server |

PHANTOM's server code is private. It runs a copy of the open router, plus a check for words that say the last try failed (topic `request-flow`).

## Other topics

- `router`: how the score works, the sensitivity presets, overrides and the Frontier hold
- `request-flow`: one request from your agent to your provider, and what each reason means
- `cli`: install, the workspace, commands and environment variables
- `api`: the routes the CLI calls on PHANTOM
- `privacy`: where your keys, logs and shared traces go
