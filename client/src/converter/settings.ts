// The settings a game came with.
//
// A builder's archive often carries the settings file the engine wrote while
// they played, cfg/TR3X.json5 and the like, and the game's look can rest on
// it: point filtering, vertex snapping, PS1 fog and colours, the bars and
// menus. Those are settings the player may change, so the game flow does not
// enforce them; the engine just finds them on the first run of the archive.
//
// TRX keeps those settings in the player's own storage, which a converted
// game does not reach, so the converter keeps them beside the game as
// games/<mod>/starting_settings.json5 (plain JSON, as TRX writes its file),
// for whoever plays it to lay them over the player's settings. What belongs
// to the builder's machine and person stays out: the window, the shape of the
// picture, the controls, the language and records. The outfit they picked goes
// into the game flow instead (wearPickedOutfit).
//
// What the builder switched on to test their level goes back to what TRX
// starts with, as it slips into an archive unnoticed: the second version of
// TRCustoms 3835 came with the speed cheat on and ran at double speed. A game
// that means such a thing asks for it in its game flow.
//
// The shape of the picture and vertical sync used to go along, so there are
// players whose settings still have the builder's. What the builder had there
// stands in games/<mod>/device_settings.json5, for whoever plays the game to
// take it back from them.
//
// The speed cheat used to go along too, and stands there as well.
//
// Builders also make presets of their own, the sets of settings a player
// applies at once from the settings menu (cfg/presets/*.json5): True PS1, say.
// TRX takes a game's presets from its own directory before its own
// (modules/ui/settings/presets.lua), so a game whose archive changed any
// keeps the whole set as it was, in games/<mod>/presets/.

import { getCfgFile } from '../templates/index.ts';
import { hideBars, isTouchSetting, renameBars, renameSettingKeys } from './datafiles.ts';
import { parseJSON5 } from './json5.ts';
import { renewSettings } from './oldsettings.ts';
import { isStock } from './stock.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

export const STARTING_SETTINGS = 'starting_settings.json5';
export const DEVICE_SETTINGS = 'device_settings.json5';

/** Settings that have to fit the player's screen, and what TRX starts with there. */
const DEVICE: Record<string, unknown> = { aspect_mode: 'any', enable_vsync: true };

/**
 * What a builder switches on to test their level, and what TRX starts with
 * there. The speed cheat runs the whole game faster, its clock too, and
 * nothing can hurt Lara while she is invulnerable: neither is how a game
 * looks or plays, and a player does not know where it comes from.
 * trx-suite puts right what is installed already, by the same list
 * (src/engine/settings.ts).
 */
const TESTING: Record<string, unknown> = { turbo_speed: 0, enable_invulnerability: false };

/** Settings of the builder's machine and person, not of the game. */
const PERSONAL = new Set([
    // The window.
    'is_fullscreen', 'is_maximized', 'is_borderless', 'enable_fullscreen', 'enable_maximized',
    'x', 'y', 'width', 'height', 'fs_width', 'fs_height',
    'window_x', 'window_y', 'window_width', 'window_height', 'resolution_width', 'resolution_height',
    // The controls, which name the builder's keys and pads.
    'input', 'layout', 'cntlr_layout', 'backend', 'keyboard_layout', 'controller_layout', 'touch_layout',
    'enable_controller', 'enable_xbox_one_controller', 'enable_touch_controls',
    'touch_button_scale', 'touch_dpad_deadzone', 'touch_dpad_scale', 'touch_opacity',
    // The player: their language, their records, what they were checking.
    'language', 'media_language', 'assault_stats', 'racetrack_stats', 'enable_fps_counter',
    // The outfit goes to the levels, as in a setting it would count as picked
    // by the player, and dress Lara in levels of the original too.
    'lara_outfit',
]);
const PERSONAL_PATTERN = /^(?:cntlr_)?layout_\d+$/;

/** How the engines named the files. */
const DISPLAY: Record<string, string> = { 'tr1x.json5': 'TR1X.json5', 'tr2x.json5': 'TR2X.json5', 'tr3x.json5': 'TR3X.json5', 'tomb1main.json5': 'Tomb1Main.json5' };

/** The settings files the archive may carry, by the game's engine, most current first. */
function candidates(gameVersion: number): string[] {
    return gameVersion === 1 ? ['tr1x.json5', 'tomb1main.json5'] : [`tr${gameVersion}x.json5`];
}

function parseSettings(text: string): AnyObj | null {
    try {
        const settings: unknown = parseJSON5(text);
        return typeof settings === 'object' && settings !== null && !Array.isArray(settings) ? settings : null;
    } catch {
        return null;
    }
}

/**
 * The settings a game's players start from, out of the settings file its
 * archive carried (kept at _meta/settings/), or null where it carried none.
 */
export function startingSettings(text: string, gameVersion: number): AnyObj | null {
    const settings = parseSettings(text);
    if (settings === null) return null;
    const kept: AnyObj = {};
    for (const [key, value] of Object.entries(settings)) {
        if (PERSONAL.has(key) || PERSONAL_PATTERN.test(key) || key in DEVICE) continue;
        kept[key] = key in TESTING ? TESTING[key] : value;
    }
    renewSettings(kept, { gameVersion, text });
    renameSettingKeys(kept);
    // TRX 1.2 and later note the version of their settings; -1 is a file they made anew.
    if (!settings.config_version) renameBars(kept);
    hideBars(kept);
    return Object.keys(kept).length > 0 ? kept : null;
}

/** What the builder had set for their own screen and for testing, where TRX starts with something else, or null. */
function deviceSettings(text: string): AnyObj | null {
    const settings = parseSettings(text) ?? {};
    const own = Object.entries({ ...DEVICE, ...TESTING }).filter(([key, usual]) => key in settings && settings[key] !== usual);
    return own.length > 0 ? Object.fromEntries(own.map(([key]) => [key, settings[key]])) : null;
}

/** Writes games/<mod>/starting_settings.json5, and device_settings.json5, from the settings file the archive carried. */
export function keepStartingSettings(files: MappedFile[], modDir: string, gameVersion: number): string[] {
    const prefix = `games/${modDir}/`;
    for (const name of candidates(gameVersion)) {
        const file = files.find((f) => f.path === `${prefix}_meta/settings/${name}`);
        if (!file) continue;
        const text = new TextDecoder().decode(file.data);
        const settings = startingSettings(text, gameVersion);
        if (settings === null) return [];
        for (const [path, value] of [[prefix + STARTING_SETTINGS, settings], [prefix + DEVICE_SETTINGS, deviceSettings(text)]] as const) {
            if (value === null) continue;
            const data = new TextEncoder().encode(JSON.stringify(value, null, 2));
            const existing = files.find((f) => f.path === path);
            if (existing) existing.data = data;
            else files.push({ path, data });
        }
        const notes = [`Kept the settings the game came with (cfg/${DISPLAY[name] ?? name}), such as how it draws and sounds, for its players to start from, without the builder's screen, controls and language.`];
        const tested = Object.keys(deviceSettings(text) ?? {}).filter((key) => key in TESTING);
        if (tested.length > 0) notes.push(`Switched off what the builder had left on from testing: ${tested.join(', ')}.`);
        return notes;
    }
    return [];
}

/**
 * Moves the statistics and films that stand after a scene, in the scene's own
 * script, to the level the scene ends. Where the builder left scenes out, the
 * releases before TR1X 4.10 passed over the scene alone, and TRX since passes
 * over its script. The setting has another name since then.
 */
export function keepWhatFollowsScenes(files: MappedFile[], modDir: string, gameVersion: number): string[] {
    const prefix = `games/${modDir}/`;
    const read = (path: string): AnyObj | null => {
        const file = files.find((f) => f.path === prefix + path);
        return file ? parseSettings(new TextDecoder().decode(file.data)) : null;
    };
    const settings = candidates(gameVersion).map((name) => read(`_meta/settings/${name}`)).find((own) => own !== null);
    const flow = read('gameflow.json5');
    if (!flow || !settings || (settings.enable_cine !== false && settings.disable_cine !== true)) return [];
    const { levels = [], cutscenes = [] } = flow as { levels?: AnyObj[]; cutscenes?: AnyObj[] };
    const moved: string[] = [];
    cutscenes.forEach((scene, id) => {
        const events: AnyObj[] = scene.sequence ?? [];
        const after = events.slice(events.findIndex((event) => event.type === 'loop_game') + 1);
        const kept = after.filter((event) => ['level_stats', 'total_stats', 'play_fmv'].includes(event.type));
        const callers = levels.filter((level) => level.sequence?.some((event: AnyObj) => event.type === 'play_cutscene' && event.cutscene_id === id));
        if (kept.length === 0 || callers.length === 0) return;
        for (const level of callers) {
            const end = level.sequence.some((event: AnyObj) => event.type === 'level_complete') ? [] : after.filter((event) => event.type === 'level_complete');
            level.sequence = level.sequence.flatMap((event: AnyObj) => (event.type === 'play_cutscene' && event.cutscene_id === id ? [event, ...kept, ...end] : [event]));
        }
        scene.sequence = events.filter((event) => !kept.includes(event));
        moved.push(String(scene.path));
    });
    if (moved.length === 0) return [];
    files.find((f) => f.path === prefix + 'gameflow.json5')!.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return [`The game leaves its scenes out, so what followed ${moved.join(', ')} now follows the level.`];
}

/**
 * Dresses Lara in the outfit the builder had picked in the settings, in every
 * level the game brings. TRX puts that one on her wherever the game runs, over
 * what the game flow asks for, so it is what the archive's players see. A
 * level of the original game, which the archive names but does not bring,
 * keeps its own: a diving suit, say.
 */
export function wearPickedOutfit(files: MappedFile[], modDir: string, gameVersion: number): string[] {
    const prefix = `games/${modDir}/`;
    const decoder = new TextDecoder();
    const read = (path: string): AnyObj | null => {
        const file = files.find((f) => f.path === prefix + path);
        return file ? parseSettings(decoder.decode(file.data)) : null;
    };
    const settings = candidates(gameVersion).map((name) => read(`_meta/settings/${name}`)).find((own) => own !== null);
    const outfit: unknown = settings?.lara_outfit ?? settings?.['visuals.lara_outfit'];
    const flow = read('gameflow.json5');
    if (typeof outfit !== 'string' || !flow) return [];
    // TRX passes over an outfit it does not know, and what a game forces goes over the settings.
    const known = (read('outfits.json5') ?? parseSettings(getCfgFile('outfits.json5')))?.outfits;
    if (typeof known !== 'object' || known === null || !(outfit in known)) return [];
    const forced = flow.enforced_config;
    if (typeof forced === 'object' && forced !== null && ('lara_outfit' in forced || 'visuals.lara_outfit' in forced || forced.visuals?.lara_outfit !== undefined)) return [];

    const name = (path: unknown): string => String([path].flat()[0]).split(/[\\/]/).pop()!.toLowerCase();
    const brought = new Set(files.filter((f) => /^(?:levels|cuts)\//.test(f.path.slice(prefix.length)) && f.path.startsWith(prefix)).map((f) => name(f.path)));
    const dressed: string[] = [];
    for (const entry of [flow.title, flow.levels, flow.cutscenes].flat() as (AnyObj | null | undefined)[]) {
        if (typeof entry !== 'object' || entry === null || !brought.has(name(entry.path)) || entry.lara_outfit === outfit) continue;
        entry.lara_outfit = outfit;
        dressed.push(name(entry.path));
    }
    if (dressed.length === 0) return [];
    files.find((f) => f.path === prefix + 'gameflow.json5')!.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return [`Lara wears the outfit ${outfit} in ${dressed.join(', ')}, as picked in the settings the game came with.`];
}

/**
 * Writes the archive's settings presets (kept at _meta/presets/) into
 * games/<mod>/presets/ where any is not a copy of one TRX shipped. Returns
 * the notes and the game strings the presets are named by.
 */
export async function keepOwnPresets(files: MappedFile[], modDir: string, gameVersion: number): Promise<{ notes: string[]; names: Set<string> }> {
    const prefix = `games/${modDir}/`;
    const names = new Set<string>();
    const presets = files.filter((f) => f.path.startsWith(`${prefix}_meta/presets/`));
    let own = false;
    for (const preset of presets) if (!(await isStock(preset))) own = true;
    if (!own) return { notes: [], names };
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let kept = 0;
    for (const preset of presets) {
        let doc: unknown;
        try {
            doc = parseJSON5(decoder.decode(preset.data));
        } catch {
            continue;
        }
        if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) continue;
        const data = doc as AnyObj;
        if (typeof data.name_gs !== 'string' || typeof data.config !== 'object' || data.config === null) continue;
        renewSettings(data.config, { gameVersion, text: null });
        renameSettingKeys(data.config);
        // Applying a preset never takes the touch controls away (datafiles.ts).
        for (const key of Object.keys(data.config)) if (isTouchSetting(key)) delete data.config[key];
        names.add(data.name_gs);
        files.push({ path: `${prefix}presets/${preset.path.split('/').pop()}`, data: encoder.encode(JSON.stringify(data, null, 4)) });
        kept++;
    }
    if (kept === 0) return { notes: [], names };
    return { notes: [`Kept the ${kept} settings presets the game came with, which it made its own, in place of TRX's.`], names };
}

/** Adds settings for a game's players to start from, but for those the game came with. Returns whether any was added. */
export function addStartingSettings(files: MappedFile[], modDir: string, group: string, settings: AnyObj): boolean {
    const path = `games/${modDir}/${STARTING_SETTINGS}`;
    const file = files.find((f) => f.path === path);
    const own = file ? parseJSON5(new TextDecoder().decode(file.data)) as AnyObj : {};
    const missing = Object.entries(settings).filter(([key]) => own[key] === undefined && own[`${group}.${key}`] === undefined);
    if (missing.length === 0) return false;
    const data = new TextEncoder().encode(JSON.stringify({ ...own, ...Object.fromEntries(missing) }, null, 2));
    if (file) file.data = data;
    else files.push({ path, data });
    return true;
}
