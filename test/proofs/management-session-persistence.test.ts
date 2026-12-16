// docs: Proof about the saved management session on disk. Saving then reading returns the same session for any workspace id and token, and saving again replaces it; the file is mode 600 inside folders of mode 700 with no half-written leftovers; and whatever bytes the file holds, reading gives either a complete session for this site or a sentence that says to sign in again, never another kind of failure and never the token in that sentence
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { forgetManagementSession, managementSessionPath, readManagementSession, saveManagementSession } from '../../src/agents/management-session.mts';
import { CliError } from '../../src/core/errors.mts';
import { cleanDirs, tenv, tmp } from '../helpers/env.ts';
import { BASE } from '../helpers/fetch.ts';
import { anyUtf16String } from '../helpers/tool-calls.ts';

afterEach(cleanDirs);

const aSession = fc.record({ workspaceId: fc.oneof(anyUtf16String, fc.string({ unit: 'grapheme', maxLength: 12 })), managementToken: fc.oneof(anyUtf16String, fc.string({ unit: 'binary', maxLength: 64 })) });

const modeOf = (file: string) => statSync(file).mode & 0o777;

const aFileContentThatIsNotAKeychainPointer = fc
  .oneof(
    fc.string({ unit: 'binary', maxLength: 80 }),
    fc.jsonValue().map((value) => JSON.stringify(value)),
    fc.record(
      { site: fc.oneof(fc.constant(BASE), fc.string({ maxLength: 12 }), fc.integer(), fc.constant(null)), workspaceId: fc.oneof(fc.string({ maxLength: 8 }), fc.integer(), fc.constant(null)), managementToken: fc.oneof(fc.string({ maxLength: 8 }), fc.integer(), fc.constant(null)) },
      { requiredKeys: [] },
    ).map((record) => JSON.stringify(record)),
  )
  .filter((content) => !content.trim().startsWith('pai-keychain:'));

describe('management session on disk', () => {
  it('reads back exactly what was saved, for any workspace id and token', () => {
    fc.assert(
      fc.property(aSession, (session) => {
        const env = tenv();
        saveManagementSession(env, BASE, session);
        expect(readManagementSession(env, BASE)).toEqual({ site: BASE, ...session });
      }),
    );
  });

  it('saving again replaces the session, and saving the same one twice is the same as once', () => {
    fc.assert(
      fc.property(aSession, aSession, (first, second) => {
        const env = tenv();
        saveManagementSession(env, BASE, first);
        saveManagementSession(env, BASE, second);
        const afterSecond = readManagementSession(env, BASE);
        saveManagementSession(env, BASE, second);
        expect(readManagementSession(env, BASE)).toEqual(afterSecond);
        expect(afterSecond).toEqual({ site: BASE, ...second });
      }),
    );
  });

  it('keeps the file private, in private folders, with nothing else left beside it', () => {
    fc.assert(
      fc.property(aSession, fc.array(fc.stringMatching(/^[a-z]{1,6}$/), { maxLength: 3 }), (session, folders) => {
        const stateFolder = path.join(tmp('phantom-nested-state-'), ...folders);
        mkdirSync(stateFolder, { recursive: true, mode: 0o755 });
        const env = tenv({ PHANTOM_STATE_DIR: stateFolder });
        saveManagementSession(env, BASE, session);
        saveManagementSession(env, BASE, session);
        expect(modeOf(managementSessionPath(env))).toBe(0o600);
        expect(modeOf(stateFolder)).toBe(0o700);
        expect(readdirSync(stateFolder)).toEqual(['management']);
      }),
    );
  });

  it('saved over a file left with open permissions, the saved file is private again', () => {
    fc.assert(
      fc.property(aSession, fc.constantFrom(0o644, 0o666, 0o777), (session, looseMode) => {
        const env = tenv();
        saveManagementSession(env, BASE, session);
        writeFileSync(managementSessionPath(env), 'loose', { mode: looseMode });
        saveManagementSession(env, BASE, session);
        expect(modeOf(managementSessionPath(env))).toBe(0o600);
      }),
    );
  });

  it('whatever the file holds, reading gives a complete session for this site or a sign-in-again sentence without the token', () => {
    fc.assert(
      fc.property(aFileContentThatIsNotAKeychainPointer, (content) => {
        const env = tenv();
        saveManagementSession(env, BASE, { workspaceId: 'ws_1', managementToken: 'placeholder' });
        writeFileSync(managementSessionPath(env), content);
        let outcome: unknown;
        try {
          outcome = readManagementSession(env, BASE);
        } catch (error) {
          outcome = error;
        }
        if (outcome instanceof CliError) {
          expect(['bad_management_session', 'management_origin_mismatch']).toContain(outcome.code);
          expect(outcome.message).toMatch(/phantom logout, then phantom login/);
          const tokenInContent = (() => {
            try {
              return (JSON.parse(content) as { managementToken?: unknown }).managementToken;
            } catch {
              return undefined;
            }
          })();
          if (typeof tokenInContent === 'string' && tokenInContent.length > 3) expect(outcome.message).not.toContain(tokenInContent);
        } else {
          expect(outcome).toEqual({ site: BASE, workspaceId: expect.any(String), managementToken: expect.any(String) });
        }
      }),
    );
  });

  it('a missing file is a sign-in-again sentence, and forgetting is true once and then false, leaving it missing', () => {
    const env = tenv();
    expect(() => readManagementSession(env, BASE)).toThrow(expect.objectContaining({ code: 'no_management_session' }));
    saveManagementSession(env, BASE, { workspaceId: 'ws_1', managementToken: 'token' });
    expect(forgetManagementSession(env)).toBe(true);
    expect(forgetManagementSession(env)).toBe(false);
    expect(() => readManagementSession(env, BASE)).toThrow(expect.objectContaining({ code: 'no_management_session' }));
  });
});
