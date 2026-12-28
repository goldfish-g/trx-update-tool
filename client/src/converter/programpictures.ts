// The pictures an original program shows from the files beside it, and which of
// them are the builder's own.
//
// The program of Tomb Raider II reads each picture from one place. TR2Main
// looks for other files first: one for the shape of the window (pix/16x9/),
// that nearest to it where there are several, then one for all of them
// (pix/), and only then the original's, as PNG, JPEG or BMP too. The program
// of Tomb Raider III reads what its script names, or what it names itself, and
// that of Tomb Raider I only the latter.
//
// Builders put pictures of their own in place of the original games'. Those
// show as they do there; what the original games came with stays TRX's. Where
// a builder drew one for some shapes of screen and left the original's for the
// others, the builder's shows on every screen, as with a game for TRX
// (pictures.ts).

import { names } from './engine.ts';
import { archiveRoot } from './gamedata.ts';
import { blobId } from './stock.ts';
import type { MappedFile } from './types.ts';

/** The shapes TR2Main has directories for, those nearest to 16:9 first, and the kinds of picture it reads there. */
const SHAPES = ['16x9', '16x10', '3x2', '4x3', '5x4', '21x9', '32x9'];
const KINDS = ['png', 'jpg', 'bmp'];

/** A picture a program shows, on screens of one shape or on all of them. */
type Shown = { shape: string | null; file: MappedFile };

const lower = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
export const fileName = (path: string): string => lower(path).split('/').pop()!;

/** What an archive has beside its program, by the path from there in lowercase. */
export function besideProgram(upload: readonly MappedFile[]): Map<string, MappedFile> {
    const root = lower(archiveRoot(upload));
    return new Map(upload.filter((file) => lower(file.path).startsWith(root)).map((file) => [lower(file.path).slice(root.length), file]));
}

/** The picture a program beside the game reads for a path, once for each shape of screen that has its own. */
export function picturesRead(beside: ReadonlyMap<string, MappedFile>, path: string): Shown[] {
    const tr2Main = beside.get('tr2main.dll');
    const stem = fileName(path).replace(/\.[^.]+$/, '');
    const first = (dir: string, kinds: readonly string[]): MappedFile | undefined => kinds.map((kind) => beside.get(`${dir}${stem}.${kind}`)).find((file) => file !== undefined);
    // The first builds of TR2Main read what the original program does.
    if (tr2Main !== undefined && names(tr2Main, '.png')) {
        const shaped = SHAPES.flatMap((shape) => {
            const file = first(`pix/${shape}/`, KINDS);
            return file === undefined ? [] : [{ shape, file }];
        });
        if (shaped.length > 0) return shaped;
        const file = first('pix/', [...KINDS, 'pcx']) ?? first('data/', KINDS);
        if (file !== undefined) return [{ shape: null, file }];
    }
    const file = beside.get(path);
    return file === undefined ? [] : [{ shape: null, file }];
}

/**
 * The same for the first of these paths that the program names and finds a picture for. The
 * program of Tomb Raider I names them without their ending.
 */
export function picturesShown(beside: ReadonlyMap<string, MappedFile>, paths: readonly string[], ending = ''): Shown[] {
    const programs = [...beside].filter(([path]) => /^[^/]+\.(?:exe|dll)$/.test(path)).map(([, file]) => file);
    for (const path of paths) {
        if (!programs.some((program) => names(program, path) || names(program, path.replace('/', '\\')))) continue;
        const shown = picturesRead(beside, path + ending);
        if (shown.length > 0) return shown;
    }
    return [];
}

/** Those the original game did not come with, by the ids of their contents. */
export async function buildersOwn(shown: readonly Shown[], originals: ReadonlySet<string>): Promise<Shown[]> {
    const ids = await Promise.all(shown.map(({ file }) => blobId(file.data)));
    return shown.filter(({ file }, i) => file.data.length > 0 && !originals.has(ids[i]!));
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * Gives the game a picture, the first of these on every screen and the others
 * on those of their shape, which TRX looks for beside it. Returns its name.
 */
export function addPicture(files: MappedFile[], modDir: string, [main, ...others]: readonly Shown[]): string {
    const name = fileName(main!.file.path);
    const put = (path: string, data: Uint8Array): void => {
        const there = files.find((file) => file.path === path);
        if (there) there.data = data;
        else files.push({ path, data });
    };
    put(`games/${modDir}/images/${name}`, main!.file.data);
    for (const { shape, file } of others) {
        // TRX looks for the same name there, which another kind of picture does not have.
        if (shape !== null && fileName(file.path) === name && !sameBytes(file.data, main!.file.data)) put(`games/${modDir}/images/${shape}/${name}`, file.data);
    }
    return name;
}
