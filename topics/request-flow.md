# One request, end to end

What happens between your agent sending a request and your provider answering it, and what each reason in REPORT and `phantom report` means.

## The steps

1. `phantom claude`, `codex`, `pi` or `opencode` starts the agent pointed at a router on your computer, with a token that works for that run only. The agent never holds your provider keys, and its own config files stay unchanged.
2. The agent sends a request to that local router.
3. A request from a helper agent, such as a Claude Code or OpenCode subagent, goes to Standard without asking Phantom AI (reason `helper`).
4. For any other request, the CLI sends the messages and your sensitivity preset to Phantom AI (`POST /v1/tier`) with this computer's Phantom key, and waits up to 5 seconds. When the body would pass 4 MB, the CLI drops image and file data first, then the oldest messages.
5. Phantom AI reads the conversation for words that say the last try failed. If your latest message says the agent's earlier attempt failed, for example that it is still broken, it answers Frontier (reason `said-failed`). If the agent's messages since your latest one say its attempt failed, or that it will try a different approach, it answers Frontier (reason `agent-failed`).
6. Otherwise Phantom AI runs the tier router (topic `router`) and answers with reason `router:<source>`.
7. The CLI applies its own two rules:
   - **Images.** When the task has an image and the picked tier's model can't read images but the other tier's model can, the CLI switches tiers (reason `image`). When neither model reads images, the CLI swaps the image for a note that tells the model to say it couldn't see it.
   - **Size.** A move up to Frontier waits while the conversation holds more than about 40,000 tokens (counted at four characters a token, without the system prompt). The request stays on Standard (reason `too-large`). Reasons `router:override`, `said-failed`, `agent-failed` and `image` move up at any size, and a task already on Frontier stays there.
8. The CLI sends the request to that tier's account and model with your key, and passes the answer back to the agent.
9. Unless you turned the log off, the CLI adds one line to `~/.config/phantom/local/requests.jsonl`: tier, model, reason, times and token counts, never prompt or answer text.

## One task, one id

Phantom AI and the CLI both treat everything from your latest typed message onward as one task. Phantom AI builds the task's id from your Phantom key, the agent's session id when it sends one (`x-phantom-session`, `x-claude-code-session-id` or `x-opencode-session`), the system prompt and the conversation up to your latest message. The router's Frontier hold follows that id, so a new message from you starts with no hold. Phantom AI reads the session id to keep the hold and stores nothing.

## When Phantom AI can't answer

When the tier call fails (a timeout, no network, a rate limit, a refused key, a server error or a body too large), each task keeps the tier it had, or uses Standard, with reason `router:unavailable`. The CLI shows one warning and waits 30 seconds, or as long as the server's `Retry-After` says, before it asks again. After a refused key, the CLI makes a new Phantom key on the next try.

Phantom AI also answers `router:unavailable` when its own router fails to run, and then the answer is Frontier.

## Every reason

| Reason | Tier | Set by | Meaning |
| --- | --- | --- | --- |
| `helper` | Standard | CLI | A helper agent's side job |
| `said-failed` | Frontier | Phantom AI | You said the last try failed |
| `agent-failed` | Frontier | Phantom AI | The agent said it failed, or switched approach |
| `router:override` | Frontier | Router | A compaction summary, critical error or repeated failure |
| `router:capable_hold` | Frontier | Router | Staying on Frontier after a move up |
| `router:dimensions` | Either | Router | The score passed the threshold: a hard step or a routine one |
| `router:fall_open` | Standard | Router | The score stayed inside the threshold |
| `router:unavailable` | Kept tier or Standard; Frontier from the server | CLI or Phantom AI | No tier from the router |
| `image` | The other tier | CLI | The picked tier's model can't read the task's image |
| `too-large` | Standard | CLI | The conversation is too long to move up |

## Try other settings on your own traffic

`phantom replay` runs your saved traces through the tier decision again, with no model calls: first with the settings each trace was recorded with, as a self-check, then with the `--sensitivity` and `--max-move-up-tokens` you give. It prints the requests that change tier and the Frontier share before and after. It needs saved traces, which the CLI keeps only while Improve AI model is on (topic `privacy`), and it asks Phantom AI for a tier once per request per pass.
