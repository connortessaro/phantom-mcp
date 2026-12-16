// docs: The calls phantom mcp makes to the workspace API (/v1/workspaces/<id>/...), the same ones the dashboard makes, with the management token phantom login saved as the Bearer credential. `workspaceClientFromSavedSession` stops with the sign-in-again sentence when there is no usable saved session. The types are the parts of the workspace the tools read
import { readManagementSession } from "../agents/management-session.mjs";
import { request } from "../core/request.mjs";
export function workspaceClientFromSavedSession(env, baseUrl) {
    const session = readManagementSession(env, baseUrl);
    const workspacePath = `/workspaces/${encodeURIComponent(session.workspaceId)}`;
    return {
        call: (method, pathInsideWorkspace, body) => request(method, `${workspacePath}${pathInsideWorkspace}`, session.managementToken, body, baseUrl),
    };
}
