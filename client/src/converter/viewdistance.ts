// How far the program a game was made for shows its levels.
//
// The original programs of Tomb Raider II and III darken a level from 12
// blocks on and show nothing beyond 20. TRX does so from 22 to 30, further
// than any builder saw with them, and nothing is missing.
//
// TR2Main from 0.8.2 on goes the other way: it starts darkening at 20 blocks
// and ends at 120 (DrawDistance and FogEnd 6, FogBegin 1, in lengths of 20
// blocks). Its builders let the player see castles, hills and coasts over a
// lake, which TRX leaves black. All six builds that games come with say the
// same, as the start value in their code. The builds before know the same
// names, but start as the original does (1 and 0.6), so the names do not tell:
// it is the choice of light, new in 0.8.2 too, that does.
//
// Some builders add a file for the registry, to be opened before the first
// start ("APPLY FIRST.reg"). What it asks for is what they want seen, with any
// build of TR2Main: most ask for 20 to 120 blocks, among them ten games whose
// older build starts with less (TRCustoms 3027, 3214 and others), and a few
// for darkness from 80 or 120 on. The Mood games (3443, 3444, 3445 and 3452)
// want it from 12 blocks to 32, and 3412 and 3500 the view of the original
// program: those keep TRX's own. Files that contradict each other leave the
// choice to the player (3009), and so does the folder that TR2Main brings.
//
// It is a setting the game starts with, and its players may change.

import { hasNewerTR2Main, madeForOriginal } from './engine.ts';
import { addStartingSettings } from './settings.ts';
import type { MappedFile } from './types.ts';

/** From and to where TR2Main lets a level fade, in blocks. */
const TR2MAIN_FADE = { start: 20, end: 120 };

/** What TR2Main measures its distances in, in blocks. */
const TR2MAIN_LENGTH = 20;

/** Folders whose registry files are no wish of the builder: the one that comes with TR2Main, and what takes a wish back (3280). */
const NO_WISH = /(?:^|[\\/])(?:ExtraOptions|Undo)[\\/]/i;

/** How far TRX can show (visuals.fog_end in its config/map.def). */
const MAX_DISTANCE = 100;

/** How far before that a level starts to darken at the latest, so that nothing ends in a hard edge. */
const LAST_FADE = 20;

/** From and to where the builder lets a level fade, in blocks, by registry files of their own; null without any, or when they differ. */
function askedByBuilder(upload: readonly MappedFile[]): { start: number; end: number } | null {
    const asked = upload
        .filter((file) => /\.reg$/i.test(file.path) && !NO_WISH.test(file.path))
        .map((file) => new TextDecoder(file.data[0] === 0xff && file.data[1] === 0xfe ? 'utf-16le' : 'latin1').decode(file.data))
        .flatMap((text) => {
            const [start, end] = ['FogBegin', 'FogEnd'].map((name) => Number(new RegExp(`^\\s*"${name}"\\s*=\\s*"([\\d.]+)"`, 'im').exec(text)?.[1]) * TR2MAIN_LENGTH);
            return start && end ? [{ start, end }] : [];
        });
    return asked.length > 0 && asked.every(({ start, end }) => start === asked[0]!.start && end === asked[0]!.end) ? asked[0]! : null;
}

/** Starts a game with the view distance its builder asks for, or else that of its TR2Main. Returns the note about it. */
export function keepViewDistance(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 2 || !madeForOriginal(upload)) return [];
    const fade = askedByBuilder(upload) ?? (hasNewerTR2Main(upload) ? TR2MAIN_FADE : null);
    if (!fade || fade.end < MAX_DISTANCE) return [];
    const distance = { fog_start: Math.min(fade.start, MAX_DISTANCE - LAST_FADE), fog_end: MAX_DISTANCE };
    if (!addStartingSettings(files, modDir, 'visuals', distance)) return [];
    return [`Shows the levels as far as their builder let players see them (${distance.fog_end} blocks). Its players may change that. TRX starts with 30.`];
}
