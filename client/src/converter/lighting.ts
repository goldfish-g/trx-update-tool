// The lighting a Tomb Raider II or III game was made with.
//
// TRX 1.11 brought TR3 a choice of lighting models (rendering.lighting_curve)
// and starts with "saturate", the PlayStation's, which lights rooms twice as
// bright as "flat". That one is the original PC program's, and was the only one
// TRX had before.
//
// A game made for the original program starts with flat, as its builder saw it,
// and so does one made with a TRX before 1.11. It is a setting the game comes
// with, which its players may change.
//
// In Tomb Raider II it is the contrast (rendering.lighting_contrast). The
// original program lights nothing brighter than its texture is. TRX does up to
// one and a half times, which bleaches bright walls and turns Lara's skin pale
// yellow. With "low" it stops where the original does.
//
// Many games come with TR2Main in the original program's place. From 0.8.2 on
// it has the same three steps (LightingMode in the registry) and starts with
// the middle one, as TRX does, so its games start with "medium". The builds
// before light like the original. A file for the registry that asks for
// another step does nothing until the player opens it, so it does not count.
//
// Many a builder had found flat dark in TRX and raised the game's brightness to
// make up for it, and now the two add up: a snow level set to 200% comes out all
// but white.
//
// TRX resets the brightness and gamma of a player's settings file from before
// 1.11 (M_ApplyLightingCurve in its config/legacy.c), but takes what a game
// flow enforces as it is. A reset is not what the builder saw either, as
// "saturate" lights Lara and other objects half as much against the rooms. So
// a brightness or gamma the builder changed keeps the model it was chosen on,
// where the game flow enforces it too, which gives the picture they had.

import { hasNewerTR2Main, madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { STARTING_SETTINGS } from './settings.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

const isObject = (value: unknown): value is AnyObj => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The first release with lighting models. */
const LIGHTING_MODELS_SINCE = 11;

/** The shaders every TRX has carried in shaders/ or cfg/shaders/. */
const TRX_SHADER = /(?:^|\/)shaders\/(?:common|meshes)\.glsl$/i;

/** The setting that lights a game like its original program, and what to say about it. */
const PC_LIGHT: Record<number, { key: string; value: string; note: string }> = {
    2: { key: 'lighting_contrast', value: 'low', note: 'Starts with the lighting contrast of the original program (low), which its players may change. TRX lights up to one and a half times as bright.' },
    3: { key: 'lighting_curve', value: 'flat', note: 'Starts with the lighting of the original PC program (flat), which its players may change. TRX starts with the PlayStation\'s, twice as bright.' },
};

/**
 * The same for a game with a TR2Main that knows more than the original
 * program. It is what TRX starts with, but said all the same: games converted
 * before this was known started with "low", and only a value takes its place.
 */
const TR2MAIN_LIGHT = { key: 'lighting_contrast', value: 'medium', note: 'Starts with the lighting contrast of TR2Main, which the game came with (medium), and which its players may change.' };

/** What TRX starts with (config/map.def). */
const DEFAULTS = { game_brightness: 1.0, gamma: 2.5 };

/** A setting's value, which TRX takes by its key or its full name (visuals.gamma). */
function setting(settings: AnyObj, group: string, key: string): unknown {
    return settings[key] ?? settings[`${group}.${key}`];
}

/**
 * Whether the engine a game was made for had no lighting models. Its shaders
 * tell, those of the development builds between two releases too; without
 * them, its release does.
 */
function predatesLightingModels(upload: readonly MappedFile[], release: number | null): boolean {
    const decoder = new TextDecoder();
    const shaders = upload.filter((file) => TRX_SHADER.test(file.path)).map((file) => decoder.decode(file.data));
    if (shaders.some((shader) => shader.includes('uBrightnessMultiplier'))) {
        return !shaders.some((shader) => shader.includes('LIGHTING_CURVE'));
    }
    return release !== null && release < LIGHTING_MODELS_SINCE;
}

/** Whether settings change the brightness or gamma TRX starts with, and name no lighting model for it. */
function changesBrightness(settings: AnyObj): boolean {
    if (setting(settings, 'rendering', 'lighting_curve') !== undefined) return false;
    return Object.entries(DEFAULTS).some(([key, usual]) => {
        const value = setting(settings, 'visuals', key);
        return typeof value === 'number' && value !== usual;
    });
}

/**
 * Gives a game the lighting it was made with: a TR2 or TR3 game for the
 * original program and a TR3 game made with TRX before there were other models
 * to start with, and the latter for the brightness it enforces as well. Returns
 * the note about it.
 */
export function keepLighting(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[], release: number | null): string[] {
    const light = !madeForOriginal(upload) ? undefined : gameVersion === 2 && hasNewerTR2Main(upload) ? TR2MAIN_LIGHT : PC_LIGHT[gameVersion];
    if (!light && !(gameVersion === 3 && predatesLightingModels(upload, release))) return [];
    const read = (name: string): [MappedFile, AnyObj] | null => {
        const file = files.find((f) => f.path === `games/${modDir}/${name}`);
        if (!file) return null;
        try {
            const doc: unknown = parseJSON5(new TextDecoder().decode(file.data));
            return isObject(doc) ? [file, doc] : null;
        } catch {
            return null;
        }
    };
    const encode = (doc: AnyObj, indent: number) => new TextEncoder().encode(JSON.stringify(doc, null, indent));
    const write = (file: MappedFile, doc: AnyObj, indent: number): void => {
        file.data = encode(doc, indent);
    };

    const starting = read(STARTING_SETTINGS);
    if (light) {
        if (starting === null) {
            files.push({ path: `games/${modDir}/${STARTING_SETTINGS}`, data: encode({ [light.key]: light.value }, 2) });
        } else if (setting(starting[1], 'rendering', light.key) === undefined) {
            write(starting[0], { ...starting[1], [light.key]: light.value }, 2);
        } else {
            return [];
        }
        return [light.note];
    }

    const flow = read('gameflow.json5');
    const enforces = flow !== null && isObject(flow[1].enforced_config) && changesBrightness(flow[1].enforced_config);
    if (enforces) {
        flow[1].enforced_config.lighting_curve = 'flat';
        write(flow[0], flow[1], 4);
    }

    // The settings the game starts with say it as well: TRX takes a file that
    // names no lighting model for an old one and resets its gamma, which the
    // game flow may not enforce.
    const own = starting?.[1] ?? {};
    const changes = changesBrightness(own);
    const settled = enforces || [own, flow?.[1].enforced_config].some((settings) => isObject(settings) && setting(settings, 'rendering', 'lighting_curve') !== undefined);
    if (changes || !settled) {
        own.lighting_curve = 'flat';
        if (starting !== null) write(starting[0], own, 2);
        else files.push({ path: `games/${modDir}/${STARTING_SETTINGS}`, data: encode(own, 2) });
    }
    if (!enforces && !changes) return settled ? [] : ['Starts with the lighting TRX had before 1.11 (flat), which its players may change. TRX lights Tomb Raider III twice as bright since.'];
    return ['Kept the lighting model the game\'s brightness was chosen on (flat), as TRX lights Tomb Raider III twice as bright since 1.11.'];
}
