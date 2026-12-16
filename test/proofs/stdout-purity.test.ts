// docs: Proof that the real phantom-mcp process keeps stdout for the protocol. Started as dist/cli.mjs, with no sign-in or a sign-in for another site it prints one sentence to stderr, nothing to stdout, and exits 1. Signed in, with a server that refuses connections, every stdout line is a JSON-RPC 2.0 message over generated tool calls and garbage input lines, each tool call gets one answer that is an error result and never a protocol error, and the process exits 0 when stdin closes
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { saveManagementSession } from '../../src/agents/management-session.mts';
import { cleanDirs, tenv } from '../helpers/env.ts';
import { MANAGEMENT_TOKEN, WORKSPACE_ID } from '../helpers/stand-in-workspace.ts';
import { anyToolCall, type ToolCall } from '../helpers/tool-calls.ts';

afterEach(cleanDirs);

const BUILT_CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist/cli.mjs');
const REFUSES_CONNECTIONS = 'https://127.0.0.1:1/v1';
const PROCESS_RUNS = 8;
const PROCESS_TIMEOUT_MS = 60_000;
const FIRST_TOOL_CALL_ID = 1000;

type Exit = { stdoutLines: string[]; stderr: string; exitCode: number | null };

function runBuiltCli(env: Record<string, string | undefined>, inputLines: string[], responsesToWaitFor: number): Promise<Exit> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUILT_CLI], {
      env: { PATH: process.env.PATH, HOME: env.HOME, PHANTOM_STATE_DIR: env.PHANTOM_STATE_DIR, PHANTOM_KEYCHAIN: '0', PHANTOM_BASE_URL: env.PHANTOM_BASE_URL },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let stdinEnded = false;
    const endStdinOnce = () => {
      if (stdinEnded) return;
      stdinEnded = true;
      child.stdin.end();
    };
    const answersSoFar = () => stdout.split('\n').filter((line) => line.trim() !== '').length;
    const giveUp = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`phantom-mcp did not finish: stdout ${JSON.stringify(stdout)} stderr ${JSON.stringify(stderr)}`));
    }, PROCESS_TIMEOUT_MS - 5_000);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      if (answersSoFar() >= responsesToWaitFor) endStdinOnce();
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (exitCode) => {
      clearTimeout(giveUp);
      resolve({ stdoutLines: stdout.split('\n').filter((line) => line.trim() !== ''), stderr, exitCode });
    });
    child.stdin.on('error', () => {});
    child.stdin.write(inputLines.map((line) => `${line}\n`).join(''));
    if (responsesToWaitFor === 0) endStdinOnce();
  });
}

const rpc = (message: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', ...message });

const handshake = [
  rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'purity-test', version: '1.0.0' } } }),
  rpc({ method: 'notifications/initialized' }),
];

const callLine = (call: ToolCall, id: number) => rpc({ id, method: 'tools/call', params: { name: call.tool, arguments: call.args } });

const aGarbageLine = fc.oneof(
  fc.string({ maxLength: 30 }).map((text) => text.replace(/[\r\n]/g, ' ')),
  fc.constantFrom('{', 'null', '[]', '42', '"text"', '{"jsonrpc":"1.0","id":7,"method":"x"}', '{"jsonrpc":"2.0","id":7,"method":"no/such/method"}', '\u0000', '{"jsonrpc":"2.0","method":"tools/call","id":8}'),
);

function signedInEnvironment(baseUrl: string) {
  const env = tenv({ PHANTOM_KEYCHAIN: '0', PHANTOM_BASE_URL: baseUrl });
  saveManagementSession(env, baseUrl, { workspaceId: WORKSPACE_ID, managementToken: MANAGEMENT_TOKEN });
  return env;
}

describe('the built phantom-mcp process', () => {
  it.each([
    ['no sign-in is saved', () => tenv({ PHANTOM_KEYCHAIN: '0', PHANTOM_BASE_URL: 'https://test.local' }), /^phantom-mcp: No management sign-in is saved on this computer\. Run phantom logout, then phantom login/],
    ['the sign-in was issued by another site', () => {
      const env = signedInEnvironment('https://test.local');
      return { ...env, PHANTOM_BASE_URL: 'https://elsewhere.example/v1' };
    }, /^phantom-mcp: The management sign-in phantom login saved was issued by https:\/\/test\.local/],
  ])('when %s, says so on stderr alone and exits 1', async (_situation, makeEnv, sentence) => {
    const exit = await runBuiltCli(makeEnv(), [], 0);
    expect(exit.stdoutLines).toEqual([]);
    expect(exit.stderr).toMatch(sentence);
    expect(exit.stderr.trim().split('\n')).toHaveLength(1);
    expect(exit.exitCode).toBe(1);
  }, PROCESS_TIMEOUT_MS);

  it('prints only JSON-RPC 2.0 on stdout, answers every tool call with an error result when the server cannot be reached, and exits 0 when stdin closes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(anyToolCall, { minLength: 1, maxLength: 6 }), fc.array(aGarbageLine, { maxLength: 3 }), async (calls, garbage) => {
        const env = signedInEnvironment(REFUSES_CONNECTIONS);
        const firstCallId = FIRST_TOOL_CALL_ID;
        const callLines = calls.map((call, position) => callLine(call, firstCallId + position));
        const exit = await runBuiltCli(env, [...handshake, ...garbage, ...callLines], 1 + calls.length);
        const messages = exit.stdoutLines.map((line) => {
          expect(() => JSON.parse(line), `stdout line ${JSON.stringify(line)}`).not.toThrow();
          return JSON.parse(line) as { jsonrpc?: string; id?: number | null; result?: { isError?: boolean; content?: { text: string }[] }; error?: unknown };
        });
        for (const message of messages) expect(message.jsonrpc, JSON.stringify(message)).toBe('2.0');
        for (let position = 0; position < calls.length; position++) {
          const answers = messages.filter((message) => message.id === firstCallId + position);
          expect(answers, `answers to ${calls[position].tool}`).toHaveLength(1);
          expect(answers[0].error, calls[position].tool).toBeUndefined();
          expect(answers[0].result?.isError, calls[position].tool).toBe(true);
          expect(answers[0].result?.content?.[0]?.text.trim(), calls[position].tool).not.toBe('');
          expect(JSON.stringify(answers[0])).not.toContain(MANAGEMENT_TOKEN);
        }
        expect(exit.exitCode).toBe(0);
      }),
      { numRuns: PROCESS_RUNS },
    );
  }, PROCESS_TIMEOUT_MS);

  it('says the server could not be reached, in words, for a call whose arguments are fine', async () => {
    const env = signedInEnvironment(REFUSES_CONNECTIONS);
    const exit = await runBuiltCli(env, [...handshake, callLine({ tool: 'phantom_get_balance', args: {}, listedAccessIds: [] }, FIRST_TOOL_CALL_ID)], 2);
    const answer = exit.stdoutLines.map((line) => JSON.parse(line)).find((message) => message.id === FIRST_TOOL_CALL_ID);
    expect(answer.result.isError).toBe(true);
    expect(answer.result.content[0].text).toMatch(/could not reach/);
    expect(exit.stderr).toBe('');
    expect(exit.exitCode).toBe(0);
  }, PROCESS_TIMEOUT_MS);
});
