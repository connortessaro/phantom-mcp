# The tier router

How the router turns your agent's recent tool calls into Standard or Frontier: the signals, the score, the three sensitivity presets, the overrides and the Frontier hold. The source is at [connortessaro/phantom](https://github.com/connortessaro/phantom), in `src/scoring.rs` and `src/router.rs`.

## The order of checks

For each request the router:

1. Checks the session's Frontier hold. With requests left on hold, it uses one and answers Frontier (source `capable_hold`).
2. Checks for an override: a compaction summary, a critical error or a repeated failure. Any of them answers Frontier (source `override`).
3. Scores the signals. When the score's size passes the preset's threshold, a positive score answers Frontier and a negative one Standard (source `dimensions`).
4. Answers Standard when nothing above decided (source `fall_open`). A score exactly at the threshold lands here too.

Any Frontier answer from step 2 or 3 starts a new hold.

## The signals

The router reads the last three tool runs (the window) and the agent's recent tool calls.

| Signal | Range | What sets it |
| --- | --- | --- |
| Severity | 0 to 1 | The worst failure among the last three tool results. 0.3 is soft (a command "returned non-zero"), 0.7 is hard (a traceback, import error, command not found, assertion, syntax error, timeout or refused connection) and 1.0 is critical (out of memory). A result the tool itself marks as an error counts as at least 0.7 |
| Production | 0 to 1 | The share of writes and edits among recent writes, edits, reads and plans. 0 when there were none |
| Spinning | 0 or 1 | 1 when the conversation is at least eight turns deep (parallel tool results share a turn), the agent made no recent write or edit, and it made no recent read or plan either |
| Exploring | 0 or 1 | 1 under the same depth and no-write rule, when the agent did make a recent read or plan |

## The score

```text
activity = spinning + exploring
clean    = 1.2 if production > 0 and severity == 0, otherwise 0
score    = tanh(0.5 × (severity / 0.7 + activity − 1.5 × production − clean))
```

The score lies between −1 and 1. Errors and stalls push it toward Frontier; clean writing and editing pull it toward Standard. Its size is the confidence the decision reports.

| Situation | Score | Balanced | Conservative | Strict |
| --- | ---: | --- | --- | --- |
| One hard error, nothing else | 0.462 | Standard (`fall_open`) | Frontier | Frontier |
| One soft error, nothing else | 0.211 | Standard (`fall_open`) | Standard (`fall_open`) | Frontier |
| Spinning, no errors | 0.462 | Standard (`fall_open`) | Frontier | Frontier |
| Hard error while spinning | 0.762 | Frontier | Frontier | Frontier |
| Only writes and edits, no errors | −0.874 | Standard (`dimensions`) | Standard (`dimensions`) | Standard (`dimensions`) |
| Hard error right after writing | −0.245 | Standard (`fall_open`) | Standard (`fall_open`) | Standard (`dimensions`) |
| No signals at all | 0 | Standard (`fall_open`) | Standard (`fall_open`) | Standard (`fall_open`) |

## The sensitivity presets

| Preset | Threshold | Frontier hold | Window |
| --- | ---: | ---: | ---: |
| `balanced` (default) | 0.5 | 2 requests | 3 tool runs |
| `conservative` | 0.4 | 4 requests | 3 tool runs |
| `strict` | 0.2 | 8 requests | 3 tool runs |

`strict` moves a task up soonest and keeps it on Frontier longest. Set it in the CLI under SETTINGS, or with `phantom settings --sensitivity balanced|conservative|strict`. The CLI sends it with each tier request.

## Overrides

An override skips the score and answers Frontier at every preset. The decision names the reason:

| Override | When |
| --- | --- |
| `compaction` | The request carries a compaction summary: the agent compressed its own history |
| `critical_error` | Severity reached 1.0 |
| `repeated_failure` | The same failure shows up twice among the last three tool results |

## The Frontier hold

After a Frontier pick, the session stays on Frontier for the next two, four or eight requests, depending on the preset. A held request uses one slot and doesn't restart the hold. When the hold runs out, the router scores again. For example, on `balanced`, an out-of-memory error answers Frontier (`override`), the next two requests answer Frontier (`capable_hold`), and the one after that gets scored.

The router keeps holds in memory by session id: at most 10,000 sessions, and it forgets a session after an hour without a request. A request with no session id gets no hold. PHANTOM gives each task its own id (topic `request-flow`).

## Decision sources

| Source | Tier | Meaning |
| --- | --- | --- |
| `capable_hold` | Frontier | The session still had requests left on its hold |
| `override` | Frontier | A compaction summary, critical error or repeated failure |
| `dimensions` | Either | The score passed the threshold |
| `fall_open` | Standard | The score stayed inside the threshold |

## Run it yourself

The router reads OpenAI Chat Completions, OpenAI Responses and Anthropic Messages requests, and needs no API key. Clone [connortessaro/phantom](https://github.com/connortessaro/phantom) and run `pnpm build` with Node.js 24 on macOS or Linux; the build installs Rust 1.99 in your user cache if needed. Then, from the repository root:

```js
const { selectAutoWithHold } = require('./index.cjs')
const messages = [{role: 'user', content: 'Fix the build'}]
async function demo() {
  const start = await selectAutoWithHold(messages)
  messages.push(
    {role: 'assistant', content: null, tool_calls: [
      {id: '1', type: 'function', function: {name: 'bash', arguments: '{"command":"make"}'}}
    ]},
    {role: 'tool', tool_call_id: '1', content: 'fatal runtime error: out of memory'}
  )
  const next = await selectAutoWithHold(messages, 'openai_chat', start.heldRequests, 'balanced')
  console.log(JSON.stringify([start.tier, next.tier, next.heldRequests]))
}
demo() // ["standard","frontier",2]
```

## Where it comes from

PHANTOM adapts the stage router from [NVIDIA NeMo Switchyard](https://github.com/NVIDIA-NeMo/Switchyard), under the Apache 2.0 license. The phantom README lists each Switchyard file and what PHANTOM kept from it.
