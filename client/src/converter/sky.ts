// The sky below the horizon of Tomb Raider III.
//
// The sky is an object of the level: pictures around the horizon, and faces in
// one plain colour above and below them. The level files give both the colour
// of the sky's upper edge. The original program painted the ones below black
// each time it loaded a level, so that no builder saw them otherwise. TRX has
// no such step. It brings the levels of the original games with their skies
// corrected (tr3/injections/*_sky.bin), and shows the colour of the file in all
// others: pink ground under an evening sky.
//
// Only games made for the original program get the black. In a game made with
// TRX the builder saw the sky as it is.

import { parseJSON5 } from './json5.ts';
import { blackenSkyFloor } from './level.ts';
import type { MappedFile } from './types.ts';

/** A TRX game flow, or one of the engines before it. */
const TRX_GAME_FLOW = /gameflow[^/]*\.json5?$/i;

/** The place of the Meteorite Cavern among the levels, whose sky has its lower faces first. */
const CAVERN = 19;

export function blackenSkies(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 3 || upload.some((file) => TRX_GAME_FLOW.test(file.path))) return [];
    const prefix = `games/${modDir}/`;
    const cavern = levelAt(files.find((file) => file.path === `${prefix}gameflow.json5`), CAVERN);
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix)) continue;
        const path = file.path.slice(prefix.length);
        if (!/^(?:levels|cuts)\/[^/]+$/.test(path)) continue;
        const data = file.data.slice();
        if (!blackenSkyFloor(data, path === cavern)) continue;
        file.data = data;
        notes.push(`Made the sky of ${path.slice(path.lastIndexOf('/') + 1)} black below the horizon, as the original program does.`);
    }
    return notes;
}

/** The file of the level at that place of the game flow. */
function levelAt(flow: MappedFile | undefined, place: number): string | null {
    try {
        const { levels } = parseJSON5(new TextDecoder().decode(flow?.data)) as { levels?: { path?: unknown }[] };
        const path = levels?.[place]?.path;
        return typeof path === 'string' ? path : null;
    } catch {
        return null;
    }
}
