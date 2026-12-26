// The colours of plain faces.
//
// Lara in "TR2 Test Levels" (TRCustoms 2211) has plain faces only, in the last
// of the level's 256 colours. TRX takes those for others, which are all black.
// lowerPlainColours says why. A game made with TRX stays as its builder saw it,
// but for the first Tomb Raider: there TRX reads a colour from outside the
// level, a different one each time.

import { madeForOriginal } from './engine.ts';
import { lowerPlainColours } from './level.ts';
import type { MappedFile } from './types.ts';

export function keepPlainColours(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 1 && !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const data = file.data.slice();
        const faces = lowerPlainColours(data);
        if (faces === 0) continue;
        file.data = data;
        notes.push(`Kept the colour of ${faces} plain face${faces === 1 ? '' : 's'} of ${file.path.slice(file.path.lastIndexOf('/') + 1)}, which TRX takes for another.`);
    }
    return notes;
}
