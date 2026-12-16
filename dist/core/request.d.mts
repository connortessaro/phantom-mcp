import * as z from 'zod/v4';
import { PhantomApiError } from './errors.mts';
export declare const DEFAULT_BASE_URL = "https://phantom.codes/v1";
export declare const REQUEST_TIMEOUT_MS = 30000;
export type Answer = {
    json: unknown;
    kind: 'json' | 'empty' | 'text';
    contentType: string;
};
export declare function answerError(status: number, answer: Answer): PhantomApiError;
export declare function explainNetworkError(err: unknown, host?: string): string | null;
export declare function fetchAnswer(url: string, init: RequestInit, label: string, timeoutMs?: number): Promise<{
    res: Response;
    answer: Answer;
}>;
export declare function fetchAnswer(url: string, init: RequestInit, label: string, timeoutMs: number | undefined, mode: 'stream'): Promise<{
    res: Response;
}>;
export declare function request<T>(method: string, path: string, apiKey: string, schema: z.ZodType<T>, body?: unknown, baseUrl?: string, headers?: Record<string, string>, timeoutMs?: number): Promise<T>;
export declare function apiBase(baseUrl?: string): string;
export declare function httpsOnly(baseUrl: string): string;
export declare function apiError(status: number, json: unknown): PhantomApiError;
