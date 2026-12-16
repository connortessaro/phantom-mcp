export declare class PhantomApiError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string, message: string);
}
export declare class CliError extends Error {
    readonly code: string;
    readonly exitCode: number;
    constructor(message: string, code?: string, exitCode?: number);
}
export declare function die(msg: string, code?: string, exitCode?: number): never;
