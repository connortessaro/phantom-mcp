# The PHANTOM CLI

How to install `phantom`, set up your accounts and tiers, and use its workspace, commands and environment variables. The source is at [connortessaro/phantom-cli](https://github.com/connortessaro/phantom-cli). This topic describes version 1.12.1.

## Install

```sh
curl -fsSL https://phantom.codes/install | sh
```

The installer puts one file, `phantom`, in `~/.local/bin` on macOS or Linux (arm64 or x64), after checking the release's SHA-256 checksum. Set `PHANTOM_INSTALL_DIR` to install somewhere else, or `PHANTOM_VERSION` to pin a release.

## Set up

1. Run `phantom`. Under PROVIDERS, connect the accounts you want: a provider key, or your ChatGPT plan.
2. Under SETTINGS, pick a model for Standard and one for Frontier.
3. Under AGENT, pick an agent and press Enter, or run `phantom pi`, `phantom opencode`, `phantom claude` or `phantom codex`.
4. Under REPORT, or with `phantom report`, see which tier each request went to and what it cost in tokens and time.

`phantom doctor` checks the setup and says how to fix each problem it finds. You don't sign up: the first time the CLI asks PHANTOM for a tier, it gets a PHANTOM key for this computer and saves it.

## The workspace

`phantom` opens a workspace with four tabs. Move between them with ← and →, press `?` for help and `q` to quit.

| Tab | What it shows |
| --- | --- |
| AGENT | Start an agent; see both tiers and the last 24 hours of requests |
| PROVIDERS | Connect and remove accounts. `✓` means the CLI found that account's key on this computer |
| SETTINGS | The model for each tier, Sensitivity (`balanced`, `conservative` or `strict`), the local request log, and Improve AI model |
| REPORT | Requests per hour, the split between tiers, and tokens and latency per model, over 24 hours, 7 days or 30 days |

## Commands

| Command | What it does |
| --- | --- |
| `phantom` | Open the workspace on AGENT |
| `phantom pi`, `opencode`, `claude`, `codex` | Start that agent with routing. Pass the agent's own arguments after `--`, as in `phantom claude -- -p "explain this repo"` |
| `phantom settings` | Open the workspace on SETTINGS |
| `phantom settings --standard <account>:<model>` | Set a tier from a script, such as `--standard zai:glm-5.4`. `--frontier` sets the other tier |
| `phantom settings --sensitivity balanced\|conservative\|strict` | How soon a task moves up to Frontier and how long it stays |
| `phantom settings --log on\|off` | Turn the local request log on or off (on by default) |
| `phantom settings --improve-ai-model on\|off` | Share traces to improve PHANTOM (off by default; topic `privacy`) |
| `phantom settings key set <account>` | Save an account's key, typed hidden or read with `--stdin` |
| `phantom settings key use-keychain <account> --service <name>` | Read a key from a macOS Keychain item you already have, without copying it |
| `phantom settings key rm <account>` | Forget an account's key |
| `phantom settings key trust <account> <address>` | Send an account's key to a new address that models.dev lists for its provider |
| `phantom settings chatgpt login` | Sign in with ChatGPT, so a tier can run on your plan. `logout` signs out |
| `phantom settings show` | Print the tiers, where each key comes from and whether the CLI found it. It never prints a key |
| `phantom settings models [<account>]` | List the models an account offers |
| `phantom settings shared-traces delete` | Delete everything this computer shared through Improve AI model |
| `phantom report [--since 1h\|1d\|7d\|<date>]` | Sum up saved requests by tier, model and reason |
| `phantom replay` | Run saved traces through the tier decision again with other settings (topic `request-flow`) |
| `phantom doctor` | Check this computer's setup |
| `phantom status` | Check whether PHANTOM is up |
| `phantom bug`, `phantom feedback` | Report a bug, or send anything else to the PHANTOM team. The CLI shows you everything it will send first |
| `phantom docs` | Open the documentation |

`--json` and `--table` choose the output format. `phantom <command> --help` shows a command's flags.

## Accounts

An account is where a tier's requests go. Account names include `chatgpt` (your ChatGPT plan), `zai` (the Z.ai GLM Coding Plan), `zai-api`, `gateway` (the Vercel AI Gateway), and any provider id from models.dev, such as `deepseek`, `anthropic`, `openai` or `openrouter`. The CLI checks a model name against the account's model list when you set a tier.

The CLI sends an account's key only to the address it first used for that provider. When models.dev lists a new address, the CLI asks you to approve it with `phantom settings key trust`.

## Environment variables

| Variable | Effect |
| --- | --- |
| `PHANTOM_STATE_DIR` | Where the CLI keeps `local.json`, keys and logs (default `~/.config/phantom`) |
| `PHANTOM_KEYCHAIN` | `0` saves keys in files instead of the macOS Keychain |
| `PHANTOM_BASE_URL` | PHANTOM's address, `https://` only (default `https://phantom.codes/v1`) |
| `PHANTOM_CATALOG_URL` | Where the models.dev catalog comes from; `off` uses the saved or built-in copy |
| `PHANTOM_INSTALL_DIR`, `PHANTOM_VERSION` | Where the installer puts `phantom`, and which release it installs |
| `DO_NOT_TRACK` | Any value but empty or `0` stops all sharing |

`phantom --help` lists them all.

## Changes in 1.12.0

Version 1.12.0 removed `phantom login`, `phantom mcp` and the hosted PHANTOM gateway. The CLI now makes its own PHANTOM key on first use, and every tier runs on an account you connect. Older guides that mention PHANTOM credit, billing, workspace keys or `phantom login` describe the retired service.

### Check model usage

Run `PHANTOM_SWITCHES=1 phantom pi` to see the first model and changes during a run. Use `phantom report --since 1h` for recent totals. CLI 1.13 distinguishes missing provider usage from a measured zero. The hosted tier endpoint receives message history for routing even when Improve AI model is off.
