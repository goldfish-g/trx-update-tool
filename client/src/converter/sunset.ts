// The sunset nobody asked for.
//
// Bartoli's Hideout gets dark over 20 minutes: its rooms are marked for it, and
// the game's script turns it on. The editors of the early 2000s gave that mark
// to every room of every level. tomb2.exe went by the script. TRX draws the
// sunset wherever a room has the mark, and as these levels leave its strength
// at zero, most of them get brighter the longer they are played.
//
// So the mark goes where the script does not turn the sunset on. A game made
// with TRX stays as its builder saw it.

import { madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { endSunset } from './level.ts';
import type { MappedFile } from './types.ts';

interface Flow { levels?: { path?: string; sequence?: { type?: string }[] }[] }

export function endSunsets(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 2 || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const flow = files.find((file) => file.path === `${prefix}gameflow.json5`);
    const levels = flow ? (parseJSON5(new TextDecoder().decode(flow.data)) as Flow).levels ?? [] : [];
    const wanted = new Set(levels.filter((level) => level.sequence?.some((event) => event.type === 'enable_sunset')).map((level) => level.path?.toLowerCase()));
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^levels\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const name = file.path.slice(file.path.lastIndexOf('/') + 1);
        if (wanted.has(name.toLowerCase())) continue;
        const data = file.data.slice();
        if (endSunset(data) === 0) continue;
        file.data = data;
        notes.push(`Keeps the light of ${name} as it is: its rooms are marked for a sunset its script does not turn on.`);
    }
    return notes;
}
