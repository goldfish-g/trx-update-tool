// The pictures of the builder's own behind the title menu and while a level
// loads.
//
// The program of Tomb Raider I shows data\titleh.pcx behind its title menu,
// that of Tomb Raider II data\title.pcx, and that of Tomb Raider III the
// second of the title's files in its script. TRX
// has those of the original games, larger and for every shape of screen, and
// shows them for every game that names no other. So a builder's picture is
// named in the game flow, and an original left as it came is not.
//
// The program of Tomb Raider III also shows a picture while a level loads,
// the one its script names for the level. TRX has an event for that, and a
// setting the player may turn off, which starts turned off. It starts turned
// on where a builder has pictures of their own for that. What the original
// game shows there stays out, as it does in TRX's own Tomb Raider III.
//
// Where a level of Tomb Raider III ends with a film, nothing of the level is on
// the screen any more, and the program has its statistics stand on that same
// picture in grey, the original's as well.

import { madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { readLevel } from './level.ts';
import { addPicture, besideProgram, buildersOwn, fileName, picturesShown } from './programpictures.ts';
import { addStartingSettings } from './settings.ts';
import { parseTR2Script } from './tombpc.ts';
import type { MappedFile } from './types.ts';

/** What the program of Tomb Raider II, and that of the Golden Mask, shows behind its title menu. */
const TITLE_PATHS = ['data/title.pcx', 'data/titleg.pcx'];
/** The same for Tomb Raider I, whose program adds the ending. */
const TITLE_PATH_OF_ONE = 'data/titleh';

/** The title pictures of each original game, by the ids of their contents. Another game's is the builder's choice. */
export const ORIGINAL_TITLES: Record<number, Set<string>> = {
    1: new Set([
        // As the discs have it, and as a builder saved it again.
        'e0274dbcd4d7005c', '0d0fd91dd8e97aee',
    ]),
    2: new Set([
        // In Europe and in America, each as the discs and as TR2Main have it.
        '5c254331c0317f81', '50e08740f89de7ee', 'e550d258b999f44c', 'e254c6ba958efab4', '2b494ac5f4a44b19',
        // Those of TR2Main for 16:9, 3:2 and 4:3.
        'cc4b87748f91a4f0', '601f78d440104f87', 'fd5361fc3a1c139b', '2b06a1fe55786f31', 'afc176898a280b6e', '1055577f2ea0db78',
    ]),
    3: new Set([
        // In Europe and in America.
        '905b025b785c953d', 'aa969dbc9ce38465',
    ]),
};

/** The pictures the original Tomb Raider III shows while a level loads, by the ids of their contents. */
export const ORIGINAL_LOADING_PICTURES = new Set([
    // As the discs have them.
    '9be70e866858bf14', 'ef79c7b9cc10c639', '37af1750fd2a283d', 'b59197d70e718c64', '2bfc74ed1de0d630', '0afb8857d915d452', 'bb7eadabefa609f5',
    // Three of them and the legal notice, as builders saved them again.
    'f05a3f5a4359b0f2', '351c4a6685260d69', 'faaaf468942dcbf3', '6361c289443df120',
    // Two of The Lost Artifact.
    '9e81cb43aaa12538', 'ce658b8cdfd94c4e',
]);

/** What leaves something of its own on the screen. */
const ON_SCREEN = new Set(['loop_game', 'play_cutscene', 'play_fmv']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/**
 * The picture as the program of Tomb Raider I shows it: in the colours of the title level, which
 * it has loaded by then, the first of them always black. In the original both have the same. Three
 * builders' white pictures come out almost black there (TRCustoms 3207, 3223, 3246), and one red
 * instead of violet (3257).
 */
function inColoursOf(level: MappedFile | undefined, picture: MappedFile): MappedFile {
    const items = level && readLevel(level.data)?.itemsEnd;
    // A picture of 256 colours has them at its end, after this sign.
    if (items === undefined || picture.data[picture.data.length - 769] !== 12) return picture;
    const colours = level!.data.subarray(items + 32 * 256, items + 32 * 256 + 768);
    if (colours.length < 768) return picture;
    const data = picture.data.slice();
    // The level has them in 64 steps each.
    data.set(colours.map((part, i) => i < 3 ? 0 : part << 2), data.length - 768);
    return { ...picture, data };
}

export async function keepTitlePictures(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): Promise<string[]> {
    const flowFile = files.find((f) => f.path === `games/${modDir}/gameflow.json5`);
    // A script is here only where the game flow was made from it.
    const tombpc = files.find((f) => f.path === `games/${modDir}/tombpc.dat`);
    const script = gameVersion === 3 && tombpc ? parseTR2Script(tombpc.data, 3) : null;
    if (flowFile === undefined || (gameVersion === 3 ? script === null : !madeForOriginal(upload))) return [];
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as AnyObj;
    const beside = besideProgram(upload);
    const notes: string[] = [];

    /** What the script of Tomb Raider III names, as its program finds it. */
    const named = (path: string | undefined): { shape: null; file: MappedFile }[] => {
        const file = beside.get((path ?? '').replace(/\\/g, '/').toLowerCase());
        return file === undefined ? [] : [{ shape: null, file }];
    };
    const shown = gameVersion === 1 ? picturesShown(beside, [TITLE_PATH_OF_ONE], '.pcx') : picturesShown(beside, TITLE_PATHS);
    const title = await buildersOwn(script ? named(script.titleFiles[1]) : shown, ORIGINAL_TITLES[gameVersion]!);
    if (title.length > 0) {
        const seen = gameVersion === 1 ? title.map(({ shape, file }) => ({ shape, file: inColoursOf(beside.get('data/title.phd'), file) })) : title;
        flow.main_menu_picture = addPicture(files, modDir, seen);
        notes.push('Shows its own picture behind the title menu.');
    }

    // The script's own names for them stand in the game flow until here, those
    // in data\ cut down to the file (datafiles.ts).
    const said = (script?.sequences ?? []).flatMap((sequence) => (sequence ?? []) as AnyObj[]).filter(({ type }) => type === 'loading_screen').map(({ path }) => String(path));
    const asSaid = (name: string): string => said.find((path) => path === name || fileName(path) === name) ?? name;
    const pictures = new Map<string, string | null>();
    /** The same with the original's, which TRX has by the same names, but without what is not there. */
    const inGrey = (path: string): string | undefined => pictures.get(path) ?? named(asSaid(path)).map(({ file }) => fileName(file.path).replace(/\.[^.]*$/, '.webp'))[0];
    let levels = 0;
    for (const level of script && Array.isArray(flow.levels) ? flow.levels as AnyObj[] : []) {
        if (!Array.isArray(level.sequence)) continue;
        const sequence: AnyObj[] = [];
        /** The level's own picture, and whether a film was the last to be seen. */
        let loading: string | undefined;
        let film = false;
        for (const event of level.sequence as AnyObj[]) {
            if (event.type !== 'loading_screen') {
                if (ON_SCREEN.has(event.type)) film = event.type === 'play_fmv';
                const behind = event.type === 'level_stats' && film && loading !== undefined ? inGrey(loading) : undefined;
                sequence.push(behind === undefined ? event : { ...event, background_path: behind });
                continue;
            }
            loading = event.path;
            if (!pictures.has(event.path)) {
                const own = await buildersOwn(named(asSaid(event.path)), ORIGINAL_LOADING_PICTURES);
                pictures.set(event.path, own.length > 0 ? addPicture(files, modDir, own) : null);
            }
            const path = pictures.get(event.path);
            if (path !== null) sequence.push({ ...event, path });
        }
        if (sequence.some(({ type }) => type === 'loading_screen')) levels++;
        level.sequence = sequence;
    }
    if (levels > 0) {
        addStartingSettings(files, modDir, 'gameplay', { loading_screens: 'always' });
        notes.push(`Shows its own pictures while ${levels === 1 ? 'a level loads' : `${levels} of its levels load`}.`);
    }
    if (notes.length > 0 || pictures.size > 0) flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return notes;
}
