// The names the program of Tomb Raider I has built in: of its levels, of the
// keys, puzzle pieces and pickups in each of them, and of what else Lara
// carries.
//
// No script goes with such a game. Its program knows twenty files and has a
// name for each, so a level in the place of the first is called Caves on a PC,
// whoever built it. Authors who wanted names of their own wrote them over the
// original's inside the program. So a name is read where the original has
// its own, and one rule does for both. A thing the program has no name for in
// that level gets none there either.
//
// The names stand one after the other in the program, in one order in those
// for DOS and in the other in that for Windows, which is the one a PC of today
// starts. Where they begin differs, so they are found by those nobody changed.

import { madeForOriginal } from './engine.ts';
import { thingsToHave } from './gameflow.ts';
import { parseJSON5 } from './json5.ts';
import { readText } from './oldtext.ts';
import { besideProgram } from './programpictures.ts';
import { LANGUAGES } from './programtexts.ts';
import { setPath } from './strings.ts';
import type { MappedFile } from './types.ts';

/** The levels by their files, each with the original's name for it and for the things in it. */
const LEVELS: Record<string, { title: string; things?: Record<string, string> }> = {
    gym: { title: "Lara's Home" },
    level1: { title: 'Caves' },
    level2: { title: 'City of Vilcabamba', things: { key_item_1: 'Silver Key', puzzle_item_1: 'Gold Idol' } },
    level3a: { title: 'Lost Valley', things: { puzzle_item_1: 'Machine Cog' } },
    level3b: { title: 'Tomb of Qualopec' },
    level4: { title: "St. Francis' Folly", things: { key_item_1: 'Neptune Key', key_item_2: 'Atlas Key', key_item_3: 'Damocles Key', key_item_4: 'Thor Key' } },
    level5: { title: 'Colosseum', things: { key_item_1: 'Rusty Key' } },
    level6: { title: 'Palace Midas', things: { puzzle_item_1: 'Gold Bar' } },
    level7a: { title: 'The Cistern', things: { key_item_1: 'Gold Key', key_item_2: 'Silver Key', key_item_3: 'Rusty Key' } },
    level7b: { title: 'Tomb of Tihocan', things: { key_item_1: 'Gold Key', key_item_2: 'Rusty Key', key_item_3: 'Rusty Key' } },
    level8a: { title: 'City of Khamoon', things: { key_item_1: 'Saphire Key' } },
    level8b: { title: 'Obelisk of Khamoon', things: { key_item_1: 'Saphire Key', puzzle_item_1: 'Eye of Horus', puzzle_item_2: 'Scarab', puzzle_item_3: 'Seal of Anubis', puzzle_item_4: 'Ankh' } },
    level8c: { title: 'Sanctuary of the Scion', things: { key_item_1: 'Gold Key', puzzle_item_1: 'Ankh', puzzle_item_2: 'Scarab' } },
    level10a: { title: "Natla's Mines", things: { puzzle_item_1: 'Fuse', puzzle_item_2: 'Pyramid Key' } },
    level10b: { title: 'Atlantis' },
    level10c: { title: 'The Great Pyramid' },
};

/** Those of Unfinished Business, which has a program of its own. */
const ADD_ON_LEVELS: typeof LEVELS = {
    egypt: { title: 'Return to Egypt', things: { key_item_1: 'Gold Key' } },
    cat: { title: 'Temple of the Cat', things: { key_item_1: 'Ornate Key' } },
    end: { title: 'Atlantean Stronghold' },
    end2: { title: 'The Hive' },
};

/** What else Lara carries, as the program names it and where TRX keeps the name. Those without a place TRX does not show. */
const CARRIED: readonly (readonly [name: string, path: string | null])[] = [
    ['Compass', 'objects/compass_option/name'],
    ['Pistols', 'objects/pistols_item/name'],
    ['Shotgun', 'objects/shotgun_item/name'],
    ['Magnums', 'objects/magnums_item/name'],
    ['Uzis', 'objects/uzis_item/name'],
    ['Pistol Clips', 'objects/pistols_ammo_item/name'],
    ['Shotgun Shells', 'objects/shotgun_ammo_item/name'],
    ['Magnum Clips', 'objects/magnums_ammo_item/name'],
    ['Uzi Clips', 'objects/uzis_ammo_item/name'],
    ['Grenade', null],
    ['Small Medi Pack', 'objects/small_medipack_item/name'],
    ['Large Medi Pack', 'objects/large_medipack_item/name'],
    ['Lead Bar', 'objects/lead_bar_item/name'],
    ['Pickup', null],
    ['Scion', 'objects/scion_item_1/name'],
    ['Puzzle', null],
    ['Key', null],
    ['Game', 'objects/passport_option/name'],
    ['Detail Levels', 'objects/graphics_option/name'],
    ['Demo Mode', 'general/misc/demo_mode'],
    ['Sound', 'objects/sound_option/name'],
    ['Controls', 'objects/controls_option/name'],
    ['Gamma', null],
    ["Lara's Home", 'objects/photo_option/name'],
];

/** The names in the order they stand in a program for DOS, where an empty one follows the last of the titles. */
const inOrder = (levels: typeof LEVELS, scenes: number, things: readonly string[]): string[] =>
    [...Object.values(levels).map(({ title }) => title), ...Array.from({ length: scenes }, (_, i) => `Cut Scene ${i + 1}`), 'Title', 'Current Position', '', ...things];
const LEVEL_NAMES = inOrder(LEVELS, 4, [
    'Gold Idol', 'Machine Cog', 'Gold Bar', 'Eye of Horus', 'Ankh', 'Fuse', 'Scarab', 'Pyramid Key', 'Seal of Anubis',
    'Silver Key', 'Neptune Key', 'Rusty Key', 'Gold Key', 'Saphire Key', 'Atlas Key', 'Damocles Key', 'Thor Key',
]);
const ADD_ON_NAMES = inOrder(ADD_ON_LEVELS, 0, ['Gold Key', 'Ornate Key']);

/** A program's text, by the original's name at its place, and how many of these are the original's still. */
type Names = { said: ReadonlyMap<string, string>; agree: number };

/**
 * What stands where the original has these names, each of which starts at a
 * multiple of so many bytes from the first. Null where this program has none of
 * them there.
 */
function readNames(program: string, names: readonly string[], step: number): Names | null {
    const places: number[] = [];
    let place = 0;
    for (const name of names) {
        places.push(place);
        place += Math.ceil((name.length + 1) / step) * step;
    }
    // Each name found says where the first one would be. Most agree, however many the author changed.
    const starts = new Map<number, number>();
    names.forEach((name, i) => {
        if (name === '') return;
        for (let at = program.indexOf(`${name}\0`); at >= 0; at = program.indexOf(`${name}\0`, at + 1)) starts.set(at - places[i]!, (starts.get(at - places[i]!) ?? 0) + 1);
    });
    const [start, agree] = [...starts].reduce((best, next) => next[1] > best[1] ? next : best, [0, 0]);
    if (agree < MIN_AGREEING) return null;
    return { agree, said: new Map(names.map((name, i) => [name, program.slice(start + places[i]!, program.indexOf('\0', start + places[i]!))])) };
}

/** The author who changed most of them left the scenes, the title and the menu's words (TRCustoms 3381). */
const MIN_AGREEING = 4;

type Program = { windows: boolean; levels: Names | null; addOn: Names | null; carried: Names | null };

/** The names in one program. Some of them stand the same way in both kinds, so the kind is the one more of them fit. */
function readProgram(data: Uint8Array): Program {
    const text = new TextDecoder('latin1').decode(data);
    const read = (windows: boolean): Program => {
        const order = (names: readonly string[]): readonly string[] => windows ? names.filter((name) => name !== '').reverse() : names;
        return {
            windows,
            levels: readNames(text, order(LEVEL_NAMES), 4),
            addOn: readNames(text, order(ADD_ON_NAMES), 4),
            carried: readNames(text, CARRIED.map(([name]) => name), windows ? 8 : 1),
        };
    };
    const fit = ({ levels, addOn, carried }: Program): number => [levels, addOn, carried].reduce((sum, names) => sum + (names?.agree ?? 0), 0);
    const [forWindows, forDos] = [read(true), read(false)];
    return fit(forWindows) >= fit(forDos) ? forWindows : forDos;
}

/** The programs of an archive, the one a PC starts first. Where it brings none, that is the player's own. */
function programsOf(upload: readonly MappedFile[]): Program[] {
    return [...besideProgram(upload)].filter(([path]) => /^[^/]+\.exe$/.test(path)).map(([, { data }]) => readProgram(data)).sort((a, b) => Number(b.windows) - Number(a.windows));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

export function nameAsProgram(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    const prefix = `games/${modDir}/`;
    const read = (file: MappedFile): AnyObj => parseJSON5(new TextDecoder().decode(file.data)) as AnyObj;
    const flow = files.find(({ path }) => path === `${prefix}gameflow.json5`);
    if (gameVersion !== 1 || flow === undefined || !madeForOriginal(upload)) return [];
    const programs = programsOf(upload);
    const names = (of: 'levels' | 'addOn' | 'carried'): ReadonlyMap<string, string> | undefined => programs.map((program) => program[of]).find((found) => found !== null)?.said;
    let own = 0;
    /** What the player reads there. An empty name is one as well. */
    const shown = (text: string | undefined, original: string): string => {
        const word = (text === undefined ? null : readText(text)) ?? original;
        if (word !== original) own++;
        return word;
    };

    const levels = (read(flow).levels as AnyObj[]).map(({ path, sequence }) => {
        const file = String(path).replace(/\.[^.]+$/, '').toLowerCase();
        const which = [LEVELS, ADD_ON_LEVELS].find((some) => some[file] !== undefined);
        if (which === undefined) return null;
        const written = names(which === LEVELS ? 'levels' : 'addOn'), { title, things } = which[file]!;
        const level = files.find((some) => some.path.toLowerCase() === `${prefix}levels/${String(path)}`.toLowerCase());
        const lying = level === undefined ? [] : [...thingsToHave(level, sequence ?? [], 1)].filter((thing) => !/_[5-9]$/.test(thing));
        return {
            title: shown(written?.get(title), title),
            things: lying.map((thing) => [thing, things?.[thing] === undefined ? ' ' : shown(written?.get(things[thing]), things[thing])] as const),
        };
    });
    const words = CARRIED.flatMap(([name, path]) => {
        const word = path === null ? name : shown(names('carried')?.get(name), name);
        return word === name ? [] : [[path!, word] as const];
    });

    // A player's own language has a file that is read after the game's first one.
    const strings = files.filter(({ path }) => path.startsWith(prefix) && /^strings[^/]*\.json5$/.test(path.slice(prefix.length)));
    const first = strings.find(({ path }) => path === `${prefix}strings.json5`);
    if (first === undefined) return [];
    if (words.length > 0 || levels.some((level) => (level?.things.length ?? 0) > 0)) {
        for (const language of LANGUAGES) {
            const path = `${prefix}strings-${language}.json5`;
            if (strings.some((file) => file.path === path)) continue;
            const file = { path, data: new TextEncoder().encode(JSON.stringify({ levels: read(first).levels })) };
            strings.push(file);
            files.push(file);
        }
    }
    for (const file of strings) {
        const doc = read(file);
        levels.forEach((level, i) => {
            if (level === null || doc.levels?.[i] === undefined) return;
            doc.levels[i].title = level.title;
            for (const [thing, name] of level.things) setPath(doc.levels[i], `objects/${thing}/name`, name);
        });
        words.forEach(([path, word]) => setPath(doc, path, word));
        file.data = new TextEncoder().encode(JSON.stringify(doc, null, 4));
    }
    return own > 0 ? ['Has the names its author wrote into the program.'] : [];
}
