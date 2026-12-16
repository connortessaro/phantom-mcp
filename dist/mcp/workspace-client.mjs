// docs: The calls phantom mcp makes to the workspace API (/v1/workspaces/<id>/...), the same ones the dashboard makes, with the management token phantom login saved as the Bearer credential. `workspaceClientFromSavedSession` stops with the sign-in-again sentence when there is no usable saved session. The types are the parts of the workspace the tools read
import * as z from 'zod/v4';
import { readManagementSession } from "../agents/management-session.mjs";
import { PhantomApiError, die } from "../core/errors.mjs";
import { request } from "../core/request.mjs";
const DOT_SEGMENT = /^\.{1,2}$/;
function dieIfAnyPathSegmentIsADotSegment(path) {
    if (path.split('/').some((segment) => DOT_SEGMENT.test(segment))) {
        die('An id of "." or ".." would send the request to another path than this tool\'s own, so nothing was sent. Use an id from the matching list tool.', 'id_is_a_dot_segment');
    }
}
export function workspaceClientFromSavedSession(env, baseUrl) {
    const session = readManagementSession(env, baseUrl);
    const workspacePath = `/workspaces/${encodeURIComponent(session.workspaceId)}`;
    return {
        async call(method, pathInsideWorkspace, schema, body) {
            const path = `${workspacePath}${pathInsideWorkspace}`;
            dieIfAnyPathSegmentIsADotSegment(path);
            try {
                return await request(method, path, session.managementToken, schema, body, baseUrl);
            }
            catch (error) {
                if (error instanceof PhantomApiError && error.status === 401) {
                    throw new PhantomApiError(401, error.code, 'This sign-in no longer works. Run `phantom logout, then phantom login` in the CLI, or sign in on /keys.');
                }
                throw error;
            }
        },
    };
}
