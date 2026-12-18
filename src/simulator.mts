import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';

export const preset = z.enum(['balanced', 'conservative', 'strict']);
export const buildSteps = ['out_of_memory', 'read', 'write', 'success'] as const;
export const simulationInput = z
  .object({
    steps: z
      .array(z.enum(['read', 'write', 'success', 'out_of_memory', 'timeout', 'test_failure', 'plan']))
      .max(24)
      .default([...buildSteps])
      .describe('Ordered synthetic tool results, one request after each. Use [] for a prompt alone.'),
  })
  .strict();

type Settings = { confidenceThreshold: number; recentWindow: number; capableHoldTurns: number };
export const reference = JSON.parse(readFileSync(new URL('../router/reference.json', import.meta.url), 'utf8')) as {
  router: string;
  cli: string;
  presets: Record<z.infer<typeof preset>, Settings>;
  sha256: string;
};
type Wasm = {
  memory: WebAssembly.Memory;
  buffer: () => number;
  route: (size: number, held: number, threshold: number, window: number, turns: number) => number;
};
let module: WebAssembly.Module | undefined;

export function simulate({ steps }: z.infer<typeof simulationInput>) {
  module ??= new WebAssembly.Module(readFileSync(new URL('../router/phantom_router.wasm', import.meta.url)));
  const { memory, buffer, route } = new WebAssembly.Instance(module).exports as unknown as Wasm;
  const messages: unknown[] = [{ role: 'user', content: 'Fix the build on the small CI runner.' }];
  const holds = { balanced: 0, conservative: 0, strict: 0 };
  const events = ['start', ...steps].map((step, index) => {
    if (index) {
      const id = String(index);
      const name = step === 'read' ? 'read_file' : step === 'write' ? 'write_file' : step === 'plan' ? 'update_plan' : 'bash';
      const args = name === 'bash' ? { command: 'make' } : { path: 'Makefile', content: 'JOBS=2' };
      const content =
        step === 'out_of_memory'
          ? 'fatal runtime error: out of memory'
          : step === 'timeout'
            ? 'command timed out'
            : step === 'test_failure'
              ? 'AssertionError: test failed'
              : 'success';
      messages.push(
        { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
        { role: 'tool', tool_call_id: id, content },
      );
    }
    const input = Buffer.from(JSON.stringify({ model: 'phantom', messages }));
    if (input.length > 262144) throw new Error('Simulation exceeds router buffer.');
    const decisions = preset.options.map((name) => {
      const settings = reference.presets[name];
      new Uint8Array(memory.buffer, buffer(), input.length).set(input);
      const size = route(input.length, holds[name], settings.confidenceThreshold, settings.recentWindow, settings.capableHoldTurns);
      if (!size) throw new Error('Invalid simulation.');
      const result = JSON.parse(Buffer.from(memory.buffer, buffer(), size).toString());
      holds[name] = result.heldRequests;
      const { score, ...decision } = result;
      return { preset: name, ...decision, scoreMagnitude: score };
    });
    return { step, decisions };
  });
  return {
    router: reference.router,
    scope: 'Synthetic public router decisions. Score magnitude is a heuristic, not a probability. Hosted checks and CLI overrides are excluded.',
    events,
  };
}
