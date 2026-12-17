import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanDirs, tmp } from '../helpers/env.ts';

afterEach(cleanDirs);

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPESCRIPT_COMPILER = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const BUILD_TIMEOUT_MS = 120_000;

const filesUnder = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .sort();

describe('dist is the build of src', () => {
  it('has the same files with the same bytes as a fresh build', () => {
    const freshBuild = tmp('phantom-mcp-fresh-build-');
    execFileSync(process.execPath, [TYPESCRIPT_COMPILER, '-p', PACKAGE_ROOT, '--outDir', freshBuild], { cwd: PACKAGE_ROOT, stdio: 'pipe' });
    const committed = path.join(PACKAGE_ROOT, 'dist');
    expect(filesUnder(committed)).toEqual(filesUnder(freshBuild));
    for (const file of filesUnder(freshBuild)) {
      expect(readFileSync(path.join(committed, file), 'utf8'), `dist/${file} differs from a fresh build; run pnpm build and commit dist/`).toBe(readFileSync(path.join(freshBuild, file), 'utf8'));
    }
  }, BUILD_TIMEOUT_MS);
});
