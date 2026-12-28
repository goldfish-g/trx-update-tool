// The picture an original program shows when it starts.
//
// Before its films, its scene and the title, the program of Tomb Raider II
// shows data\legal.pcx for three seconds and that of Tomb Raider III
// pix\legal.bmp for five, and a key ends either. The original games have their
// legal notice there. Many builders put a picture of their own in its place:
// the name of the game and who made it, thanks, or the first words of the
// story. TRX has an event for such a picture, which the game flow gets as the
// first of the title.
//
// TR2Main looks for other files first: one for the shape of the window
// (pix/16x9/), then one for all (pix/), and only then the original's, as PNG,
// JPEG or BMP too. The picture taken is the one a window of 16:9 gets, and
// TRX shows it whole on every other screen.
//
// A notice of the original games stays out: the game would begin with a
// picture that is not the builder's. Told by its contents, as many archives
// carry it. The program of Tomb Raider I has one too, data\eidospc.pcx, which
// no builder is known to have replaced.

import { madeForOriginal, names } from './engine.ts';
import { archiveRoot } from './gamedata.ts';
import { parseJSON5 } from './json5.ts';
import { blobId } from './stock.ts';
import type { MappedFile } from './types.ts';

/** What the program of each game reads, and for how many seconds it shows it. */
const PROGRAMS: Record<number, { paths: string[]; seconds: number }> = {
    2: { paths: ['data/legal.pcx', 'data/legalg.pcx'], seconds: 3 },
    3: { paths: ['pix/legal.bmp'], seconds: 5 },
};

/** The shapes TR2Main has directories for, those nearest to 16:9 first, and the kinds of picture it reads there. */
const SHAPES = ['16x9', '16x10', '3x2', '4x3', '5x4', '21x9', '32x9'];
const KINDS = ['png', 'jpg', 'bmp'];

/** Where TR2Main looks before it takes the original's file. */
const TR2MAIN_PATHS = [
    ...SHAPES.flatMap((shape) => KINDS.map((kind) => `pix/${shape}/legal.${kind}`)),
    ...[...KINDS, 'pcx'].map((kind) => `pix/legal.${kind}`),
    ...KINDS.map((kind) => `data/legal.${kind}`),
];

/** The notices of the original games, by the ids of their contents. */
export const ORIGINAL_NOTICES = new Set([
    // Tomb Raider II, in English, twice in American English, in German, Italian and French.
    'f79764286fa0d4c3', '7bd6cbbeac31938e', '0fa08e0ed1be3aaf', 'd7dd390ea0c001df', 'c11e3a3cffaea624', '2f839ae0e9311641', 'f1f6b3909872181e',
    // Those of TR2Main, for all screens, 16:9, 3:2 and 4:3.
    '6b65928184ac825e', '6dc4aa7cf992338e', '3bac1ed32e580d8a', '683d264be83252fd',
    // Tomb Raider III, in Europe and in America, and as builders saved them again, some in another size.
    '59e955e3afa2033a', '13be807f424986c5', '18ffb3f45211d5e2', 'cc04d3dd09ddb88c', '6144d1b5470fcb33', 'fc6ceb136acc2ced',
    '6361c289443df120', '4a6757bbe82c3522', '07733bc6f5747c8b',
    // The logo of Eidos from Tomb Raider I, which two games for Tomb Raider III begin with (TRCustoms 3485, 3984).
    'd59cbad1aee61faa',
]);

/** The picture the program beside the game shows when it starts, or null. */
function shownAtStart(upload: readonly MappedFile[], paths: string[]): MappedFile | null {
    const lower = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
    const root = lower(archiveRoot(upload));
    const beside = new Map(upload.filter((file) => lower(file.path).startsWith(root)).map((file) => [lower(file.path).slice(root.length), file]));
    const programs = [...beside].filter(([path]) => /^[^/]+\.(?:exe|dll)$/.test(path)).map(([, file]) => file);
    const read = paths.filter((path) => programs.some((program) => names(program, path) || names(program, path.replace('/', '\\'))));
    const tr2Main = beside.get('tr2main.dll');
    // Its first builds read what the original program does.
    if (tr2Main !== undefined && names(tr2Main, '.png')) read.unshift(...TR2MAIN_PATHS);
    const found = read.find((path) => beside.has(path));
    return found === undefined ? null : beside.get(found)!;
}

export async function keepStartPicture(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): Promise<string[]> {
    const program = PROGRAMS[gameVersion];
    if (program === undefined || !madeForOriginal(upload)) return [];
    const flowFile = files.find((f) => f.path === `games/${modDir}/gameflow.json5`);
    const picture = shownAtStart(upload, program.paths);
    if (flowFile === undefined || picture === null || picture.data.length === 0 || ORIGINAL_NOTICES.has(await blobId(picture.data))) return [];
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as { title?: { sequence?: unknown[] } };
    if (!Array.isArray(flow.title?.sequence)) return [];

    const name = picture.path.split(/[\\/]/).pop()!.toLowerCase();
    const path = `games/${modDir}/images/${name}`;
    const kept = files.find((f) => f.path === path);
    if (kept) kept.data = picture.data;
    else files.push({ path, data: picture.data });
    flow.title.sequence.unshift({ type: 'display_picture', path: name, display_time: program.seconds, legal: true });
    flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return ['Shows the picture its own program shows when it starts.'];
}
