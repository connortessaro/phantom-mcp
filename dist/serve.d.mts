import type { Env } from './core/state.mts';
export type ServePhantomMcpOptions = {
    env?: Env;
    baseUrl?: string;
};
export declare function servePhantomMcp(options?: ServePhantomMcpOptions): Promise<void>;
