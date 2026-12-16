import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const PROPERTY_RUNS = Number(process.env.PROPERTY_RUNS ?? 100);
const MILLISECONDS_ALLOWED_PER_PROPERTY_RUN = 50;

export default defineConfig({
  test: {
    testTimeout: Math.max(5_000, PROPERTY_RUNS * MILLISECONDS_ALLOWED_PER_PROPERTY_RUN) || 5_000,
    env: { PHANTOM_KEYCHAIN: '0', HOME: mkdtempSync(path.join(tmpdir(), 'phantom-mcp-test-home-')) },
    setupFiles: ['./test/helpers/property-runs.ts'],
  },
});
