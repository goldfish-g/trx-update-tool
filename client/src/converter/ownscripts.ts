// The scripts and modules a builder keeps beside TRX.
//
// Since 1.11 TRX runs every script in the scripts/ beside it as it starts, and
// the init.lua of every folder in there; since 1.10 a script may require what
// lies in the modules/ beside it, as common.<name>. TRX ships files of its own
// in both, and a builder can add to them. Here all games share one TRX, so
// what a builder added moves into the game's own folder:
//
//   modules/trx_common/    their modules, and the names their scripts use follow
//   modules/trx_startup/   their scripts, which the game script runs first, in
//                          TRX's order: numbered, and init.lua is the list
//
// The game's own modules, too, go by the name of its folder (`mygame.doors`),
// which is another one here.
//
// What TRX ships is known by its contents (history.generated.ts) and stays
// TRX's: its scripts run anyway. Of one the builder only added lines to, the
// lines TRX has run already go. Where the builder changed a module of TRX
// itself, their scripts get theirs and TRX keeps its own.

import { engineVersion, names } from './engine.ts';
import { archiveRoot, laidOutGame, relativePath } from './gamedata.ts';
import { STOCK_BESIDE } from './history.generated.ts';
import { STARTUP_MODULE, tokenize } from './lua.ts';
import { isOneOf, isStock } from './stock.ts';
import type { MappedFile } from './types.ts';

const COMMON = 'trx_common';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** A line of TRX's startup scripts: a module of TRX that is required, and mostly set up. */
const SETS_UP = /^[ \t]*require\s*\(?\s*(["'])common\.([\w.-]+)\1\s*\)?(?:\s*\.\s*setup\s*\(\s*\))?[ \t]*;?[ \t]*$/gm;

/** What a string token says, without its quotes. */
function textOf(token: string): string {
    return token.replace(/^(?:["']|\[=*\[)/, '').replace(/(?:["']|\]=*\])$/, '');
}

/** The strings of a script, and whether each is what a require asks for. */
function strings(src: string): { start: number; end: number; text: string; required: boolean }[] {
    const tokens = tokenize(src).filter((t) => t.kind !== 'space' && t.kind !== 'comment');
    const word = (i: number) => (i >= 0 ? src.slice(tokens[i]!.start, tokens[i]!.end) : '');
    return tokens.flatMap((t, i) => (t.kind === 'string' || t.kind === 'long_string' ? [{
        start: t.start,
        end: t.end,
        text: textOf(src.slice(t.start, t.end)),
        required: word(i - 1) === 'require' || (/^[(,]$/.test(word(i - 1)) && word(i - 2) === 'require'),
    }] : []));
}

/** A script whose module names `follow` gives new names, as modules of the game that runs. */
function renamed(src: string, follow: (name: string, required: boolean) => string | null): string {
    let out = '';
    let at = 0;
    for (const { start, end, text, required } of strings(src)) {
        const to = follow(text.toLowerCase(), required);
        if (to === null) continue;
        out += src.slice(at, start) + `(trx.mod.current.name .. ".${to}")`;
        at = end;
    }
    return out + src.slice(at);
}

export type OwnScripts = {
    files: MappedFile[];
    /** The game script has to run STARTUP_MODULE first. */
    startup: boolean;
    notes: string[];
};

export async function takeOwnScripts(
    files: MappedFile[], modDir: string, release: number | null, upload: readonly MappedFile[],
): Promise<OwnScripts> {
    const made = release ?? 0;
    if (made < 10) return { files, startup: false, notes: [] };
    const prefix = `games/${modDir}/`;
    const loose = prefix + '_loose/';
    const root = archiveRoot(upload);
    // TRX sorts by the names as written, and runs what ends in .lua, not in .LUA.
    const written = new Map(upload.map((e) => [relativePath(e.path, root).toLowerCase(), e]));
    const beside = new Map(files.filter((f) => f.path.startsWith(loose)).map((f) => [f.path.slice(loose.length), f]));
    const nameOf = (rel: string) => (written.has(rel) ? relativePath(written.get(rel)!.path, root) : rel);
    const isTRXs = async (rel: string, file: MappedFile) => await isStock(file) || await isOneOf(file, STOCK_BESIDE[rel]);
    const changed: string[] = [];

    // Their scripts, in TRX's order: the loose ones, then the folders.
    const order = (a: string, b: string) => (nameOf(a) < nameOf(b) ? -1 : 1);
    const scripts: { rel: string; folder: string | null; src: string }[] = [];
    const program = engineVersion(upload)?.program;
    // A build on the way to 1.11 may run them too.
    if (made >= 11 || (program !== undefined && names(program, 'Lua startup script'))) {
        const loosely = [...beside.keys()].filter((rel) => /^scripts\/[^/]+\.lua$/.test(rel) && nameOf(rel).endsWith('.lua')).sort(order);
        const folders = [...beside.keys()].filter((rel) => /^scripts\/[^/]+\/init\.lua$/.test(rel)).sort(order);
        for (const rel of [...loosely, ...folders]) {
            const file = beside.get(rel)!;
            if (await isTRXs(rel, file)) continue;
            const folder = rel.endsWith('/init.lua') ? rel.slice(0, -'init.lua'.length) : null;
            let src = decoder.decode(file.data);
            if (STOCK_BESIDE[rel] !== undefined) {
                // One of TRX's with changes. A folder's sets up too much to run twice.
                src = folder !== null ? '' : src.replace(SETS_UP, (line, _quote, name: string) => (moduleAt(name) === null ? '' : line));
                if (tokenize(src).every((t) => t.kind === 'space' || t.kind === 'comment')) {
                    changed.push(rel);
                    continue;
                }
            }
            scripts.push({ rel, folder, src });
        }
    }

    /** The file of a module beside TRX, by the name after `common.`. */
    function moduleAt(name: string): string | null {
        const stem = `modules/${name.toLowerCase().replace(/\./g, '/')}`;
        return [`${stem}.lua`, `${stem}/init.lua`].find((rel) => beside.has(rel)) ?? null;
    }

    // Their modules that a script of theirs asks for, and what those ask for.
    const modules = new Map<string, MappedFile>();
    const isGameLua = (f: MappedFile) => f.path.startsWith(prefix) && !f.path.startsWith(loose) && /\.lua$/i.test(f.path);
    const inFolders = [...beside].filter(([rel]) => scripts.some(({ folder }) => folder !== null && rel.startsWith(folder)));
    const ask = [
        ...files.filter(isGameLua).map((f) => decoder.decode(f.data)),
        ...scripts.map(({ src }) => src),
        ...inFolders.map(([, f]) => decoder.decode(f.data)),
    ];
    for (let src = ask.pop(); src !== undefined; src = ask.pop()) {
        for (const { text } of strings(src)) {
            const rel = /^common\./i.test(text) ? moduleAt(text.slice('common.'.length)) : null;
            if (rel === null || modules.has(rel) || await isTRXs(rel, beside.get(rel)!)) continue;
            modules.set(rel, beside.get(rel)!);
            ask.push(decoder.decode(beside.get(rel)!.data));
        }
    }
    for (const [rel, file] of beside) {
        if (STOCK_BESIDE[rel] !== undefined && rel.startsWith('modules/') && !modules.has(rel) && !await isTRXs(rel, file)) changed.push(rel);
    }

    const dir = laidOutGame(upload)?.dir.toLowerCase() ?? null;
    const own = new Set(files.filter(isGameLua).map((f) => f.path.slice(prefix.length)));
    const follow = (folder: string | null) => (name: string, required: boolean): string | null => {
        if (required && folder !== null && /^\.[\w.-]+$/.test(name)) return `${STARTUP_MODULE}.${folder}${name}`;
        const [, at, rest] = /^([\w-]+)\.([\w.-]+)$/.exec(name) ?? [];
        if (at === undefined) return null;
        if (at === 'common') {
            const rel = moduleAt(rest!);
            return rel !== null && modules.has(rel) ? `${COMMON}.${rest}` : null;
        }
        const stem = `modules/${rest!.replace(/\./g, '/')}`;
        return required && at === dir && dir !== modDir.toLowerCase() && (own.has(`${stem}.lua`) || own.has(`${stem}/init.lua`)) ? rest! : null;
    };
    const rewrite = (path: string, src: string, folder: string | null = null): MappedFile => ({ path, data: encoder.encode(renamed(src, follow(folder))) });

    const moved = new Set<MappedFile>(modules.values());
    const out: MappedFile[] = [];
    for (const [rel, file] of modules) out.push(rewrite(`${prefix}modules/${COMMON}/${rel.slice('modules/'.length)}`, decoder.decode(file.data)));
    const list: string[] = [];
    scripts.forEach(({ rel, folder, src }, i) => {
        const stem = rel.slice('scripts/'.length).replace(/\/init\.lua$|\.lua$/, '');
        const name = `${i + 1}_${stem.replace(/[^\w-]/g, '_')}`;
        const at = `${prefix}modules/${STARTUP_MODULE}/${name}`;
        list.push(name);
        moved.add(beside.get(rel)!);
        out.push(rewrite(folder === null ? `${at}.lua` : `${at}/init.lua`, src, folder === null ? null : name));
        for (const [other, file] of inFolders) {
            if (folder === null || other === rel || !other.startsWith(folder)) continue;
            moved.add(file);
            out.push(rewrite(`${at}/${other.slice(folder.length)}`, decoder.decode(file.data), name));
        }
        // An injection the script declares, which TRX looks for beside it first and then in the game's injections/.
        for (const [path, { data }] of written) {
            const name = folder !== null && path.startsWith(folder) ? path.slice(folder.length) : '';
            if (!/^[^/]+\.bin$/.test(name) || files.some((f) => f.path === `${prefix}injections/${name}`)) continue;
            files.filter((f) => f.path === prefix + name && f.data === data).forEach((f) => moved.add(f));
            out.push({ path: `${prefix}injections/${name}`, data });
        }
    });
    if (list.length > 0) {
        out.push({
            path: `${prefix}modules/${STARTUP_MODULE}/init.lua`,
            data: encoder.encode('-- The scripts its builder kept beside TRX, which ran them as it started, in this order.\n'
                + `for _, name in ipairs({ ${list.map((name) => JSON.stringify(name)).join(', ')} }) do\n`
                + `  local ok, err = pcall(require, trx.mod.current.name .. ".${STARTUP_MODULE}." .. name)\n`
                + '  if not ok then trx.log.error(tostring(err)) end\nend\n'),
        });
    }

    const kept = files.filter((f) => !moved.has(f)).map((f) => {
        if (!isGameLua(f)) return f;
        const src = decoder.decode(f.data);
        const now = renamed(src, follow(null));
        return now === src ? f : { path: f.path, data: encoder.encode(now) };
    });
    const notes: string[] = [];
    const listed = (rels: Iterable<string>) => [...rels].map((rel) => nameOf(rel)).join(', ');
    if (list.length > 0) notes.push(`Runs what its builder added to the scripts of TRX before the game's own script: ${listed(scripts.map(({ rel }) => rel))}.`);
    if (modules.size > 0) notes.push(`Keeps the modules its scripts take from beside TRX: ${listed(modules.keys())}.`);
    if (changed.length > 0) notes.push(`Leaves out what its builder changed in TRX's own ${listed(changed)}, which TRX runs as it ships them.`);
    return { files: [...kept, ...out], startup: list.length > 0, notes };
}
