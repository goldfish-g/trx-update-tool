import { unzipSync, gunzipSync } from 'fflate';
import { GOLD_MARKER } from './basegame.ts';
import { archiveEngine, ENGINE_FILE } from './engine.ts';
import { legacyPath } from './legacy.ts';
import { levelFileGame } from './level.ts';
import { decodeLzma } from './lzma.ts';
import { parseTR2Script } from './tombpc.ts';
import type { GameVersion, MappedFile, Language } from './types.ts';

const LEVEL_EXTS = ['.phd', '.tr2', '.psx', '.tub'];
const MUSIC_EXTS = ['.flac', '.ogg', '.mp3', '.wav', '.wma'];
const SFX_EXTS   = ['.sfx'];
const FMV_EXTS   = ['.mp4', '.mkv', '.mpeg', '.avi', '.webm', '.ogv', '.rpl', '.fmv', '.bik'];
const AUDIO_EXTS = ['.wad'];
const REMASTER_SKIP_EXTS = ['.trg', '.dds', '.trm', '.pdp', '.map', '.tex'];
const ROOT_MARKERS = ['data', 'datag', 'fmv', 'music', 'audio', 'cuts', 'tracks', 'sfx'];
/** Where a laid-out archive's engine cfg/ data files wait until mapFiles knows whether the game has its own. */
const CFG_DATA = '_meta/cfg_data/';

const LANG_NAMES: Record<string, string> = {
    de: 'German',   en: 'English',  es: 'Spanish',
    fr: 'French',   it: 'Italian',  ja: 'Japanese',
    ru: 'Russian',
};

function getExt(path: string): string {
    const dot = path.lastIndexOf('.');
    return dot >= 0 ? path.substring(dot) : '';
}

function hasExt(ext: string, list: string[]): boolean {
    for (let i = 0; i < list.length; i++) {
        if (ext === list[i]) return true;
    }
    return false;
}

const ZIP_METHOD_LZMA = 14;

// Reads the entries fflate cannot inflate, compressed with LZMA as 7-Zip
// writes them, straight from the central directory.
function extractLzmaEntries(data: Uint8Array, names: Set<string>): MappedFile[] {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let end = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error('The zip archive is damaged: its directory is missing.');

    let count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const locator = end - 20;
    if (locator >= 0 && view.getUint32(locator, true) === 0x07064b50) {
        const zip64 = Number(view.getBigUint64(locator + 8, true));
        count = Number(view.getBigUint64(zip64 + 32, true));
        at = Number(view.getBigUint64(zip64 + 48, true));
    }

    const decoder = new TextDecoder();
    const entries: MappedFile[] = [];
    for (let i = 0; i < count; i++) {
        let compressedSize = view.getUint32(at + 20, true);
        let size = view.getUint32(at + 24, true);
        const nameLength = view.getUint16(at + 28, true);
        const extraLength = view.getUint16(at + 30, true);
        const commentLength = view.getUint16(at + 32, true);
        let localOffset = view.getUint32(at + 42, true);
        const name = decoder.decode(data.subarray(at + 46, at + 46 + nameLength));

        // Sizes and offsets past 4 GB live in the ZIP64 extra field.
        let extra = at + 46 + nameLength;
        const extraEnd = extra + extraLength;
        while (extra + 4 <= extraEnd) {
            const id = view.getUint16(extra, true);
            let field = extra + 4;
            if (id === 0x0001) {
                if (size === 0xffffffff) { size = Number(view.getBigUint64(field, true)); field += 8; }
                if (compressedSize === 0xffffffff) { compressedSize = Number(view.getBigUint64(field, true)); field += 8; }
                if (localOffset === 0xffffffff) { localOffset = Number(view.getBigUint64(field, true)); }
            }
            extra += 4 + view.getUint16(extra + 2, true);
        }
        at = extraEnd + commentLength;
        if (!names.has(name)) continue;

        // A version, the length of the properties, the properties, then the stream.
        const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
        const propsSize = view.getUint16(start + 2, true);
        const props = data.subarray(start + 4, start + 4 + propsSize);
        const stream = data.subarray(start, start + compressedSize);
        entries.push({ path: name, data: decodeLzma(props, stream, 4 + propsSize, size) });
    }
    return entries;
}

function extractZip(data: Uint8Array): MappedFile[] {
    const entries: MappedFile[] = [];
    const lzmaNames = new Set<string>();
    const decompressed = unzipSync(data, {
        filter: (file) => {
            if (file.compression !== ZIP_METHOD_LZMA) return true;
            lzmaNames.add(file.name);
            return false;
        },
    });
    const keys = Object.keys(decompressed);
    for (let i = 0; i < keys.length; i++) {
        const path = keys[i];
        if (path.endsWith('/')) continue;
        entries.push({ path: path, data: decompressed[path] });
    }
    if (lzmaNames.size > 0) {
        const lzmaEntries = extractLzmaEntries(data, lzmaNames);
        for (let i = 0; i < lzmaEntries.length; i++) {
            if (!lzmaEntries[i].path.endsWith('/')) entries.push(lzmaEntries[i]);
        }
    }
    return entries;
}

function extractTarGz(data: Uint8Array): MappedFile[] {
    const tarData = gunzipSync(data);
    return parseTar(tarData);
}

function tarString(data: Uint8Array, offset: number, len: number): string {
    let s = '';
    for (let i = 0; i < len; i++) {
        if (data[offset + i] === 0) break;
        s += String.fromCharCode(data[offset + i]);
    }
    return s;
}

function tarOctal(data: Uint8Array, offset: number, len: number): number {
    const s = tarString(data, offset, len).trim();
    return parseInt(s, 8) || 0;
}

function parseTar(data: Uint8Array): MappedFile[] {
    const entries: MappedFile[] = [];
    let offset = 0;

    while (offset + 512 <= data.length) {
        let allZero = true;
        for (let i = 0; i < 512; i++) {
            if (data[offset + i] !== 0) { allZero = false; break; }
        }
        if (allZero) break;

        let name = tarString(data, offset, 100);
        const size = tarOctal(data, offset + 124, 12);
        const typeFlag = data[offset + 156];
        const prefix = tarString(data, offset + 345, 155);

        if (prefix) name = prefix + '/' + name;

        offset += 512;

        if ((typeFlag === 0 || typeFlag === 48) && size > 0) {
            const fileData = data.slice(offset, offset + size);
            entries.push({ path: name, data: fileData });
        }

        offset += Math.ceil(size / 512) * 512;
    }

    return entries;
}

function detectRoot(entries: readonly MappedFile[]): string {
    const candidates: Record<string, number> = {};
    for (let i = 0; i < entries.length; i++) {
        const path = entries[i].path.replace(/\\/g, '/');
        const parts = path.toLowerCase().split('/');
        for (let j = 0; j < parts.length - 1; j++) {
            for (let k = 0; k < ROOT_MARKERS.length; k++) {
                if (parts[j] === ROOT_MARKERS[k]) {
                    let root = path.split('/').slice(0, j).join('/');
                    if (root) root += '/';
                    candidates[root] = (candidates[root] || 0) + 1;
                }
            }
        }
    }

    let bestRoot = '';
    let bestCount = 0;
    const keys = Object.keys(candidates);
    for (let i = 0; i < keys.length; i++) {
        if (candidates[keys[i]] > bestCount) {
            bestCount = candidates[keys[i]];
            bestRoot = keys[i];
        }
    }

    return bestRoot;
}

/**
 * The directory the game is in, with its slash, and the files that do not
 * belong to it. An archive can bring a game for Windows and for a Mac, each
 * with all its files (TRCustoms 2315). The one with the Windows program is the
 * game then: it is the one the converter knows, and a Mac's pictures are in a
 * format TRX cannot read. Of the other only a level stays that the Windows one
 * lacks: a save knows its level by the place in the list, and the script is the
 * same for both.
 *
 * A directory without a level is not the game while another has some: an old
 * game that runs in DOSBox can bring that one's manuals and settings in
 * directories named like a game's (TRCustoms 2235 and sixteen more).
 */
function gameFolders(entries: readonly MappedFile[]): { root: string; isLeftOut: (path: string) => boolean } {
    const paths = entries.map(({ path }) => path.replace(/\\/g, '/'));
    const levels = new Map<string, Set<string>>();
    for (const path of paths) {
        const [, folder, name] = /^(.*\/)?datag?\/([^/.][^/]*\.(?:phd|tub|tr2))$/i.exec(path) ?? [];
        if (name !== undefined) levels.set(folder ?? '', (levels.get(folder ?? '') ?? new Set()).add(name.toLowerCase()));
    }
    const detected = detectRoot(entries);
    const root = levels.size === 0 || levels.has(detected) ? detected : [...levels].reduce((most, next) => (next[1].size > most[1].size ? next : most))[0];
    const hasProgram = (folder: string): boolean => paths.some((path) => path.startsWith(folder) && /^[^/]+\.exe$/i.test(path.slice(folder.length)));
    // The same game: one of the two has every level of the other. A title level alone says nothing, most games have one.
    const isCopyOf = (folder: string, other: string): boolean => {
        const [fewer, more] = [levels.get(folder) ?? new Set<string>(), levels.get(other) ?? new Set<string>()].sort((a, b) => a.size - b.size);
        return [...fewer].some((name) => !/^title\./.test(name)) && [...fewer].every((name) => more.has(name));
    };
    const only = { root, isLeftOut: () => false };
    if (hasProgram(root)) return only;
    const windows = [...levels.keys()].find((folder) => hasProgram(folder) && isCopyOf(folder, root));
    if (windows === undefined) return only;
    const copies = [...levels.keys()].filter((folder) => !windows.startsWith(folder) && !hasProgram(folder) && isCopyOf(folder, windows));
    const isLeftOut = (path: string): boolean => {
        const copy = copies.find((folder) => path.startsWith(folder));
        const level = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
        return copy !== undefined && !(levels.get(copy)?.has(level) && !levels.get(windows)?.has(level));
    };
    return { root: windows, isLeftOut };
}

/** The directory of an archive the game is in, with its slash: beside its program, or where the files for it are laid out. */
export function archiveRoot(entries: readonly MappedFile[]): string {
    return laidOutGame(entries)?.root ?? gameFolders(entries).root;
}

/** What the whole archive holds, which decides where some of its files go. */
type ArchiveShape = {
    /** It has a game laid out for TRX 1.5 or later, in games/<mod>/. */
    laidOutArchive: boolean;
    /** It has the game flow of a game of its own, for TR1X, TR2X or TRX up to 1.4. */
    ownGameflow: boolean;
    /** The directory under games/ that holds the game, lowercase, where the archive lays one out. */
    gameDir: string | null;
    /** Levels a script names that do not end as levels do, lowercase (TRCustoms 2081 has its title in frontend.trn). */
    oddLevels: ReadonlySet<string>;
};

function classifyFile(lowerPath: string, _originalRelPath: string, modId: string, { laidOutArchive, ownGameflow, gameDir, oddLevels }: ArchiveShape): string | null {
    const ext = getExt(lowerPath);
    const lowerBase = lowerPath.split('/').pop()!;
    const prefix = 'games/' + modId + '/';

    if (hasExt(ext, REMASTER_SKIP_EXTS)) {
        return null;
    }

    // A package already laid out for TRX keeps its tree: its gameflow,
    // strings, catalogs, scripts, images and injections, where TRX looks
    // for each (a picture in images/og/ is not one in images/). The games
    // TRX ships beside it, such as tr3-level, are TRX's own.
    const laidOut = /^games\/([^/]+)\/(.+)$/.exec(lowerPath);
    if (laidOut) {
        return gameDir === null || laidOut[1] === gameDir ? prefix + laidOut[2] : null;
    }

    // The game flow and strings of the engines before TRX, which
    // legacy.ts gives the shape of TRX's.
    const legacy = legacyPath(lowerPath);
    if (legacy) {
        return prefix + legacy;
    }

    // Lua outside a game directory is either the engine's own or, before
    // TRX 1.10, a module a script required by its path. Which one depends on
    // the TRX the game was made for, so the scripts step decides.
    if (ext === '.lua' || /^scripts\/[^/]+\/[^/]+\.bin$/.test(lowerPath)) {
        return prefix + '_loose/' + lowerPath;
    }

    if (hasExt(ext, LEVEL_EXTS) || oddLevels.has(lowerBase)) {
        const inCutsDir = lowerPath.indexOf('cuts/') === 0;
        if (inCutsDir) {
            return prefix + 'cuts/' + lowerBase;
        }
        return prefix + 'levels/' + lowerBase;
    }

    if (hasExt(ext, SFX_EXTS)) {
        return prefix + lowerBase;
    }

    if (hasExt(ext, MUSIC_EXTS)) {
        return prefix + 'music/' + lowerBase;
    }

    if (hasExt(ext, FMV_EXTS)) {
        return prefix + 'fmv/' + lowerBase;
    }

    if (hasExt(ext, AUDIO_EXTS)) {
        return prefix + 'audio/' + lowerBase;
    }

    if (ext === '.json5' && lowerPath.indexOf('/') === -1) {
        return prefix + lowerBase;
    }
    // TRX's game for lone level files, which a game may have made its own.
    // Beside a game flow of the game's own it is the copy the engine shipped
    // with, as TR1X 4.15 and TRX 1.0 to 1.4 shipped it.
    if (ext === '.json5' && /^cfg\/tr\d-level\//.test(lowerPath)) {
        return ownGameflow ? null : prefix + lowerBase;
    }
    // TRX 1.0 to 1.4 kept a game's catalogs, weapons, inventory ring and the
    // poses of the photo mode in cfg/, where they now go in its own directory. A game laid out for a
    // later TRX keeps the ones it has there, and TRX up to 1.12 went on to
    // the engine's cfg/ for those it had not: which those are, only the
    // whole archive tells (mapFiles).
    const cfgData = /^cfg\/(catalog_[a-z_]+\.csv|(?:weapons|inv_ring|poses)\.json5)$/.exec(lowerPath);
    if (cfgData) {
        return prefix + (laidOutArchive ? CFG_DATA : '') + cfgData[1];
    }
    // A catalog beside the game flow: the game's own directory, taken for
    // the archive's root when it holds its music too.
    if (/^catalog_[a-z_]+\.csv$/.test(lowerPath)) {
        return prefix + lowerBase;
    }
    // The outfits the engine the game shipped with read, which its levels may
    // have been built against.
    if (lowerPath === 'cfg/outfits.json5') {
        return prefix + '_meta/outfits.json5';
    }

    if (ext === '.bin') {
        if (lowerPath.indexOf('injections/') !== -1) {
            return prefix + 'injections/' + lowerBase;
        }
        return prefix + lowerBase;
    }

    if (ext === '.webp' || ext === '.png' || ext === '.jpg'
        || ext === '.bmp' || ext === '.pcx') {
        return prefix + 'images/' + lowerBase;
    }

    // The index of a soundtrack in one file (cdaudio.ts), beside it.
    if (lowerBase === 'cdaudio.dat') {
        return prefix + 'audio/' + lowerBase;
    }

    if (lowerBase === 'tombpc.dat') {
        return prefix + lowerBase;
    }

    return null;
}

/**
 * The engine's files the game was made with, which sit in the engine's cfg/
 * wherever the archive's root turned out to be: an archive laid out as a
 * whole TRX (games/tr3/audio/...) has its root in the game's directory,
 * below them. Its outfits (outfits.ts), the settings the engine wrote while
 * the builder played and its settings presets (settings.ts), and the game
 * strings every game shares, which the builder may have edited (strings.ts).
 */
function engineCfgPath(lowerPath: string, modId: string): string | null {
    const prefix = 'games/' + modId + '/_meta/';
    const strings = /(?:^|\/)cfg\/((?:base_strings|trx_common_strings)(?:-[a-z0-9-]+)?\.json5)$/.exec(lowerPath);
    if (strings) return prefix + 'engine_strings/' + strings[1];
    const preset = /(?:^|\/)cfg\/presets\/([^/]+\.json5)$/.exec(lowerPath);
    if (preset) return prefix + 'presets/' + preset[1];
    const match = /(?:^|\/)cfg\/(outfits|tr[1-3]x|tomb1main)\.json5$/.exec(lowerPath);
    if (!match) return null;
    return match[1] === 'outfits' ? prefix + 'outfits.json5' : prefix + 'settings/' + match[1] + '.json5';
}

/** A path in an archive, from the directory of its game. */
export function relativePath(rawPath: string, root: string): string {
    let relPath = rawPath;
    if (root && relPath.toLowerCase().indexOf(root.toLowerCase()) === 0) {
        relPath = relPath.substring(root.length);
    }
    return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * The game of an archive laid out as TRX 1.5 and later lay games out, in
 * games/<dir>/ beside the engine, which may ship games of its own there
 * (tr1-level, tr3-level): the one holding the most levels. Its root is the
 * directory above games/, where the engine's cfg/ is.
 */
export function laidOutGame(entries: readonly MappedFile[]): { root: string; dir: string } | null {
    const games = new Map<string, { root: string; dir: string; levels: number }>();
    for (const entry of entries) {
        const m = /^(.*?)games\/([^/]+)\/gameflow\.json5$/i.exec(entry.path.replace(/\\/g, '/'));
        if (m && (m[1] === '' || m[1]!.endsWith('/'))) {
            games.set((m[1] + 'games/' + m[2] + '/').toLowerCase(), { root: m[1]!, dir: m[2]!.toLowerCase(), levels: 0 });
        }
    }
    if (games.size === 0) return null;
    for (const entry of entries) {
        const lower = entry.path.replace(/\\/g, '/').toLowerCase();
        if (!hasExt(getExt(lower), LEVEL_EXTS)) continue;
        for (const [at, game] of games) if (lower.startsWith(at)) game.levels++;
    }
    let best: { root: string; dir: string; levels: number } | null = null;
    for (const game of games.values()) if (best === null || game.levels > best.levels) best = game;
    return best && { root: best.root, dir: best.dir };
}

/** The files a script names as levels that are some, whatever they end in. */
function oddLevels(entries: MappedFile[]): Set<string> {
    const base = (path: string): string => path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();
    const named = new Set<string>();
    for (const { path, data } of entries) {
        if (base(path) !== 'tombpc.dat') continue;
        for (const game of [2, 3]) {
            try {
                const script = parseTR2Script(data, game);
                for (const name of script ? [...script.filenames, ...script.titleFiles] : []) named.add(base(name));
            } catch {
                // Not a script of that game.
            }
        }
    }
    return new Set(entries.filter(({ path, data }) => named.has(base(path)) && !hasExt(getExt(base(path)), LEVEL_EXTS) && levelFileGame(data) !== null).map(({ path }) => base(path)));
}

function mapFiles(entries: MappedFile[], modId: string): MappedFile[] {
    const game = laidOutGame(entries);
    const root = archiveRoot(entries);
    const isLeftOut = game === null ? gameFolders(entries).isLeftOut : () => false;
    // Tomb Raider III Community Edition plays The Lost Artifact from datag/
    // and pixg/, in place of data/ and pix/. A game laid out that way is the
    // expansion, and those are its files.
    const gold = entries.some((e) => /^datag\//i.test(relativePath(e.path, root)));
    const shape: ArchiveShape = {
        laidOutArchive: entries.some((e) => /^games\/[^/]+\/gameflow\.json5$/i.test(relativePath(e.path, root))),
        ownGameflow: entries.some((e) => /^cfg\/(?:tr\d\/gameflow|(?:tomb[123]main|tr1x|tr2x)_gameflow)\.json5$/i.test(relativePath(e.path, root))),
        gameDir: game?.dir ?? null,
        oddLevels: oddLevels(entries),
    };

    const mapped: MappedFile[] = [];
    const depths: number[] = [];
    const inData = new Set<number>();
    for (let i = 0; i < entries.length; i++) {
        const rawPath = entries[i].path;
        const data = entries[i].data;
        if (isLeftOut(rawPath.replace(/\\/g, '/'))) continue;

        let relPath = relativePath(rawPath, root);
        if (gold) {
            if (/^(data|pix)\//i.test(relPath)) continue;
            relPath = relPath.replace(/^datag\//i, 'data/').replace(/^pixg\//i, 'pix/');
        }
        const lowerPath = relPath.toLowerCase();

        if (!relPath || data.byteLength === 0) continue;
        // What a Mac adds when it packs an archive: a ._ twin of each file
        // with its metadata, and the __MACOSX directory holding them.
        if (/(^|\/)__macosx\//.test(lowerPath) || /(^|\/)\._[^/]*$/.test(lowerPath)) continue;

        const vfsPath = classifyFile(lowerPath, relPath, modId, shape) ?? engineCfgPath(lowerPath, modId);
        if (vfsPath) {
            mapped.push({ path: vfsPath, data: data });
            // In a laid-out archive the game's own directory comes first, and
            // the engine's (data/, music/, fmv/) only where it has none, as
            // TRX looks a file up.
            const outside = shape.gameDir !== null && !lowerPath.startsWith(`games/${shape.gameDir}/`);
            depths.push(relPath.split('/').length + (outside ? 1000 : 0));
            if (/(?:^|[\\/])datag?[\\/][^\\/]+$/i.test(rawPath)) inData.add(mapped.length - 1);
        }
    }

    // Files that land on the same path, such as a script and its copies in
    // language folders, leave the one nearest the top.
    const nearest: Record<string, number> = {};
    for (let i = 0; i < mapped.length; i++) {
        const seen = nearest[mapped[i].path];
        if (seen === undefined || depths[i] < depths[seen]) nearest[mapped[i].path] = i;
    }
    // A script, though, is the one that names the levels the archive brings:
    // an archive can carry a stray one, from another game or a template.
    const scriptPath = `games/${modId}/tombpc.dat`;
    const scripts = mapped.map((_file, i) => i).filter((i) => mapped[i].path === scriptPath);
    if (scripts.length > 1) {
        const levels = new Set(mapped.filter((f) => /\/levels\/[^/]+$/.test(f.path)).map((f) => f.path.slice(f.path.lastIndexOf('/') + 1).toLowerCase()));
        const named = (i: number): number => {
            let best = 0;
            for (const game of [2, 3]) {
                try {
                    const info = parseTR2Script(mapped[i].data, game);
                    const count = info ? info.filenames.filter((name) => levels.has(name.replace(/\\/g, '/').split('/').pop()!.toLowerCase())).length : 0;
                    best = Math.max(best, count);
                } catch {
                    // Not a script of that game.
                }
            }
            return best;
        };
        // Where two name as many, it is the one the program reads, data\tombPC.dat.
        // Builders left the original game's beside it, or an older one of their own
        // (TRCustoms 3337, 3460, 3508).
        const rank = (i: number): number => depths[i] - (inData.has(i) ? 100 : 0);
        const scores = new Map(scripts.map((i) => [i, named(i)]));
        nearest[scriptPath] = scripts.reduce((a, b) => (scores.get(b)! > scores.get(a)! || (scores.get(b) === scores.get(a) && rank(b) < rank(a)) ? b : a));
    }
    const kept = mapped.filter(function(_file, i) { return nearest[mapped[i].path] === i; });
    // The engine's cfg/ copy of a data file is the game's where its own
    // directory has none (laid-out archives, classifyFile).
    const cfgData = `games/${modId}/${CFG_DATA}`;
    const paths = new Set(kept.map((f) => f.path));
    const out = kept.filter((f) => !f.path.startsWith(cfgData) || !paths.has(`games/${modId}/${f.path.slice(cfgData.length)}`))
        .map((f) => (f.path.startsWith(cfgData) ? { path: `games/${modId}/${f.path.slice(cfgData.length)}`, data: f.data } : f));
    if (gold) out.push({ path: `games/${modId}/${GOLD_MARKER}`, data: new Uint8Array([1]) });
    // Which engine the game shipped with, which tells how to read its files.
    const engine = archiveEngine(entries);
    if (engine !== null) {
        out.push({ path: `games/${modId}/${ENGINE_FILE}`, data: new TextEncoder().encode(JSON.stringify({ version: engine })) });
    }
    return out;
}

export function stripRemasteredSFXHeader(data: Uint8Array): Uint8Array {
    if (data.length >= 4
        && data[0] === 0x52 && data[1] === 0x49
        && data[2] === 0x46 && data[3] === 0x46) {
        return data;
    }
    for (let i = 2; i <= data.length - 4; i += 2) {
        if (data[i]     === 0x52 && data[i + 1] === 0x49
            && data[i + 2] === 0x46 && data[i + 3] === 0x46) {
            return data.slice(i);
        }
    }
    return data;
}

export function detectAudioLanguages(entries: MappedFile[]): Language[] {
    const found: Record<string, boolean> = {};
    for (let i = 0; i < entries.length; i++) {
        const path = entries[i].path.replace(/\\/g, '/').toLowerCase();
        const m = path.match(/(?:^|\/)tracks\/([a-z]{2})\//);
        if (m) {
            found[m[1]] = true;
        }
    }
    const codes = Object.keys(found);
    if (codes.length <= 1) return [];
    codes.sort();
    return codes.map(function (c) {
        return { code: c, name: LANG_NAMES[c] || c.toUpperCase() };
    });
}

export function filterByLanguage(entries: MappedFile[], lang: string): MappedFile[] {
    const lowerLang = lang.toLowerCase();
    const filtered: MappedFile[] = [];
    for (let i = 0; i < entries.length; i++) {
        const path = entries[i].path.replace(/\\/g, '/').toLowerCase();
        const m = path.match(/(?:^|\/)(sfx|tracks)\/([a-z]{2})\//);
        if (m) {
            if (m[2] === lowerLang) {
                filtered.push(entries[i]);
            }
        } else {
            filtered.push(entries[i]);
        }
    }
    return filtered;
}

export function extractArchive(data: Uint8Array, filename: string): MappedFile[] {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.zip')) {
        return extractZip(data);
    } else if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
        return extractTarGz(data);
    }
    throw new Error('Unsupported archive format: ' + filename);
}

export function processFiles(
    entries: MappedFile[],
    modId: string,
): { mapped: MappedFile[]; languages: Language[] } {
    const languages = detectAudioLanguages(entries);

    const mapped = mapFiles(entries, modId);

    for (let i = 0; i < mapped.length; i++) {
        if (hasExt(getExt(mapped[i].path), SFX_EXTS)) {
            mapped[i].data = stripRemasteredSFXHeader(mapped[i].data);
        }
    }

    return { mapped, languages };
}

/**
 * The game an archive's levels were made for, by the version each level file
 * states: TR2 and TR3 both name their levels .tr2, and a TR3 game need not
 * bring cutscenes or music to tell it by.
 */
export function detectGameVersion(entries: MappedFile[]): GameVersion {
    const votes: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    for (const entry of entries) {
        if (!/\.(phd|tr2)$/i.test(entry.path)) continue;
        const game = levelFileGame(entry.data);
        if (game !== null) votes[game]++;
    }
    const best = ([1, 2, 3] as const).reduce((a, b) => (votes[b] > votes[a] ? b : a), 1 as 1 | 2 | 3);
    if (votes[best] > 0) return String(best) as GameVersion;
    // No level said: the extension, then what TR3 brings beside its levels.
    if (entries.some((e) => /\.phd$/i.test(e.path))) return '1';
    const tr3 = entries.some((e) => /(^|\/)cuts\//i.test(e.path) || /\.wad$/i.test(e.path));
    return tr3 ? '3' : '2';
}
