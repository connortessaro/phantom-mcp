# Keys, logs and shared data

Where your provider keys and Phantom key live, what Phantom AI sees for each request, what the CLI logs on your computer, and what Improve AI model shares and for how long.

## Your keys

- On a Mac, the CLI saves every key, the Phantom key included, in the login Keychain, and the file under `~/.config/phantom` holds only a pointer to the Keychain item. Elsewhere, or with `PHANTOM_KEYCHAIN=0`, the CLI writes each key to a file that only you can read (mode 600, in folders of mode 700).
- `local.json` records where each key comes from, never the key itself.
- The agent never holds a real key. `phantom claude`, `codex`, `pi` and `opencode` give the agent a one-run token for the local router, and the environment they pass on carries no Phantom key and no provider key.
- No command prints a key: not `phantom settings show`, not the workspace, not the routing line.
- The CLI sends the Phantom key only to the site that made it, and a provider key only to the address it first used for that provider.

## What Phantom AI sees

For each tier pick, the CLI sends Phantom AI the request's messages, your sensitivity preset and the agent's session id, with this computer's Phantom key. Phantom AI reads them to pick the tier. Unless you turn on Improve AI model, it stores no prompts or replies. Your provider gets the full request from the CLI, under the provider's own policies.

## The local request log

The CLI adds one line per request to `~/.config/phantom/local/requests.jsonl`: tier, model, reason, times and token counts, never prompt or answer text. REPORT and `phantom report` read it. `phantom settings --log off` turns it off.

## Improve AI model

Improve AI model is off by default. Turn it on in SETTINGS or with `phantom settings --improve-ai-model on`. While it is on:

- The CLI removes keys and common token patterns from each request's full prompt and answer on your computer, then sends them to Phantom AI as traces on this computer's Phantom key.
- The CLI also sends each command's name, its version and your system (such as `darwin-arm64`).
- Phantom AI keeps traces for up to 90 days and uses them to improve Phantom's System One model. It doesn't store your Phantom key or its hash with the traces.
- The CLI keeps copies in `~/.config/phantom/local/traces/`, which `phantom replay` reads.

`phantom settings shared-traces delete` deletes everything this computer shared. `DO_NOT_TRACK=1` stops all sharing, whatever the setting says.

## Feedback

`phantom bug` and `phantom feedback` show you everything they will send before they send it. Phantom AI emails the message to the Phantom team and stores nothing.
