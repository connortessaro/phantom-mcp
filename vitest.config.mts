import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: { PHANTOM_KEYCHAIN: '0', HOME: mkdtempSync(path.join(tmpdir(), 'phantom-mcp-test-home-')) },
  },
});
