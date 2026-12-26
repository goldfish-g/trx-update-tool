// The lighting a Tomb Raider III game was made with.
//
// TRX 1.11 brought TR3 a choice of lighting models (rendering.lighting_curve)
// and starts with "saturate", the PlayStation's, which lights rooms twice as
// bright as "flat". That one is the original PC program's, and was the only one
// TRX had before.
//
// A game made for the original program starts with flat, as its builder saw it.
// It is a setting the game comes with, which its players may change. In a game
// made with TRX the builder saw TRX's lighting, and it depends on the release.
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
// which gives the picture they had. One left at TRX's own value says nothing
// about the look, and the game goes with whatever TRX lights by now.

import { madeForOriginal } from './engine.ts';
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
 * Gives a TR3 game the lighting model it was made with: one made for the
 * original program to start with, and one made with TRX before there were
 * others for the brightness it enforces, or came with in its settings.
 * Returns the note about it.
 */
export function keepLighting(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[], release: number | null): string[] {
    const original = madeForOriginal(upload);
    if (gameVersion !== 3 || !(original || predatesLightingModels(upload, release))) return [];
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
    if (original) {
        if (starting === null) {
            files.push({ path: `games/${modDir}/${STARTING_SETTINGS}`, data: encode({ lighting_curve: 'flat' }, 2) });
        } else if (setting(starting[1], 'rendering', 'lighting_curve') === undefined) {
            write(starting[0], { ...starting[1], lighting_curve: 'flat' }, 2);
        } else {
            return [];
        }
        return ['Starts with the lighting of the original PC program (flat), which its players may change. TRX starts with the PlayStation\'s, twice as bright.'];
    }

    const flow = read('gameflow.json5');
    const enforces = flow !== null && isObject(flow[1].enforced_config) && changesBrightness(flow[1].enforced_config);
    if (enforces) {
        flow[1].enforced_config.lighting_curve = 'flat';
        write(flow[0], flow[1], 4);
    }

    // The settings the game came with say it as well: TRX takes a file that
    // names no lighting model for an old one and resets its gamma, which the
    // game flow may not enforce.
    const starts = starting !== null && changesBrightness(starting[1]);
    if (starts) {
        starting[1].lighting_curve = 'flat';
        write(starting[0], starting[1], 2);
    }
    return enforces || starts
        ? ['Kept the lighting model the game\'s brightness was chosen on (flat), as TRX lights Tomb Raider III twice as bright since 1.11.']
        : [];
}
