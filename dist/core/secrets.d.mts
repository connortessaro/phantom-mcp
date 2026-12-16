import { type Env } from './state.mts';
export declare const keychain: {
    get(id: string): string | null;
    set(id: string, label: string, value: string): boolean;
    delete(id: string): boolean;
};
export declare function keychainOn(env: Env): boolean;
export declare function writeSecret(env: Env, file: string, value: string): void;
export declare function readSecret(env: Env, file: string): string;
export declare function removeSecret(file: string): void;
