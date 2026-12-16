export type Env = Record<string, string | undefined>;
export type MoveStep = 'prepare-link' | 'rename' | 'link';
export declare function stateDir(env: Env): string;
export declare function moveOldStateFolder(env: Env, config?: string, beforeStep?: (step: MoveStep) => void): string | null;
/**
 * Makes `folder` exist and be private to this user (mode 700), and the same for each folder between
 * the state folder and it, such as `keys/`. Folders made before 1.4.2 were mode 755, and `mkdir`'s
 * mode does nothing to a folder that is already there, so it is set here every time a secret is written.
 *
 * Only the CLI's own folders change. The folders above the state folder are the user's, and a
 * `folder` outside the state folder is left as it is.
 */
export declare function makePrivateFolder(env: Env, folder: string): void;
export declare function writePrivate(env: Env, file: string, text: string): void;
