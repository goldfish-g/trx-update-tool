// The weather of Tomb Raider III, and what else a level got from the program
// rather than from its own file: particles in the water, its colour, the cold,
// and what becomes of Lara on a deadly floor.
//
// The original program went by the level's place in its script. Rain fell on
// the first level and the ninth, whatever level a builder had put there, and
// snow on the sixteenth and the nineteenth. TRX has these as settings of a
// level (docs/gameflow.schema.json) and gives them to the original levels, so
// the builders' ones had lost their rain and snow.
//
// Builders shipped the program with their games, and it is not always the same:
//
// - The retail program goes by the place. Its build for AMD's 3DNow! has no
//   rain or snow at all.
// - The community's tomb3 (github.com/Trxyebeep/tomb3) was a library at first,
//   which the retail program loads. It goes by the place too, with rain in more
//   levels and particles in the water, as on the PlayStation.
// - Later it became a program of its own. That one goes by six commands it
//   added to the script (tombpc.ts), and by the place only for the colour of
//   the water.
//
// To all of them a cutscene has the place of the level played before it. Rain
// and snow fall in the rooms open to the wind, in TRX as in the original.

import { findBytes, madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { hexColor, parseTR2Script } from './tombpc.ts';
import type { Conditions, MappedFile } from './types.ts';
import { keepWeatherLook } from './weatherlook.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

const encoder = new TextEncoder();

/** What the retail program does by the level's place. */
const RETAIL: Record<number, Conditions> = {
    1: { weather_type: 'rain' },
    7: { death_tile: 'rapids' },
    9: { weather_type: 'rain' },
    12: { death_tile: 'electric' },
    15: { death_tile: 'electric' },
    16: { weather_type: 'snow', cold: true },
    17: { cold: true },
    19: { weather_type: 'snow' },
};

/** What the community's library does. */
const LIBRARY: Record<number, Conditions> = {
    ...RETAIL,
    3: { weather_type: 'rain' },
    7: { death_tile: 'rapids', water_particles: true },
    10: { water_particles: true },
    11: { water_particles: true },
    12: { weather_type: 'rain', death_tile: 'electric' },
    20: { weather_type: 'rain' },
};

/** The colours of the water by the level's place, in the community's library and program. */
const WATER_COLORS = [
    0xccff80, 0xccff80, 0xccff80, 0xccff80, 0xccff80, 0x80ffff, 0xffffff, 0xffffff,
    0x80e0ff, 0xffffff, 0xccff80, 0xccff80, 0xccff80, 0xffffff, 0xffffff, 0xffffff,
    0x80ffff, 0xccffcc, 0x80e0ff, 0x80e0ff, 0xb2e6e6, 0x80e0ff, 0x80e0ff, 0x80e0ff,
];

/** The colour of the water in the retail program, and in TRX (config/map_tr3.def). */
export const USUAL_WATER = 0x80e0ff;

/** A program that reads the script. Its settings tool and launchers do not. */
const READS_SCRIPT = encoder.encode('tombPC.dat');

/** A setting of the community's builds. */
const COMMUNITY = encoder.encode('custom_water_color');

const has = (data: Uint8Array, text: Uint8Array): boolean => findBytes(data, text) >= 0;

/** Whether a program compares a number with one value and then another (cmp eax, a; je; cmp eax, b). */
function compares(program: Uint8Array, a: number, b: number): boolean {
    for (let i = program.indexOf(0x83); i >= 0; i = program.indexOf(0x83, i + 1)) {
        if (program[i + 1] === 0xf8 && program[i + 2] === a && program[i + 3] === 0x74
            && program[i + 5] === 0x83 && program[i + 6] === 0xf8 && program[i + 7] === b) return true;
    }
    return false;
}

/** The water colours a build of the community's holds, which one builder's own build changed. */
function waterColors(build: Uint8Array): number[] {
    const known = WATER_COLORS.slice(10, 21);
    const bytes = Uint8Array.from(known.flatMap((color) => [color & 255, color >> 8 & 255, color >> 16, 255]));
    const at = findBytes(build, bytes) - 10 * 4;
    if (at < 0) return WATER_COLORS;
    return WATER_COLORS.map((_, i) => build[at + i * 4] | build[at + i * 4 + 1] << 8 | build[at + i * 4 + 2] << 16);
}

type Rules = {
    byPlace: Record<number, Conditions>;
    /** Whether the script has a say. */
    commands: boolean;
    water: number[];
    /** Whether the rain is the community's (weatherlook.ts). */
    brightRain: boolean;
};

/** The rules of the program a game brings, or the retail one's for a game without any. */
function programRules(upload: readonly MappedFile[]): Rules {
    const named = (end: string) => upload.filter((file) => file.path.toLowerCase().endsWith(end));
    const programs = named('.exe').filter((file) => has(file.data, READS_SCRIPT));
    const program = (programs.find((file) => /(?:^|\/)tomb3\.exe$/i.test(file.path)) ?? programs[0])?.data;
    const retail: Rules = { byPlace: RETAIL, commands: false, water: [], brightRain: false };
    if (!program) return retail;
    if (has(program, COMMUNITY)) return { byPlace: {}, commands: true, water: waterColors(program), brightRain: true };
    const library = named('.dll').find((file) =>
        has(file.data, COMMUNITY) && has(program, encoder.encode(file.path.split('/').pop()!.toLowerCase())))?.data;
    if (library) return { byPlace: LIBRARY, commands: false, water: waterColors(library), brightRain: true };
    // The build without weather still knows the cold, in one of the same places.
    if (compares(program, 16, 17) && !compares(program, 16, 19)) {
        const dry = Object.entries(RETAIL).map(([place, { weather_type: _, ...rest }]) => [place, rest]);
        return { ...retail, byPlace: Object.fromEntries(dry) };
    }
    return retail;
}

export type GameConditions = {
    /** The level files the script names, and what each gets. */
    levels: { file: string; conditions: Conditions }[];
    cutscenes: { file: string; conditions: Conditions }[];
    /** Whether the rain is the community's, which TRX has as a setting (weatherlook.ts). */
    brightRain: boolean;
};

const fileName = (path: string): string => path.split(/[\\/]/).pop()!.toLowerCase();

/** What the original program gave the levels of a Tomb Raider III game made for it, or null for any other game. */
export function gameConditions(files: readonly MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): GameConditions | null {
    if (gameVersion !== 3 || !madeForOriginal(upload)) return null;
    const file = files.find((f) => f.path === `games/${modDir}/tombpc.dat`);
    const script = file ? parseTR2Script(file.data, 3) : null;
    if (!script) return null;
    const { byPlace, commands, water, brightRain } = programRules(upload);
    const at = (place: number, said: Conditions): Conditions => {
        const color = water[place] ?? USUAL_WATER;
        return {
            ...byPlace[place],
            ...(color !== USUAL_WATER ? { water_color: hexColor(color) } : {}),
            ...(commands ? said : {}),
        };
    };
    return {
        levels: script.filenames.map((name, place) => ({ file: fileName(name), conditions: at(place, script.conditions[place]) })),
        cutscenes: script.cutsceneFiles.map((name, i) => {
            const { place, conditions } = script.cutsceneConditions[i];
            return { file: fileName(name), conditions: at(place, conditions) };
        }),
        brightRain,
    };
}

/** What the note calls them. Rain and snow go by their own names. */
const NAMES: Partial<Record<keyof Conditions, string>> = {
    water_particles: 'particles in the water',
    death_tile: 'another deadly floor than lava',
    water_color: 'another water color',
};

/** Writes what the original program gave the levels and cutscenes into the game flow. The cold is up to levelrules.ts. */
export function keepWeather(files: MappedFile[], modDir: string, conditions: GameConditions | null): string[] {
    if (!conditions) return [];
    const file = files.find((f) => f.path === `games/${modDir}/gameflow.json5`);
    if (!file) return [];
    const flow = parseJSON5(new TextDecoder().decode(file.data)) as AnyObj;
    const given = new Map<string, number>();
    const give = (entries: unknown, all: GameConditions['levels'], keys: (keyof Conditions)[]): void => {
        if (!Array.isArray(entries)) return;
        // The game flow has those the game brings, in the script's order.
        let next = 0;
        for (const { file: name, conditions: own } of all) {
            if (typeof entries[next]?.path !== 'string' || fileName(entries[next].path) !== name) continue;
            const entry = entries[next++] as AnyObj;
            for (const key of keys) {
                if (own[key] === undefined) continue;
                entry[key] = own[key];
                const what = NAMES[key] ?? String(own[key]);
                given.set(what, (given.get(what) ?? 0) + 1);
            }
        }
    };
    give(flow.levels, conditions.levels, ['weather_type', 'water_particles', 'death_tile', 'water_color']);
    // Nobody walks a cutscene's floors.
    give(flow.cutscenes, conditions.cutscenes, ['weather_type', 'water_particles', 'water_color']);
    if (given.size === 0) return [];
    keepWeatherLook(files, modDir, [flow.levels ?? [], flow.cutscenes ?? []].flat(), conditions.brightRain);
    file.data = encoder.encode(JSON.stringify(flow, null, 4));
    const list = [...given].map(([what, n]) => `${what} in ${n}`).join(', ');
    return [`Gave its levels and cutscenes what the original program did by itself: ${list}.`];
}
