// Solid faces with empty spots.
//
// Whether a face is solid or see-through is for its texture to say, and the
// original programs of Tomb Raider II and III drew a solid one whole: an empty
// texel on it showed the colour it holds, mostly black. TRX leaves out every
// empty texel, so that such a face has holes: spots on Lara and on objects, or
// all of a surface whose picture was saved without the mark for its colours.
//
// Only games made for the original programs are painted. In a game made with
// TRX the builder saw the holes. So did the players of the first Tomb Raider's
// version for graphics cards, whose levels stay as they are.

import { paintSolidTextures } from './level.ts';
import type { MappedFile } from './types.ts';

/** A TRX game flow, or one of the engines before it. */
const TRX_GAME_FLOW = /gameflow[^/]*\.json5?$/i;

export function paintSolidFaces(files: MappedFile[], modDir: string, upload: readonly MappedFile[]): string[] {
    if (upload.some((file) => TRX_GAME_FLOW.test(file.path))) return [];
    const prefix = `games/${modDir}/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const painted = paintSolidTextures(file.data);
        if (painted === null) continue;
        file.data = painted.data;
        notes.push(`Painted the empty spots of ${painted.textures} solid texture${painted.textures === 1 ? '' : 's'} of ${file.path.slice(file.path.lastIndexOf('/') + 1)}, as the original program does.`);
    }
    return notes;
}
