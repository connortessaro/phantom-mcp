import { type Env } from '../core/state.mts';
export type ManagementSession = {
    site: string;
    workspaceId: string;
    managementToken: string;
};
export declare function managementSessionPath(env: Env): string;
export declare function saveManagementSession(env: Env, baseUrl: string | undefined, session: Omit<ManagementSession, 'site'>): void;
export declare function readManagementSession(env: Env, baseUrl: string | undefined): ManagementSession;
export declare function forgetManagementSession(env: Env): boolean;
