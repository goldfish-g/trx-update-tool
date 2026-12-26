// Animations without a frame.
//
// "The Call of Cthulhu" (TRCustoms 2059) was saved without the frame of its
// last animation, which is the sky's. tomb3.exe drew the sky with what lay in
// memory behind the frames. TRX has no frame to draw it with and stops as the
// level starts. So the animation gets one.

import { addLastFrame } from './level.ts';
import type { MappedFile } from './types.ts';

export function addMissingFrames(files: MappedFile[], modDir: string): string[] {
    const prefix = `games/${modDir}/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const data = addLastFrame(file.data);
        if (data === null) continue;
        file.data = data;
        notes.push(`Gave the last animation of ${file.path.slice(file.path.lastIndexOf('/') + 1)} the frame the level does not have.`);
    }
    return notes;
}
