// The pictures an original program shows at the end of its game, with the
// names of those who made it, and the final statistics behind them.
//
// Where a script says that the game is complete, the program of Tomb Raider
// II shows data\credit01.pcx to credit09.pcx one after the other and then the
// final statistics on black. TR2Main puts data\end.pcx behind those, and that
// of Tomb Raider III begins with pix\theend.bmp and ends on pix\theend2.bmp.
// TR2Main passes over a picture that is not there. The program of Tomb Raider
// III waits as long all the same, with the picture before the last it has
// loaded on the screen: that of the level itself after "theend", and nothing at
// all where it has loaded none. That of Tomb Raider II breaks off with an error,
// but no game we know of comes to such an end.
//
// Many builders put their own in place of the original's. They show as they
// do on a PC, in the same order and for the same time, and a tap or a key
// goes on to the next. Those of the original games are TRX's own, which has
// them larger. A game without a program of its own is played with the
// original's, and shows what that has where it brings no other.

import { goesIntoTheOriginal } from './ending.ts';
import { madeForOriginal, names } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { addPicture, besideProgram, fileName, picturesRead } from './programpictures.ts';
import { blobId } from './stock.ts';
import { ORIGINAL_LOADING_PICTURES } from './titlepictures.ts';
import { parseTR2Script, tr2RealTrack } from './tombpc.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

type Program = {
    /** What it shows, in this order. */
    pictures: string[];
    /** What stands behind the final statistics, where that is not black. */
    behind?: string;
    track: number;
    /** How a picture comes, stays and goes, in seconds, as measured in the programs. */
    times: { fade_in_time: number; display_time: number; fade_out_time: number };
    /** How long the screen stays black before the statistics, in seconds. */
    black?: number;
};

const NUMBERS = ['01', '02', '03', '04', '05', '06', '07', '08', '09'];
const TR2: Program = {
    pictures: NUMBERS.map((n) => `data/credit${n}.pcx`),
    track: tr2RealTrack(52),
    times: { fade_in_time: 0, display_time: 7.5, fade_out_time: 0 },
    black: 5,
};
const TR2_MAIN: Program = {
    ...TR2,
    behind: 'data/end.pcx',
    times: { fade_in_time: 0.5, display_time: 7.9, fade_out_time: 0.5 },
    black: undefined,
};
const TR3: Program = {
    pictures: ['pix/theend.bmp', ...NUMBERS.map((n) => `pix/credit${n}.bmp`)],
    behind: 'pix/theend2.bmp',
    track: 121,
    times: { fade_in_time: 0.3, display_time: 4.6, fade_out_time: 0.3 },
};

/** The pictures of the original games by the ids of their contents, and what TRX calls them. */
export const ORIGINAL_CREDITS: Record<number, Record<string, string[]>> = {
    // Each as the disc has it, and as TR2Main has it for three shapes of screen.
    2: {
        'credit01.webp': ['78047e758bb89116', '7e8fea45764429f7', '5fdf772b6101296e', 'a60f30b2c49efa71'],
        'credit02.webp': ['09aecd20f1eb2475', 'af67155178463b32', 'eeab697417ae534f', '5c9a9033769cf2cf'],
        'credit03.webp': ['32ae201f93d60359', '0f60620cf2739636', '297053b0312e8c51', 'd7a4cce50bc160eb'],
        'credit04.webp': ['87f55cdcd145cb67', 'b645064346d56914', 'be0882de30bca65c', '635001436f15b1ab'],
        'credit05.webp': ['202f8d93beae5317', '970f74d9ba4c581b', '00828c315337219f', '956278b4b03e6eef'],
        'credit06.webp': ['ad58b4f10e293458', '053163ba29383cbe', '9c122d3c34692cca', '41e1ba40b1582049'],
        'credit07.webp': ['7b0685b1c12729b0', 'c6e6cd5fa58cf8f2', 'dbd240fc67ac10f3', '799197c0813e65d6'],
        'credit08.webp': ['b8383741584bfc4e', '154e358b0758a32b', 'abd8ddddaca8bce5', '59a989b4e5258ab7'],
        // The ninth on the disc.
        'end.webp': ['ee64d1fc3008257a', '63212fc236e22c46', '4d8e2dce31c0d7e1', '1b625bc58028fc71', 'aca2db256ad4f346', '8caf2e5f151416e3'],
    },
    3: {
        'theend.webp': ['bcebca36940e2d90'],
        'credit01.webp': ['68fffadfba62e85c'],
        'credit02.webp': ['44241ecd7dd7fadb'],
        'credit03.webp': ['13daff3a1a3e56ca'],
        'credit04.webp': ['e4e735869d87875e'],
        'credit05.webp': ['5637cfe2a0138173'],
        'credit06.webp': ['6b668e0ac667d41b'],
        'credit07.webp': ['2b440ac6a7aec86f'],
        'credit08.webp': ['b8a9cd6e2e3fe729'],
        'credit09.webp': ['6a2f2eb30182a12f'],
        'theend2.webp': ['bb7eadabefa609f5'],
    },
};

/** A black picture of four by three, as the statistics stand on nothing at all there. */
const BLACK = 'black.png';
const BLACK_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAAAAACRn/EaAAAAC0lEQVR4nGNgQAEAAA8AAbVWKT4AAAAASUVORK5CYII=';

export async function keepEndPictures(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): Promise<string[]> {
    // The game flow is made from a script only where that is here.
    if ((gameVersion !== 2 && gameVersion !== 3) || !madeForOriginal(upload) || !files.some((f) => f.path === `games/${modDir}/tombpc.dat`)) return [];
    const flowFile = files.find((f) => f.path === `games/${modDir}/gameflow.json5`);
    if (flowFile === undefined) return [];
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as AnyObj;
    const ends = (Array.isArray(flow.levels) ? flow.levels as AnyObj[] : [])
        .filter(({ sequence }) => Array.isArray(sequence) && sequence.some(({ type }: AnyObj) => type === 'total_stats'));
    if (ends.length === 0) return [];

    const beside = besideProgram(upload);
    const tr2Main = beside.get('tr2main.dll');
    // Its first builds leave the end to the original program.
    const program = gameVersion === 3 ? TR3 : tr2Main !== undefined && names(tr2Main, 'data\\end.pcx') ? TR2_MAIN : TR2;
    const originals = ORIGINAL_CREDITS[gameVersion]!;
    const inOriginal = goesIntoTheOriginal(upload);
    let own = 0;
    /** The name TRX has for what the program shows from a path, or null for nothing. */
    const shown = async (path: string): Promise<string | null> => {
        const stem = path.replace(/^.*\/|\.[^.]*$/g, '');
        const read = await Promise.all(picturesRead(beside, path).filter(({ file }) => file.data.length > 0).map(async (picture) => {
            const id = await blobId(picture.file.data);
            return { ...picture, original: Object.keys(originals).find((name) => originals[name]!.includes(id)) };
        }));
        if (read.length === 0) {
            if (!inOriginal) return null;
            return gameVersion === 2 && stem === 'credit09' ? 'end.webp' : `${stem}.webp`;
        }
        // One the builder drew for some shapes of screen only shows on all of them.
        const builders = read.filter(({ original }) => original === undefined);
        if (builders.length === 0) return read[0]!.original!;
        own++;
        return addPicture(files, modDir, builders);
    };

    /** What the last level of III has on the screen while it loads. */
    const levelPicture = async (): Promise<string | null> => {
        const script = parseTR2Script(files.find((f) => f.path === `games/${modDir}/tombpc.dat`)!.data, 3);
        const sequences = (script?.sequences ?? []).map((sequence) => (sequence ?? []) as AnyObj[]);
        // A level that names none keeps the one before it.
        const path = sequences.slice(0, sequences.findIndex((sequence) => sequence.some(({ type }) => type === 'total_stats')) + 1).flat().filter(({ type }) => type === 'loading_screen').at(-1)?.path as string | undefined;
        const read = path === undefined ? undefined : picturesRead(beside, path.replace(/\\/g, '/').toLowerCase())[0];
        if (read === undefined) return null;
        // TRX has the original's by the same names.
        return ORIGINAL_LOADING_PICTURES.has(await blobId(read.file.data)) ? fileName(read.file.path).replace(/\.[^.]*$/, '.webp') : addPicture(files, modDir, [read]);
    };

    // What is on the screen for each of the program's pictures. III waits just as long for one that is not there.
    const onScreen: { name: string | null; missing: boolean }[] = [];
    const loaded: (string | null)[] = [gameVersion === 3 ? await levelPicture() : null];
    for (const path of program.pictures) {
        const name = await shown(path);
        if (name !== null) loaded.push(name);
        if (name !== null || gameVersion === 3) onScreen.push({ name: name ?? loaded.at(-2) ?? loaded[0]!, missing: name === null });
    }
    const { fade_in_time, display_time, fade_out_time } = program.times;
    /** The pictures as events. Those that are not there are one where they look the same, which a tap passes over at once. */
    const credits = (statistics: AnyObj | undefined): AnyObj[] => {
        const events: AnyObj[] = [];
        onScreen.forEach(({ name, missing }, i) => {
            // What the level's statistics stood on is still there, in grey, before its picture comes (seen on TRCustoms 2026).
            if (i === 0 && missing && statistics !== undefined) {
                events.push({ type: 'display_picture', credit: true, stats_backdrop: true, ...(statistics.background_path !== undefined && { path: statistics.background_path }), ...program.times });
                return;
            }
            const path = name ?? undefined;
            const last = events.at(-1);
            if (missing && onScreen[i - 1]?.missing && last!.stats_backdrop === undefined && last!.path === path) last!.display_time = Math.round((last!.display_time + fade_in_time + display_time + fade_out_time) * 10) / 10;
            else events.push({ type: 'display_picture', credit: true, ...(path !== undefined && { path }), ...program.times });
        });
        return events;
    };
    let behind = program.behind === undefined ? null : await shown(program.behind);
    // The statistics of III come over what is on the screen.
    if (behind === null && gameVersion === 3) behind = onScreen.at(-1)!.name;
    if (behind === null) {
        behind = BLACK;
        const path = `games/${modDir}/images/${BLACK}`;
        if (!files.some((f) => f.path === path)) files.push({ path, data: Uint8Array.from(atob(BLACK_PNG), (c) => c.charCodeAt(0)) });
    }
    for (const level of ends) {
        level.sequence = (level.sequence as AnyObj[]).flatMap((event) => (event.type !== 'total_stats' ? [event] : [
            { type: 'play_music', music_track: program.track },
            ...credits((level.sequence as AnyObj[]).find(({ type }) => type === 'level_stats')),
            ...(program.black === undefined ? [] : [{ type: 'display_picture', credit: true, fade_in_time: 0, display_time: program.black, fade_out_time: 0 }]),
            { ...event, background_path: behind },
        ]));
    }
    flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return own === 0 ? [] : [`Shows ${own === 1 ? 'the picture of its own' : `the ${own} pictures of its own`} at the end of the game, as on a PC.`];
}
