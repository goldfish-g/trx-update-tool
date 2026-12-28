// The settings of older TR1X, TR2X and TRX releases that take more than a new
// name to be read by the present one (for that, see datafiles.ts): another
// scale, a number for a word, or several settings that became others.
//
// TRX read them itself up to 1.9 ("config: drop the migrations for 1.4 and
// older" took that out), and a few were given up without that. What it does not
// know or finds out of range counts as not set: music at 3 of 10 played at
// full. The rules here are TRX's own where it had one, and what its settings
// did, by the code of the releases that had them, where it had none.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/** What settings are read from: the settings file of a player, or what a game flow enforces. */
export interface OldSettings {
    gameVersion: number;
    /** The settings file as it was written, or null for enforced settings. */
    text: string | null;
}

/** Takes a setting out and returns it. */
function take(settings: AnyObj, key: string): unknown {
    const value: unknown = settings[key];
    delete settings[key];
    return value;
}

function set(settings: AnyObj, key: string, value: unknown): void {
    if (!(key in settings)) settings[key] = value;
}

/** How loud music and ambient tracks were under water, of the usual, in each underwater_music_mode. */
const UNDERWATER: Record<string, [music: number, ambient: number]> = {
    full: [1, 1], quiet: [0.5, 0.5], full_no_ambient: [1, 0], quiet_no_ambient: [0.5, 0], none: [0, 0],
};

/**
 * TR1X up to 4.11 and TR2X up to 1.1 counted volumes from 0 to 10. They wrote
 * whole numbers and those after them always a point, which tells 1 from 1.0.
 *
 * Up to TR1X 4.14 and TR2X 1.4 there was no volume over all others either, which
 * now starts at 0.8, nor any for ambient tracks, cutscenes and films of their
 * own. Ambient tracks went by the music, films by the sounds, and cutscenes by
 * the music in Tomb Raider I and at full in II.
 */
function renewVolumes(settings: AnyObj, { gameVersion, text }: OldSettings): void {
    for (const key of ['sound_volume', 'music_volume']) {
        const value: unknown = settings[key];
        if (typeof value !== 'number') continue;
        const whole = text !== null && new RegExp(`\\b${key}["']?\\s*:\\s*\\d+\\s*(?:[,}/]|$)`, 'm').test(text);
        if (whole || value > 1) settings[key] = Math.min(Math.max(value / 10, 0), 1);
    }
    const mode = take(settings, 'underwater_music_mode');
    if (typeof mode === 'string' && Object.hasOwn(UNDERWATER, mode)) {
        const [music, ambient] = UNDERWATER[mode]!;
        set(settings, 'underwater_music_volume', music);
        set(settings, 'underwater_ambient_volume', ambient);
    }
    // Enforced ones leave the others to the player.
    if (text === null || 'master_volume' in settings) return;
    const { sound_volume: sound, music_volume: music } = settings;
    if (typeof sound !== 'number' || typeof music !== 'number') return;
    settings.master_volume = 1;
    set(settings, 'ambient_volume', music);
    set(settings, 'cutscene_volume', gameVersion === 1 ? music : 1);
    set(settings, 'fmv_volume', sound);
}

const RAD = Math.PI / 180;
const degrees = (tangent: number): number => Math.round(2 * Math.atan(tangent) / RAD);

/**
 * The field of view counts across a screen of 4 to 3 now. TR1X counted it from
 * top to bottom, unless told to do so across, and started at 65, which is where
 * TRX's own 80 comes from. TR2X counted as TRX does, but started with a formula
 * of the PlayStation's, which shows a sixth less.
 */
function renewFieldOfView(settings: AnyObj, { text }: OldSettings): void {
    const value = take(settings, 'fov_value');
    const upright = take(settings, 'fov_vertical') !== false;
    if (typeof value === 'number' && !(value === 65 && upright)) {
        const angle = Math.min(Math.max(value, 30), 150);
        set(settings, 'fov', upright ? Math.min(degrees(4 / 3 * Math.tan(angle * RAD / 2)), 150) : angle);
    }
    const ps1 = ['use_ps1_fov', 'use_psx_fov', 'use_pcx_fov'].map((key) => take(settings, key)).find((own) => own !== undefined);
    // A game flow that enforces the formula alone leaves the angle to the player.
    if (ps1 === true && (text !== null || typeof settings.fov === 'number')) {
        const angle = typeof settings.fov === 'number' ? Math.min(Math.max(settings.fov, 30), 150) : 80;
        settings.fov = Math.max(degrees(Math.tan(angle * RAD / 2) / 1.2), 30);
    }
}

const STATISTICS = ['style', 'show_totals', 'show_time_taken', 'show_secrets', 'show_crystals', 'show_pickups', 'show_kills', 'show_ammo', 'show_medipacks_used', 'show_distance_travelled'];

/**
 * How much the statistics tell was one setting, and is one for each line since
 * TRX 1.5. TR1X up to 4.8 only had whether to tell how many there are of each,
 * and none of the lines Tomb Raider II brought.
 */
function renewStatistics(settings: AnyObj, { gameVersion }: OldSettings): void {
    const totals = take(settings, 'enable_detailed_stats');
    const mode = take(settings, 'stat_detail_mode') ?? (totals === true ? 'detailed' : totals === false ? 'minimal' : undefined);
    if (mode !== 'full' && mode !== 'detailed' && mode !== 'minimal') return;
    const first = gameVersion === 1;
    set(settings, 'style', first && mode !== 'full' ? 'bare' : 'bordered');
    set(settings, 'show_totals', mode !== 'minimal');
    if (mode === 'full') return;
    for (const key of ['show_time_taken', 'show_secrets', 'show_kills']) set(settings, key, true);
    set(settings, 'show_crystals', false);
    set(settings, 'show_pickups', first);
    for (const key of ['show_ammo', 'show_medipacks_used', 'show_distance_travelled']) set(settings, key, !first);
}

const GUNS = ['disable_magnums', 'disable_shotgun', 'disable_uzis'];

/** Gives settings what they are called and how they count now, in place, where it takes more than a name. Returns how many it renewed. */
export function renewSettings(settings: AnyObj, old: OldSettings): number {
    const before = { ...settings };
    renewVolumes(settings, old);
    renewFieldOfView(settings, old);
    renewStatistics(settings, old);
    // The filters were numbers up to TR1X 4.12.
    if (typeof settings.texture_filter === 'number') settings.texture_filter = settings.texture_filter === 1 ? 'bilinear' : 'point';
    // The guns went one by one, and go together now: some of them cannot stay away alone.
    const guns = GUNS.map((key) => take(settings, key));
    if (guns.every((away) => away === true)) set(settings, 'disable_extra_guns', true);
    // Snapping to the upscaled picture was a switch beside the one for snapping.
    if (take(settings, 'enable_vertex_snap_at_upscale') === true && settings.enable_vertex_snap === true) set(settings, 'vertex_snap_mode', 'upscale-res');
    return Object.keys(before).filter((key) => settings[key] !== before[key]).length;
}

/** The settings that do what one of these did, for a game flow that hides it, or null for any other name. */
export function renewedNames(name: string): string[] | null {
    if (name === 'fov_value') return ['fov'];
    if (name === 'stat_detail_mode' || name === 'enable_detailed_stats') return STATISTICS;
    if (name === 'underwater_music_mode') return ['underwater_music_volume', 'underwater_ambient_volume'];
    if (GUNS.includes(name)) return ['disable_extra_guns'];
    return null;
}
