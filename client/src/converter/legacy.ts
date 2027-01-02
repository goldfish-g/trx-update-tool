// Games made for the engines before TRX: Tomb1Main, TR1X and TR2X, and the
// names TR2X and a TR3 project went by before (Tomb2Main, Tomb3Main). Their
// game flow (cfg/TR1X_gameflow.json5 and the like) takes the shape TRX 1.0
// gave it, following the steps docs/trx/MIGRATING.md gives for each release
// (TR1X 4.7 to 4.8, 4.9 to 4.10, 4.13 to 4.14 and 4.15 to TRX 1.0; TR2X 1.5
// to TRX 1.0), with the strings it carries moved into a strings file and the
// injections of its own under injections/. From there the game takes the
// way every game made for TRX 1.0 takes to the current TRX (migrate.ts).
//
// Those engines had no outfits: Lara wore the meshes her levels carry, as
// the levels' author made them. So she keeps wearing them, as the
// converter's level_default outfit.

import { BASE_INJECTIONS } from '../templates/base/index.ts';
import { recordedEngine, trxRelease } from './engine.ts';
import { injectLevelDefaultOutfit, addOutfitLabel } from './gameflow.ts';
import { parseJSON5 } from './json5.ts';
import { LEGACY_STRING_IDS } from './legacy.generated.ts';
import { addMeshObject, boneOffset, frameRotation, meshData, placeMesh, readLevel, readLevelObjects, remapMusicTriggers, shareMeshes, type LevelObject, type LevelObjects } from './level.ts';
import { CURRENT_RELEASE } from './lua.ts';
import { editsMeshes } from './meshedits.ts';
import { currentInjectionName, stockInjections } from './stock.ts';
import { tr2RealTrack } from './tombpc.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/** How the notes name each engine, by its files' names. */
const ENGINE_NAMES: [RegExp, string][] = [
    [/\/tomb1main_/i, 'Tomb1Main'],
    [/\/tomb2main_/i, 'Tomb2Main'],
    [/\/tomb3main_/i, 'Tomb3Main'],
    [/\/tr2x_/i, 'TR2X'],
];

/** How the notes name each engine, by the name its executable gives. */
const EXECUTABLE_NAMES: Record<string, string> = {
    trx: 'TRX',
    tr1x: 'TR1X',
    tr2x: 'TR2X',
    tomb1main: 'Tomb1Main',
    tomb2main: 'Tomb2Main',
    tomb3main: 'Tomb3Main',
};

/** Where the file classifier keeps the legacy game flow and strings, inside the game's directory. */
export const LEGACY_DIR = '_meta/legacy/';
/** Left by the translation, so the migration knows the game now has TRX 1.0's shape, or the release it was made for. */
export const LEGACY_MARKER = '_meta/legacy.json';

const LEGACY_FILE = /^cfg\/((?:tomb[123]main|tr1x|tr2x)_(?:gameflow|strings)[^/]*\.json5)$/;
// TR1X 4.14, TR2X 1.4 and TRX up to 1.4 kept them in a directory of the
// game's own in cfg/, beside the ones of the games they shipped with. TRX looks
// there to this day where an archive has no games/, and so for its lists too.
const CFG_GAME_FILE = /^cfg\/(tr\d)\/((?:gameflow|strings)[^/]*\.json5|catalog_[a-z_]+\.csv|(?:weapons|inv_ring|poses)\.json5)$/;
/** The first release that took a game's lists from its own directory before cfg/. */
const OWN_LISTS_SINCE = 3;

/** Where a legacy game flow, strings file or list beside them goes, or null for any other file. */
export function legacyPath(lowerRelPath: string): string | null {
    const m = LEGACY_FILE.exec(lowerRelPath);
    if (m) return LEGACY_DIR + m[1];
    const cfg = CFG_GAME_FILE.exec(lowerRelPath);
    return cfg ? `${LEGACY_DIR}${cfg[1]}/${cfg[2]}` : null;
}

/** A game's flow and strings, as the engine it was made for read them. */
type LegacySource = {
    gameflow: MappedFile;
    /** Its strings files, by their names (strings.json5, strings-de.json5). */
    strings: Map<string, MappedFile>;
    /** Whether they come from cfg/<game>/, where the later releases kept them. */
    cfgLayout: boolean;
};

/**
 * The game flow of the game itself, not of the expansions or demos those
 * engines shipped beside it. One in cfg/<game>/ wins: an engine that read
 * that one never read the older name, which an upgraded game may still carry.
 */
function findLegacy(files: MappedFile[], prefix: string): LegacySource | null {
    const dir = prefix + LEGACY_DIR;
    const cfg = files.find((file) => new RegExp(`^${dir}tr\\d/gameflow\\.json5$`).test(file.path));
    const strings = new Map<string, MappedFile>();
    if (cfg) {
        const at = cfg.path.slice(0, cfg.path.length - 'gameflow.json5'.length);
        for (const file of files) {
            const name = file.path.startsWith(at) ? file.path.slice(at.length) : '';
            if (/^strings(?:-[\w-]+)?\.json5$/.test(name)) strings.set(name, file);
        }
        return { gameflow: cfg, strings, cfgLayout: true };
    }
    // Tomb1Main became TR1X, and each reads the files of its own name only. A
    // game upgraded to TR1X may still carry the older ones, often as they
    // came with the engine, naming none of its levels.
    const older = /^T(?:omb)?\dM/i.test(recordedEngine(files, prefix) ?? '');
    const names = older ? ['tomb[123]main', 'tr[12]x'] : ['tr[12]x', 'tomb[123]main'];
    const named = (what: string) => names
        .map((name) => files.find((file) => new RegExp(`^${dir}${name}_${what}\\.json5$`).test(file.path)))
        .find((file) => file !== undefined);
    const flat = named('gameflow');
    if (!flat) return null;
    const own = named('strings');
    if (own) strings.set('strings.json5', own);
    return { gameflow: flat, strings, cfgLayout: false };
}

export function hasLegacyGameflow(files: MappedFile[], modDir: string): boolean {
    return findLegacy(files, `games/${modDir}/`) !== null;
}

/** The game flow a game kept in cfg/<game>/, if it has one. */
export function cfgGameflow(files: MappedFile[], modDir: string): MappedFile | undefined {
    const source = findLegacy(files, `games/${modDir}/`);
    return source?.cfgLayout ? source.gameflow : undefined;
}

/**
 * The engine a game was made for: its executable's name for itself, or else
 * what its files say. TRX 1.0 to 1.4 shipped the catalogs of the game in
 * cfg/, which the engines before it did not have.
 */
function legacyEngine(files: MappedFile[], prefix: string, source: LegacySource): { name: string; version: string | null; release: number | null } {
    const version = recordedEngine(files, prefix);
    const named = version === null ? null : /^(TRX|TR\dX|Tomb\dMain)\b/i.exec(version);
    if (version !== null && named) {
        const release = trxRelease(version, CURRENT_RELEASE);
        return { name: EXECUTABLE_NAMES[named[1].toLowerCase()] ?? named[1], version, release };
    }
    if (source.cfgLayout && files.some((file) => /^catalog_[a-z_]+\.csv$/.test(file.path.slice(prefix.length)))) {
        return { name: 'TRX', version, release: 0 };
    }
    const byName = ENGINE_NAMES.find(([pattern]) => pattern.test(source.gameflow.path))?.[1] ?? 'TR1X';
    return { name: source.cfgLayout && source.gameflow.path.includes('/tr2/') ? 'TR2X' : byName, version, release: null };
}

function isObject(value: unknown): value is AnyObj {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function baseName(path: string): string {
    return path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();
}

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

/** The inventory names those engines kept with the game strings, by the TRX 1.0 object they name. */
const ITEM_OBJECTS: Record<string, string> = {
    MEDI: 'small_medipack',
    BIG_MEDI: 'large_medipack',
    PISTOLS: 'pistols',
    SHOTGUN: 'shotgun',
    MAGNUM: 'magnums',
    MAGNUMS: 'magnums',
    UZI: 'uzis',
    UZIS: 'uzis',
    PISTOL_AMMO: 'pistols_ammo',
    SHOTGUN_AMMO: 'shotgun_ammo',
    MAGNUM_AMMO: 'magnums_ammo',
    UZI_AMMO: 'uzis_ammo',
    GRENADE: 'grenade',
    LEADBAR: 'lead_bar',
    SCION: 'scion',
    COMPASS: 'compass',
    GAME: 'passport',
    LARAS_HOME: 'photo',
    DETAILS: 'graphics',
    CONTROLS: 'controls',
    SOUND: 'sound',
};

/**
 * The TRX 1.0 object an inventory name is for: INV_ITEM_KEY1 or
 * INV_ITEM_KEY_1 names key_1, INV_ITEM_MEDI the small medipack. Per-level
 * names used plain keys, as key1 or puzzle2.
 */
function itemObject(id: string): string | null {
    const name = id.replace(/^INV_ITEM_/i, '').toUpperCase();
    const numbered = /^(KEY|PUZZLE|PICKUP)_?(\d)$/.exec(name);
    if (numbered) return `${numbered[1].toLowerCase()}_${numbered[2]}`;
    return ITEM_OBJECTS[name] ?? null;
}

/**
 * A game string by its TRX 1.3 id. Statistics lines were formats once, such
 * as "SECRETS %d of %d", and are labels now; a renamed format keeps its words.
 */
function gameString(id: string, text: string): [string, string] | null {
    const mapped = LEGACY_STRING_IDS[id];
    if (mapped) return [mapped, text];
    const label = /^(STATS_[A-Z_]+?)(?:_(?:BASIC|DETAIL))?_FMT$/.exec(id);
    if (label && LEGACY_STRING_IDS[label[1]]) {
        const words = text.replace(/%[-+ #0]*\d*(?:\.\d+)?[dsfiu]/g, '').replace(/\s+(of|\/)\s*$/i, '').replace(/\s+/g, ' ').trim();
        if (words) return [LEGACY_STRING_IDS[label[1]], words];
    }
    return null;
}

type Strings = { levels: AnyObj[]; cutscenes: AnyObj[]; objects: AnyObj; game_strings: AnyObj };

function setObjectText(objects: AnyObj, key: string, field: 'name' | 'description', text: unknown): void {
    if (typeof text !== 'string') return;
    objects[key] = { ...(isObject(objects[key]) ? objects[key] : {}), [field]: text };
}

/** Game strings and inventory names, from a flat table of ids, into the strings file. */
function addFlatStrings(table: unknown, objects: AnyObj, gameStrings: AnyObj): void {
    if (!isObject(table)) return;
    for (const [id, text] of Object.entries(table)) {
        if (typeof text !== 'string') continue;
        const item = /^INV_ITEM_/i.test(id) ? itemObject(id) : null;
        if (item) {
            setObjectText(objects, item, 'name', text);
            continue;
        }
        const string = gameString(id, text);
        if (string) gameStrings[string[0]] = string[1];
    }
}

/** A level's own item names and descriptions: "strings" and "examine" by plain key, or game strings by id. */
function levelObjects(level: AnyObj): AnyObj {
    const objects: AnyObj = {};
    for (const [field, source] of [['name', level.strings], ['description', level.examine]] as const) {
        if (!isObject(source)) continue;
        for (const [key, text] of Object.entries(source)) {
            const item = itemObject(key);
            if (item) setObjectText(objects, item, field, text);
        }
    }
    if (isObject(level.game_strings)) {
        for (const [id, text] of Object.entries(level.game_strings)) {
            const item = itemObject(id);
            if (item) setObjectText(objects, item, 'name', text);
        }
    }
    if (isObject(level.objects)) Object.assign(objects, level.objects);
    return objects;
}

// ---------------------------------------------------------------------------
// The game flow
// ---------------------------------------------------------------------------

/** Settings that became the player's, which a game may still enforce (TR1X 4.15 and TR2X 1.5 to TRX 1.0). */
const TO_ENFORCED = ['demo_delay', 'enable_killer_pushblocks', 'lockout_option_ring', 'load_save_disabled', 'play_any_level', 'cheat_keys'];
/**
 * The settings Tomb1Main and TR1X up to 4.5 forced by keys of their own, by
 * the names enforced_config has for them. TR1X 4.6 dropped the keys, so a
 * game made for it that still carries them never had them forced.
 */
function forcedSettings(old: AnyObj, version: string | null): AnyObj {
    const tr1x = /^TR1X\s+v?(\d+)\.(\d+)/i.exec(version ?? '');
    if (tr1x && (+tr1x[1] > 4 || (+tr1x[1] === 4 && +tr1x[2] >= 6))) return {};
    const modes = old.force_disable_game_modes === true ? false : old.force_game_modes;
    const crystals = old.force_enable_save_crystals === true ? true : old.force_save_crystals;
    return {
        ...(typeof modes === 'boolean' && { enable_game_modes: modes }),
        ...(typeof crystals === 'boolean' && { enable_save_crystals: crystals }),
    };
}

/** Settings TRX 1.0 dropped. */
const DROPPED = ['savegame_fmt_legacy', 'single_level', 'is_demo_version', 'demo_version', 'secret_track', 'gym_enabled',
    'cmd_init', 'cmd_title', 'cmd_death_in_demo', 'cmd_death_in_game', 'cmd_demo_end', 'cmd_demo_interrupt'];
/** Sequence events that TRX 1.0 no longer has or needs. It refuses a game flow with one it does not know. */
const DROPPED_EVENTS = new Set(['start_game', 'stop_game', 'start_cine', 'stop_cine', 'set_cam_x', 'set_cam_y', 'set_cam_z', 'set_cam_angle',
    'set_cutscene_pos', 'set_cutscene_angle', 'set_secret_count', 'fix_pyramid_secret']);
/** Events TRX 1.0 has no counterpart for, which a level then plays without. */
const LOST_EVENTS = new Set(['flip_map', 'mesh_swap']);
/** Injections Lara needs since TRX 1.0, where her levels do not bring her shotgun and special moves. */
const LARA_INJECTIONS: Record<number, string[]> = { 1: ['lara_guns.bin', 'lara_extra.bin'], 2: ['lara_extra.bin'] };
/** Injections TR1X 4.6 merged into another one, which TRX's own carries: lara_jumping.bin into lara_animations.bin. */
const MERGED_INJECTIONS: Record<number, [string, string][]> = { 1: [['lara_jumping.bin', 'lara_animations.bin']] };

/** By a level's file, the place in the list of the level that follows it, where that is not the next one. */
export type WaysOn = Record<string, number>;

/** The key of a level in WaysOn. */
export const wayKey = (path: unknown): string => baseName(String(path ?? '')).toLowerCase().replace(/\.[^.]+$/, '');

/**
 * Where the old list has a level go on to another one than the next. TRX's
 * own lists only know the next one (level_complete), its levels can name any
 * (setEndLevelParameters).
 */
function waysOn(old: unknown[], levels: AnyObj[], placeOf: Map<number, number>): WaysOn {
    const events = (level: unknown): AnyObj[] => (isObject(level) && Array.isArray(level.sequence) ? level.sequence.filter(isObject) : []);
    const isPlayed = (level: AnyObj): boolean => level.type === undefined || level.type === 'bonus';
    const ways: WaysOn = {};
    const straight = new Set<string>();
    for (const [index, place] of placeOf) {
        if (!isPlayed(levels[place])) continue;
        // The way on may be named by the cutscene the level ends with.
        const named = events(old[index]).flatMap((event) => (event.type === 'exit_to_cine' ? events(old[Number(event.level_id)]) : [event]));
        const exit = named.find((event) => event.type === 'exit_to_level');
        const target = exit && placeOf.get(Number(exit.level_id));
        const next = levels.findIndex((level, i) => i > place && isPlayed(level));
        const key = wayKey(levels[place].path);
        if (target === undefined || target === next || !isPlayed(levels[target])) straight.add(key);
        else if (ways[key] !== undefined && ways[key] !== target) straight.add(key);
        else ways[key] = target;
    }
    // Two entries of one file cannot lead to different levels.
    for (const key of straight) delete ways[key];
    return ways;
}

export type LegacyResult = { files: MappedFile[]; notes: string[] };

// ---------------------------------------------------------------------------
// Lara's guns
// ---------------------------------------------------------------------------

// Those engines drew the guns in Lara's hands, in her holsters and on her
// back with meshes of the guns' own objects (lara_pistols, lara_shotgun and
// so on), each one a whole Lara whose hands hold that gun and whose thighs
// carry it. TRX draws them through her outfit, from one object of gun meshes
// and a map of where each gun's meshes are in it; without that object she
// holds nothing. So each level gets one, made of the meshes its gun objects
// already have, in a skin slot TRX's own outfits leave free, and her outfit
// a map into it: the level's own guns, as its author made them.

/** A gun object: a pair of pistols, one (TR3's Desert Eagle), a rifle carried on her back, or the flare. */
type GunBlock = { slot: number; gun: string; kind: 'pistol' | 'single' | 'rifle' | 'flare' };

const LARA_MESHES = 15;
/** lara_skin_swap_32, past the 24 outfits lara_outfits.bin fills. */
const GUNS_SLOT: Record<number, number> = { 1: 289, 2: 333, 3: 424 };
const GUNS_OBJECT = 'lara_skin_swap_32';
/** TR3's lara_skin. */
const LARA_SKIN_SLOT = 315;
/** The slot of the hair object a level can bring: TR2 and TR3 have it in every level, TR1X added one. */
const HAIR_SLOT: Record<number, number> = { 1: 189, 2: 2, 3: 2 };
const CLASSIC_GUNS: Record<number, GunBlock[]> = {
    1: [
        { slot: 1, gun: 'pistols', kind: 'pistol' },
        { slot: 2, gun: 'shotgun', kind: 'rifle' },
        { slot: 3, gun: 'magnums', kind: 'pistol' },
        { slot: 4, gun: 'uzis', kind: 'pistol' },
    ],
    2: [
        { slot: 1, gun: 'pistols', kind: 'pistol' },
        { slot: 4, gun: 'autos', kind: 'pistol' },
        { slot: 5, gun: 'uzis', kind: 'pistol' },
        { slot: 3, gun: 'shotgun', kind: 'rifle' },
        { slot: 6, gun: 'm16', kind: 'rifle' },
        { slot: 7, gun: 'grenade', kind: 'rifle' },
        { slot: 8, gun: 'harpoon', kind: 'rifle' },
        { slot: 9, gun: 'flare', kind: 'flare' },
    ],
    3: [
        { slot: 1, gun: 'pistols', kind: 'pistol' },
        { slot: 4, gun: 'desert_eagle', kind: 'single' },
        { slot: 5, gun: 'uzis', kind: 'pistol' },
        { slot: 3, gun: 'shotgun', kind: 'rifle' },
        { slot: 6, gun: 'mp5', kind: 'rifle' },
        { slot: 7, gun: 'rocket', kind: 'rifle' },
        { slot: 8, gun: 'grenade', kind: 'rifle' },
        { slot: 9, gun: 'harpoon', kind: 'rifle' },
        { slot: 10, gun: 'flare', kind: 'flare' },
    ],
};

// Lara's meshes, as every one of her objects orders them.
const THIGH_L = 1;
const THIGH_R = 4;
const TORSO = 7;
const HAND_R = 10;
const HAND_L = 13;
const HEAD = 14;

// TRX draws a gun's mesh as well as Lara's own at that joint, never in its
// place. A rifle on her back is one of two meshes of the rifle object. TR1
// swapped her torso for the rifle object's torso mesh, the torso with the
// rifle on it, which shows the same as drawing it over hers. TR2 kept her
// torso and drew the rifle object's head mesh, the rifle alone, one bone on
// from the torso as that object's own bones and first frame place a head,
// and left its torso mesh a stand-in nothing drew; TRX 1.0 did the same in
// TR1, whose lara_guns.bin turned a level's rifle object that way. So the
// guns object's torso place holds the head mesh, moved to where those
// engines drew it, where the rifle object has one, and its torso mesh where
// it has that instead (a TR1 level made for the original engine).
//
// Gun objects fill the meshes they do not use with stand-ins, one mesh many
// places point at. A stand-in where the map draws a gun (a level that left
// it to an injection, or never gives that gun) is her own mesh again, which
// draws nothing over hers.

/** Where each gun's meshes are in the guns object: Lara's own first, then each gun object's in turn. */
function classicGunMap(blocks: GunBlock[]): AnyObj {
    const map: AnyObj = { unarmed: { thigh_r: THIGH_R, thigh_l: THIGH_L } };
    blocks.forEach((block, i) => {
        const base = (i + 1) * LARA_MESHES;
        map[block.gun] = Object.fromEntries(USED[block.kind].map(([slot, mesh]) => [slot, base + mesh]));
        // One pistol leaves her other holster as it is, empty.
        if (block.kind === 'single') map[block.gun].thigh_l = THIGH_L;
    });
    return map;
}

/** The meshes of each kind of gun the map draws, by its slot in the map. */
const USED: Record<GunBlock['kind'], [string, number][]> = {
    pistol: [['hand_r', HAND_R], ['hand_l', HAND_L], ['thigh_r', THIGH_R], ['thigh_l', THIGH_L]],
    single: [['hand_r', HAND_R], ['thigh_r', THIGH_R]],
    rifle: [['hand_r', HAND_R], ['torso', TORSO]],
    flare: [['hand_l', HAND_L]],
};
/** As many places of one object as point at one mesh that make it a stand-in. */
const STAND_IN_USES = 4;
/** As many places of all the level's objects as point at one mesh that make it a stand-in. */
const LEVEL_STAND_IN_USES = 8;

/**
 * The level file with the guns object added, or null when it has no Lara
 * to take the meshes from, or the slot is taken. A gun the level has no
 * object for draws as Lara's empty hands.
 */
export function withGunsObject(data: Uint8Array, gameVersion: number): Uint8Array | null {
    const slot = GUNS_SLOT[gameVersion];
    const blocks = CLASSIC_GUNS[gameVersion];
    const level = slot === undefined || blocks === undefined ? null : readLevelObjects(data);
    if (level === null || level.objects.some((object) => object.id === slot)) return null;
    const objectOf = (id: number) => level.objects.find((candidate) => candidate.id === id && candidate.meshCount === LARA_MESHES);
    // TR3 keeps her visible meshes in lara_skin; object 0 there is her skeleton with stand-ins.
    const laraObject = (gameVersion === 3 ? objectOf(LARA_SKIN_SLOT) : undefined) ?? objectOf(0);
    if (laraObject === undefined) return null;
    const lara = Array.from({ length: LARA_MESHES }, (_, i) => laraObject.firstMesh + i);
    const levelUses = new Map<number, number>();
    for (const object of level.objects) {
        for (let i = 0; i < object.meshCount; i++) {
            const pointer = level.meshPointers[object.firstMesh + i];
            levelUses.set(pointer, (levelUses.get(pointer) ?? 0) + 1);
        }
    }
    const blockMeshes = (block: GunBlock): (number | Uint8Array)[] => {
        const object = objectOf(block.slot);
        if (object === undefined) return lara;
        const meshes: (number | Uint8Array)[] = Array.from({ length: LARA_MESHES }, (_, i) => object.firstMesh + i);
        const uses = new Map<number, number>();
        for (let i = 0; i < LARA_MESHES; i++) {
            const pointer = level.meshPointers[object.firstMesh + i];
            uses.set(pointer, (uses.get(pointer) ?? 0) + 1);
        }
        // One mesh many places of the level point at is a stand-in too, such
        // as the one TR3's skeleton of Lara fills all its places with.
        const standIn = (mesh: number): boolean => {
            const pointer = level.meshPointers[object.firstMesh + mesh];
            return (uses.get(pointer) ?? 0) >= STAND_IN_USES || (levelUses.get(pointer) ?? 0) >= LEVEL_STAND_IN_USES;
        };
        for (const [, mesh] of USED[block.kind]) {
            if (standIn(mesh)) meshes[mesh] = lara[mesh];
        }
        if (block.kind === 'rifle') {
            if (gameVersion >= 2 || !standIn(HEAD)) {
                // One the level cannot place stays off her back.
                try {
                    meshes[TORSO] = standIn(HEAD) ? lara[TORSO] : backMesh(data, level, object);
                } catch {
                    meshes[TORSO] = lara[TORSO];
                }
            }
        }
        return meshes;
    };
    try {
        return addMeshObject(data, level, slot, [...lara, ...blocks.flatMap(blockMeshes)]);
    } catch {
        return null;
    }
}

/** A rifle object's head mesh, placed on the torso where TR2 drew it on Lara's back. */
function backMesh(data: Uint8Array, level: LevelObjects, object: LevelObject): Uint8Array {
    const mesh = meshData(data, level, object.firstMesh + HEAD);
    return placeMesh(mesh, frameRotation(data, level, object, HEAD), boneOffset(data, level, object, HEAD));
}

/**
 * The name TRX knows an injection by: no directory and its current name,
 * with the game's own file moved under injections/, where TRX looks for it
 * now. A copy of one of TRX's own files goes by the name TRX shipped it
 * under, whatever the game named it, so the game gets the one the current
 * TRX ships.
 */
function injectionNamer(prefix: string, byPath: Map<string, MappedFile>, stockNames: Map<MappedFile, string>): (path: unknown) => string | null {
    const injectionNames = new Map<string, string>();
    return (path) => {
        if (typeof path !== 'string' || !path) return null;
        const own = baseName(path);
        const known = injectionNames.get(own);
        if (known !== undefined) return known;
        const file = byPath.get(prefix + 'injections/' + own) ?? byPath.get(prefix + own);
        let stock = file ? stockNames.get(file) : undefined;
        // A file of the game's own under that name wins.
        if (stock !== undefined && (byPath.get(prefix + 'injections/' + stock) ?? file) !== file) stock = undefined;
        const name = currentInjectionName(stock ?? own);
        const to = prefix + 'injections/' + (stock ?? name);
        if (file && file.path !== to && !byPath.has(to)) {
            byPath.delete(file.path);
            file.path = to;
            byPath.set(to, file);
        }
        injectionNames.set(own, name);
        return name;
    };
}

/**
 * Gives a game made for one of the engines before TRX the game flow and strings
 * files of a TRX 1.0 game, in games/<mod>/, and one made for TRX 1.0 to 1.4
 * the place TRX keeps them in now. Returns null when it has no such game
 * flow, or one that cannot be read.
 */
/**
 * Whether a TR2X game numbers its music as tomb2.exe did, which TR2X 1.2
 * stopped ("music: remove track shifting logic"): by its version, or where
 * none is known by its own game flow, whose secret chime and title theme
 * TR2X 1.2 renumbered from 47 and 64 to 43 and 60.
 */
function tr2ShiftsMusic(version: string | null, gameflow: AnyObj): boolean {
    const m = version === null ? null : /^(?:TR2X\s+)?v?(\d+)\.(\d+)/i.exec(version);
    if (m) return +m[1]! < 1 || (+m[1]! === 1 && +m[2]! < 2);
    const title = isObject(gameflow.title) ? gameflow.title.music_track : undefined;
    return gameflow.secret_track === 47 || title === 64;
}

export async function translateLegacy(mapped: MappedFile[], modDir: string, gameVersion: number, modTitle: string): Promise<LegacyResult | null> {
    const prefix = `games/${modDir}/`;
    const source = findLegacy(mapped, prefix);
    if (!source) return null;
    let old: AnyObj;
    try {
        old = parseJSON5(new TextDecoder().decode(source.gameflow.data)) as AnyObj;
    } catch {
        return null;
    }
    if (!isObject(old) || !Array.isArray(old.levels)) return null;
    const engine = legacyEngine(mapped, prefix, source);
    if (engine.release !== null) return moveTRXGame(mapped, modDir, gameVersion, modTitle, source, old, { ...engine, release: engine.release });

    const files = mapped.slice();
    const notes: string[] = [];
    const encoder = new TextEncoder();
    const byPath = new Map(files.map((file) => [file.path, file]));

    // The strings: TR1X 4.8 to 4.13 kept them in a file of their own, the
    // releases before in the game flow.
    const strings: Strings = { levels: [], cutscenes: [], objects: {}, game_strings: {} };
    const ownStrings = source.strings.get('strings.json5');
    let levelStrings: AnyObj[] = [];
    if (ownStrings) {
        try {
            const doc = parseJSON5(new TextDecoder().decode(ownStrings.data)) as AnyObj;
            if (Array.isArray(doc.levels)) levelStrings = doc.levels;
            if (isObject(doc.objects)) Object.assign(strings.objects, doc.objects);
            addFlatStrings(doc.game_strings, strings.objects, strings.game_strings);
        } catch {
            notes.push('Could not read the game’s strings file, so its levels keep their file names.');
        }
    }
    addFlatStrings(old.strings, strings.objects, strings.game_strings);
    addFlatStrings(old.game_strings, strings.objects, strings.game_strings);

    const stockNames = await stockInjections(files, prefix, gameVersion);
    const injection = injectionNamer(prefix, byPath, stockNames);
    const injections = (list: unknown): string[] | undefined =>
        Array.isArray(list) ? list.map(injection).filter((name): name is string => name !== null) : undefined;

    const out: AnyObj = {};
    for (const [key, value] of Object.entries(old)) {
        if (['levels', 'cutscenes', 'demos', 'strings', 'game_strings', 'injections', 'main_menu_picture', 'enforced_config'].includes(key)) continue;
        if (DROPPED.includes(key) || TO_ENFORCED.includes(key)) continue;
        out[key] = value;
    }
    if (typeof old.main_menu_picture === 'string') out.main_menu_picture = baseName(old.main_menu_picture);
    if (out.draw_distance_fade !== undefined) {
        out.fog_start ??= out.draw_distance_fade;
        delete out.draw_distance_fade;
    }
    if (out.draw_distance_max !== undefined) {
        out.fog_end ??= out.draw_distance_max;
        delete out.draw_distance_max;
    }
    const enforced: AnyObj = { ...forcedSettings(old, engine.version), ...(isObject(old.enforced_config) && old.enforced_config) };
    for (const key of TO_ENFORCED) {
        if (old[key] !== undefined) enforced[key] ??= old[key];
    }
    if (Object.keys(enforced).length > 0) out.enforced_config = enforced;

    const laraInjections = LARA_INJECTIONS[gameVersion] ?? [];
    const withLara = (list: string[]): string[] => [...list, ...laraInjections.filter((name) => !list.includes(name))];
    const gameInjections = injections(old.injections) ?? [];
    out.injections = withLara(gameInjections);
    const editsOwnMeshes = (name: string): boolean => {
        const file = byPath.get(prefix + 'injections/' + name);
        // A copy of one TRX still ships gives way to TRX's, which fits Lara's.
        return file !== undefined && !BASE_INJECTIONS[`tr${gameVersion}`]?.includes(stockNames.get(file) ?? '') && editsMeshes(file.data);
    };

    // Old level numbers, for the events that named levels by them.
    const cutsceneIds = new Map<number, number>();
    old.levels.forEach((level: AnyObj, index: number) => {
        if (isObject(level) && level.type === 'cutscene') cutsceneIds.set(index, cutsceneIds.size);
    });

    const fmvs: AnyObj[] = Array.isArray(old.fmvs) ? old.fmvs.map((fmv: AnyObj) => ({ ...fmv, path: baseName(String(fmv.path ?? '')) })) : [];
    const fmvId = (path: string): number => {
        const name = baseName(path);
        const known = fmvs.findIndex((fmv) => fmv.path === name);
        if (known >= 0) return known;
        fmvs.push({ path: name });
        return fmvs.length - 1;
    };

    let lost = 0;
    const sequence = (events: unknown): AnyObj[] => {
        if (!Array.isArray(events)) return [];
        const result: AnyObj[] = [];
        for (const original of events) {
            if (!isObject(original) || typeof original.type !== 'string') continue;
            const event: AnyObj = { ...original };
            if (DROPPED_EVENTS.has(event.type)) continue;
            if (LOST_EVENTS.has(event.type)) {
                lost++;
                continue;
            }
            switch (event.type) {
                case 'loop_cine':
                    event.type = 'loop_game';
                    break;
                case 'exit_to_cine': {
                    const id = cutsceneIds.get(Number(event.level_id));
                    if (id === undefined) continue;
                    result.push({ type: 'play_cutscene', cutscene_id: id });
                    continue;
                }
                case 'exit_to_level':
                    result.push({ type: 'level_complete' });
                    continue;
                case 'level_stats':
                    delete event.level_id;
                    break;
                case 'display_picture':
                case 'loading_screen':
                    if (event.picture_path !== undefined) {
                        event.path ??= baseName(String(event.picture_path));
                        delete event.picture_path;
                    } else if (typeof event.path === 'string') {
                        event.path = baseName(event.path);
                    }
                    break;
                case 'total_stats':
                    if (event.picture_path !== undefined) {
                        event.background_path ??= baseName(String(event.picture_path));
                        delete event.picture_path;
                    }
                    break;
                case 'play_fmv':
                    if (typeof event.fmv_path === 'string') {
                        event.fmv_id = fmvId(event.fmv_path);
                        delete event.fmv_path;
                    }
                    break;
                case 'play_synced_audio':
                    result.push({ type: 'play_music', music_track: event.audio_id ?? event.music_track });
                    continue;
                case 'remove_guns':
                    event.type = 'remove_weapons';
                    break;
            }
            result.push(event);
        }
        return result;
    };

    const levels: AnyObj[] = [];
    // The place each level of the old list has in the new one.
    const placeOf = new Map<number, number>();
    const cutscenes: AnyObj[] = [];
    let title: AnyObj | null = isObject(old.title) ? { ...old.title } : null;
    old.levels.forEach((original: AnyObj, index: number) => {
        if (!isObject(original)) return;
        const type = original.type === 'level_demo_pc' ? 'normal' : original.type === 'title_demo_pc' ? 'title' : (original.type ?? 'normal');
        const level: AnyObj = {};
        for (const [key, value] of Object.entries(original)) {
            if (['file', 'music', 'title', 'strings', 'examine', 'game_strings', 'objects', 'type', 'sequence', 'injections'].includes(key)) continue;
            level[key] = value;
        }
        const path = original.path ?? original.file;
        if (typeof path === 'string') level.path = baseName(path);
        level.music_track = original.music_track ?? original.music ?? -1;
        if (original.draw_distance_fade !== undefined) {
            level.fog_start ??= original.draw_distance_fade;
            delete level.draw_distance_fade;
        }
        if (original.draw_distance_max !== undefined) {
            level.fog_end ??= original.draw_distance_max;
            delete level.draw_distance_max;
        }
        level.sequence = sequence(original.sequence);
        const own = injections(original.injections);
        if (own !== undefined) level.injections = own;

        if (type === 'title') {
            title = level;
            return;
        }
        // Lara wears what her levels carry, as she did in the engine they were made for.
        if (type !== 'dummy' && type !== 'current') level.lara_outfit ??= 'level_default';
        if (type !== 'dummy' && type !== 'current') {
            if (original.inherit_injections === false) {
                level.injections = withLara(level.injections ?? []);
            } else if (own?.some(editsOwnMeshes)) {
                // Made for the meshes in the level, so before Lara's injections, which bring others in their place.
                level.inherit_injections = false;
                level.injections = withLara([...new Set([...gameInjections, ...own])]);
            }
        }
        const name = typeof original.title === 'string' ? original.title : levelStrings[index]?.title;
        if (type === 'cutscene') {
            cutscenes.push(level);
            strings.cutscenes.push({ title: name ?? `Cutscene ${cutscenes.length}` });
            return;
        }
        level.type = type === 'gym' && old.gym_enabled === false ? 'dummy' : type;
        if (level.type === 'normal') delete level.type;
        placeOf.set(index, levels.length);
        levels.push(level);
        const objects = { ...levelObjects(original), ...(isObject(levelStrings[index]) ? levelObjects(levelStrings[index]) : {}) };
        const entry: AnyObj = { title: name ?? (typeof level.path === 'string' ? level.path.replace(/\.[^.]+$/, '') : 'Level') };
        if (Object.keys(objects).length > 0) entry.objects = objects;
        strings.levels.push(entry);
    });

    // TR2X kept its cutscenes and demos in lists of their own, each entry
    // shaped as a level is, with the same paths and injections to bring over.
    const entry = (original: AnyObj): AnyObj => {
        const result: AnyObj = {};
        for (const [key, value] of Object.entries(original)) {
            if (['file', 'music', 'title', 'strings', 'examine', 'game_strings', 'objects', 'sequence', 'injections'].includes(key)) continue;
            result[key] = value;
        }
        const path = original.path ?? original.file;
        if (typeof path === 'string') result.path = baseName(path);
        result.music_track = original.music_track ?? original.music ?? -1;
        result.sequence = sequence(original.sequence);
        const own = injections(original.injections);
        if (own !== undefined) result.injections = own;
        return result;
    };
    if (Array.isArray(old.cutscenes)) {
        for (const original of old.cutscenes) {
            if (!isObject(original)) continue;
            const cutscene = entry(original);
            cutscene.lara_outfit ??= 'level_default';
            cutscenes.push(cutscene);
            strings.cutscenes.push({ title: typeof original.title === 'string' ? original.title : `Cutscene ${cutscenes.length}` });
        }
    }
    if (Array.isArray(old.demos)) out.demos = old.demos.filter(isObject).map(entry);

    if (title !== null) {
        const t = title as AnyObj;
        if (typeof t.path === 'string') t.path = baseName(t.path);
        if (Array.isArray(t.sequence)) t.sequence = sequence(t.sequence);
        out.title = t;
    }
    out.levels = levels;
    if (cutscenes.length > 0) out.cutscenes = cutscenes;

    // An injection TR1X merged into another goes where the game takes that
    // other one from TRX, whose own carries it: injected on top, it would
    // apply its changes a second time.
    const fromTRX = (name: string): boolean => {
        const file = byPath.get(prefix + 'injections/' + name);
        return !file || stockNames.get(file) === name;
    };
    for (const [merged, into] of MERGED_INJECTIONS[gameVersion] ?? []) {
        if (!fromTRX(merged) || !fromTRX(into)) continue;
        const inherited = Array.isArray(out.injections) && out.injections.includes(into);
        const holders: AnyObj[] = [out, ...(out.title ? [out.title] : []), ...levels, ...cutscenes];
        for (const holder of holders) {
            const list = holder.injections;
            if (!Array.isArray(list) || !list.includes(merged)) continue;
            if (list.includes(into) || (holder !== out && holder.inherit_injections !== false && inherited)) {
                holder.injections = list.filter((name: string) => name !== merged);
            }
        }
        const file = byPath.get(prefix + 'injections/' + merged);
        if (file && !holders.some((holder) => Array.isArray(holder.injections) && holder.injections.includes(merged))) {
            files.splice(files.indexOf(file), 1);
            byPath.delete(file.path);
        }
    }
    if (fmvs.length > 0) out.fmvs = fmvs;
    out.engine = gameVersion;
    out.extends = `tr${gameVersion}`;
    if (modTitle) out.name = modTitle;

    // TR2X before 1.2 played music as tomb2.exe did, through
    // Music_GetRealTrack (tombpc.ts tr2RealTrack): its game flow and levels
    // name tracks by the numbers that shifted to the files, which TRX plays
    // as they stand.
    if (gameVersion === 2 && tr2ShiftsMusic(engine.version, old)) {
        const real = (track: unknown) => (typeof track === 'number' ? tr2RealTrack(track) : track);
        for (const holder of [...(out.title ? [out.title] : []), ...levels, ...cutscenes, ...(Array.isArray(out.demos) ? out.demos : [])] as AnyObj[]) {
            if ('music_track' in holder) holder.music_track = real(holder.music_track);
            for (const event of Array.isArray(holder.sequence) ? holder.sequence : []) {
                if (isObject(event) && event.type === 'play_music') event.music_track = real(event.music_track);
            }
        }
        let triggers = 0;
        for (const file of files) {
            if (!file.path.startsWith(prefix) || !/\/(levels|cuts)\/[^/]+\.tr2$/i.test(file.path)) continue;
            const level = readLevel(file.data);
            if (level === null) continue;
            const copy = file.data.slice();
            const n = remapMusicTriggers(copy, level, tr2RealTrack);
            if (n > 0) {
                file.data = copy;
                triggers += n;
            }
        }
        notes.push(`Renumbered the music its game flow and ${triggers} level trigger${triggers === 1 ? '' : 's'} play to the files TR2X played for them, as TRX numbers music.`);
    }

    const doc: AnyObj = { levels: strings.levels };
    if (strings.cutscenes.length > 0) doc.cutscenes = strings.cutscenes;
    if (Object.keys(strings.objects).length > 0) doc.objects = strings.objects;
    if (Object.keys(strings.game_strings).length > 0) doc.game_strings = strings.game_strings;

    const write = writer(files, byPath, encoder);
    write(prefix + 'gameflow.json5', out);
    write(prefix + 'strings.json5', doc);
    const armed = dressAsLevels(files, byPath, write, out, modDir, gameVersion);

    notes.push(`Made for ${engine.version ?? engine.name}: gave its game flow and strings the shape TRX 1.0 reads, and kept Lara in the outfit her levels carry.`);
    if (armed > 0) notes.push(`Gave Lara the guns her levels carry in ${armed} level${armed === 1 ? '' : 's'}, through her outfit, where TRX draws them now.`);
    if (lost > 0) notes.push(`Left out ${lost} flip map or mesh swap event${lost === 1 ? '' : 's'}, which TRX no longer has.`);
    const ways = waysOn(old.levels, levels, placeOf);
    const led = Object.keys(ways).length;
    if (led > 0) notes.push(`Kept the way on from ${led} level${led === 1 ? '' : 's'}, which leads to another level than the next in the list.`);
    write(prefix + LEGACY_MARKER, { engine: engine.name, notes, ways });

    // What is left of the legacy files is the converter's working copy.
    return { files: files.filter((file) => !file.path.startsWith(prefix + LEGACY_DIR)), notes };
}

type Write = (path: string, value: unknown) => void;

/** Writes a file as JSON into the game's files, in place of one at that path. */
function writer(files: MappedFile[], byPath: Map<string, MappedFile>, encoder: TextEncoder): Write {
    return (path, value) => {
        const data = encoder.encode(JSON.stringify(value, null, 4));
        const existing = byPath.get(path);
        if (existing) existing.data = data;
        else {
            const file = { path, data };
            files.push(file);
            byPath.set(path, file);
        }
    };
}

/**
 * Dresses Lara in what her levels carry, for a game made for an engine
 * without outfits, as the level_default outfit its levels and cutscenes
 * already name: her braid, and her guns through the outfit. Returns how many
 * levels got the object of their gun meshes.
 */
function dressAsLevels(files: MappedFile[], byPath: Map<string, MappedFile>, write: Write, out: AnyObj, modDir: string, gameVersion: number): number {
    const prefix = `games/${modDir}/`;
    const levels: AnyObj[] = Array.isArray(out.levels) ? out.levels : [];
    const cutscenes: AnyObj[] = Array.isArray(out.cutscenes) ? out.cutscenes : [];
    // Lara's braid. TRX draws it from meshes of its own in lara_outfits.bin,
    // where those engines took the braid object of braid.bin. A game that
    // injected TR1X's own braid.bin gets TRX's braid, drawn on Lara's own head
    // and torso; one that brought a braid of its own, which TRX cannot draw,
    // or none, shows Lara as her levels have her.
    const lists = [out.injections, ...levels.map((level) => level.injections), ...cutscenes.map((cutscene) => cutscene.injections)];
    const stockBraid = lists.some((list) => Array.isArray(list) && list.includes('braid.bin'));
    // A level that brings a hair object of its own (every TR2 level does)
    // had the braid drawn from it, with its own segments and bones; TRX
    // draws a braid from whatever object the outfit names for its extras.
    const hairSlot = HAIR_SLOT[gameVersion];
    const played = levels
        .filter((level) => level.type !== 'dummy' && level.type !== 'current' && typeof level.path === 'string')
        .map((level) => byPath.get(prefix + 'levels/' + level.path))
        .filter((file): file is MappedFile => file !== undefined);
    const ownHair = hairSlot !== undefined && played.length > 0
        && played.every((file) => readLevelObjects(file.data)?.objects.some((object) => object.id === hairSlot && object.meshCount > 0));

    // Her guns: each level she plays, and each cutscene she is in, gets the
    // object of its gun meshes.
    let armed = 0;
    for (const level of [...levels, ...cutscenes]) {
        if (level.type === 'dummy' || level.type === 'current' || typeof level.path !== 'string') continue;
        const file = byPath.get(prefix + 'levels/' + level.path) ?? byPath.get(prefix + 'cuts/' + level.path);
        if (!file) continue;
        const changed = withGunsObject(file.data, gameVersion);
        if (changed) {
            file.data = changed;
            armed++;
        }
        // tomb3.exe drew her from lara_skin where a level has it, as every
        // level of its own does; the lara object holds one stand-in mesh in
        // all its places there. TRX turns to the skin as well, but only once
        // it has dressed her, so the outfit would show the stand-ins.
        const skinned = gameVersion === 3 ? shareMeshes(file.data, LARA_SKIN_SLOT, 0) : null;
        if (skinned) file.data = skinned;
    }

    // TRX dresses her only where its outfit objects are, lara_outfits.bin.
    if (stockBraid || armed > 0) {
        for (const list of [out.injections, ...levels.filter((level) => level.inherit_injections === false).map((level) => level.injections)]) {
            if (Array.isArray(list) && !list.includes('lara_outfits.bin')) list.push('lara_outfits.bin');
        }
        write(prefix + 'gameflow.json5', out);
    }
    for (const file of injectLevelDefaultOutfit(modDir, gameVersion)) {
        const outfits = JSON.parse(new TextDecoder().decode(file.data)) as AnyObj;
        const own = outfits.outfits?.level_default;
        if (isObject(own)) {
            if (ownHair && Array.isArray(own.braid) && own.braid.length > 0) {
                // Its own braid, from its first mesh, where TRX's classic
                // outfit puts the braid on her head; that object has no
                // sunglasses or braided heads and torsos to swap in.
                own.extra_object = 'lara_hair';
                own.braid = [{ ...own.braid[0], mesh_offset: 0, mode: 'none' }];
                own.supports_sunglasses = false;
            } else if (stockBraid && Array.isArray(own.braid)) {
                own.braid = own.braid.map((braid: AnyObj) => ({ ...braid, mode: 'none' }));
            } else {
                delete own.braid;
            }
            if (armed > 0 && Array.isArray(outfits.gun_maps)) {
                outfits.gun_maps.push(classicGunMap(CLASSIC_GUNS[gameVersion]));
                own.gun_map = outfits.gun_maps.length - 1;
                own.guns_object = GUNS_OBJECT;
            }
        }
        write(file.path, outfits);
    }
    addOutfitLabel(files, modDir);
    return armed;
}

/**
 * Dresses Lara in what her levels carry in a game made for the original
 * engine, which drew her from her levels' own model, guns and braid: the
 * level_default outfit for every level and cutscene that wore TRX's classic
 * one, made as for a game made before TRX had outfits.
 */
export function dressClassicGame(files: MappedFile[], modDir: string, gameVersion: number): void {
    const prefix = `games/${modDir}/`;
    const byPath = new Map(files.map((file) => [file.path, file]));
    const flowFile = byPath.get(prefix + 'gameflow.json5');
    if (!flowFile) return;
    let out: AnyObj;
    try {
        out = parseJSON5(new TextDecoder().decode(flowFile.data)) as AnyObj;
    } catch {
        return;
    }
    if (!isObject(out)) return;
    const classic = `tr${gameVersion}_classic`;
    for (const entry of [...(Array.isArray(out.levels) ? out.levels : []), ...(Array.isArray(out.cutscenes) ? out.cutscenes : [])]) {
        if (!isObject(entry) || entry.type === 'dummy' || entry.type === 'current') continue;
        if (entry.lara_outfit === undefined || entry.lara_outfit === classic) entry.lara_outfit = 'level_default';
    }
    const write = writer(files, byPath, new TextEncoder());
    write(prefix + 'gameflow.json5', out);
    dressAsLevels(files, byPath, write, out, modDir, gameVersion);
}

/** The keys of a TRX 1.0 game flow that name a file. */
const FILE_KEYS = new Set(['path', 'background_path', 'main_menu_picture', 'sfx_path']);

/**
 * Gives a game made for TRX 1.0 to 1.4, or a build before 1.0, the place of
 * its files that TRX has had since 1.5: its game flow and strings in its own
 * directory rather than cfg/<game>/, and every file it names by the name
 * TRX looks up there, rather than by its path from TRX's directory. What
 * those releases read is otherwise left as it was, for the migration to
 * bring from the release the game was made for (its marker says which).
 * TRX dressed Lara in outfits from 1.2; a game made before wears what her
 * levels carry, as she did.
 */
async function moveTRXGame(
    mapped: MappedFile[],
    modDir: string,
    gameVersion: number,
    modTitle: string,
    source: LegacySource,
    old: AnyObj,
    engine: { name: string; version: string | null; release: number },
): Promise<LegacyResult> {
    const prefix = `games/${modDir}/`;
    const files = mapped.slice();
    const byPath = new Map(files.map((file) => [file.path, file]));
    const encoder = new TextEncoder();
    const write = writer(files, byPath, encoder);
    const notes: string[] = [];

    const stockNames = await stockInjections(files, prefix, gameVersion);
    const injection = injectionNamer(prefix, byPath, stockNames);
    const injections = (list: unknown): string[] | undefined =>
        Array.isArray(list) ? list.map(injection).filter((name): name is string => name !== null) : undefined;

    const out: AnyObj = {};
    for (const [key, value] of Object.entries(old)) {
        if (DROPPED.includes(key) || TO_ENFORCED.includes(key)) continue;
        out[key] = value;
    }
    // A build before TRX 1.0 still had some of the settings 1.0 made the
    // player's.
    const enforced: AnyObj = isObject(old.enforced_config) ? { ...old.enforced_config } : {};
    for (const key of TO_ENFORCED) {
        if (old[key] !== undefined) enforced[key] ??= old[key];
    }
    if (Object.keys(enforced).length > 0) out.enforced_config = enforced;

    // Files by name, as the file classifier placed them: lower case, with no
    // directory.
    let named = 0;
    const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
            node.forEach(walk);
        } else if (isObject(node)) {
            for (const [key, value] of Object.entries(node)) {
                if (key === 'enforced_config') continue;
                if (key === 'injections' && Array.isArray(value)) {
                    node[key] = injections(value);
                } else if (FILE_KEYS.has(key) && typeof value === 'string') {
                    const name = baseName(value);
                    if (name !== value) named++;
                    node[key] = name;
                } else {
                    walk(value);
                }
            }
        }
    };
    walk(out);
    const laraInjections = LARA_INJECTIONS[gameVersion] ?? [];
    const own = Array.isArray(out.injections) ? out.injections as string[] : [];
    // A game that brings one of these files and does not name it left it out
    // on purpose: its levels have special moves of their own, which the file
    // would replace (3986 starts its last level with one).
    const leftOut = (name: string) => byPath.has(prefix + 'injections/' + name);
    out.injections = [...own, ...laraInjections.filter((name) => !own.includes(name) && !leftOut(name))];

    const levels: AnyObj[] = Array.isArray(out.levels) ? out.levels : [];
    const cutscenes: AnyObj[] = Array.isArray(out.cutscenes) ? out.cutscenes : [];
    const dressed = engine.release < 2;
    if (dressed) {
        for (const entry of [...levels, ...cutscenes]) {
            if (isObject(entry) && entry.type !== 'dummy' && entry.type !== 'current') entry.lara_outfit ??= 'level_default';
        }
    }
    out.engine = gameVersion;
    out.extends = `tr${gameVersion}`;
    if (modTitle) out.name = modTitle;
    write(prefix + 'gameflow.json5', out);

    // Its strings, as that release read them.
    for (const [name, file] of source.strings) {
        const to = prefix + name;
        if (byPath.has(to)) continue;
        const copy = { path: to, data: file.data };
        files.push(copy);
        byPath.set(to, copy);
    }
    // Its lists beside them, such as the one that names its music, come before
    // the engine's own in cfg/.
    const beside = source.gameflow.path.slice(0, -'gameflow.json5'.length);
    for (const file of engine.release < OWN_LISTS_SINCE ? [] : mapped) {
        const name = file.path.startsWith(beside) ? file.path.slice(beside.length) : '';
        if (!/\.csv$|^(?:weapons|inv_ring|poses)\.json5$/.test(name)) continue;
        const copy = { path: prefix + name, data: file.data };
        const engines = byPath.get(copy.path);
        if (engines) files[files.indexOf(engines)] = copy;
        else files.push(copy);
        byPath.set(copy.path, copy);
    }
    if (!byPath.has(prefix + 'strings.json5')) {
        write(prefix + 'strings.json5', { levels: levels.map((level) => ({ title: typeof level.path === 'string' ? level.path.replace(/\.[^.]+$/, '') : 'Level' })) });
    }

    const armed = dressed ? dressAsLevels(files, byPath, write, out, modDir, gameVersion) : 0;

    const release = `TRX 1.${engine.release}`;
    const made = engine.version !== null && !engine.version.startsWith(release) ? `${release} (${engine.version})` : release;
    notes.push(`Made for ${made}: moved its game flow, strings and data files from cfg/ into its own directory${named > 0 ? `, and named ${named} file${named === 1 ? '' : 's'} the way TRX looks them up now` : ''}.`);
    if (dressed) notes.push('Kept Lara in the outfit her levels carry, as TRX dressed her before 1.2.');
    if (armed > 0) notes.push(`Gave Lara the guns her levels carry in ${armed} level${armed === 1 ? '' : 's'}, through her outfit, where TRX draws them now.`);
    write(prefix + LEGACY_MARKER, { engine: engine.name, release: engine.release, notes });
    return { files: files.filter((file) => !file.path.startsWith(prefix + LEGACY_DIR)), notes };
}
