// docs: The CLI's state folder (~/.config/phantom, or PHANTOM_STATE_DIR): which folder holds phantom's settings right now (`stateDir`), moving an older phantom's ~/.config/phantom-key there when that is plainly safe (`moveOldStateFolder`), and writing private files in it (mode 600 in mode 700 folders)
import path from 'node:path';
import os from 'node:os';
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
const STATE_NAME = 'phantom';
const OLD_STATE_NAME = 'phantom-key';
const PHANTOM_ENTRIES = new Set(['local.json', 'chatgpt', 'local', 'key', 'keys', 'model', 'wallets', 'workspace', 'setup-json-was.json', 'setup-backups.json']);
const isPhantoms = (name) => PHANTOM_ENTRIES.has(name) || /^pending-[0-9a-f]+\.json$/.test(name);
const LINK_IN_WAITING = '.phantom-key-link';
const NOTICE_FILE = 'state-folder-notice';
export function stateDir(env) {
    return env.PHANTOM_STATE_DIR || stateFolderIn(path.join(os.homedir(), '.config'));
}
function stateFolderIn(config) {
    try {
        return planFor(config).use;
    }
    catch {
        return path.join(config, STATE_NAME);
    }
}
export function moveOldStateFolder(env, config = path.join(os.homedir(), '.config'), beforeStep = () => { }) {
    if (env.PHANTOM_STATE_DIR)
        return null;
    let failure;
    for (let look = 0; look < 5; look++) {
        try {
            const plan = planFor(config);
            if (plan.step === 'none')
                return plan.notice ? sayOnce(plan.use, plan.notice) : null;
            takeStep(plan, config, beforeStep);
        }
        catch (err) {
            failure = err;
        }
    }
    const { old, current } = foldersIn(config);
    const use = stateFolderIn(config);
    const why = failure.code ?? failure.message;
    return sayOnce(use, `phantom: could not move ${old} to ${current} (${why}), so phantom keeps its settings in ${use} for now.`);
}
function foldersIn(config) {
    return { old: path.join(config, OLD_STATE_NAME), current: path.join(config, STATE_NAME), waiting: path.join(config, LINK_IN_WAITING) };
}
function kindAt(p) {
    try {
        const found = lstatSync(p);
        return found.isSymbolicLink() ? 'link' : found.isDirectory() ? 'folder' : 'file';
    }
    catch (err) {
        const code = err.code;
        if (code === 'ENOENT' || code === 'ENOTDIR')
            return 'missing';
        throw err;
    }
}
function leadsToFolder(p) {
    try {
        return statSync(p).isDirectory();
    }
    catch {
        return false;
    }
}
function namesIn(folder) {
    try {
        return readdirSync(folder);
    }
    catch {
        return null;
    }
}
function someOf(names) {
    return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
}
function planFor(config) {
    const { old, current, waiting } = foldersIn(config);
    const keepOld = (why, fix) => ({ step: 'none', use: old, notice: `phantom: ${why}, so phantom keeps its settings in ${old} and moves nothing. ${fix}` });
    const oldKind = kindAt(old);
    const newKind = kindAt(current);
    if (oldKind === 'link') {
        const target = readlinkSync(old);
        if (path.resolve(config, target) === current) {
            return { step: kindAt(waiting) === 'link' ? 'link' : 'none', use: current };
        }
        return keepOld(`${old} is a link to ${target}`, `To use ${current} instead, remove just the link with \`rm ${old}\` (no -r and no slash at the end: those delete what it points to), then \`ln -s ${target} ${current}\`.`);
    }
    if (oldKind !== 'folder') {
        if (oldKind === 'missing' && kindAt(waiting) === 'link')
            return { step: 'link', use: current };
        if (newKind === 'missing' || leadsToFolder(current))
            return { step: 'none', use: current };
        return keepOld(`${current} is not a folder`, 'Move or rename it, and phantom will use that name.');
    }
    if (newKind === 'missing')
        return { step: 'move', use: old };
    if (newKind === 'link') {
        return keepOld(`${current} is a link to ${readlinkSync(current)}`, `To move them, remove just that link with \`rm ${current}\` (no -r and no slash at the end: those delete what it points to), and run phantom again.`);
    }
    const inNew = namesIn(current);
    if (inNew === null)
        return keepOld(`${current} is not a folder phantom can read`, 'Move or rename it, then run phantom again.');
    if (inNew.some(isPhantoms)) {
        const oldToo = (namesIn(old) ?? []).some(isPhantoms);
        const notice = `phantom: ${old} is no longer read. phantom keeps its settings in ${current}. Copy anything you still need from the old folder, then delete it.`;
        return oldToo ? { step: 'none', use: current, notice } : { step: 'none', use: current };
    }
    if (inNew.length === 0)
        return { step: 'move', use: old };
    return keepOld(`${current} holds files that are not phantom's (${someOf(inNew)})`, `Those files belong to another tool: move them somewhere that tool can find them, remove the empty folder with \`rmdir ${current}\`, and run phantom again.`);
}
function takeStep(plan, config, beforeStep) {
    const { old, current, waiting } = foldersIn(config);
    if (plan.step === 'move') {
        beforeStep('prepare-link');
        try {
            symlinkSync(STATE_NAME, waiting);
        }
        catch (err) {
            if (err.code !== 'EEXIST')
                throw err;
        }
        beforeStep('rename');
        // Takes the place of an empty ~/.config/phantom, and fails if anything was written into it since phantom looked.
        renameSync(old, current);
    }
    chmodSync(current, 0o700);
    beforeStep('link');
    renameSync(waiting, old);
}
function sayOnce(folder, notice) {
    const record = path.join(folder, NOTICE_FILE);
    try {
        if (readFileSync(record, 'utf8') === notice)
            return null;
    }
    catch {
    }
    try {
        writeFileSync(record, notice, { mode: 0o600 });
    }
    catch {
    }
    return notice;
}
/**
 * Makes `folder` exist and be private to this user (mode 700), and the same for each folder between
 * the state folder and it, such as `keys/`. Folders made before 1.4.2 were mode 755, and `mkdir`'s
 * mode does nothing to a folder that is already there, so it is set here every time a secret is written.
 *
 * Only the CLI's own folders change. The folders above the state folder are the user's, and a
 * `folder` outside the state folder is left as it is.
 */
export function makePrivateFolder(env, folder) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const state = path.resolve(stateDir(env));
    const below = path.relative(state, path.resolve(folder));
    if (below.startsWith('..') || path.isAbsolute(below))
        return;
    let current = state;
    chmodSync(current, 0o700);
    for (const part of below.split(path.sep).filter(Boolean)) {
        current = path.join(current, part);
        chmodSync(current, 0o700);
    }
}
export function writePrivate(env, file, text) {
    makePrivateFolder(env, path.dirname(file));
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, text, { mode: 0o600 });
    renameSync(temp, file);
}
