// docs: The management session phantom login saves beside the Phantom key: the workspace id and the management token the server returns, with the site that issued them. phantom mcp reads it to manage the workspace the way the dashboard does. It is saved where the key is (the macOS Keychain behind a pointer file, or a mode 600 file) and goes only to the site that issued it. A sign-in from before phantom mcp existed saved none, so it asks for phantom logout and phantom login again
import path from 'node:path';
import { existsSync } from 'node:fs';
import { die } from "../core/errors.mjs";
import { apiBase } from "../core/request.mjs";
import { readSecret, removeSecret, writeSecret } from "../core/secrets.mjs";
import { stateDir } from "../core/state.mjs";
const SIGN_IN_AGAIN = 'Run phantom logout, then phantom login, so this computer can manage your Phantom workspace.';
const siteOf = (baseUrl) => new URL(apiBase(baseUrl)).origin;
export function managementSessionPath(env) {
    return path.join(stateDir(env), 'management');
}
export function saveManagementSession(env, baseUrl, session) {
    const saved = { site: siteOf(baseUrl), ...session };
    writeSecret(env, managementSessionPath(env), JSON.stringify(saved));
}
export function readManagementSession(env, baseUrl) {
    const file = managementSessionPath(env);
    if (!existsSync(file))
        die(`No management sign-in is saved on this computer. ${SIGN_IN_AGAIN}`, 'no_management_session');
    let saved;
    try {
        saved = JSON.parse(readSecret(env, file));
    }
    catch {
        return die(`The saved management sign-in is unreadable. ${SIGN_IN_AGAIN}`, 'bad_management_session');
    }
    const session = saved;
    if (!session || typeof session !== 'object' || typeof session.site !== 'string' || typeof session.workspaceId !== 'string' || typeof session.managementToken !== 'string') {
        die(`The saved management sign-in is incomplete. ${SIGN_IN_AGAIN}`, 'bad_management_session');
    }
    const site = siteOf(baseUrl);
    if (session.site !== site) {
        die(`The management sign-in phantom login saved was issued by ${session.site}, and PHANTOM_BASE_URL points at ${site}, so phantom won't send it there. Run phantom logout, then phantom login, to sign in to ${site}.`, 'management_origin_mismatch');
    }
    return { site: session.site, workspaceId: session.workspaceId, managementToken: session.managementToken };
}
export function forgetManagementSession(env) {
    const file = managementSessionPath(env);
    if (!existsSync(file))
        return false;
    removeSecret(file);
    return true;
}
