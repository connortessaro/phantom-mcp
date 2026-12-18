import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TOPIC_IDS } from '../src/topics.mts';
import { VERSION } from '../src/version.mts';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILT_CLI = path.join(PACKAGE_ROOT, 'dist/cli.mjs');
const textAt = (relativePath: string) => readFileSync(path.join(PACKAGE_ROOT, relativePath), 'utf8');
const jsonAt = (relativePath: string): unknown => JSON.parse(textAt(relativePath));
const PROCESS_RUNS = 8;
const PROCESS_TIMEOUT_MS = 60_000;
const FIRST_CALL_ID = 1000;
const WITHOUT_PNPM_NPM_CONFIG = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toLowerCase().startsWith('npm_config_')));

type Exit = { stdoutLines: string[]; stderr: string; exitCode: number | null };
type Call = { tool: string; args: Record<string, unknown> };

function runBuiltCli(inputLines: string[], answersToWaitFor: number): Promise<Exit> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUILT_CLI], { env: { PATH: process.env.PATH }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const lines = () => stdout.split('\n').filter((line) => line.trim() !== '');
    const giveUp = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`phantom-mcp did not finish: stdout ${JSON.stringify(stdout)} stderr ${JSON.stringify(stderr)}`));
    }, PROCESS_TIMEOUT_MS - 5_000);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      if (lines().length >= answersToWaitFor) child.stdin.end();
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (exitCode) => {
      clearTimeout(giveUp);
      resolve({ stdoutLines: lines(), stderr, exitCode });
    });
    child.stdin.on('error', () => {});
    child.stdin.write(inputLines.map((line) => `${line}\n`).join(''));
  });
}

const rpc = (message: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', ...message });
const handshake = [
  rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'process-test', version: '1.0.0' } } }),
  rpc({ method: 'notifications/initialized' }),
];
const callLine = (call: Call, id: number) => rpc({ id, method: 'tools/call', params: { name: call.tool, arguments: call.args } });

const anyCall: fc.Arbitrary<Call> = fc.oneof(
  fc.constant({ tool: 'phantom_list_topics', args: {} }),
  fc.constantFrom(...TOPIC_IDS).map((topic) => ({ tool: 'phantom_read_topic', args: { topic } })),
  fc.string({ maxLength: 20 }).map((topic) => ({ tool: 'phantom_read_topic', args: { topic } })),
  fc.constant({ tool: 'phantom_no_such_tool', args: {} }),
);
const aGarbageLine = fc.oneof(
  fc.string({ maxLength: 30 }).map((text) => text.replace(/[\r\n]/g, ' ')),
  fc.constantFrom('{', 'null', '[]', '42', '"text"', '{"jsonrpc":"1.0","id":7,"method":"x"}', '{"jsonrpc":"2.0","id":7,"method":"no/such/method"}', '\u0000'),
);

describe('the built phantom-mcp process', () => {
  it('reads a topic over stdio, writes nothing to stderr, and exits 0 when stdin closes', async () => {
    const exit = await runBuiltCli([...handshake, callLine({ tool: 'phantom_read_topic', args: { topic: 'router' } }, FIRST_CALL_ID)], 2);
    const answer = exit.stdoutLines.map((line) => JSON.parse(line)).find((message) => message.id === FIRST_CALL_ID);
    expect(answer.result.content[0].text).toBe(readFileSync(path.join(PACKAGE_ROOT, 'topics/router.md'), 'utf8'));
    expect(exit.stderr).toBe('');
    expect(exit.exitCode).toBe(0);
  }, PROCESS_TIMEOUT_MS);

  it('prints only JSON-RPC 2.0 on stdout and answers each call once, whatever else arrives', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(anyCall, { minLength: 1, maxLength: 6 }), fc.array(aGarbageLine, { maxLength: 3 }), async (calls, garbage) => {
        const callLines = calls.map((call, position) => callLine(call, FIRST_CALL_ID + position));
        const exit = await runBuiltCli([...handshake, ...garbage, ...callLines], 1 + calls.length);
        const messages = exit.stdoutLines.map((line) => {
          expect(() => JSON.parse(line), `stdout line ${JSON.stringify(line)}`).not.toThrow();
          return JSON.parse(line) as { jsonrpc?: string; id?: unknown };
        });
        for (const message of messages) expect(message.jsonrpc, JSON.stringify(message)).toBe('2.0');
        for (let position = 0; position < calls.length; position++) {
          expect(messages.filter((message) => message.id === FIRST_CALL_ID + position), calls[position].tool).toHaveLength(1);
        }
        expect(exit.exitCode).toBe(0);
      }),
      { numRuns: PROCESS_RUNS },
    );
  }, PROCESS_TIMEOUT_MS);
});

describe('the package', () => {
  it('ships the built server, runnable as a bin, and every topic', () => {
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: PACKAGE_ROOT, encoding: 'utf8', env: WITHOUT_PNPM_NPM_CONFIG })) as [{ files: { path: string }[] }];
    const shipped = packed.files.map((file) => file.path);
    expect(shipped).toContain('dist/cli.mjs');
    for (const topic of TOPIC_IDS) expect(shipped).toContain(`topics/${topic}.md`);
    expect(readFileSync(BUILT_CLI, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node');
    const manifest = jsonAt('package.json') as { bin: Record<string, string> };
    expect(Object.values(manifest.bin)).toEqual(['dist/cli.mjs']);
  });

  it('agrees with the plugin and the README on its version, description and launch command', () => {
    const manifest = jsonAt('package.json') as { version: string };
    const plugin = jsonAt('plugins/phantom/.claude-plugin/plugin.json') as { name: string; version: string; description: string };
    const marketplace = jsonAt('.claude-plugin/marketplace.json') as { plugins: { name: string; description: string }[] };
    const pluginServers = jsonAt('plugins/phantom/.mcp.json') as { mcpServers: Record<string, { command: string; args: string[] }> };
    const readme = textAt('README.md');
    const readmeServers = /```json\n(?<json>[^`]*)```/.exec(readme)?.groups?.json;
    if (readmeServers === undefined) throw new Error('README.md has no ```json block.');
    const { command, args } = pluginServers.mcpServers.phantom;

    expect(plugin.version, 'plugin.json version').toBe(manifest.version);
    expect(VERSION, 'src/version.mts').toBe(manifest.version);
    expect(marketplace.plugins.find((listed) => listed.name === plugin.name)?.description, 'marketplace.json description').toBe(plugin.description);
    expect(JSON.parse(readmeServers), 'README.md mcpServers block').toEqual(pluginServers);
    expect(readme, 'README.md setup sentence').toContain(`the command \`${command}\` and the arguments \`${args.join(' ')}\``);
  });
});
