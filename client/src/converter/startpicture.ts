// The picture an original program shows when it starts.
//
// Before its films, its scene and the title, the program of Tomb Raider I
// shows data\eidospc.pcx for a second, that of Tomb Raider II data\legal.pcx
// for three and that of Tomb Raider III pix\legal.bmp for five, and a key ends
// the last two. The original games have the logo of their publisher or their
// legal notice there. Many builders put a picture of their own in its place:
// the name of the game and who made it, thanks, or the first words of the
// story. TRX has an event for such a picture, which the game flow gets as the
// first of the title.
//
// A notice of the original games stays out: the game would begin with a
// picture that is not the builder's. Told by its contents, as many archives
// carry it. In Tomb Raider I some builders took the logo away and left a black
// picture in its place. TRX shows no logo there, so that stays out as well.

import { madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { addPicture, besideProgram, buildersOwn, picturesShown } from './programpictures.ts';
import type { MappedFile } from './types.ts';

/** What the program of each game reads, and for how many seconds it shows it. */
const PROGRAMS: Record<number, { paths: string[]; ending?: string; seconds: number }> = {
    1: { paths: ['data/eidospc'], ending: '.pcx', seconds: 1 },
    2: { paths: ['data/legal.pcx', 'data/legalg.pcx'], seconds: 3 },
    3: { paths: ['pix/legal.bmp'], seconds: 5 },
};

/** The notices of the original games, by the ids of their contents. */
export const ORIGINAL_NOTICES = new Set([
    // Tomb Raider I, and the two black pictures (TRCustoms 3207, 3223, 3246, 3316, 3381, 3591).
    '746acc56da823ad6', 'ca2d77d44ab303e8', 'b4dfc76ee924d278',
    // Tomb Raider II, in English, twice in American English, in German, Italian and French.
    'f79764286fa0d4c3', '7bd6cbbeac31938e', '0fa08e0ed1be3aaf', 'd7dd390ea0c001df', 'c11e3a3cffaea624', '2f839ae0e9311641', 'f1f6b3909872181e',
    // Those of TR2Main, for all screens, 16:9, 3:2 and 4:3.
    '6b65928184ac825e', '6dc4aa7cf992338e', '3bac1ed32e580d8a', '683d264be83252fd',
    // Tomb Raider III, in Europe and in America, and as builders saved them again, some in another size.
    '59e955e3afa2033a', '13be807f424986c5', '18ffb3f45211d5e2', 'cc04d3dd09ddb88c', '6144d1b5470fcb33', 'fc6ceb136acc2ced',
    '6361c289443df120', '4a6757bbe82c3522', '07733bc6f5747c8b',
    // The logo of Eidos from Tomb Raider I, which two games for Tomb Raider III begin with (TRCustoms 3485, 3984).
    'd59cbad1aee61faa',
]);

export async function keepStartPicture(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): Promise<string[]> {
    const program = PROGRAMS[gameVersion];
    if (program === undefined || !madeForOriginal(upload)) return [];
    const flowFile = files.find((f) => f.path === `games/${modDir}/gameflow.json5`);
    const own = await buildersOwn(picturesShown(besideProgram(upload), program.paths, program.ending), ORIGINAL_NOTICES);
    if (flowFile === undefined || own.length === 0) return [];
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as { title?: { sequence?: unknown[] } };
    if (!Array.isArray(flow.title?.sequence)) return [];

    flow.title.sequence.unshift({ type: 'display_picture', path: addPicture(files, modDir, own), display_time: program.seconds, legal: true });
    flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return ['Shows the picture its own program shows when it starts.'];
}
