// What a single old level needs of TRX to play as its author built it.
//
// TRX puts right some of what the original programs got wrong, and a level can
// rest on exactly that. Such a level is known here by the contents of its file,
// and its game fixes the settings it needs. All other games keep TRX's.
//
// The author's own view distance goes with it. The patched original program,
// tombati.exe, reads it from an ini file beside the game, where the author set it
// to fit the level.

import { parseJSON5 } from './json5.ts';
import { blobId } from './stock.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

export type SingleLevel = {
    /** The level file as its author published it: its size, and its contents as blobId() names them. */
    size: number;
    id: string;
    /** The settings its game fixes. */
    config: Record<string, unknown>;
    note: string;
};

export const SINGLE_LEVELS: SingleLevel[] = [
    // Why do you bother: Lara is a van that slides along a road of flat bridges,
    // a step below them. TRX makes the bridges solid from below, and where she
    // has no room to stand it has her crouch, so the van never leaves its place.
    {
        size: 1631157,
        id: '4e19e41056257b66',
        config: { fix_bridge_collision: false, enable_crawling: false },
        note: 'Lets Lara slide under the bridges, as the original program does: in this level she is a van that rolls along them.',
    },
];

/** Units in a tile, in which TRX counts the view distance. */
const TILE = 1024;
/** The tiles a fade takes where the author ends the view before it begins, as the patch recommends. */
const FADE = 8;

/** The view distance tombati.ini sets, in tiles, or null where it leaves the usual one. */
export function viewDistance(ini: string): { fog_start: number; fog_end: number } | null {
    const value = (key: string) => new RegExp(`^[ \\t]*${key}[ \\t]*=[ \\t]*(\\S+)`, 'm').exec(ini)?.[1];
    if (value('draw_distance_override')?.toLowerCase() !== 'true') return null;
    const start = Number(value('draw_distance_fade')) / TILE;
    const end = Number(value('draw_distance_max')) / TILE;
    if (!(start > 0 && end > 0)) return null;
    return { fog_start: start, fog_end: end > start ? end : start + FADE };
}

/** Fixes what a game with one of these levels needs, and returns the notes about it. */
export async function settleSingleLevels(files: MappedFile[], modDir: string, upload: readonly MappedFile[], levels = SINGLE_LEVELS): Promise<string[]> {
    const notes: string[] = [];
    const flow = files.find((file) => file.path === `games/${modDir}/gameflow.json5`);
    if (!flow) return notes;
    for (const level of levels) {
        const same = upload.filter((file) => file.data.length === level.size);
        let found = false;
        for (const file of same) if (await blobId(file.data) === level.id) found = true;
        if (!found) continue;
        const doc = parseJSON5(new TextDecoder().decode(flow.data)) as AnyObj;
        doc.enforced_config = { ...doc.enforced_config, ...level.config };
        const ini = upload.find((file) => /(?:^|\/)tombati\.ini$/i.test(file.path));
        const distance = ini ? viewDistance(new TextDecoder().decode(ini.data)) : null;
        if (distance) Object.assign(doc, distance);
        flow.data = new TextEncoder().encode(JSON.stringify(doc, null, 4));
        notes.push(level.note);
        if (distance) notes.push(`Shows the level as far as its author set it in tombati.ini: ${distance.fog_start} tiles.`);
    }
    return notes;
}
