// The Lara nobody would see.
//
// A level can mark an object as invisible, for a trigger to bring it in later.
// A few levels of the early 2000s have that mark on Lara herself. The original
// programs draw the Lara one plays without asking for it, so nobody noticed.
// TRX asks, and she stays invisible for the whole level.
//
// So the mark goes from the Lara one plays, the last one in the file. A second
// Lara is an object like any other and keeps hers.

import { madeForOriginal } from './engine.ts';
import { readLevel } from './level.ts';
import type { MappedFile } from './types.ts';

const LARA = 0;
const INVISIBLE = 0x0100;
/** Where an item of Tomb Raider II and III has its flags. */
const FLAGS = 22;

export function showLara(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if ((gameVersion !== 2 && gameVersion !== 3) || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/levels/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix)) continue;
        const lara = readLevel(file.data)?.items.filter((item) => item.objectId === LARA).at(-1);
        if (!lara || !(lara.flags & INVISIBLE)) continue;
        file.data = file.data.slice();
        new DataView(file.data.buffer).setUint16(lara.offset + FLAGS, lara.flags & ~INVISIBLE, true);
        notes.push(`Shows Lara in ${file.path.slice(prefix.length)}, which marks her as invisible; the original program shows her all the same.`);
    }
    return notes;
}
