// docs: Calls to Phantom's server: `apiBase` (the PHANTOM_BASE_URL it is given, https only, or phantom.codes), `request` with a Bearer key and a 30-second deadline, `fetchAnswer`, and the sentences for its error answers and for a network that won't connect
import * as z from 'zod/v4';
import { PhantomApiError, die } from "./errors.mjs";
export const DEFAULT_BASE_URL = 'https://phantom.codes/v1';
export const REQUEST_TIMEOUT_MS = 30_000;
async function readAnswer(res) {
    const contentType = res.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
    const text = await res.text();
    if (text.trim() === '')
        return { json: {}, kind: 'empty', contentType };
    try {
        return { json: JSON.parse(text), kind: 'json', contentType };
    }
    catch {
        return { json: {}, kind: 'text', contentType };
    }
}
export function answerError(status, answer) {
    if (answer.kind === 'json')
        return apiError(status, answer.json);
    if (status === 429) {
        return new PhantomApiError(429, 'rate_limited', 'Phantom AI is rate-limiting requests right now (HTTP 429). Wait a minute and try again.');
    }
    if (status === 502 || status === 503 || status === 504) {
        return new PhantomApiError(status, String(status), `Phantom AI is not answering right now (HTTP ${status}). Wait a minute and try again.`);
    }
    const what = answer.kind === 'empty' ? 'an empty answer' : 'an error page instead of data';
    return new PhantomApiError(status, String(status), `Phantom AI sent ${what} (HTTP ${status}). Check PHANTOM_BASE_URL, and try again in a minute.`);
}
const UNREACHABLE = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ConnectionRefused', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
export function explainNetworkError(err, host = 'Phantom AI') {
    if (!(err instanceof TypeError))
        return null;
    const ownCode = err.code;
    if (err.message !== 'fetch failed' && !ownCode)
        return null;
    const cause = (err.cause ?? {});
    const code = ownCode ?? cause.code ?? '';
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) {
        return `phantom could not make a secure connection to ${host} (${code}). A work network or a VPN can cause this. Try another network.`;
    }
    if (UNREACHABLE.has(code) || !cause.message)
        return `phantom could not reach ${host}. Check that you are online, then try again.`;
    return `phantom could not reach ${host} (${cause.message}). Check that you are online, then try again.`;
}
export async function fetchAnswer(url, init, label, timeoutMs = REQUEST_TIMEOUT_MS, mode) {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), Math.max(1, timeoutMs));
    timer.unref();
    const signal = init.signal ? AbortSignal.any([init.signal, deadline.signal]) : deadline.signal;
    try {
        const res = await fetch(url, { ...init, signal });
        return mode === 'stream' ? { res } : { res, answer: await readAnswer(res) };
    }
    catch (err) {
        if (deadline.signal.aborted) {
            die(`Phantom AI did not answer ${label} within ${Math.max(1, Math.round(timeoutMs / 1000))} seconds. Check your connection and try again.`, 'request_timeout');
        }
        const sentence = explainNetworkError(err, new URL(url).host);
        if (sentence)
            die(sentence, 'network_error');
        throw err;
    }
    finally {
        clearTimeout(timer);
    }
}
export async function request(method, path, apiKey, schema, body, baseUrl, headers = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    const { res, answer } = await fetchAnswer(`${apiBase(baseUrl)}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${apiKey}`,
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    }, `${method} ${path}`, timeoutMs);
    if (!res.ok)
        throw answerError(res.status, answer);
    const typeNote = answer.contentType ? ` (${answer.contentType})` : '';
    if (answer.kind !== 'json') {
        throw new PhantomApiError(res.status, 'unexpected_response', `Phantom AI sent an unexpected answer (HTTP ${res.status}${typeNote}).`);
    }
    const parsed = schema.safeParse(answer.json);
    if (!parsed.success) {
        const fields = parsed.error.issues.map((issue) => issue.path.join('.')).filter(Boolean);
        const fieldNote = fields.length > 0 ? ` Missing or invalid: ${fields.join(', ')}.` : '';
        throw new PhantomApiError(res.status, 'unexpected_response', `Phantom AI sent unexpected data (HTTP ${res.status}${typeNote}).${fieldNote}`);
    }
    return parsed.data;
}
export function apiBase(baseUrl) {
    return httpsOnly(baseUrl || DEFAULT_BASE_URL);
}
export function httpsOnly(baseUrl) {
    let protocol = '';
    try {
        protocol = new URL(baseUrl).protocol;
    }
    catch {
        die(`PHANTOM_BASE_URL is not a web address: ${baseUrl}`, 'base_url_invalid');
    }
    if (protocol !== 'https:') {
        die(`PHANTOM_BASE_URL must start with https://, not ${baseUrl}. phantom sends your API key there, so it refuses plain http, even on localhost.`, 'base_url_insecure');
    }
    return baseUrl;
}
const CODE_SENTENCES = {
    invalid_key: 'Phantom AI does not accept this key. It may be mistyped, revoked or expired. Check the key in PHANTOM_API_KEY.',
};
const isNonBlankString = (value) => typeof value === 'string' && value.trim() !== '';
export function apiError(status, json) {
    json = json && typeof json === 'object' ? json : {};
    const err = json.error;
    const detail = json.detail;
    let code = String(status);
    let msg = `HTTP ${status}`;
    if (err && typeof err === 'object' && !Array.isArray(err)) {
        const e = err;
        code = isNonBlankString(e.code) ? e.code : code;
        msg = isNonBlankString(e.message) ? e.message : msg;
    }
    else if (typeof err === 'string') {
        msg = isNonBlankString(detail) ? detail : (CODE_SENTENCES[err] ?? (isNonBlankString(err) ? err : msg));
        code = /^[a-z][a-z0-9_]*$/.test(err) ? err : `http_${status}`;
    }
    else if (isNonBlankString(detail)) {
        msg = detail;
        const c = json.code;
        if (isNonBlankString(c))
            code = c;
    }
    return new PhantomApiError(status, code, msg);
}
