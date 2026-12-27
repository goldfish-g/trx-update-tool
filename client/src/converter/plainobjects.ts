// Objects the original Tomb Raider III only draws.
//
// Its program numbers some objects that never got any code: a second Willard
// (43; the one Lara fights is 49), a circular blade, a bird emitter, and the
// models an item has in the statistics of a level. A builder can still put
// one into a level, as scenery: the original draws the model where it stands,
// and Lara walks through it. TRX leaves these numbers out of its table and
// refuses a level with one ("item 1 names no object").
//
// A game may bring a table of its own though, and name objects there that TRX
// does not know. TRX draws these and does nothing else, just as the original.

import { BASE_FILES } from '../templates/base/index.ts';
import { madeForOriginal } from './engine.ts';
import { readLevel } from './level.ts';
import type { MappedFile } from './types.ts';

/** The numbers without any code in the original program that TRX's table for Tomb Raider III leaves out. */
const PLAIN = new Set([12, 33, 43, 55, 59, 72, 109, ...Array.from({ length: 34 }, (_, i) => 248 + i), 302, 323, 343, 344, 345, 346, 348, 374, 375]);

/** How many objects the original program has. From here on TRX has numbers of its own. */
export const ORIGINAL_OBJECTS = 376;

/** Names the plain objects the levels hold in the game's own table, which TRX reads instead of its own. */
export function namePlainObjects(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 3 || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const used = new Set<number>();
    for (const file of files) {
        if (!file.path.startsWith(prefix) || !/^(?:levels|cuts)\/[^/]+$/.test(file.path.slice(prefix.length))) continue;
        for (const item of readLevel(file.data)?.items ?? []) if (PLAIN.has(item.objectId)) used.add(item.objectId);
    }
    if (used.size === 0) return [];
    const rows = [...used].sort((a, b) => a - b).map((slot) => `${slot}, original:${slot}\n`);
    const data = new TextEncoder().encode(BASE_FILES['tr3/catalog_objects.csv']!.trimEnd() + '\n' + rows.join(''));
    files.push({ path: prefix + 'catalog_objects.csv', data });
    return [`Named ${rows.length} object${rows.length === 1 ? '' : 's'} the original only draws, which TRX's own table leaves out.`];
}
