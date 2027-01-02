// What TRX does by itself only since a game was made.
//
// A game made with TRX behaves as the release it came with. Most releases
// bring repairs and touches that start switched on, and their builders never
// saw them: rain that splashes, knives as dark as the room they fly through, an
// ambience that fades into the next. They tuned jumps, enemies and dark rooms
// without them.
//
// Each of these was looked up in TRX's history: switched off, TRX does what it
// did before, and what the engines did it came from, TR1X, TR2X and Tomb1Main.
// They are settings, so they go into the game's starting settings, and its
// players may switch them on. What the builder's own settings file says about
// one stays.
//
// visuals.fix_smoke_emitters is no such case though it is as new: black smoke
// was black before, and only switched off it turns white as on the PC.
//
// Games for the original programs keep what TRX does, but for the splashes
// (weatherlook.ts): its many older repairs are in them too.

import { engineVersion, madeForOriginal, names } from './engine.ts';
import { addStartingSettings } from './settings.ts';
import type { MappedFile } from './types.ts';

/** By the release that brought what they do: the settings that start switched on. */
const LATER: readonly { since: number; group: string; keys: readonly string[] }[] = [
    // Both only became settings in 1.12: fog measured from the eye instead of straight ahead, and no sprint through shallow water.
    { since: 1, group: 'visuals', keys: ['enable_spherical_fog'] },
    { since: 3, group: 'gameplay', keys: ['fix_wade_sprint'] },
    { since: 11, group: 'gameplay', keys: ['enable_swamp_sidestepping', 'enable_monkey_bar_shimmy_turn', 'fix_breakable_wall_clip'] },
    { since: 11, group: 'audio', keys: ['fix_sliding_sfx'] },
    { since: 11, group: 'visuals', keys: ['enable_photo_mode_collision'] },
    { since: 12, group: 'gameplay', keys: ['enable_monkey_bar_edge_deflect', 'fix_falling_glitch', 'fix_enemy_route_delay', 'fix_bird_start_pos'] },
    { since: 12, group: 'audio', keys: ['enable_ambient_crossfade'] },
    { since: 12, group: 'visuals', keys: ['fix_projectile_brightness', 'enable_rain_splashes'] },
];

/** The names of all of them. */
export const LATER_DEFAULTS: ReadonlySet<string> = new Set(LATER.flatMap(({ keys }) => keys));

/** A build between two releases, such as TRX 1.10.2-304-g1f5f941, which may know some of what the next one brought. */
const BETWEEN = /^TRX\s.*-\d+-g[0-9a-f]+/i;

const listed = (parts: string[]): string => parts.join(', ').replace(/, ([^,]*)$/, ' and $1');

/**
 * Switches off what TRX learned to do by itself after the release a game was
 * made for: none for TR1X, TR2X and Tomb1Main. Returns the note about it.
 */
export function keepReleaseDefaults(files: MappedFile[], modDir: string, upload: readonly MappedFile[], release: number | null): string[] {
    if (madeForOriginal(upload)) return [];
    const made = release ?? 0;
    const engine = engineVersion(upload);
    const between = engine !== null && BETWEEN.test(engine.version) ? engine.program : null;
    const since = new Set<number>();
    for (const later of LATER) {
        if (made >= later.since) continue;
        const keys = between !== null && later.since === made + 1 ? later.keys.filter((key) => !names(between, key)) : later.keys;
        if (addStartingSettings(files, modDir, later.group, Object.fromEntries(keys.map((key) => [key, false])))) since.add(later.since);
    }
    if (since.size === 0) return [];
    return [`Starts without what TRX does by itself only since ${listed([...since].sort((a, b) => a - b).map((one) => `1.${one}`))}, such as rain that splashes, as the game was made before. Its players may switch it on.`];
}
