import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type Env = Record<string, string | undefined>;

const dirs: string[] = [];

export function tmp(prefix = 'phantom-test-'): string {
  const d = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

export function tenv(extra: Env = {}): Env {
  return { PHANTOM_STATE_DIR: tmp('phantom-state-'), HOME: tmp('phantom-home-'), PHANTOM_BASE_URL: 'https://test.local', PHANTOM_CATALOG_URL: 'off', ...extra };
}

export function cleanDirs(): void {
  for (const d of dirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {}
  }
}
