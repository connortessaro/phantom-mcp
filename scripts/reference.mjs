import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import assert from 'node:assert/strict';

const [routerPath, cliPath, mode] = process.argv.slice(2);
if (!routerPath || !cliPath) throw Error('Pass the router and CLI checkout paths.');
const router = resolve(routerPath);
const cli = resolve(cliPath);
const revision = (cwd) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
const native = createRequire(import.meta.url)(join(router, 'index.cjs'));
const bundled = 'router/phantom_router.wasm';
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
if (mode === '--refresh') {
  const cargoHome = process.env.CARGO_HOME || join(homedir(), '.cargo');
  execFileSync('cargo', ['build', '--locked', '--lib', '--release', '--target', 'wasm32-unknown-unknown'], {
    cwd: router,
    stdio: 'inherit',
    env: { ...process.env, RUSTFLAGS: `--remap-path-prefix=${cargoHome}=/cargo --remap-path-prefix=${router}=/router -C strip=symbols` },
  });
  copyFileSync(join(router, 'target/wasm32-unknown-unknown/release/phantom_router.wasm'), bundled);
  copyFileSync(join(router, 'NOTICE'), 'router/NOTICE');
  const pins = { router: revision(router), cli: revision(cli), presets: native.presets(), sha256: digest(bundled) };
  writeFileSync('router/reference.json', JSON.stringify(pins, null, 2) + '\n');
}
const { reference, simulate, buildSteps } = await import('../dist/simulator.mjs');
const { inspect } = await import('../dist/history.mjs');
assert.equal(digest(bundled), reference.sha256);
assert.deepEqual(native.presets(), reference.presets);
const topic = readFileSync('topics/router.md', 'utf8');
const code = topic.split('## Run it yourself')[1].split('```js\n')[1].split('```')[0];
const answer = execFileSync(process.execPath, ['--input-type=commonjs', '-e', code], { cwd: router, encoding: 'utf8' });
assert.deepEqual(JSON.parse(answer), ['standard', 'frontier', 2]);
for (const [name, settings] of Object.entries(reference.presets)) {
  assert.ok(
    topic
      .split('\n')
      .some(
        (line) =>
          line.startsWith('| `' + name + '`') &&
          line.endsWith(`| ${settings.confidenceThreshold} | ${settings.capableHoldTurns} requests | ${settings.recentWindow} tool runs |`),
      ),
    name,
  );
}
for (const steps of [buildSteps, Array(8).fill('read'), ['timeout', 'write', 'test_failure', 'test_failure', 'success']]) {
  const result = simulate({ steps });
  const messages = [{ role: 'user', content: 'Fix the build on the small CI runner.' }];
  const holds = {};
  for (const [i, { step, decisions }] of result.events.entries()) {
    if (i) {
      const id = String(i),
        name = step === 'read' ? 'read_file' : step === 'write' ? 'write_file' : 'bash';
      const content =
        { out_of_memory: 'fatal runtime error: out of memory', timeout: 'command timed out', test_failure: 'AssertionError: test failed' }[step] ?? 'success';
      messages.push(
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id, type: 'function', function: { name, arguments: name === 'bash' ? '{"command":"make"}' : '{"path":"Makefile","content":"JOBS=2"}' } },
          ],
        },
        { role: 'tool', tool_call_id: id, content },
      );
    }
    for (const actual of decisions) {
      const expected = await native.selectAutoWithHold(messages, 'openai_chat', holds[actual.preset] ?? 0, actual.preset);
      for (const key of ['tier', 'source', 'override', 'heldRequests', 'threshold']) assert.equal(actual[key], expected[key] ?? null);
      assert.ok(Math.abs((actual.scoreMagnitude ?? 0) - (expected.confidence ?? 0)) < 1e-7);
      holds[actual.preset] = expected.heldRequests;
    }
  }
}
const { mkdtempSync, mkdirSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const dir = mkdtempSync(join(tmpdir(), 'phantom-contract-'));
try {
  mkdirSync(join(dir, 'local'));
  copyFileSync(join(cli, 'test/local/fixtures/routing-v2.jsonl'), join(dir, 'local/requests.jsonl'));
  const report = inspect(100, false, { PHANTOM_STATE_DIR: dir, PHANTOM_MCP_HISTORY: '1' });
  assert.equal(report.requests, 2);
  assert.equal(report.heldOnFrontier, 1);
  assert.equal(report.measuredRequests, 1);
  assert.deepEqual(report.tokens, { in: 100, out: 10 });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
assert.equal(reference.router, revision(router), 'Router revision changed. Review decisions and refresh the pins.');
assert.equal(reference.cli, revision(cli), 'CLI revision changed. Review log compatibility and refresh the pins.');
console.log('Native router, simulator, topic example, presets and CLI logs agree.');
