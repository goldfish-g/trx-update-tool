// Injections that edit a mesh a level has another of.
//
// An injection names the vertices and faces it edits by number, as the mesh
// it was made for has them. TR1X's backpack.bin, for one, moves four vertices
// of Lara's torso. A game flow gives such an injection to all of its levels,
// and a level where Lara wears something else can have a torso without them.
// Engines before TRX 1.10 then wrote past the end of the mesh, which nobody
// saw; TRX since stops the game ("Invalid mesh vertex edit"). So a level gets
// a copy of the injection without the edits its meshes have no place for.
// The others stay, as they applied on the engine the game was made for too.

import { unzlibSync, zlibSync } from 'fflate';
import { parseJSON5 } from './json5.ts';
import { meshData, readLevelObjects, type LevelObjects } from './level.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

const isObject = (value: unknown): value is AnyObj => value !== null && typeof value === 'object' && !Array.isArray(value);
const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

// TRX's injection format (src/trx/game/inject/enum.h).
const MAGIC_TRXJ = 0x4a585254;
const MAGIC_TRXI = 0x49585254;
const HEADER = 20;
/** What a TRXI file's blocks are laid out as. */
const NEWEST_VERSION = 12;
const IDT_OBJECTS = 13;
const IDT_MESH_EDITS = 19;
const IDT_STATIC_OBJECTS = 29;
const OBJ_TYPE_OBJECT = 0;
const OBJ_TYPE_STATIC3D = 2;

/** How many vertices a mesh has, and faces of each type an edit can name. */
type MeshSize = { vertices: number; faces: number[] };
/** The size of a mesh; 'outside' if the object has fewer meshes; null if the level leaves it open. */
type MeshLookup = (type: number, id: number, mesh: number) => MeshSize | 'outside' | null;

class Cursor {
    at = 0;
    readonly data: Uint8Array;
    readonly view: DataView;

    constructor(data: Uint8Array) {
        this.data = data;
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    s16(): number {
        this.at += 2;
        return this.view.getInt16(this.at - 2, true);
    }

    s32(): number {
        this.at += 4;
        return this.view.getInt32(this.at - 4, true);
    }

    skip(n: number): void {
        this.at += n;
    }

    /** The object an edit names. */
    object(version: number): { type: number; id: number } {
        const type = this.s32();
        const id = this.s32();
        if (type === OBJ_TYPE_OBJECT && version < 5) this.at += 16;
        return { type, id };
    }
}

function join(parts: (Uint8Array | number)[]): Uint8Array {
    const size = parts.reduce((sum: number, part) => sum + (typeof part === 'number' ? 4 : part.length), 0);
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    let at = 0;
    for (const part of parts) {
        if (typeof part === 'number') {
            view.setInt32(at, part, true);
            at += 4;
        } else {
            out.set(part, at);
            at += part.length;
        }
    }
    return out;
}

/** The mesh edits the meshes have a place for, and how many they do not. */
function fittingEdits(block: Uint8Array, count: number, version: number, meshOf: MeshLookup): { block: Uint8Array; count: number; left: number } {
    const cursor = new Cursor(block);
    const kept: Uint8Array[] = [];
    let left = 0;
    for (let i = 0; i < count; i++) {
        const start = cursor.at;
        const target = cursor.object(version);
        const mesh = meshOf(target.type, target.id, cursor.s16());
        const size = mesh === 'outside' ? null : mesh;
        cursor.at += 10; // centre, radius
        const parts: (Uint8Array | number)[] = [block.subarray(start, cursor.at)];

        /** Reads a list of edits, keeping what `read` returns of each. */
        const list = (read: (from: number) => Uint8Array | null): void => {
            const entries: Uint8Array[] = [];
            for (let n = cursor.s32(); n > 0; n--) {
                const entry = read(cursor.at);
                if (entry) entries.push(entry);
                else left++;
            }
            parts.push(entries.length, ...entries);
        };
        const inside = (n: number, count: number | undefined): boolean => n >= 0 && (count === undefined || n < count);

        // Faces that take the texture of another.
        list((from) => {
            const source = cursor.object(version);
            const sourceMesh = cursor.s16();
            const type = cursor.s32();
            const face = cursor.s16();
            const until = cursor.at;
            const targets: Uint8Array[] = [];
            for (let n = cursor.s32(); n > 0; n--) {
                const at = cursor.at;
                if (!size || inside(cursor.s16(), size.faces[type])) targets.push(block.subarray(at, at + 2));
                cursor.at = at + 2;
            }
            const all = cursor.at === until + 4 + targets.length * 2;
            if (!all && targets.length === 0) return null;
            if (sourceMesh >= 0) { // else a colour of the injection's own
                const other = meshOf(source.type, source.id, sourceMesh);
                if (other === 'outside' || (other !== null && !inside(face, other.faces[type]))) return null;
            }
            if (!all) left++;
            return join([block.subarray(from, until), targets.length, ...targets]);
        });
        // Vertices that move.
        list((from) => {
            const vertex = cursor.s16();
            cursor.at += 6;
            return !size || inside(vertex, size.vertices) ? block.subarray(from, cursor.at) : null;
        });
        // Faces that shine.
        if (version >= 9) {
            list((from) => {
                const type = cursor.s32();
                const face = cursor.s16();
                cursor.at += 3;
                return !size || inside(face, size.faces[type]) ? block.subarray(from, cursor.at) : null;
            });
        }
        if (mesh === 'outside') left++;
        else kept.push(join(parts));
    }
    if (cursor.at !== block.length) throw new Error('mesh edits of another layout');
    return { block: join(kept), count: kept.length, left };
}

type Injection = {
    /** The objects it brings meshes of its own for, as "type:id". */
    brings: Set<string>;
    editsMeshes: boolean;
    /** The file with only the mesh edits that fit; null if all of them do. */
    fit: (meshOf: MeshLookup) => { data: Uint8Array; left: number } | null;
};

function readInjection(data: Uint8Array): Injection | null {
    try {
        const head = new Cursor(data);
        const magic = head.s32();
        if (magic !== MAGIC_TRXJ && magic !== MAGIC_TRXI) return null;
        const trxi = magic === MAGIC_TRXI;
        const version = trxi ? NEWEST_VERSION : head.s32();
        const payload = unzlibSync(data.subarray(HEADER, HEADER + head.view.getInt32(16, true)));

        const cursor = new Cursor(payload);
        const tests = cursor.s32();
        if (trxi) {
            for (let i = 0; i < tests; i++) {
                cursor.at += 8; // type, version
                cursor.skip(cursor.s32());
            }
        } else {
            cursor.skip(cursor.s32());
        }
        cursor.at += 4; // chunk count
        const chunksAt = cursor.at;

        const brings = new Set<string>();
        type Chunk = { head: Uint8Array; blocks: { type: number; count: number; data: Uint8Array }[] };
        const chunks: Chunk[] = [];
        while (cursor.at < payload.length) {
            const chunk: Chunk = { head: payload.subarray(cursor.at, cursor.at + (trxi ? 8 : 4)), blocks: [] };
            cursor.at += chunk.head.length;
            const blocks = cursor.s32();
            cursor.at += 4; // size
            for (let i = 0; i < blocks; i++) {
                const type = cursor.s32();
                const count = cursor.s32();
                const size = cursor.s32();
                const start = cursor.at;
                chunk.blocks.push({ type, count, data: payload.subarray(start, start + size) });
                for (let n = 0; n < count && type === IDT_OBJECTS; n++) {
                    const object = cursor.object(version);
                    if (cursor.s16() !== 0) brings.add(`${object.type}:${object.id}`);
                    cursor.at += 12;
                }
                for (let n = 0; n < count && type === IDT_STATIC_OBJECTS; n++) {
                    brings.add(`${OBJ_TYPE_STATIC3D}:${cursor.s32()}`);
                    cursor.at += 28;
                }
                cursor.at = start + size;
            }
            chunks.push(chunk);
        }

        const fit = (meshOf: MeshLookup): { data: Uint8Array; left: number } | null => {
            let left = 0;
            const parts: (Uint8Array | number)[] = [payload.subarray(0, chunksAt)];
            for (const chunk of chunks) {
                const blocks = chunk.blocks.map((block) => {
                    if (block.type !== IDT_MESH_EDITS) return block;
                    const kept = fittingEdits(block.data, block.count, version, meshOf);
                    left += kept.left;
                    return { type: block.type, count: kept.count, data: kept.block };
                });
                parts.push(chunk.head, blocks.length, blocks.reduce((sum, block) => sum + 12 + block.data.length, 0));
                for (const block of blocks) parts.push(block.type, block.count, block.data.length, block.data);
            }
            if (left === 0) return null;
            const out = join(parts);
            const packed = zlibSync(out, { level: 9 });
            return { data: join([data.slice(0, 12), out.length, packed.length, packed]), left };
        };
        return { brings, editsMeshes: chunks.some((chunk) => chunk.blocks.some((block) => block.type === IDT_MESH_EDITS)), fit };
    } catch {
        return null;
    }
}

/** The meshes of the level's own objects and static objects, from each one's first. */
function levelMeshes(data: Uint8Array, level: LevelObjects): Map<string, { first: number; count: number }> {
    const meshes = new Map<string, { first: number; count: number }>();
    for (const object of level.objects) meshes.set(`${OBJ_TYPE_OBJECT}:${object.id}`, { first: object.firstMesh, count: object.meshCount });
    const cursor = new Cursor(data);
    cursor.at = level.objectsEnd;
    for (let n = cursor.s32(); n > 0; n--) {
        const id = cursor.s32();
        meshes.set(`${OBJ_TYPE_STATIC3D}:${id}`, { first: cursor.s16(), count: 1 });
        cursor.at += 26;
    }
    return meshes;
}

function meshSize(mesh: Uint8Array): MeshSize {
    const cursor = new Cursor(mesh);
    cursor.at = 10; // centre, collision radius
    const vertices = cursor.s16();
    cursor.at += vertices * 6;
    const normals = cursor.s16();
    cursor.at += normals > 0 ? normals * 6 : -normals * 2;
    const faces = [4, 3, 4, 3].map((corners) => {
        const count = cursor.s16();
        cursor.at += count * (corners + 1) * 2;
        return count;
    });
    return { vertices, faces };
}

export function editsMeshes(injection: Uint8Array): boolean {
    return readInjection(injection)?.editsMeshes ?? false;
}

/** Gives each level the game's own injections without the mesh edits its meshes have no place for. */
export function fitMeshEdits(files: MappedFile[], modDir: string): string[] {
    const prefix = `games/${modDir}/`;
    const flowFile = files.find((f) => f.path === prefix + 'gameflow.json5');
    if (!flowFile) return [];
    let flow: unknown;
    try {
        flow = parseJSON5(new TextDecoder().decode(flowFile.data));
    } catch {
        return [];
    }
    if (!isObject(flow)) return [];

    const byPath = new Map(files.map((f) => [f.path.toLowerCase(), f]));
    const injections = new Map<string, Injection | null>();
    const injectionOf = (name: string): Injection | null => {
        const path = `${prefix}injections/${name}`.toLowerCase();
        if (!injections.has(path)) {
            const file = byPath.get(path);
            injections.set(path, file ? readInjection(file.data) : null);
        }
        return injections.get(path)!;
    };
    const names = (list: unknown): string[] => (Array.isArray(list) ? list.filter((name): name is string => typeof name === 'string') : []);

    const added = new Map<string, Uint8Array>();
    const notes: string[] = [];
    const holders = [flow.title, ...[flow.levels, flow.cutscenes, flow.demos].flatMap((list) => (Array.isArray(list) ? list : []))].filter(isObject);
    for (const holder of holders) {
        const list = [...(holder.inherit_injections === false ? [] : names(flow.injections)), ...names(holder.injections)];
        if (!list.some((name) => injectionOf(name)?.editsMeshes)) continue;
        // A title can name more than one file: TRX takes the first there is.
        const paths = names(Array.isArray(holder.path) ? holder.path : [holder.path]);
        const file = paths.flatMap((path) => [`levels/${path}`, `cuts/${path}`]).map((path) => byPath.get((prefix + path).toLowerCase())).find((f) => f !== undefined);
        const level = file ? readLevelObjects(file.data) : null;
        if (!file || !level) continue;

        const own = levelMeshes(file.data, level);
        const brought = new Set<string>();
        const sizes = new Map<number, MeshSize>();
        const meshOf: MeshLookup = (type, id, mesh) => {
            const object = own.get(`${type}:${id}`);
            // TRX passes over an object the level lacks; one an injection
            // brought has that injection's meshes.
            if (!object || brought.has(`${type}:${id}`)) return null;
            const n = type === OBJ_TYPE_STATIC3D ? 0 : mesh;
            if (n < 0 || n >= object.count) return 'outside';
            if (!sizes.has(object.first + n)) sizes.set(object.first + n, meshSize(meshData(file.data, level, object.first + n)));
            return sizes.get(object.first + n)!;
        };

        let left = 0;
        const fitted = list.map((name) => {
            const injection = injectionOf(name);
            if (!injection) return name;
            for (const object of injection.brings) brought.add(object);
            let result: ReturnType<Injection['fit']> = null;
            try {
                result = injection.editsMeshes ? injection.fit(meshOf) : null;
            } catch {
                // A mesh or an edit this cannot read is TRX's to judge.
            }
            if (!result) return name;
            left += result.left;
            let copy = `${name.replace(/\.bin$/i, '')}_${baseName(file.path).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]/g, '_')}.bin`.toLowerCase();
            while (byPath.has(`${prefix}injections/${copy}`.toLowerCase())) copy = '_' + copy;
            added.set(copy, result.data);
            return copy;
        });
        if (left === 0) continue;
        holder.inherit_injections = false;
        holder.injections = fitted;
        notes.push(`Left out ${left} mesh edit${left === 1 ? '' : 's'} of the game's injections for ${baseName(file.path)}, whose meshes have no place for ${left === 1 ? 'it' : 'them'}.`);
    }
    if (notes.length === 0) return [];
    for (const [name, data] of added) files.push({ path: `${prefix}injections/${name}`, data });
    flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return notes;
}
