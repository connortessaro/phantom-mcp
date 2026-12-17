export class PhantomApiError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.name = 'PhantomApiError';
        this.status = status;
        this.code = code;
    }
}
export class CliError extends Error {
    code;
    exitCode;
    constructor(message, code = 'cli_error', exitCode = 1) {
        super(message);
        this.name = 'CliError';
        this.code = code;
        this.exitCode = exitCode;
    }
}
export function die(msg, code = 'cli_error', exitCode = 1) {
    throw new CliError(msg, code, exitCode);
}
