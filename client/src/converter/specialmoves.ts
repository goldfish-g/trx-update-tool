// Lara's special moves as a level's builder made them.
//
// Beside her everyday animations the levels hold a second set for Lara: pushing
// a plunger, pulling a dagger, being killed by a yeti, and the scene a level may
// begin with, for which some builders made one of their own that runs for up to
// three quarters of a minute. The original game numbers these moves in its own way,
// Tomb Raider II and III not quite alike. TRX has one list for all games, and
// brings the moves in injections/lara_extra.bin, which replaces the level's.
//
// This puts the builder's moves in the places TRX has for them, and gives the
// move a level begins with TRX's number.

import { movePrint, readObjectMoves, readTrxMoves, looksSame, sameWay, writeMoves, type Holder, type Move, type TrxMoves } from './laramoves.ts';
import { ORIGINAL_SPECIAL_PRINTS } from './laramoves.generated.ts';
import { parseJSON5 } from './json5.ts';
import type { MappedFile } from './types.ts';

/** The object that holds them. */
export const LARA_EXTRA: Record<number, number> = { 2: 12, 3: 13 };

/** The scene a level begins with: the same number in the original and in TRX. */
const SCENE = 8;

/**
 * TRX's numbers for the original's. The original has one number for both
 * killers of a level that hold her: the yeti and the guard of the talion in
 * II, Shiva and Willard in III.
 */
const TRX_NUMBERS: Record<number, Record<number, number[]>> = {
    2: { 1: [7], 2: [11, 13], 3: [10], 4: [9], 5: [12], 6: [1], 7: [14], [SCENE]: [SCENE], 9: [15], 10: [16] },
    3: { 1: [7], 2: [17, 21], 3: [10], 4: [9], 6: [1], [SCENE]: [SCENE], 11: [19] },
};

/** TRX's number for the scene of the Area 51 level, which has a place of its own there. */
const WAKE_UP = 20;

/** The moves of a level by the original's numbers. The game waits in the first and goes from there to the one it wants, if the level has it. */
function byNumber(moves: readonly Move[]): Map<number, number> {
    return new Map((moves[0]?.changes ?? []).flatMap(({ goal, ranges }) => (ranges[0] && moves[ranges[0].move] ? [[goal, ranges[0].move] as const] : [])));
}

/** TRX's number for the special move the original starts a level with, or null where the level has no such move and Lara just stands there. */
export function startMove(game: 2 | 3, number: number, own: readonly Move[] | null): number | null {
    if (own === null) return game === 3 && number === SCENE ? WAKE_UP : (TRX_NUMBERS[game]![number]?.[0] ?? null);
    return byNumber(own).has(number) ? (TRX_NUMBERS[game]![number]?.[0] ?? SCENE) : null;
}

/**
 * TRX's special moves with the builder's in their places, and which places
 * those are. `start` is the original's number of the one the level begins with.
 */
export function mergeSpecialMoves(game: 2 | 3, own: readonly Move[], trx: readonly Move[], start: number | null = null): { moves: Move[]; taken: number[] } {
    const moves = [...trx];
    const taken: number[] = [];
    for (const [number, i] of byNumber(own)) {
        const move = own[i]!;
        const places = (TRX_NUMBERS[game]![number] ?? (number === start ? [SCENE] : [])).filter((place) => trx[place]?.state === place);
        // The original's own come from TRX, but for the scene: a level may borrow another's.
        if (places.length === 0 || (number !== SCENE && ORIGINAL_SPECIAL_PRINTS[game]!.has(movePrint(move)))) continue;
        if (places.some((place) => sameWay(move, trx[place]!) && looksSame(move, trx[place]!))) continue;
        for (const place of places) {
            const placed = new Map([[i, place]]);
            // Where it goes on into others that are not on the list, they come along.
            const next = (from: Move): Pick<Move, 'next' | 'nextFrame'> => {
                const to = own[from.next];
                if (!to || from.next === 0) return { next: 0, nextFrame: 0 };
                let at = placed.get(from.next);
                if (at === undefined) {
                    at = moves.length;
                    placed.set(from.next, at);
                    moves.push(to);
                    moves[at] = { ...to, ...next(to), changes: [] };
                }
                return { next: at, nextFrame: from.nextFrame };
            };
            moves[place] = { ...move, state: place, ...next(move), changes: [] };
            taken.push(place);
        }
    }
    return { moves, taken };
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** Where the record of an object says how many meshes it brings. */
const MESH_COUNT = 20;

/** TRX's own set for a game. Large, so loaded only for a game that needs it. */
async function trxMoves(game: 2 | 3): Promise<TrxMoves | null> {
    const { LARA_SPECIAL_MOVES: set } = game === 2 ? await import('../templates/base/lara_extra_tr2.ts') : await import('../templates/base/lara_extra_tr3.ts');
    const trx = readTrxMoves(Uint8Array.from(atob(set), (c) => c.charCodeAt(0)));
    // Lara's meshes for them have come with TRX's file. This one brings none.
    if (trx) new DataView(trx.object.buffer, trx.object.byteOffset).setInt16(MESH_COUNT, 0, true);
    return trx;
}

type Event = { type?: unknown; anim?: unknown };

/**
 * Brings back the special moves of a game's levels, where they are numbered as
 * in the original: `original` says whether it was made for the original program
 * or for an engine before TRX.
 */
export async function keepSpecialMoves(files: MappedFile[], modDir: string, gameVersion: number, original: boolean): Promise<string[]> {
    if ((gameVersion !== 2 && gameVersion !== 3) || !original) return [];
    const prefix = `games/${modDir}/`;
    const flowFile = files.find((file) => file.path === prefix + 'gameflow.json5');
    if (!flowFile) return [];
    let flow: { injections?: unknown; levels?: unknown };
    try {
        flow = parseJSON5(decoder.decode(flowFile.data)) as typeof flow;
    } catch {
        return [];
    }
    if (!Array.isArray(flow.levels)) return [];
    const replaced = (list: unknown) => Array.isArray(list) && list.includes('lara_extra.bin');

    const made = new Map<string, string>();
    const names: string[] = [];
    let changed = false;
    for (const holder of flow.levels as (Holder & { sequence?: unknown })[]) {
        if (typeof holder?.path !== 'string') continue;
        const path = (prefix + 'levels/' + holder.path).toLowerCase();
        const file = files.find((other) => other.path.toLowerCase() === path);
        const level = file ? readObjectMoves(file.data, (game) => LARA_EXTRA[game]!) : null;
        const own = level?.game === gameVersion ? level.moves : null;

        const sequence = Array.isArray(holder.sequence) ? (holder.sequence as Event[]) : [];
        const event = sequence.find((other) => other?.type === 'set_lara_start_anim');
        const start = event ? Number(event.anim) : null;
        if (event && start !== null) {
            const number = startMove(gameVersion, start, own);
            if (number === null) holder.sequence = sequence.filter((other) => other !== event);
            else event.anim = number;
            changed ||= number !== start;
        }

        if (!own || (!(holder.inherit_injections !== false && replaced(flow.injections)) && !replaced(holder.injections))) continue;
        // Most levels have none of their own, and TRX's set is large.
        if ([...byNumber(own)].every(([number, i]) => number !== SCENE && number !== start && ORIGINAL_SPECIAL_PRINTS[gameVersion]!.has(movePrint(own[i]!)))) continue;
        const trx = await trxMoves(gameVersion);
        if (!trx) return [];
        const { moves, taken } = mergeSpecialMoves(gameVersion, own, trx.moves, start);
        if (taken.length === 0) continue;
        // Levels that bring the same moves share one file.
        const key = taken.map((place) => `${place}:${movePrint(moves[place]!)}`).join();
        let name = made.get(key);
        if (name === undefined) {
            name = `lara_extra_${path.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]/g, '_')}.bin`;
            made.set(key, name);
            files.push({ path: `${prefix}injections/${name}`, data: writeMoves(trx, moves) });
        }
        holder.injections = [...(Array.isArray(holder.injections) ? holder.injections : []), name];
        names.push(holder.path);
        changed = true;
    }
    if (changed) flowFile.data = encoder.encode(JSON.stringify(flow, null, 4));
    return names.length === 0 ? [] : [`Kept the special moves the builder gave Lara in ${names.join(', ')}.`];
}
