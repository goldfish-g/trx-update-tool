// Faces without a texture.
//
// The editors of the early 2000s let a builder leave a face without a
// texture: it names 65535, or another number the level has no texture for.
// The original engines looked that up past the end of their table and played
// on. TRX since 1.11 does not load the level at all ("face names texture
// 32767 of the 2491 the level holds"). So such a face is folded up, and what
// lies behind it shows, as of a face that is not there.

import { foldUntexturedFaces } from './level.ts';
import type { MappedFile } from './types.ts';

export function foldFaces(files: MappedFile[], modDir: string): string[] {
    const prefix = `games/${modDir}/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const data = file.data.slice();
        const folded = foldUntexturedFaces(data);
        if (folded === 0) continue;
        file.data = data;
        notes.push(`Left out ${folded} face${folded === 1 ? '' : 's'} of ${file.path.slice(file.path.lastIndexOf('/') + 1)} that name${folded === 1 ? 's' : ''} a texture the level does not have.`);
    }
    return notes;
}
