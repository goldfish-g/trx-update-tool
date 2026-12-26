// The sunset nobody asked for.
//
// Bartoli's Hideout gets dark over 20 minutes: its rooms are marked for it, and
// the game's script turns it on. The editors of the early 2000s gave that mark
// to every room of every level. tomb2.exe went by the script. TRX draws the
// sunset wherever a room has the mark, and as these levels leave its strength
// at zero, most of them get brighter the longer they are played.
//
// So the mark goes where the script does not turn the sunset on. A level it plays
// both ways gets a second file. A game made with TRX stays as its builder saw it.

import { madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { endSunset } from './level.ts';
import type { MappedFile } from './types.ts';

interface Level { path?: string; sequence?: { type?: string }[] }

export function endSunsets(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 2 || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const script = files.find((file) => file.path === `${prefix}gameflow.json5`);
    const flow = script ? parseJSON5(new TextDecoder().decode(script.data)) as { levels?: Level[] } : {};
    const notes: string[] = [];
    for (const file of [...files]) {
        if (!file.path.startsWith(prefix) || !/^levels\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        const name = file.path.slice(file.path.lastIndexOf('/') + 1);
        const played = (flow.levels ?? []).filter((level) => level.path?.toLowerCase() === name.toLowerCase());
        const lit = played.filter((level) => !level.sequence?.some((event) => event.type === 'enable_sunset'));
        const falls = lit.length < played.length;
        if (falls && lit.length === 0) continue;
        const data = file.data.slice();
        if (endSunset(data) === 0) continue;
        if (falls) {
            const path = name.replace(/(?=\.[^.]*$|$)/, '-day');
            files.push({ path: `${prefix}levels/${path}`, data });
            for (const level of lit) level.path = path;
            script!.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
        } else {
            file.data = data;
        }
        notes.push(`Keeps the light of ${name} as it is${falls ? ' where its script turns no sunset on' : ': its rooms are marked for a sunset its script does not turn on'}.`);
    }
    return notes;
}
