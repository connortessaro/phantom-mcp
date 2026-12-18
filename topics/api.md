# PHANTOM's API

The HTTP routes the PHANTOM CLI calls on PHANTOM, what each takes and what it answers. The base address is `https://phantom.codes/v1`. PHANTOM picks tiers, stores shared traces and takes feedback; it runs no models.

## Routes

| Route | Key | What it does |
| --- | --- | --- |
| `GET /v1` | None | Describes the service and lists the routes below |
| `POST /v1/cli-keys` | None | Makes a PHANTOM key for one CLI install |
| `POST /v1/tier` | PHANTOM key | Picks the tier for a chat request |
| `POST /v1/improve-ai-model/traces` | PHANTOM key | Stores shared traces, when Improve AI model is on |
| `DELETE /v1/improve-ai-model/traces` | PHANTOM key | Deletes every trace the key's install shared |
| `POST /v1/feedback` | None | Emails feedback or a bug report to the PHANTOM team |
| `POST /v1/telemetry` | None | Counts one CLI run, when Improve AI model is on |
| `GET /api/health`, `GET /api/version` | None | Service health and the deployed version; `phantom status` reads them |

Send a PHANTOM key as `Authorization: Bearer sk-phantom-…`. A missing, unknown, revoked or expired key gets `401` with `{"error": "invalid_key"}`.

## POST /v1/cli-keys

Takes no body, account or sign-in. Answers `201` with `{"api_key": "sk-phantom-…"}` and `Cache-Control: no-store`. PHANTOM stores only the key's prefix and hash. Each call makes a new workspace that holds only this key. Too many new keys from one address in an hour get `429`.

## POST /v1/tier

Request body:

| Field | Required | Meaning |
| --- | --- | --- |
| `messages` | Yes | The chat messages, in OpenAI Chat Completions format |
| `sensitivity` | No | `balanced` (default), `conservative` or `strict` |

Optional headers: `x-phantom-session`, `x-claude-code-session-id` or `x-opencode-session`, to keep the router's hold for one conversation. PHANTOM stores nothing from them.

Answer:

```json
{ "tier": "standard", "reason": "router:dimensions" }
```

`tier` is `standard` or `frontier`. `reason` is `said-failed` or `agent-failed` when words say the last try failed, otherwise `router:<source>`: `router:dimensions`, `router:override`, `router:capable_hold` or `router:fall_open`. `router:unavailable` means the router could not run, and then the tier is `frontier`. Topic `request-flow` explains each reason.

Errors: `400` for bad JSON, missing or non-array `messages`, or another `sensitivity`; `401` for a bad key.

## POST /v1/improve-ai-model/traces

The CLI sends this only after you turn on Improve AI model. Body: `cli_version` and `traces`, 1 to 50 per call and at most 3.5 MiB. Each trace is one finished request with the full prompt and answer, secrets removed on your computer, an `id` of 1 to 80 characters, an `at` time and an `answer` naming the account and model. PHANTOM keeps each trace for 90 days, stores a repeated `id` once, and doesn't store the key or its hash with the traces. Answers counts: `stored_trace_count`, `already_stored_trace_count`, `skipped_private_trace_count`.

`DELETE` on the same route removes every trace the key's install shared. `phantom settings shared-traces delete` calls it.

## POST /v1/feedback

Body: `type` (`bug`, `feature` or `general`), `message` (1 to 4,000 characters), and optional `email`, `version` and `os`. PHANTOM emails it to the team and stores nothing. Limits: 16 KiB per body, 5 requests per address in 10 minutes. The same feedback sent twice in a day arrives once.

## POST /v1/telemetry

Body: `command`, `version` and `os`. The CLI sends it once per command, only while Improve AI model is on, and never with `DO_NOT_TRACK` set. PHANTOM counts the run and keeps no arguments, prompts, answers or keys.

## Retired routes

On 17 December 2026 PHANTOM stopped running models, selling credit and keeping accounts. Routes from before then are gone, among them `/v1/chat/completions`, `/v1/messages`, the `/v1/key/…` routes, billing, device sign-in and `/v1/workspaces/…`. CLI versions before 1.12.0 and phantom-mcp versions before 2.0.0 used them.

### Carry a hold across requests

CLI 1.13 sends `x-phantom-held-requests: 0` for a new task. When the tier endpoint returns that header, pass the returned count (0 to 8) on the next distinct step. Retry the same step with the original count. Older clients rely on server memory.
