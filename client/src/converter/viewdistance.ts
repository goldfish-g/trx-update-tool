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
// It is a setting the game starts with, and its players may change. A file for
// the registry that asks for another distance does nothing until the player
// opens it, so it does not count.

import { hasNewerTR2Main, madeForOriginal } from './engine.ts';
import { addStartingSettings } from './settings.ts';
import type { MappedFile } from './types.ts';

/** From and to where TR2Main lets a level fade, in blocks. */
const TR2MAIN_FADE = { start: 20, end: 120 };

/** How far TRX can show (visuals.fog_end in its config/map.def). */
const MAX_DISTANCE = 100;

/** Starts a game with the view distance of its TR2Main. Returns the note about it. */
export function keepViewDistance(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 2 || !madeForOriginal(upload) || !hasNewerTR2Main(upload)) return [];
    const distance = { fog_start: TR2MAIN_FADE.start, fog_end: Math.min(TR2MAIN_FADE.end, MAX_DISTANCE) };
    if (!addStartingSettings(files, modDir, 'visuals', distance)) return [];
    return [`Shows the levels as far as TR2Main does, which the game came with (${distance.fog_end} blocks). Its players may change that. TRX starts with 30.`];
}
