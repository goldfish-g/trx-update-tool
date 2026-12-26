// Sound tables longer than usual.
//
// A Tomb Raider III level says for each of 370 sounds whether it has it. The
// author of "Folklorist Diary II" (TRCustoms 3643 and 3722) gave the program
// three more, for objects of their own, and their levels say so for 373. TRX
// reads 370, takes the rest for something else and stops: "the level ends
// before its data does". So the table gets its usual size, and the added sounds
// numbers that nothing else plays.

import { shortenSoundTable } from './level.ts';
import type { MappedFile } from './types.ts';

export function settleSoundTables(files: MappedFile[], modDir: string): string[] {
    const prefix = `games/${modDir}/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const data = shortenSoundTable(file.data);
        if (data === null) continue;
        file.data = data;
        notes.push(`Gave ${file.path.slice(file.path.lastIndexOf('/') + 1)}, which has room for more sounds than usual, a sound table of the size TRX reads.`);
    }
    return notes;
}
