import * as z from 'zod/v4';
import type { Env } from '../core/state.mts';
export type WorkspaceKeyView = {
    id: string;
    name: string;
    prefix: string;
    is_active: boolean;
    spent_usd: number;
    limit_usd: number | null;
    budget_usd: number | null;
    rate_usd_per_min: number | null;
    period_days: number | null;
    expires_at: string;
};
export type WorkspaceChargeView = {
    model: string;
    why: string | null;
    prompt_tokens: number;
    completion_tokens: number;
    cost_usd: number;
    created_at: string;
};
export type WorkspaceAccessView = {
    id: string;
    kind: string;
    expires_at: string | null;
    created_at: string;
};
export type WorkspaceView = {
    id: string;
    name: string;
    account_linked: boolean;
    balance_usd: number;
    billing_state: string | null;
    held_usd: number;
    access: WorkspaceAccessView[];
    keys: WorkspaceKeyView[];
    charges: WorkspaceChargeView[];
};
export type WorkspaceClient = {
    call<Answer>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', pathInsideWorkspace: string, schema: z.ZodType<Answer>, body?: unknown): Promise<Answer>;
};
export declare function workspaceClientFromSavedSession(env: Env, baseUrl: string | undefined): WorkspaceClient;
