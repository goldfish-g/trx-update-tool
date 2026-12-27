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
// It is a setting the game starts with, and its players may change.
//
// Some builders add a file for the registry, to be opened before the first
// start ("APPLY FIRST.reg"). Most of them ask for what TR2Main starts with, or
// for more. The Mood games (TRCustoms 3443, 3444, 3445 and 3452) want
// darkness from 12 blocks to 32, and 3412 and 3500 the view of the original
// program: those keep TRX's own. TR2Main brings a folder of such files as well, for
// players to choose from, which says nothing about a builder.

import { hasNewerTR2Main, madeForOriginal } from './engine.ts';
import { addStartingSettings } from './settings.ts';
import type { MappedFile } from './types.ts';

/** From and to where TR2Main lets a level fade, in blocks. */
const TR2MAIN_FADE = { start: 20, end: 120 };

/** What TR2Main measures its distances in, in blocks. */
const TR2MAIN_LENGTH = 20;

/** The folder of registry files that comes with TR2Main. */
const TR2MAIN_CHOICES = /(?:^|[\\/])ExtraOptions[\\/]/i;

/** How far TRX can show (visuals.fog_end in its config/map.def). */
const MAX_DISTANCE = 100;

/** Whether the builder asks players for less than TR2Main starts with, in a registry file of their own. */
function asksForLess(upload: readonly MappedFile[]): boolean {
    const asked = upload
        .filter((file) => /\.reg$/i.test(file.path) && !TR2MAIN_CHOICES.test(file.path))
        .map((file) => new TextDecoder(file.data[0] === 0xff && file.data[1] === 0xfe ? 'utf-16le' : 'latin1').decode(file.data))
        .flatMap((text) => /^\s*"FogEnd"\s*=\s*"([\d.]+)"/im.exec(text)?.[1] ?? [])
        .map(Number);
    return asked.length > 0 && Math.max(...asked) * TR2MAIN_LENGTH < TR2MAIN_FADE.end;
}

/** Starts a game with the view distance of its TR2Main. Returns the note about it. */
export function keepViewDistance(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 2 || !madeForOriginal(upload) || !hasNewerTR2Main(upload) || asksForLess(upload)) return [];
    const distance = { fog_start: TR2MAIN_FADE.start, fog_end: Math.min(TR2MAIN_FADE.end, MAX_DISTANCE) };
    if (!addStartingSettings(files, modDir, 'visuals', distance)) return [];
    return [`Shows the levels as far as TR2Main does, which the game came with (${distance.fog_end} blocks). Its players may change that. TRX starts with 30.`];
}
