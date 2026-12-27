// The settings a builder sent along with a game for an original program.
//
// The programs of Tomb Raider I to III can read a file beside them, and who
// unpacked the download and played saw the game with what its builder had put
// there:
//
// - Tomb Raider III: config.txt, with the brightness (GAMMA).
// - Tomb Raider II with TR2Main: TR2Main.json, with the colour of the water,
//   a picture while a level loads, the levels Lara walks barefoot, and what
//   she starts with.
// - Tomb Raider I for ATI cards with GLRage: patches/tombati.ini, or
//   glrage.ini in its older builds, with the colour of the water, how far one
//   sees, and the field of view.
//
// They are what a player starts with, not what the game enforces, so they go
// into the game's starting settings (settings.ts). TRX has no setting for the
// water and the picture of a single level: those are the game flow's.
//
// A file no program beside it reads says nothing. Neither do the files for the
// registry, which work only once the player has opened them. A file that is
// broken is passed over, as the programs do. What belongs to the builder's
// machine and person stays out: volumes, keys, the screen.

import { findBytes, madeForOriginal, names } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { replaceSamples } from './level.ts';
import { addStartingSettings } from './settings.ts';
import { hexColor } from './tombpc.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

const isObject = (value: unknown): value is AnyObj => value !== null && typeof value === 'object' && !Array.isArray(value);
const encoder = new TextEncoder();
const text = (file: MappedFile): string => new TextDecoder('latin1').decode(file.data);
const lower = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
const fileName = (path: string): string => lower(path).split('/').pop()!;

/** The programs and libraries beside a file at `path`, below the directory the program starts in. */
function programsFor(upload: readonly MappedFile[], file: MappedFile, path: string): MappedFile[] {
    const root = lower(file.path).slice(0, -path.length);
    return upload.filter((other) => lower(other.path).startsWith(root) && /^[^/]+\.(?:exe|dll)$/.test(lower(other.path).slice(root.length)));
}

/** The files at `path` in a directory that has a program which reads them. */
function filesRead(upload: readonly MappedFile[], path: string, reads: (program: MappedFile) => boolean): MappedFile[] {
    return upload.filter((file) => (`/${lower(file.path)}`).endsWith(`/${path}`) && programsFor(upload, file, path).some(reads));
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

// --- Tomb Raider III -------------------------------------------------------

/** The brightness the setup writes, which looks much like the one TRX starts with. */
const USUAL_GAMMA = 3;

function tomb3Settings(upload: readonly MappedFile[]): AnyObj {
    const [file] = filesRead(upload, 'config.txt', (program) => names(program, 'config.txt') && names(program, 'GAMMA'));
    const gamma = Number(/^\s*GAMMA\s+([\d.]+)\s*$/m.exec(file ? text(file) : '')?.[1] ?? NaN);
    // TRX's gamma has the same scale and the same curve.
    return Number.isNaN(gamma) || gamma === USUAL_GAMMA ? {} : { gamma: clamp(gamma, 1, 10) };
}

// --- Tomb Raider I ---------------------------------------------------------

/** What GLRage sets by itself, close to TRX's own water. */
const USUAL_FILTER = { red: 0.45, green: 1 };

/** The water of the ATI program itself, where GLRage is told to leave it alone. */
const ATI_FILTER = { red: 0.6, green: 0.7 };

/** How far TRX can show, in blocks of the level, and how long one is. */
const MAX_DISTANCE = 100;
const BLOCK = 1024;

/** The field of view of the program, from top to bottom, which is TRX's own from side to side. */
const USUAL_FOV = 65;

/** The width a field of view has on a 4:3 screen, which TRX counts by. */
const acrossFrom = (vertical: number): number => Math.round((Math.atan(Math.tan((vertical * Math.PI) / 360) * (4 / 3)) * 360) / Math.PI);

function glrageSettings(upload: readonly MappedFile[]): AnyObj {
    const isOld = (program: MappedFile): boolean => fileName(program.path) === 'glrage.dll' && names(program, 'patch_watercolor');
    const isNew = (program: MappedFile): boolean => fileName(program.path) === 'glrage.dll' && names(program, 'patches') && names(program, 'watercolor_filter_red');
    const [file] = [...filesRead(upload, 'patches/tombati.ini', isNew), ...filesRead(upload, 'glrage.ini', isOld)];
    if (!file) return {};
    const values = new Map<string, string>();
    for (const [, key, value] of text(file).matchAll(/^[ \t]*(?:patch_)?(\w+)[ \t]*=[ \t]*([^\s;]+)/gm)) values.set(key, value);
    const on = (key: string): boolean => values.get(key) === 'true' || values.get(key.replace(/_override$/, '')) === 'true';
    const number = (key: string): number => Number(values.get(key) ?? NaN);

    const settings: AnyObj = {};
    if (values.has('watercolor_override') || values.has('watercolor')) {
        const filter = on('watercolor_override') ? { red: number('watercolor_filter_red'), green: number('watercolor_filter_green') } : ATI_FILTER;
        const shade = (part: number): number => Math.round(clamp(part, 0, 1) * 255);
        const usual = filter.red === USUAL_FILTER.red && filter.green === USUAL_FILTER.green;
        if (!usual && !Number.isNaN(filter.red + filter.green)) settings.water_color = hexColor(shade(filter.red) << 16 | shade(filter.green) << 8 | 0xff);
    }
    // Between the two distances the level fades to black. A fade said to start
    // behind the end leaves a sharp one.
    const [fade, max] = [number('draw_distance_fade') / BLOCK, number('draw_distance_max') / BLOCK];
    if (on('draw_distance_override') && fade > 0 && max > 1) {
        settings.fog_end = clamp(Math.round(max), 2, MAX_DISTANCE);
        settings.fog_start = clamp(Math.round(fade), 1, settings.fog_end - 1);
    }
    const fov = number('fov_value');
    if (on('fov_override') && fov >= 20 && fov <= 120) {
        const upright = values.get('fov_vertical') === 'true';
        if (!upright || fov !== USUAL_FOV) settings.fov = clamp(upright ? acrossFrom(fov) : Math.round(fov), 30, 150);
    }
    return settings;
}

// --- Tomb Raider II --------------------------------------------------------

/** The colour of the water in the original program, and in TRX (config/map_tr2.def). */
const USUAL_WATER = '#80E0FF';

/** The kinds of picture TR2Main shows. */
const PICTURES = ['.png', '.jpg', '.jpeg', '.pcx'];

type LevelSettings = { water: string; picture: string | null; barefoot: boolean };

/** What the original program gives Lara at a new game besides the shotgun, by its name in TR2Main.json. */
const STARTING_ITEMS: Record<string, string> = {
    small_medipack_item: 'smallmedikit_at_start',
    large_medipack_item: 'bigmedikit_at_start',
    flare_item: 'flares_at_start',
};

/** The shots in a box of shells, and in a shotgun one is given. */
const SHOTS = 2;

/** TR2Main.json beside a TR2Main.dll that knows a word, or null where there is none or it is broken. */
function tr2MainFile(upload: readonly MappedFile[], word: string): { doc: AnyObj; usual: AnyObj } | null {
    const [file] = filesRead(upload, 'tr2main.json', (program) => fileName(program.path) === 'tr2main.dll' && names(program, word));
    if (!file) return null;
    let doc: unknown;
    try {
        // Its reader lets a comma stand before a closing bracket, and nothing else.
        doc = JSON.parse(text(file).replace(/^\xef\xbb\xbf/, '').replace(/("(?:[^"\\]|\\.)*")|,(?=\s*[\]}])/g, '$1'));
    } catch {
        return null;
    }
    return isObject(doc) ? { doc, usual: isObject(doc.default) ? doc.default : {} } : null;
}

/**
 * What TR2Main.json says of a level, or null where the game has none that
 * counts. The builds of TR2Main before 0.9 know the file, but heed it only
 * once something in the registry says so. They have no picture of a
 * controller's buttons yet, which tells them apart.
 */
function tr2MainSettings(upload: readonly MappedFile[]): ((level: string) => LevelSettings) | null {
    const file = tr2MainFile(upload, 'BUTTONS.JSON');
    if (!file) return null;
    const { doc, usual } = file;
    const levels = (Array.isArray(doc.levels) ? doc.levels : []).filter(isObject);
    const isColor = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{6}$/i.test(value);
    return (level) => {
        const own = levels.find((entry) => String(entry.filename).toLowerCase() === level) ?? {};
        const water = [own.watercolor, usual.watercolor].find(isColor);
        const picture = [own.picture, usual.picture].find((name) => typeof name === 'string' && name !== '');
        return {
            water: water === undefined ? USUAL_WATER : `#${water.toUpperCase()}`,
            picture: picture === undefined ? null : lower(picture as string),
            barefoot: (typeof own.barefoot === 'boolean' ? own.barefoot : usual.barefoot) === true,
        };
    };
}

/**
 * What TR2Main.json says of the things Lara starts with, by name, or null where
 * the build beside it does not ask. Those that ask do so without a word in the
 * registry, and some of them write the names without the underscores.
 */
function startSettings(upload: readonly MappedFile[]): ((name: string) => unknown) | null {
    for (const spelled of [(name: string) => name, (name: string) => name.replace(/_/g, '')]) {
        const file = tr2MainFile(upload, spelled('flares_at_start'));
        if (file) return (name) => file.usual[spelled(name)];
    }
    return null;
}

/**
 * Puts the builder's own starting items in place of the original program's,
 * which are the last four before the game starts (gameflow.ts).
 */
function giveOwnItems(sequence: AnyObj[], start: (name: string) => unknown): boolean {
    const at = sequence.findIndex((event) => event.object_id === 'flare_item' && event.quantity === 2) - 3;
    if (at < 0) return false;
    const [shotgun, ...others] = sequence.slice(at, at + 4);
    // The shotgun, or only its shells where the flow takes the weapons.
    const gun = shotgun.object_id === 'shotgun_item' && start('shotgun_at_start') !== false ? [shotgun] : [];
    const boxes = Math.floor(Number(start('shotgun_ammo_at_start') ?? SHOTS) / SHOTS) - gun.length;
    const shells = boxes > 0 ? [{ ...shotgun, object_id: 'shotgun_ammo_item', quantity: boxes }] : [];
    const items = others.flatMap((event) => {
        const says = start(STARTING_ITEMS[event.object_id]);
        const quantity = Math.floor(Number(says));
        return says === undefined ? [event] : quantity > 0 ? [{ ...event, quantity }] : [];
    });
    sequence.splice(at, 4, ...gun, ...shells, ...items);
    return true;
}

const stem = (name: string): string => name.replace(/\.[^.]+$/, '');

/** The picture's file among those converted, if the game brings it where TR2Main looks. */
function pictureFile(files: readonly MappedFile[], upload: readonly MappedFile[], modDir: string, name: string): string | null {
    const shown = upload.some((file) => PICTURES.some((kind) => new RegExp(`(?:^|/)pix/(?:\\d+x\\d+/)?${(name + kind).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(lower(file.path))));
    if (!shown) return null;
    const kind = PICTURES.find((end) => files.some((file) => file.path === `games/${modDir}/images/${name}${end}`));
    return kind === undefined ? null : name + kind;
}

/** Gives a Tomb Raider II game what its TR2Main.json says. Returns what changed. */
function keepTR2Main(files: MappedFile[], modDir: string, upload: readonly MappedFile[]): string[] {
    const settings = tr2MainSettings(upload), start = startSettings(upload);
    const flowFile = files.find((file) => file.path === `games/${modDir}/gameflow.json5`);
    if ((!settings && !start) || !flowFile) return [];
    const says = settings ?? ((): LevelSettings => ({ water: USUAL_WATER, picture: null, barefoot: false }));
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as AnyObj;
    const entries = (table: unknown): AnyObj[] => (Array.isArray(table) ? table : []).filter((entry) => isObject(entry) && typeof entry.path === 'string');
    const levels = entries(flow.levels).map((entry) => ({ entry, ...says(stem(fileName(entry.path))) }));
    const cutscenes = entries(flow.cutscenes).map((entry) => ({ entry, ...says(stem(fileName(entry.path))) }));
    if (levels.length === 0) return [];
    const changed: string[] = [];

    // The colour most levels have is the one the player starts with and may
    // change. A level with another keeps it, as the original levels do in TRX.
    const count = new Map<string, number>();
    for (const { water } of levels) count.set(water, (count.get(water) ?? 0) + 1);
    const usual = [...count].sort((a, b) => b[1] - a[1])[0][0];
    if (usual !== USUAL_WATER) addStartingSettings(files, modDir, 'visuals', { water_color: usual });
    const others = [...levels, ...cutscenes].filter(({ water }) => water !== usual);
    for (const { entry, water } of others) entry.water_color ??= water;
    if (usual !== USUAL_WATER || others.length > 0) changed.push('the colour of the water');

    let pictures = 0;
    for (const { entry, picture } of levels) {
        const path = picture === null ? null : pictureFile(files, upload, modDir, picture);
        if (path === null) continue;
        const sequence: unknown[] = Array.isArray(entry.sequence) ? entry.sequence : [];
        // The films before a level play first, as in the original.
        const films = sequence.findIndex((event) => !isObject(event) || event.type !== 'play_fmv');
        sequence.splice(films < 0 ? sequence.length : films, 0, { type: 'loading_screen', path, fade_in_time: 1, fade_out_time: 1 });
        entry.sequence = sequence;
        pictures++;
    }
    if (pictures > 0) {
        addStartingSettings(files, modDir, 'gameplay', { loading_screens: 'always' });
        changed.push('a picture while a level loads');
    }
    const first = levels.find(({ entry }) => entry.type !== 'gym')?.entry;
    const given = start !== null && Array.isArray(first?.sequence) && giveOwnItems(first.sequence, start);
    if (given) changed.push('what Lara starts with');
    if (others.length + pictures > 0 || given) flowFile.data = encoder.encode(JSON.stringify(flow, null, 4));
    if (walkBarefoot(files, modDir, upload, levels.filter(({ barefoot }) => barefoot).map(({ entry }) => fileName(entry.path)))) {
        changed.push('Lara\'s barefoot steps');
    }
    return changed;
}

/** The samples of main.sfx that are Lara's steps, which TR2Main takes from another file where she is barefoot. */
const STEPS = 4;

/** The sounds of a sound file, one after the other as main.sfx holds them. */
function soundsIn(data: Uint8Array): Uint8Array[] {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const sounds: Uint8Array[] = [];
    for (let at = 0; at + 8 <= data.length && view.getUint32(at, false) === 0x52494646 /* RIFF */;) {
        const end = at + 8 + view.getUint32(at + 4, true);
        if (end > data.length) break;
        sounds.push(data.subarray(at, end));
        at = end;
    }
    return sounds;
}

/** Whether TR2Main takes a sound: its data has to follow the format at once. */
const isPlain = (sound: Uint8Array): boolean => findBytes(sound.subarray(36, 40), encoder.encode('data')) === 0;

/** Puts the game's barefoot steps behind its other sounds, and has these levels play them. */
function walkBarefoot(files: MappedFile[], modDir: string, upload: readonly MappedFile[], levels: string[]): boolean {
    const own = upload.find((file) => /(?:^|\/)data\/barefoot\.sfx$/.test(lower(file.path)));
    const main = files.find((file) => file.path === `games/${modDir}/main.sfx`);
    if (!own || !main || levels.length === 0) return false;
    const steps = soundsIn(own.data).slice(0, STEPS);
    const before = soundsIn(main.data);
    if (steps.length < STEPS || !steps.every(isPlain) || before.reduce((sum, sound) => sum + sound.length, 0) !== main.data.length) return false;
    const played = files.filter((file) => levels.includes(fileName(file.path)) && file.path.startsWith(`games/${modDir}/levels/`));
    const changed = played.map((file) => ({ file, data: replaceSamples(file.data, (sample) => (sample < STEPS ? before.length + sample : sample)) }));
    if (!changed.some(({ data }) => data !== null)) return false;
    for (const { file, data } of changed) if (data !== null) file.data = data;
    const all = new Uint8Array(main.data.length + steps.reduce((sum, sound) => sum + sound.length, 0));
    let at = 0;
    for (const sound of [main.data, ...steps]) {
        all.set(sound, at);
        at += sound.length;
    }
    main.data = all;
    return true;
}

/** Starts a game made for an original program with the settings its builder sent along. Returns the note about it. */
export function keepAuthorSettings(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (!madeForOriginal(upload)) return [];
    const what: string[] = [];
    if (gameVersion === 2) {
        what.push(...keepTR2Main(files, modDir, upload));
    } else {
        const settings = gameVersion === 1 ? glrageSettings(upload) : gameVersion === 3 ? tomb3Settings(upload) : {};
        addStartingSettings(files, modDir, 'visuals', settings);
        if (settings.gamma !== undefined) what.push('the brightness');
        if (settings.water_color !== undefined) what.push('the colour of the water');
        if (settings.fog_end !== undefined) what.push('how far one sees');
        if (settings.fov !== undefined) what.push('the field of view');
    }
    return what.length === 0 ? [] : [`Starts with what its builder set for the original program: ${what.join(', ')}.`];
}
