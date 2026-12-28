// Lara's moves as a level's builder made them.
//
// Lara's animations sit in every level, and some builders changed them: a
// longer push of a button, another backflip, another way to stand. TRX's
// injections/lara_animations.bin replaces the whole set with TRX's own, which
// adds moves the original games do not have (sprinting, crawling, monkey bars
// and so on in Tomb Raider II, ledge jumps, controlled drops and so on in both), so
// the builder's are lost.
//
// This merges the two. It takes TRX's set and puts the moves the builder
// changed in their places, with their own length, pace, sounds and jumps, and
// keeps everything TRX adds. What the builder left as the original has it
// stays as TRX has it. TRX changed a few of the original's moves itself, for its
// additions to join them; these stay TRX's.

import { unzlibSync, zlibSync } from 'fflate';
import { madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { ORIGINAL_PRINTS } from './laramoves.generated.ts';
import type { MappedFile } from './types.ts';

/** A link from one animation to another: what Lara wants, in which frames, and where she lands. Frames count from the start of their animation. */
type Range = { from: number; to: number; move: number; frame: number };
type Change = { goal: number; ranges: Range[] };

/** One animation, with everything counted from its own start, so that it can move into another set. */
export type Move = {
    /** Frames from one picture to the next. */
    rate: number;
    /** Its last frame. */
    last: number;
    state: number;
    /** Speed and acceleration, forwards and sideways: 16.16 fixed point. */
    pace: [number, number, number, number];
    next: number;
    nextFrame: number;
    changes: Change[];
    /** Its commands: the kind, then its values, a frame counted from the start of the animation. */
    commands: number[][];
    /** Bounds, offset, and three 16-bit turns of each of the 15 joints: 55 words a picture. */
    pictures: Int16Array[];
};

const JOINTS = 15;
const PICTURE_WORDS = 10 + JOINTS * 3;

/** How many animations Lara has in the original game. */
export const ORIGINAL_MOVES: Record<number, number> = { 2: 218, 3: 313 };

/** Moves TRX changed itself, so that those it adds join them. They stay TRX's. */
const TRX_MOVES: Record<number, Set<number>> = {
    2: new Set([42, 50, 51, 122, 123, 172, 183, 203, 205, 207, 209, 210, 211, 212, 213, 217]),
    3: new Set([42, 50, 51, 122, 123, 148, 183, 191, 203, 205, 207, 209, 210, 211, 212, 213, 216, 220, 231, 257, 273, 274, 297, 299, 300]),
};

/** Links TRX changed itself, as "animation:goal". They stay TRX's too. */
const TRX_LINKS: Record<number, Set<string>> = {
    2: new Set(['0:3', '77:9', '77:11', '86:18']),
    3: new Set(['0:3', '70:1', '77:9', '77:11', '86:18']),
};

/** How many values follow each kind of animation command. */
const COMMAND_VALUES: Record<number, number> = { 1: 3, 2: 2, 3: 0, 4: 0, 5: 2, 6: 2 };

class Reader {
    at = 0;
    readonly view: DataView;

    constructor(data: Uint8Array, at = 0) {
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        this.at = at;
    }

    skip(n: number): void {
        if (n < 0 || this.at + n > this.view.byteLength) throw new Error('the file ends early');
        this.at += n;
    }

    u16(): number {
        this.skip(2);
        return this.view.getUint16(this.at - 2, true);
    }

    s16(): number {
        this.skip(2);
        return this.view.getInt16(this.at - 2, true);
    }

    s32(): number {
        this.skip(4);
        return this.view.getInt32(this.at - 4, true);
    }

    /** A 32-bit count, then that many records of a size: where they start. */
    records(size: number): { count: number; at: number } {
        const count = this.s32();
        const at = this.at;
        this.skip(count * size);
        return { count, at };
    }
}

/** Where the parts of a set of animations sit, and how its records are laid out. */
type Tables = {
    view: DataView;
    moves: number;
    changes: number;
    ranges: number;
    commands: number;
    /** Size of an animation's record: 32 in the levels, 40 in TRX's files, with sideways speed. */
    record: 32 | 40;
    /** The first of Lara's animations. */
    first: number;
    count: number;
};

/** Reads one animation, all but its pictures. */
function readMove(tables: Tables, index: number): Omit<Move, 'pictures'> {
    const { view } = tables;
    const at = tables.moves + (tables.first + index) * tables.record;
    const tail = at + tables.record - 16;
    const s16 = (offset: number) => view.getInt16(offset, true);
    const base = s16(tail);
    const baseOf = (move: number) => s16(tables.moves + (tables.first + move) * tables.record + tables.record - 16);
    const link = (move: number, frame: number) => {
        const own = move - tables.first;
        return own >= 0 && own < tables.count ? { move: own, frame: frame - baseOf(own) } : { move: -1, frame: 0 };
    };
    const changes: Change[] = [];
    for (let i = 0; i < s16(tail + 8); i++) {
        const change = tables.changes + (s16(tail + 10) + i) * 6;
        const ranges: Range[] = [];
        for (let j = 0; j < s16(change + 2); j++) {
            const range = tables.ranges + (s16(change + 4) + j) * 8;
            ranges.push({ from: s16(range) - base, to: s16(range + 2) - base, ...link(s16(range + 4), s16(range + 6)) });
        }
        changes.push({ goal: s16(change), ranges });
    }
    const commands: number[][] = [];
    let command = tables.commands + s16(tail + 14) * 2;
    for (let i = 0; i < s16(tail + 12); i++) {
        const kind = s16(command);
        const values = COMMAND_VALUES[kind];
        if (values === undefined) break;
        const words = Array.from({ length: values }, (_, j) => s16(command + 2 + j * 2));
        if (kind === 5 || kind === 6) words[0]! -= base;
        commands.push([kind, ...words]);
        command += 2 + values * 2;
    }
    const next = link(s16(tail + 4), s16(tail + 6));
    const s32 = (offset: number) => view.getInt32(offset, true);
    return {
        rate: Math.max(1, view.getUint8(at + 4)),
        last: s16(tail + 2) - base,
        state: view.getUint16(at + 6, true),
        pace: [s32(at + 8), s32(at + 12), tables.record === 40 ? s32(at + 16) : 0, tables.record === 40 ? s32(at + 20) : 0],
        next: next.move,
        nextFrame: next.frame,
        changes,
        commands,
    };
}

/** The animations of one of a Tomb Raider II or III level's objects that has Lara's joints, or null where the level has none or cannot be read. */
export function readObjectMoves(data: Uint8Array, objectOf: (game: 2 | 3) => number): { game: 2 | 3; moves: Move[] } | null {
    try {
        const reader = new Reader(data);
        const version = reader.s32() >>> 0;
        const game = version === 45 ? 2 : version === 0xff180038 || version === 0xff080038 ? 3 : null;
        if (game === null) return null;
        reader.skip(1792);
        reader.records(65536 * 3);
        reader.skip(4);
        for (let rooms = reader.u16(); rooms > 0; rooms--) {
            reader.skip(16);
            reader.records(2);
            reader.skip(reader.u16() * 32);
            const sizeZ = reader.u16();
            const sizeX = reader.u16();
            reader.skip(sizeZ * sizeX * 8);
            reader.skip(game === 2 ? 6 : 4);
            reader.skip(reader.u16() * 24);
            reader.skip(reader.u16() * 20);
            reader.skip(game === 2 ? 4 : 7);
        }
        reader.records(2); // floor data
        reader.records(2); // meshes
        reader.records(4);
        const all = reader.records(32);
        const changes = reader.records(6).at;
        const ranges = reader.records(8).at;
        const commands = reader.records(2).at;
        reader.records(4); // bones
        const frames = reader.records(2);
        const objects = reader.records(18);
        const view = reader.view;
        let first = -1;
        const starts: number[] = [];
        for (let i = 0; i < objects.count; i++) {
            const start = view.getInt16(objects.at + i * 18 + 16, true);
            starts.push(start);
            if (view.getInt32(objects.at + i * 18, true) === objectOf(game)) first = start;
        }
        if (first < 0) return null;
        const end = Math.min(all.count, ...starts.filter((start) => start > first));
        const count = end - first;
        const tables: Tables = { view, moves: all.at, changes, ranges, commands, record: 32, first, count };
        const moves: Move[] = [];
        for (let i = 0; i < count; i++) {
            const at = all.at + (first + i) * 32;
            const move = readMove(tables, i);
            const pictures: Int16Array[] = [];
            // One more picture where the last frame falls between two.
            const wanted = Math.floor(Math.max(0, move.last) / move.rate) + 1 + (move.last % move.rate > 0 ? 1 : 0);
            const size = view.getUint8(at + 5) * 2;
            let from = frames.at + view.getUint32(at, true);
            const stop = frames.at + frames.count * 2;
            for (let j = 0; j < wanted && from + 20 <= stop; j++) {
                const picture = new Int16Array(PICTURE_WORDS);
                let word = from;
                const take = () => {
                    word += 2;
                    return word <= stop ? view.getUint16(word - 2, true) : 0;
                };
                for (let k = 0; k < 9; k++) picture[k] = take();
                picture[9] = JOINTS;
                for (let k = 0; k < JOINTS; k++) {
                    const turn = take();
                    const angles = [0, 0, 0];
                    if (turn >> 14 === 0) {
                        const both = turn * 65536 + take();
                        angles[0] = (both >>> 20) & 1023;
                        angles[1] = (both >>> 10) & 1023;
                        angles[2] = both & 1023;
                    } else {
                        angles[(turn >> 14) - 1] = turn & 1023;
                    }
                    for (let axis = 0; axis < 3; axis++) picture[10 + k * 3 + axis] = angles[axis]! << 6;
                }
                pictures.push(picture);
                from = size > 0 ? from + size : word;
            }
            if (pictures.length === 0) return null;
            moves.push({ ...move, pictures });
        }
        return { game, moves };
    } catch {
        return null;
    }
}

/** Lara's own animations in a Tomb Raider II or III level, or null where they are not the original's in number. */
export function readLevelMoves(data: Uint8Array): { game: 2 | 3; moves: Move[] } | null {
    const level = readObjectMoves(data, () => 0);
    return level && level.moves.length >= ORIGINAL_MOVES[level.game]! ? level : null;
}

const MAGIC_TRXI = 0x49585254;
const ANIMATION_DATA = 3;
const OBJECT_DATA = 4;
const BLOCK = { changes: 7, ranges: 8, commands: 9, frames: 11, moves: 12 } as const;

/** TRX's lara_animations.bin: its head, the tests before its parts, its animations, and Lara's record. */
export type TrxMoves = { head: Uint8Array; tests: Uint8Array; moves: Move[]; object: Uint8Array };

/** Reads TRX's own set for Lara, or null where the file is not laid out as this expects. */
export function readTrxMoves(data: Uint8Array): TrxMoves | null {
    try {
        const outer = new DataView(data.buffer, data.byteOffset, data.byteLength);
        if (outer.getUint32(0, true) !== MAGIC_TRXI) return null;
        const payload = unzlibSync(data.subarray(20, 20 + outer.getInt32(16, true)));
        const reader = new Reader(payload);
        for (let tests = reader.s32(); tests > 0; tests--) {
            reader.skip(8);
            reader.skip(reader.s32());
        }
        const tests = payload.slice(0, reader.at);
        const blocks = new Map<number, { count: number; at: number }>();
        let object: Uint8Array | null = null;
        for (let chunks = reader.s32(); chunks > 0; chunks--) {
            const type = reader.s32();
            reader.skip(4);
            const count = reader.s32();
            const size = reader.s32();
            const from = reader.at;
            if (type === ANIMATION_DATA) {
                for (let i = 0; i < count; i++) {
                    const block = reader.s32();
                    const records = reader.s32();
                    const bytes = reader.s32();
                    blocks.set(block, { count: records, at: reader.at });
                    reader.skip(bytes);
                }
            } else if (type === OBJECT_DATA) {
                object = payload.slice(from, from + size);
            }
            reader.at = from;
            reader.skip(size);
        }
        const [changes, ranges, commands, frames, all] = [BLOCK.changes, BLOCK.ranges, BLOCK.commands, BLOCK.frames, BLOCK.moves].map((block) => blocks.get(block));
        if (!object || !changes || !ranges || !commands || !frames || !all) return null;
        const view = reader.view;
        const tables: Tables = { view, moves: all.at, changes: changes.at, ranges: ranges.at, commands: commands.at, record: 40, first: 0, count: all.count };
        const moves: Move[] = [];
        for (let i = 0; i < all.count; i++) {
            const from = view.getUint32(all.at + i * 40, true);
            const to = i + 1 < all.count ? view.getUint32(all.at + (i + 1) * 40, true) : frames.count;
            const pictures: Int16Array[] = [];
            for (let j = from; j < to; j++) {
                const at = frames.at + j * PICTURE_WORDS * 2;
                pictures.push(Int16Array.from({ length: PICTURE_WORDS }, (_, k) => view.getInt16(at + k * 2, true)));
            }
            if (pictures.length === 0 || pictures[0]![9] !== JOINTS) return null;
            moves.push({ ...readMove(tables, i), pictures });
        }
        return { head: data.slice(0, 20), tests, moves, object };
    } catch {
        return null;
    }
}

/** An injection with these animations for Lara, to come after TRX's own: only what has changed hands, so none of its sounds. */
export function writeMoves(trx: TrxMoves, moves: readonly Move[]): Uint8Array {
    const words = (values: number[]) => {
        const out = new Uint8Array(values.length * 2);
        const view = new DataView(out.buffer);
        values.forEach((value, i) => view.setInt16(i * 2, value, true));
        return out;
    };
    const starts: number[] = [];
    let start = 0;
    for (const move of moves) {
        starts.push(start);
        start += move.last + 1;
    }
    const at = (move: number, frame: number) => (move >= 0 ? [move, starts[move]! + frame] : [0, 0]);
    const changes: number[] = [];
    const ranges: number[] = [];
    const commands: number[] = [];
    const records = new Uint8Array(moves.length * 40);
    const view = new DataView(records.buffer);
    let pictures = 0;
    moves.forEach((move, i) => {
        const from = i * 40;
        const base = starts[i]!;
        view.setUint32(from, pictures, true);
        pictures += move.pictures.length;
        view.setUint8(from + 4, move.rate);
        view.setUint16(from + 6, move.state, true);
        move.pace.forEach((value, j) => view.setInt32(from + 8 + j * 4, value, true));
        const tail = [base, base + move.last, ...at(move.next, move.nextFrame), move.changes.length, changes.length / 3, move.commands.length, commands.length];
        tail.forEach((value, j) => view.setInt16(from + 24 + j * 2, value, true));
        for (const change of move.changes) {
            changes.push(change.goal, change.ranges.length, ranges.length / 4);
            for (const range of change.ranges) ranges.push(base + range.from, base + range.to, ...at(range.move, range.frame));
        }
        for (const [kind, ...values] of move.commands) commands.push(kind!, ...values.map((value, j) => (j === 0 && (kind === 5 || kind === 6) ? value + base : value)));
    });
    const frames = new Uint8Array(pictures * PICTURE_WORDS * 2);
    let to = 0;
    for (const move of moves) {
        for (const picture of move.pictures) {
            frames.set(new Uint8Array(picture.buffer, picture.byteOffset, picture.byteLength), to);
            to += PICTURE_WORDS * 2;
        }
    }

    const parts: Uint8Array[] = [trx.tests];
    const int = (...values: number[]) => {
        const out = new Uint8Array(values.length * 4);
        const intView = new DataView(out.buffer);
        values.forEach((value, i) => intView.setInt32(i * 4, value, true));
        parts.push(out);
    };
    const blocks: [number, number, Uint8Array][] = [
        [BLOCK.changes, changes.length / 3, words(changes)],
        [BLOCK.ranges, ranges.length / 4, words(ranges)],
        [BLOCK.commands, commands.length, words(commands)],
        [BLOCK.frames, pictures, frames],
        [BLOCK.moves, moves.length, records],
    ];
    int(2, ANIMATION_DATA, 1, blocks.length, blocks.reduce((sum, block) => sum + 12 + block[2].length, 0));
    for (const [type, count, data] of blocks) {
        int(type, count, data.length);
        parts.push(data);
    }
    int(OBJECT_DATA, 1, 1, trx.object.length);
    parts.push(trx.object);
    const payload = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let end = 0;
    for (const part of parts) {
        payload.set(part, end);
        end += part.length;
    }
    const compressed = zlibSync(payload, { level: 9 });
    const out = new Uint8Array(20 + compressed.length);
    out.set(trx.head);
    const head = new DataView(out.buffer);
    head.setInt32(12, payload.length, true);
    head.setInt32(16, compressed.length, true);
    out.set(compressed, 20);
    return out;
}

type Matrix = number[];

/** The turn of each joint of a picture as a matrix, as the games apply it: y, then x, then z. */
function joints(picture: Int16Array): Matrix[] {
    return Array.from({ length: JOINTS }, (_, joint) => {
        const [x, y, z] = [0, 1, 2].map((axis) => ((picture[10 + joint * 3 + axis]! & 0xffff) / 32768) * Math.PI) as [number, number, number];
        const [a, b, c, d, e, f] = [Math.sin(x), Math.cos(x), Math.sin(y), Math.cos(y), Math.sin(z), Math.cos(z)];
        return [d * f + c * a * e, -d * e + c * a * f, c * b, b * e, b * f, -a, -c * f + d * a * e, c * e + d * a * f, d * b];
    });
}

/** The angle between two turns, in degrees. */
function between(a: Matrix, b: Matrix): number {
    let trace = 0;
    for (let i = 0; i < 9; i++) trace += a[i]! * b[i]!;
    return (Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180) / Math.PI;
}

/** The pose at a frame: between two pictures, partly the one and partly the other. */
function pose(move: Move, turns: Matrix[][], frame: number): { height: number; turns: Matrix[] } {
    const at = Math.min(turns.length - 1, Math.max(0, frame / move.rate));
    const before = Math.floor(at);
    const part = at - before;
    const height = (i: number) => move.pictures[i]![7]!;
    if (part < 0.01 || before + 1 >= turns.length) return { height: height(before), turns: turns[before]! };
    return {
        height: height(before) * (1 - part) + height(before + 1) * part,
        turns: turns[before]!.map((turn, joint) => straighten(turn.map((value, i) => value * (1 - part) + turns[before + 1]![joint]![i]! * part))),
    };
}

/** Makes a turn of a mixture of two. */
function straighten(m: Matrix): Matrix {
    const size = Math.hypot(m[0]!, m[3]!, m[6]!) || 1;
    const x = [m[0]! / size, m[3]! / size, m[6]! / size];
    const along = x[0]! * m[1]! + x[1]! * m[4]! + x[2]! * m[7]!;
    const y = [m[1]! - along * x[0]!, m[4]! - along * x[1]!, m[7]! - along * x[2]!];
    const height = Math.hypot(...y) || 1;
    const [u, v, w] = y.map((value) => value / height) as [number, number, number];
    return [x[0]!, u, x[1]! * w - x[2]! * v, x[1]!, v, x[2]! * u - x[0]! * w, x[2]!, w, x[0]! * v - x[1]! * u];
}

/**
 * Whether two animations look the same. Tools store a move with more or fewer
 * pictures than the original, or round its turns, so this compares Lara's
 * poses at the same moments rather than the data.
 */
export function looksSame(a: Move, b: Move): boolean {
    if (Math.abs(a.last - b.last) >= 3 && Math.abs(a.last - b.last) > b.last * 0.1) return false;
    const [ours, theirs] = [a.pictures.map(joints), b.pictures.map(joints)];
    const steps = Math.min(24, Math.max(1, a.last));
    const each = new Array<number>(JOINTS).fill(0);
    for (let i = 0; i <= steps; i++) {
        const [one, other] = [pose(a, ours, (a.last * i) / steps), pose(b, theirs, (b.last * i) / steps)];
        if (Math.abs(one.height - other.height) > 60) return false;
        const apart = one.turns.map((turn, joint) => between(turn, other.turns[joint]!));
        if (apart.reduce((sum, angle) => sum + angle, 0) / JOINTS > 12) return false;
        apart.forEach((angle, joint) => (each[joint]! += angle / (steps + 1)));
    }
    return Math.max(...each) <= 30;
}

/** Commands that move Lara: a step from one place to another, and the speeds of a jump. */
const shifts = (move: Move) => move.commands.filter(([kind]) => kind === 1 || kind === 2);

/** Whether two animations move Lara the same way. Tools round, so a unit or two does not count. */
export function sameWay(a: Move, b: Move): boolean {
    const [ours, theirs] = [shifts(a), shifts(b)];
    return [0, 1].every((i) => Math.abs(a.pace[i]! - b.pace[i]!) < 6554)
        && ours.length === theirs.length
        && ours.every((shift, i) => shift[0] === theirs[i]![0] && shift.every((value, j) => Math.abs(value - theirs[i]![j]!) <= 2));
}

const sameRanges = (a: Range[], b: Range[]) => JSON.stringify(a) === JSON.stringify(b);

/** The frame of another version of a move that shows the same part of it. */
function samePart(frame: number, last: number, newLast: number): number {
    if (last === newLast || frame <= 0) return frame;
    return frame >= last ? Math.round(frame - last + newLast) : Math.round((frame * newLast) / last);
}

/**
 * TRX's animations with the builder's in their places, and which those are.
 * `wanted` narrows down the moves to look at; the others stay TRX's, with their links.
 */
export function mergeMoves(game: 2 | 3, own: readonly Move[], trx: readonly Move[], wanted: (move: number) => boolean = () => true): { moves: Move[]; taken: number[] } {
    const count = ORIGINAL_MOVES[game]!;
    const mayTake = (i: number) => i < count && !TRX_MOVES[game]!.has(i) && wanted(i);
    const taken = new Set<number>();
    for (let i = 0; i < count; i++) {
        if (mayTake(i) && (!sameWay(own[i]!, trx[i]!) || !looksSame(own[i]!, trx[i]!))) taken.add(i);
    }
    const version = (i: number) => (taken.has(i) ? own[i]! : trx[i]!);
    /** How often a loop of the builder's goes round while TRX's goes round once: a run may hold two rounds of steps. */
    const rounds = (i: number) => {
        if (!taken.has(i) || own[i]!.next !== i || trx[i]!.next !== i) return 1;
        const times = (own[i]!.last + 1) / (trx[i]!.last + 1);
        return Number.isInteger(times) ? times : 1;
    };
    /** Where a frame of a set's move is in the move as it is now. */
    const now = (set: readonly Move[], i: number, frame: number) => samePart(frame, set[i]!.last, set === own ? version(i).last : (version(i).last + 1) / rounds(i) - 1);
    /** Where Lara lands in a move. Some tools send her past the end of a move of a single picture, where no key counts. */
    const landing = (set: readonly Move[], i: number, frame: number) => (i < 0 || (set === trx && !taken.has(i)) ? frame : Math.min(now(set, i, frame), version(i).last));
    /** A set's ways to other moves, opening and landing at the same parts of the moves as they are now. */
    const ranges = (set: readonly Move[], i: number, list: readonly Range[]): Range[] =>
        Array.from({ length: set === own ? 1 : rounds(i) }, (_, round) => {
            const start = (round * (version(i).last + 1)) / rounds(i);
            return list.map(({ from, to, move, frame }) => ({ from: start + now(set, i, from), to: start + now(set, i, to), move, frame: landing(set, move, frame) }));
        }).flat();
    const moves = trx.map((theirs, i): Move => {
        const nextOf = (set: readonly Move[]) => {
            const { next, nextFrame } = set[i]!;
            return { next, nextFrame: landing(set, next, nextFrame) };
        };
        const changesOf = (change: Change) => ({ goal: change.goal, ranges: ranges(trx, i, change.ranges) });
        if (!mayTake(i)) return { ...theirs, ...nextOf(trx), changes: theirs.changes.map(changesOf) };
        const mine = own[i]!;
        const linked = (link: number) => link >= 0 && link < count;
        return {
            ...theirs,
            ...(taken.has(i) ? { rate: mine.rate, last: mine.last, pace: [mine.pace[0], mine.pace[1], theirs.pace[2], theirs.pace[3]], commands: mine.commands, pictures: mine.pictures } : {}),
            // Back into itself, a frame of the builder's counts even where TRX's set has the same number: it is another part of a longer move.
            ...nextOf(linked(mine.next) && (mine.next !== theirs.next || mine.nextFrame !== theirs.nextFrame || (mine.next === i && taken.has(i))) ? own : trx),
            changes: theirs.changes.flatMap((change, j) => {
                // A move may name a goal more than once, each time with other frames.
                const [ours, others] = [mine, theirs].map((set) => set.changes.filter((other) => other.goal === change.goal).flatMap((other) => other.ranges)) as [Range[], Range[]];
                const keep = ours.length === 0 || TRX_LINKS[game]!.has(`${i}:${change.goal}`) || !ours.every((one) => linked(one.move)) || sameRanges(ours, others);
                if (keep) return [changesOf(change)];
                return theirs.changes.findIndex((other) => other.goal === change.goal) === j ? [{ goal: change.goal, ranges: ranges(own, i, ours) }] : [];
            }),
        } as Move;
    });
    return { moves, taken: [...taken] };
}

/** Moves TRX adds for things only The Last Revelation has, such as ropes and poles: no level of the original II or III comes to them. */
const usable = (move: number) => move < 358 || move >= 467;

/** Ways from move to move that TRX's program takes by itself, not by the animations: from reaching to swinging, and from standing to letting herself down. */
const PROGRAM_WAYS: Record<number, [number, number][]> = {
    2: [[95, 96], [95, 150], [95, 305], [11, 220], [103, 220]],
    3: [[95, 96], [95, 150], [95, 330], [11, 315], [103, 315]],
};

/** How far apart two pictures are: the angle over all joints in degrees, and the height. */
type Apart = { angle: number; height: number };

const turned = new WeakMap<Int16Array, Matrix[]>();

function apart(a: Int16Array, b: Int16Array): Apart {
    const [one, other] = [a, b].map((picture) => {
        const known = turned.get(picture) ?? joints(picture);
        turned.set(picture, known);
        return known;
    }) as [Matrix[], Matrix[]];
    return { angle: one.reduce((sum, turn, joint) => sum + between(turn, other[joint]!), 0) / JOINTS, height: Math.abs(a[7]! - b[7]!) };
}

const pictureAt = (move: Move, frame: number) => move.pictures[Math.min(move.pictures.length - 1, Math.max(0, Math.round(frame / move.rate)))]!;

/** The ways out of a move in a set, by name. */
function waysOf(game: 2 | 3, set: readonly Move[], i: number): Map<string, Range> {
    const { changes, next, nextFrame, last } = set[i]!;
    const ways = new Map<string, Range>([[`next:${next}`, { from: last, to: last, move: next, frame: nextFrame }]]);
    for (const { goal, ranges } of changes) ranges.forEach((range, j) => ways.set(`${goal}.${j}:${range.move}`, range));
    for (const [from, to] of PROGRAM_WAYS[game]!) if (from === i) ways.set(`program:${to}`, { from: 0, to: last, move: to, frame: 0 });
    return ways;
}

/**
 * How much worse Lara jumps from pose to pose where a move meets others in a
 * set than on the same ways in TRX's set or in the builder's, by the other move.
 */
function jolts(game: 2 | 3, own: readonly Move[], trx: readonly Move[], moves: readonly Move[], meets: readonly number[], move: number): Map<number, number> {
    const worst = new Map<number, number>();
    for (const i of [move, ...meets]) {
        if (!usable(i)) continue;
        const before = [trx, own].filter((set) => set[i]).map((set) => ({ set, ways: waysOf(game, set, i) }));
        for (const [name, way] of waysOf(game, moves, i)) {
            if (way.move < 0 || !usable(way.move) || (i !== move && way.move !== move)) continue;
            const jump = (set: readonly Move[], { from, to, move: end, frame }: Range, part: number) => {
                const first = Math.max(0, from);
                return apart(pictureAt(set[i]!, first + (Math.max(first, Math.min(to, set[i]!.last)) - first) * part), pictureAt(set[end]!, frame));
            };
            for (const part of [0, 1 / 3, 2 / 3, 1]) {
                const now = jump(moves, way, part);
                const worse = before.flatMap(({ set, ways }) => {
                    const same = ways.get(name);
                    if (!same || !set[same.move]) return [];
                    const { angle, height } = jump(set, same, part);
                    return [Math.max(0, now.angle - angle - 8) + Math.max(0, now.height - height - 40) / 5];
                });
                if (worse.length === 0) continue;
                const other = i === move ? way.move : i;
                worst.set(other, Math.max(worst.get(other) ?? 0, Math.min(...worse)));
            }
        }
    }
    return worst;
}

/**
 * A builder's whole set in TRX's. All of it comes in but the moves that would
 * do harm: those a tool had cut down to a picture, those that shift Lara by
 * another distance or make her jump higher or lower, those whose place the builder
 * used for something else, and those that do not join TRX's own moves around
 * them. These stay TRX's.
 *
 * Moves that lead into each other stay or go together, so the last rule is one
 * question for all of them: a cut through the moves, the builder's on one side
 * and TRX's on the other, that costs the least. It costs what is lost by every
 * move left out, and how far Lara jumps between moves on different sides.
 */
export function mergeSet(game: 2 | 3, own: readonly Move[], trx: readonly Move[]): { moves: Move[]; taken: number[] } {
    const changed = mergeMoves(game, own, trx).taken;
    const harmless = changed.filter((move) => {
        const [mine, theirs] = [own[move]!, trx[move]!];
        const [ours, others] = [shifts(mine), shifts(theirs)];
        const near = ours.length === others.length && ours.every((shift, i) => shift.every((value, j) => (shift[0] === 1 ? Math.abs(value - others[i]![j]!) <= 10 : value === others[i]![j]!) && shift[0] === others[i]![0]));
        return near && mine.state === theirs.state && (mine.last >= 2 || theirs.last <= mine.last);
    });
    const only = (wanted: readonly number[]) => mergeMoves(game, own, trx, (move) => wanted.includes(move)).moves;

    const original = own.slice(0, ORIGINAL_MOVES[game]!);
    const meets = new Map(harmless.map((move) => [move, new Set<number>()]));
    for (const set of [trx, original]) set.forEach((_, i) => waysOf(game, set, i).forEach((way) => way.move !== i && meets.get(way.move)?.add(i)));

    const [BUILDER, TRX] = [-1, -2];
    const room = new Map([BUILDER, TRX, ...harmless].map((node) => [node, new Map<number, number>()]));
    const widen = (from: number, to: number, by: number) => room.get(from)!.set(to, (room.get(from)!.get(to) ?? 0) + by);
    const whole = only(harmless);
    for (const move of harmless) {
        const parts = [0, 0.25, 0.5, 0.75, 1].map((part) => apart(pictureAt(own[move]!, own[move]!.last * part), pictureAt(trx[move]!, trx[move]!.last * part)).angle);
        // What goes round and round is seen for longest.
        widen(BUILDER, move, 5 + (parts.reduce((sum, angle) => sum + angle, 0) / parts.length) * (own[move]!.next === move ? 3 : 1));
        const near = [...meets.get(move)!];
        for (const [other, jolt] of jolts(game, original, trx, only([move]), near, move)) widen(move, room.has(other) && other !== move ? other : TRX, jolt);
        for (const [other, jolt] of jolts(game, original, trx, whole, near, move)) if (room.has(other) && other !== move) widen(move, TRX, jolt / 2);
    }

    // The cheapest cut is where the most that can flow from one side to the other fills every way.
    for (;;) {
        const back = new Map<number, number>([[BUILDER, BUILDER]]);
        for (const node of back.keys()) for (const [to, left] of room.get(node)!) if (left > 1e-6 && !back.has(to)) back.set(to, node);
        if (!back.has(TRX)) return mergeMoves(game, own, trx, (move) => back.has(move) || !changed.includes(move));
        const path: [number, number][] = [];
        for (let node = TRX; node !== BUILDER; node = back.get(node)!) path.push([back.get(node)!, node]);
        const flow = Math.min(...path.map(([from, to]) => room.get(from)!.get(to)!));
        for (const [from, to] of path) {
            widen(from, to, -flow);
            widen(to, from, flow);
        }
    }
}

/** The moves Lara makes on her own, from standing still to standing still or to her end: nothing else has to join them. */
const MOVES_APART = new Set([
    11, 103, // standing
    63, 64, 129, 195, 196, 197, // switches and buttons
    131, 134, // keys and puzzles
    130, 135, 204, 206, // picking up
    25, 124, 132, 133, 138, 139, 145, 149, 155, // deaths
]);

/** Moves of one or two pictures that builders' tools store another way, which nobody sees. */
const UNSEEN = new Set([48, 53, 54]);

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** A short name for all a move is made of, to tell the original's own without comparing it. */
export function movePrint(move: Move): string {
    let hash = 0x811c9dc5;
    const add = (value: number) => {
        hash = Math.imul(hash ^ (value & 0xffff), 0x01000193) >>> 0;
        hash = Math.imul(hash ^ (value >>> 16), 0x01000193) >>> 0;
    };
    [move.rate, move.last, move.pace[0], move.pace[1], ...move.commands.flat()].forEach(add);
    for (const picture of move.pictures) picture.forEach(add);
    return hash.toString(16).padStart(8, '0');
}

/** TRX's own set for a game. Large, so loaded only for a game that needs it. */
async function trxMoves(game: 2 | 3): Promise<TrxMoves | null> {
    const { LARA_ANIMATIONS } = game === 2 ? await import('../templates/base/lara_tr2.ts') : await import('../templates/base/lara_tr3.ts');
    return readTrxMoves(Uint8Array.from(atob(LARA_ANIMATIONS), (c) => c.charCodeAt(0)));
}

export type Holder = { path?: unknown; inherit_injections?: unknown; injections?: unknown };

/**
 * Brings back the moves a builder gave Lara in a level made for the original
 * Tomb Raider II or III: each level with some gets an injection of its own
 * after TRX's, with TRX's animations and the builder's among them.
 */
export async function keepLaraMoves(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): Promise<string[]> {
    if ((gameVersion !== 2 && gameVersion !== 3) || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const flowFile = files.find((file) => file.path === prefix + 'gameflow.json5');
    if (!flowFile) return [];
    let flow: { injections?: unknown; levels?: unknown };
    try {
        flow = parseJSON5(decoder.decode(flowFile.data)) as typeof flow;
    } catch {
        return [];
    }
    const lara = (list: unknown) => Array.isArray(list) && list.includes('lara_animations.bin');
    if (!Array.isArray(flow.levels)) return [];

    const originals = ORIGINAL_PRINTS[gameVersion]!;
    const made = new Map<string, string>();
    const names: string[] = [];
    for (const holder of flow.levels as Holder[]) {
        if (typeof holder?.path !== 'string') continue;
        const inherited = holder.inherit_injections !== false && lara(flow.injections);
        if (!inherited && !lara(holder.injections)) continue;
        const path = (prefix + 'levels/' + holder.path).toLowerCase();
        const file = files.find((other) => other.path.toLowerCase() === path);
        const level = file ? readLevelMoves(file.data) : null;
        if (!level || level.game !== gameVersion) continue;
        if (level.moves.slice(0, ORIGINAL_MOVES[level.game]!).every((move, i) => originals.has(`${i}:${movePrint(move)}`))) continue;
        const trx = await trxMoves(level.game);
        if (!trx) return [];
        // Where the builder changed how she runs, jumps or climbs too, the moves belong together.
        const whole = mergeMoves(level.game, level.moves, trx.moves).taken.some((move) => !MOVES_APART.has(move) && !UNSEEN.has(move));
        const { moves, taken } = whole ? mergeSet(level.game, level.moves, trx.moves) : mergeMoves(level.game, level.moves, trx.moves, (move) => MOVES_APART.has(move));
        if (taken.length === 0) continue;
        // Levels that bring the same moves, and join them the same way, share one file.
        const key = JSON.stringify([taken.map((move) => [move, movePrint(moves[move]!)]), moves.map((move) => [move.next, move.nextFrame, move.changes])]);
        let name = made.get(key);
        if (name === undefined) {
            name = `lara_moves_${path.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]/g, '_')}.bin`;
            made.set(key, name);
            files.push({ path: `${prefix}injections/${name}`, data: writeMoves(trx, moves) });
        }
        holder.injections = [...(Array.isArray(holder.injections) ? holder.injections : []), name];
        names.push(holder.path);
    }
    if (names.length === 0) return [];
    flowFile.data = encoder.encode(JSON.stringify(flow, null, 4));
    return [`Kept the moves the builder gave Lara in ${names.join(', ')}.`];
}
