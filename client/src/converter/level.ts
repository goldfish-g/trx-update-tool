// Reads what the converter needs from a TR1, TR2 or TR3 level file: its
// floor data, where the trigger commands sit, and its items. The layout
// follows the probes in TRX's src/trx/game/level/format/format_tr*.c.

export type LevelItem = {
    /** Byte offset of its record, whose first field is its object id. */
    offset: number;
    objectId: number;
    room: number;
    x: number;
    y: number;
    z: number;
    angle: number;
    flags: number;
};

export type LevelData = {
    gameVersion: 1 | 2 | 3;
    /** Byte offset of the first floor data word. */
    floorDataOffset: number;
    floorDataCount: number;
    /** Where each sector's floor data starts. */
    sectorFloorData: number[];
    items: LevelItem[];
    /** Where the items end. In Tomb Raider I the light map and the 256 colours follow. */
    itemsEnd: number;
};

const TEXTURE_PAGE = 256 * 256;

class Reader {
    at = 0;
    readonly data: Uint8Array;
    private readonly view: DataView;

    constructor(data: Uint8Array) {
        this.data = data;
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    private need(n: number): void {
        if (n < 0 || this.at + n > this.data.length) throw new Error('level file ends early');
    }

    skip(n: number): void {
        this.need(n);
        this.at += n;
    }

    u16(): number {
        this.need(2);
        const v = this.view.getUint16(this.at, true);
        this.at += 2;
        return v;
    }

    s16(): number {
        this.need(2);
        const v = this.view.getInt16(this.at, true);
        this.at += 2;
        return v;
    }

    s32(): number {
        this.need(4);
        const v = this.view.getInt32(this.at, true);
        this.at += 4;
        return v;
    }

    u32(): number {
        this.need(4);
        const v = this.view.getUint32(this.at, true);
        this.at += 4;
        return v;
    }

    /** A count, as a 32-bit integer, followed by that many records. */
    arr32(size: number): number {
        const n = this.s32();
        this.skip(n * size);
        return n;
    }

    /** A count, as a 16-bit integer, followed by that many records. */
    arr16(size: number): number {
        const n = this.u16();
        this.skip(n * size);
        return n;
    }
}

function gameOf(version: number): 1 | 2 | 3 | null {
    if (version === 0x20) return 1;
    if (version === 45) return 2;
    if (version === 0xff080038 || version === 0xff180038 || version === 0xff180034) return 3;
    return null;
}

/** The game a level file was made for, from the version it starts with. */
export function levelFileGame(data: Uint8Array): 1 | 2 | 3 | null {
    if (data.length < 4) return null;
    return gameOf(new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true));
}

/** The level's floor data and items, or null for a file it cannot read. */
export function readLevel(data: Uint8Array): LevelData | null {
    try {
        const r = new Reader(data);
        const game = gameOf(r.u32());
        if (game === null) return null;

        if (game === 1) {
            r.arr32(TEXTURE_PAGE);
        } else {
            r.skip(1792); // palettes
            r.arr32(TEXTURE_PAGE * 3);
        }
        r.skip(4);

        const sectorFloorData: number[] = [];
        const rooms = r.u16();
        for (let i = 0; i < rooms; i++) {
            r.skip(16);
            r.arr32(2); // mesh data
            r.arr16(32); // portals
            const sizeZ = r.s16();
            const sizeX = r.s16();
            for (let s = 0; s < sizeZ * sizeX; s++) {
                sectorFloorData.push(r.u16());
                r.skip(6);
            }
            if (game === 1) {
                r.skip(2);
                r.arr16(18);
                r.arr16(18);
                r.skip(4);
            } else if (game === 2) {
                r.skip(6);
                r.arr16(24);
                r.arr16(20);
                r.skip(4);
            } else {
                r.skip(4);
                r.arr16(24);
                r.arr16(20);
                r.skip(7);
            }
        }

        const floorDataCount = r.s32();
        const floorDataOffset = r.at;
        r.skip(floorDataCount * 2);

        r.arr32(2); // object meshes
        r.arr32(4); // object mesh pointers
        r.arr32(32); // animations
        r.arr32(6); // animation changes
        r.arr32(8); // animation ranges
        r.arr32(2); // animation commands
        r.arr32(4); // animation bones
        r.arr32(2); // animation frames
        r.arr32(18); // objects
        r.arr32(32); // static objects
        if (game !== 3) r.arr32(20); // object textures
        r.arr32(16); // sprite textures
        r.arr32(8); // sprite sequences
        r.arr32(16); // cameras
        r.arr32(16); // sound sources
        const boxes = r.s32();
        r.skip(boxes * (game === 1 ? 20 : 8));
        r.arr32(2); // overlaps
        r.skip(boxes * (game === 1 ? 12 : 20)); // zones
        r.arr32(2); // animated textures
        if (game === 3) r.arr32(20); // object textures

        const items: LevelItem[] = [];
        const itemCount = r.s32();
        for (let i = 0; i < itemCount; i++) {
            const offset = r.at;
            const objectId = r.s16();
            const room = r.s16();
            const x = r.s32();
            const y = r.s32();
            const z = r.s32();
            const angle = r.s16();
            r.skip(game === 1 ? 2 : 4);
            const flags = r.u16();
            items.push({ offset, objectId, room, x, y, z, angle, flags });
        }
        return { gameVersion: game, floorDataOffset, floorDataCount, sectorFloorData, items, itemsEnd: r.at };
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Font
// ---------------------------------------------------------------------------

/** One sprite of a font, as its texture shows it. */
export type Glyph = {
    width: number;
    height: number;
    /** Where the sprite is drawn, from the cursor on the baseline. */
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    /** width × height pixels, red, green, blue and alpha; alpha is 0 or 255. */
    rgba: Uint8Array;
};

/** The slot of the font object in each game, in its level files and in TRX. */
export const ALPHABET_SLOT: Record<number, number> = { 1: 190, 2: 255, 3: 356 };

/** The part of a glyph that shows: where it starts in the sprite, and its size. */
export function glyphBounds(glyph: Glyph): { x: number; y: number; width: number; height: number } | null {
    let left = glyph.width;
    let top = glyph.height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < glyph.height; y++) {
        for (let x = 0; x < glyph.width; x++) {
            if (!glyph.rgba[(y * glyph.width + x) * 4 + 3]) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * What a glyph looks like, wherever it sits in its sprite and whatever
 * palette it was drawn through: the shape of its pixels, as
 * "<width>x<height>:<hash>", and their average colour. Null for an empty one.
 */
export function glyphFingerprint(glyph: Glyph): { shape: string; colour: [number, number, number] } | null {
    const bounds = glyphBounds(glyph);
    if (!bounds) return null;
    let hash = 0x811c9dc5;
    const mix = (byte: number) => {
        hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    };
    for (const ch of `${bounds.width}x${bounds.height}:`) mix(ch.charCodeAt(0));
    const sum = [0, 0, 0];
    let shown = 0;
    for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
        for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
            const o = (y * glyph.width + x) * 4;
            const on = glyph.rgba[o + 3] !== 0;
            mix(on ? 49 : 48);
            if (!on) continue;
            sum[0] += glyph.rgba[o];
            sum[1] += glyph.rgba[o + 1];
            sum[2] += glyph.rgba[o + 2];
            shown++;
        }
    }
    const hex = hash.toString(16).padStart(8, '0');
    return { shape: `${bounds.width}x${bounds.height}:${hex}`, colour: [0, 1, 2].map((k) => Math.round(sum[k] / shown)) as [number, number, number] };
}

/** The sprites of the level's font, or null for a file it cannot read or a level without one. */
export function readAlphabet(data: Uint8Array): { gameVersion: 1 | 2 | 3; glyphs: Glyph[] } | null {
    try {
        const r = new Reader(data);
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const game = gameOf(r.u32());
        if (game === null) return null;
        if (game !== 1) r.skip(1792); // palettes
        const pageCount = r.s32();
        const pages8 = r.at;
        const pages16 = r.at + pageCount * TEXTURE_PAGE;
        r.skip(pageCount * TEXTURE_PAGE * (game === 1 ? 1 : 3));
        r.skip(4);
        const rooms = r.u16();
        for (let i = 0; i < rooms; i++) {
            r.skip(16);
            r.arr32(2);
            r.arr16(32);
            const sizeZ = r.s16();
            const sizeX = r.s16();
            r.skip(sizeZ * sizeX * 8);
            if (game === 1) {
                r.skip(2);
                r.arr16(18);
                r.arr16(18);
                r.skip(4);
            } else if (game === 2) {
                r.skip(6);
                r.arr16(24);
                r.arr16(20);
                r.skip(4);
            } else {
                r.skip(4);
                r.arr16(24);
                r.arr16(20);
                r.skip(7);
            }
        }
        r.arr32(2); // floor data
        r.arr32(2); // object meshes
        r.arr32(4); // object mesh pointers
        r.arr32(32); // animations
        r.arr32(6); // animation changes
        r.arr32(8); // animation ranges
        r.arr32(2); // animation commands
        r.arr32(4); // animation bones
        r.arr32(2); // animation frames
        r.arr32(18); // objects
        r.arr32(32); // static objects
        if (game !== 3) r.arr32(20); // object textures
        const spriteCount = r.s32();
        const sprites = r.at;
        r.skip(spriteCount * 16);
        let first = -1;
        let count = 0;
        const sequences = r.s32();
        for (let i = 0; i < sequences; i++) {
            const id = r.s32();
            const length = -r.s16();
            const offset = r.s16();
            if (id === ALPHABET_SLOT[game]) {
                first = offset;
                count = length;
            }
        }
        if (first < 0 || count <= 0 || first + count > spriteCount) return null;

        // TR1 levels colour their pages through the palette after the items.
        let palette = 0;
        if (game === 1) {
            r.arr32(16); // cameras
            r.arr32(16); // sound sources
            const boxes = r.s32();
            r.skip(boxes * 20);
            r.arr32(2); // overlaps
            r.skip(boxes * 12); // zones
            r.arr32(2); // animated textures
            r.arr32(22); // items
            r.skip(8192); // light table
            palette = r.at;
            r.skip(768);
        }

        const glyphs: Glyph[] = [];
        for (let i = 0; i < count; i++) {
            const at = sprites + (first + i) * 16;
            const page = view.getUint16(at, true);
            const left = data[at + 2];
            const top = data[at + 3];
            const width = (view.getUint16(at + 4, true) + 1) >> 8;
            const height = (view.getUint16(at + 6, true) + 1) >> 8;
            const rgba = new Uint8Array(width * height * 4);
            for (let y = 0; y < height && page < pageCount; y++) {
                for (let x = 0; x < width && left + x < 256 && top + y < 256; x++) {
                    const pixel = page * TEXTURE_PAGE + (top + y) * 256 + left + x;
                    const o = (y * width + x) * 4;
                    if (game === 1) {
                        const index = data[pages8 + pixel];
                        if (index === 0) continue;
                        rgba[o] = data[palette + index * 3] * 4;
                        rgba[o + 1] = data[palette + index * 3 + 1] * 4;
                        rgba[o + 2] = data[palette + index * 3 + 2] * 4;
                        rgba[o + 3] = 255;
                    } else {
                        const value = view.getUint16(pages16 + pixel * 2, true);
                        if (!(value & 0x8000)) continue;
                        rgba[o] = Math.round(((value >> 10) & 31) * 255 / 31);
                        rgba[o + 1] = Math.round(((value >> 5) & 31) * 255 / 31);
                        rgba[o + 2] = Math.round((value & 31) * 255 / 31);
                        rgba[o + 3] = 255;
                    }
                }
            }
            glyphs.push({
                width,
                height,
                x0: view.getInt16(at + 8, true),
                y0: view.getInt16(at + 10, true),
                x1: view.getInt16(at + 12, true),
                y1: view.getInt16(at + 14, true),
                rgba,
            });
        }
        return { gameVersion: game, glyphs };
    } catch {
        return null;
    }
}

const TO_CAMERA = 1;
const TO_FINISH = 7;
const TO_CD = 8;
const TO_SECRET = 10;
const TO_FLYBY = 12;
const FT_DOOR = 1;
const FT_TILT = 2;
const FT_ROOF = 3;
const FT_TRIGGER = 4;
const TT_SWITCH = 2;
const TT_KEY = 3;
const TT_PICKUP = 4;

/**
 * Sets the parameter of every end-level trigger command. With 0 the game flow
 * says which level comes next, as it did before TRX 1.11 gave the parameter a
 * meaning; any other number is one more than the place in the list of the
 * level that follows. Returns how many it changed.
 */
export function setEndLevelParameters(data: Uint8Array, level: LevelData, value = 0): number {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const word = (i: number) => view.getUint16(level.floorDataOffset + i * 2, true);
    const done = new Set<number>();
    let changed = 0;
    for (const start of new Set(level.sectorFloorData)) {
        if (start === 0 || start >= level.floorDataCount) continue;
        let i = start;
        let entry = 0;
        do {
            if (i >= level.floorDataCount) break;
            entry = word(i++);
            const type = entry & 0x1f;
            if (type === FT_DOOR || type === FT_TILT || type === FT_ROOF || (type >= 7 && type <= 18)) {
                i++;
            } else if (type === FT_TRIGGER) {
                i++; // setup: timer, one shot, mask
                const triggerType = (entry & 0x7f00) >> 8;
                if (triggerType === TT_SWITCH || triggerType === TT_KEY || triggerType === TT_PICKUP) {
                    if (word(i++) & 0x8000) continue;
                }
                let command = 0;
                do {
                    if (i >= level.floorDataCount) break;
                    const at = i;
                    command = word(i++);
                    const kind = (command & 0x7c00) >> 10;
                    if (kind === TO_CAMERA || kind === TO_FLYBY) {
                        command = word(i++);
                    } else if (kind === TO_FINISH && (command & 0x3ff) !== value && !done.has(at)) {
                        view.setUint16(level.floorDataOffset + at * 2, (command & ~0x3ff) | value, true);
                        done.add(at);
                        changed++;
                    }
                } while (!(command & 0x8000));
            }
        } while (!(entry & 0x8000));
    }
    return changed;
}

/**
 * Renumbers the music tracks a level's triggers play (TO_CD) with `map`, in
 * place; each trigger once, however many sectors share it. Returns how many
 * changed.
 */
export function remapMusicTriggers(data: Uint8Array, level: LevelData, map: (track: number) => number): number {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const word = (i: number) => view.getUint16(level.floorDataOffset + i * 2, true);
    const done = new Set<number>();
    let changed = 0;
    for (const start of new Set(level.sectorFloorData)) {
        if (start === 0 || start >= level.floorDataCount) continue;
        let i = start;
        let entry = 0;
        do {
            if (i >= level.floorDataCount) break;
            entry = word(i++);
            const type = entry & 0x1f;
            if (type === FT_DOOR || type === FT_TILT || type === FT_ROOF || (type >= 7 && type <= 18)) {
                i++;
            } else if (type === FT_TRIGGER) {
                i++;
                const triggerType = (entry & 0x7f00) >> 8;
                if (triggerType === TT_SWITCH || triggerType === TT_KEY || triggerType === TT_PICKUP) {
                    if (word(i++) & 0x8000) continue;
                }
                let command = 0;
                do {
                    if (i >= level.floorDataCount) break;
                    const at = i;
                    command = word(i++);
                    const kind = (command & 0x7c00) >> 10;
                    if (kind === TO_CAMERA || kind === TO_FLYBY) {
                        command = word(i++);
                    } else if (kind === TO_CD && !done.has(at)) {
                        done.add(at);
                        const track = command & 0x3ff;
                        const now = map(track) & 0x3ff;
                        if (now !== track) {
                            view.setUint16(level.floorDataOffset + at * 2, (command & ~0x3ff) | now, true);
                            changed++;
                        }
                    }
                } while (!(command & 0x8000));
            }
        } while (!(entry & 0x8000));
    }
    return changed;
}

/** What a level's triggers name for one kind of command, each once: the tracks they play (TO_CD), the secrets they count (TO_SECRET). */
function triggered(data: Uint8Array, wanted: number): number[] {
    const level = readLevel(data);
    if (level === null) return [];
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const word = (i: number) => view.getUint16(level.floorDataOffset + i * 2, true);
    const found = new Set<number>();
    for (const start of new Set(level.sectorFloorData)) {
        if (start === 0 || start >= level.floorDataCount) continue;
        let i = start;
        let entry = 0;
        do {
            if (i >= level.floorDataCount) break;
            entry = word(i++);
            const type = entry & 0x1f;
            if (type === FT_DOOR || type === FT_TILT || type === FT_ROOF || (type >= 7 && type <= 18)) {
                i++;
            } else if (type === FT_TRIGGER) {
                i++;
                const triggerType = (entry & 0x7f00) >> 8;
                if (triggerType === TT_SWITCH || triggerType === TT_KEY || triggerType === TT_PICKUP) {
                    if (word(i++) & 0x8000) continue;
                }
                let command = 0;
                do {
                    if (i >= level.floorDataCount) break;
                    command = word(i++);
                    const kind = (command & 0x7c00) >> 10;
                    if (kind === TO_CAMERA || kind === TO_FLYBY) command = word(i++);
                    else if (kind === wanted) found.add(command & 0x3ff);
                } while (!(command & 0x8000));
            }
        } while (!(entry & 0x8000));
    }
    return [...found].sort((a, b) => a - b);
}

/** The music tracks a level's triggers play, as the level file numbers them. */
export const cdTracks = (data: Uint8Array): number[] => triggered(data, TO_CD);

/** The secrets a level's triggers count, by their numbers. */
export const secretsOf = (data: Uint8Array): number[] => triggered(data, TO_SECRET);

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

export type LevelObject = {
    id: number;
    meshCount: number;
    /** Index of its first mesh in the mesh pointer table. */
    firstMesh: number;
    /** Where its bones start in the bone table, in 32-bit words. */
    tree: number;
    /** Where its first frame starts in the frame table, in bytes. */
    frame: number;
};

/** Where a level keeps its objects' meshes, bones and records, for adding an object. */
export type LevelObjects = {
    gameVersion: 1 | 2 | 3;
    /** Byte offsets of the mesh data's count, of its first byte, and of the byte after it. */
    meshDataAt: number;
    meshDataStart: number;
    meshDataEnd: number;
    meshPointers: number[];
    /** Byte offsets of each table's count, and of the byte after its last record. */
    meshPointersAt: number;
    meshPointersEnd: number;
    /** Byte offset of the animation table's count. */
    animationsAt: number;
    boneCount: number;
    bonesAt: number;
    bonesEnd: number;
    /** Byte offset of the first frame word. */
    framesStart: number;
    framesEnd: number;
    objectsAt: number;
    objectsEnd: number;
    objects: LevelObject[];
};

/** How a room of Tomb Raider II is lit: at sunset, getting darker or brighter over 20 minutes. */
const SUNSET_ROOM = 3;

/**
 * Lights the sunset rooms of a Tomb Raider II level like any other, in place.
 * Returns how many there were.
 */
export function endSunset(data: Uint8Array): number {
    const rooms: number[] = [];
    try {
        const r = new Reader(data);
        if (gameOf(r.u32()) !== 2) return 0;
        r.skip(1792);
        r.arr32(TEXTURE_PAGE * 3);
        r.skip(4);
        for (let n = r.u16(); n > 0; n--) {
            r.skip(16);
            r.arr32(2);
            r.arr16(32);
            const sizeZ = r.s16();
            const sizeX = r.s16();
            r.skip(sizeZ * sizeX * 8 + 4);
            if (r.s16() === SUNSET_ROOM) rooms.push(r.at - 2);
            r.arr16(24);
            r.arr16(20);
            r.skip(4);
        }
    } catch {
        return 0;
    }
    for (const at of rooms) data.fill(0, at, at + 2);
    return rooms.length;
}

/** The level's object records and the tables around them, or null for a file it cannot read. */
export function readLevelObjects(data: Uint8Array): LevelObjects | null {
    try {
        const r = new Reader(data);
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const game = gameOf(r.u32());
        if (game === null) return null;
        if (game === 1) {
            r.arr32(TEXTURE_PAGE);
        } else {
            r.skip(1792);
            r.arr32(TEXTURE_PAGE * 3);
        }
        r.skip(4);
        const rooms = r.u16();
        for (let i = 0; i < rooms; i++) {
            r.skip(16);
            r.arr32(2);
            r.arr16(32);
            const sizeZ = r.s16();
            const sizeX = r.s16();
            r.skip(sizeZ * sizeX * 8);
            if (game === 1) {
                r.skip(2);
                r.arr16(18);
                r.arr16(18);
                r.skip(4);
            } else if (game === 2) {
                r.skip(6);
                r.arr16(24);
                r.arr16(20);
                r.skip(4);
            } else {
                r.skip(4);
                r.arr16(24);
                r.arr16(20);
                r.skip(7);
            }
        }
        r.arr32(2); // floor data
        const meshDataAt = r.at;
        r.arr32(2); // object meshes
        const meshDataEnd = r.at;

        const meshPointersAt = r.at;
        const pointerCount = r.s32();
        const meshPointers: number[] = [];
        for (let i = 0; i < pointerCount; i++) meshPointers.push(r.u32());
        const meshPointersEnd = r.at;

        const animationsAt = r.at;
        r.arr32(32); // animations
        r.arr32(6); // animation changes
        r.arr32(8); // animation ranges
        r.arr32(2); // animation commands
        const bonesAt = r.at;
        const boneCount = r.arr32(4);
        const bonesEnd = r.at;
        const framesStart = r.at + 4;
        r.arr32(2); // animation frames
        const framesEnd = r.at;

        const objectsAt = r.at;
        const objectCount = r.s32();
        const objects: LevelObject[] = [];
        for (let i = 0; i < objectCount; i++) {
            const at = r.at;
            r.skip(18);
            objects.push({
                id: view.getUint32(at, true),
                meshCount: view.getUint16(at + 4, true),
                firstMesh: view.getUint16(at + 6, true),
                tree: view.getUint32(at + 8, true),
                frame: view.getUint32(at + 12, true),
            });
        }
        return {
            gameVersion: game,
            meshDataAt,
            meshDataStart: meshDataAt + 4,
            meshDataEnd,
            meshPointers,
            meshPointersAt,
            meshPointersEnd,
            animationsAt,
            boneCount,
            bonesAt,
            bonesEnd,
            framesStart,
            framesEnd,
            objectsAt,
            objectsEnd: r.at,
            objects,
        };
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------

/** A turn about each axis, in 65536ths of a circle, applied in the order Y, X, Z. */
export type Rotation = { x: number; y: number; z: number };
export type Offset = { x: number; y: number; z: number };

/** The length in bytes of the mesh at that offset into the mesh data, which TR1 to TR3 share one layout for. */
function meshLength(view: DataView, start: number): number {
    let at = start + 10; // centre, collision radius
    at += view.getInt16(at, true) * 6 + 2; // vertices
    const normals = view.getInt16(at, true);
    at += (normals > 0 ? normals * 6 : -normals * 2) + 2; // normals, or shades
    for (const corners of [4, 3, 4, 3]) at += view.getInt16(at, true) * (corners + 1) * 2 + 2; // faces
    return at - start;
}

/** A copy of the bytes of the mesh at that place in the mesh pointer table. */
export function meshData(data: Uint8Array, level: LevelObjects, mesh: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const start = level.meshDataStart + level.meshPointers[mesh];
    if (start >= level.meshDataEnd) throw new Error('mesh outside the mesh data');
    const length = meshLength(view, start);
    if (start + length > level.meshDataEnd) throw new Error('mesh outside the mesh data');
    return data.slice(start, start + length);
}

/** Where the 16-bit palette of Tomb Raider II and III starts: 256 entries of four bytes. */
const PALETTE_16_AT = 4 + 768;

/** The object Tomb Raider III keeps a level's sky in. */
const TR3_SKY = 355;

/** How many of the sky's plain triangles keep their colour. */
const SKY_LID = 16;

/**
 * Paints the plain triangles below the horizon of a Tomb Raider III level's sky
 * black, as the original program does when it first draws one (tomb3's
 * S_InsertBackground). It goes by their order: 16 triangles close the sky at
 * the top, and the others are its floor, behind them or, in one level, in
 * front. Returns whether that changed anything.
 */
export function blackenSkyFloor(data: Uint8Array, floorFirst: boolean): boolean {
    const level = readLevelObjects(data);
    const sky = level?.objects.find((object) => object.id === TR3_SKY && object.meshCount > 0);
    if (!level || level.gameVersion !== 3 || !sky) return false;

    // A plain face has the number of its palette entry in the high byte. TRX
    // takes the top bit of that for a face with two sides.
    const isBlack = (entry: number): boolean => data.subarray(PALETTE_16_AT + entry * 4, PALETTE_16_AT + entry * 4 + 3).every((channel) => channel === 0);
    let black = 0;
    while (black < 128 && !isBlack(black)) black++;
    if (black === 128) return false;

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let changed = false;
    try {
        let at = level.meshDataStart + level.meshPointers[sky.firstMesh];
        if (at + meshLength(view, at) > level.meshDataEnd) return false;
        at += 10; // centre, collision radius
        at += view.getInt16(at, true) * 6 + 2; // vertices
        const normals = view.getInt16(at, true);
        at += (normals > 0 ? normals * 6 : -normals * 2) + 2; // normals, or shades
        for (const corners of [4, 3, 4]) at += view.getInt16(at, true) * (corners + 1) * 2 + 2; // the other faces
        const triangles = view.getInt16(at, true);
        for (let i = 0; i < triangles - SKY_LID; i++) {
            const colour = at + 2 + (i + (floorFirst ? 0 : SKY_LID)) * 8 + 6;
            if (isBlack((view.getUint16(colour, true) >> 8) & 0x7f)) continue;
            view.setUint16(colour, black << 8, true);
            changed = true;
        }
    } catch {
        return changed;
    }
    return changed;
}

/**
 * Moves the colours TRX cannot tell of the plain faces of a level's meshes, in
 * place. In Tomb Raider II and III a face names one of 256 colours, and TRX
 * takes the upper half of them for a colour of the lower half on a face with
 * two sides. Such a colour moves to an entry of the lower half no face uses,
 * or, where there is none left, to the entry nearest to it. In Tomb Raider I
 * the original program goes by the low byte, and TRX by the whole number.
 * Returns how many faces there were.
 */
export function lowerPlainColours(data: Uint8Array): number {
    const level = readLevelObjects(data);
    if (level === null) return 0;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const colours: number[] = []; // where each plain face has its colour
    for (const pointer of new Set(level.meshPointers)) {
        try {
            let at = level.meshDataStart + pointer;
            if (at + meshLength(view, at) > level.meshDataEnd) continue;
            at += 10; // centre, collision radius
            at += view.getInt16(at, true) * 6 + 2; // vertices
            const normals = view.getInt16(at, true);
            at += (normals > 0 ? normals * 6 : -normals * 2) + 2; // normals, or shades
            for (const corners of [4, 3]) at += view.getInt16(at, true) * (corners + 1) * 2 + 2; // the textured faces
            for (const corners of [4, 3]) {
                const count = view.getInt16(at, true);
                for (let i = 0; i < count; i++) colours.push(at + 2 + i * (corners + 1) * 2 + corners * 2);
                at += count * (corners + 1) * 2 + 2;
            }
        } catch {
            // A mesh outside the file, which no engine draws.
        }
    }
    if (level.gameVersion === 1) {
        const high = colours.filter((at) => view.getUint16(at, true) > 255);
        for (const at of high) view.setUint16(at, view.getUint16(at, true) & 255, true);
        return high.length;
    }

    const entryOf = (at: number): number => view.getUint16(at, true) >> 8;
    const upper = colours.filter((at) => entryOf(at) > 127);
    const used = new Set(colours.map(entryOf));
    const colour = (entry: number): Uint8Array => data.subarray(PALETTE_16_AT + entry * 4, PALETTE_16_AT + entry * 4 + 3);
    const distance = (a: number, b: number): number => colour(a).reduce((sum, channel, i) => sum + (channel - colour(b)[i]) ** 2, 0);
    const lower = Array.from({ length: 128 }, (_, entry) => entry);
    const moved = new Map<number, number>();
    for (const entry of new Set(upper.map(entryOf))) {
        let to = lower.reduce((best, other) => (distance(other, entry) < distance(best, entry) ? other : best));
        const free = lower.find((other) => other > 0 && !used.has(other));
        if (distance(to, entry) > 0 && free !== undefined) {
            colour(free).set(colour(entry));
            to = free;
        }
        used.add(to);
        moved.set(entry, to);
    }
    for (const at of upper) view.setUint16(at, (moved.get(entryOf(at))! << 8) | (view.getUint16(at, true) & 255), true);
    return upper.length;
}

/** Where a bone of an object puts the mesh after it, from the mesh its parent is. */
export function boneOffset(data: Uint8Array, level: LevelObjects, object: LevelObject, mesh: number): Offset {
    const at = level.bonesAt + 4 + (object.tree + (mesh - 1) * 4) * 4;
    if (mesh < 1 || at + 16 > level.bonesEnd) throw new Error('bone outside the bone table');
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return { x: view.getInt32(at + 4, true), y: view.getInt32(at + 8, true), z: view.getInt32(at + 12, true) };
}

/** How the first frame of an object turns one of its meshes, read as TRX's anims/frames.c reads it. */
export function frameRotation(data: Uint8Array, level: LevelObjects, object: LevelObject, mesh: number): Rotation {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let at = level.framesStart + object.frame + 9 * 2; // bounds, offset
    if (level.gameVersion === 1) at += 2; // mesh count
    const word = (): number => {
        if (at + 2 > level.framesEnd) throw new Error('frame outside the frame table');
        const value = view.getUint16(at, true);
        at += 2;
        return value;
    };
    const all = (first: number, second: number): Rotation => ({
        x: ((first & 0x3ff0) << 2) & 0xffff,
        y: ((((first & 0xf) << 6) | ((second & 0xfc00) >> 10)) << 6) & 0xffff,
        z: ((second & 0x3ff) << 6) & 0xffff,
    });
    let rotation: Rotation = { x: 0, y: 0, z: 0 };
    for (let i = 0; i <= mesh; i++) {
        const first = word();
        if (level.gameVersion === 1) {
            const second = word();
            rotation = all(second, first);
            continue;
        }
        const angle = ((first & 0x3ff) << 6) & 0xffff;
        switch ((first >> 14) & 3) {
            case 1: rotation = { x: angle, y: 0, z: 0 }; break;
            case 2: rotation = { x: 0, y: angle, z: 0 }; break;
            case 3: rotation = { x: 0, y: 0, z: angle }; break;
            default: rotation = all(first, word());
        }
    }
    return rotation;
}

/**
 * The mesh moved into the space of the joint it would hang off: turned as
 * Matrix_Rot16 turns (Y, then X, then Z) and then put at the offset, the way
 * the engine draws a mesh one bone further on. Its normals turn with it.
 */
export function placeMesh(mesh: Uint8Array, rotation: Rotation, offset: Offset): Uint8Array {
    const out = mesh.slice();
    const view = new DataView(out.buffer);
    const turn = (axis: number): [number, number] => {
        const radians = (axis / 65536) * 2 * Math.PI;
        return [Math.sin(radians), Math.cos(radians)];
    };
    const [sy, cy] = turn(rotation.y);
    const [sx, cx] = turn(rotation.x);
    const [sz, cz] = turn(rotation.z);
    const apply = (v: [number, number, number]): [number, number, number] => {
        // Z, then X, then Y, as the product Ry Rx Rz meets a vector.
        let [x, y, z] = v;
        [x, y] = [x * cz - y * sz, x * sz + y * cz];
        [y, z] = [y * cx - z * sx, y * sx + z * cx];
        [x, z] = [x * cy + z * sy, -x * sy + z * cy];
        return [x, y, z];
    };
    const clamp16 = (value: number): number => Math.max(-32768, Math.min(32767, Math.round(value)));
    const move = (at: number, translate: boolean): void => {
        const [x, y, z] = apply([view.getInt16(at, true), view.getInt16(at + 2, true), view.getInt16(at + 4, true)]);
        view.setInt16(at, clamp16(x + (translate ? offset.x : 0)), true);
        view.setInt16(at + 2, clamp16(y + (translate ? offset.y : 0)), true);
        view.setInt16(at + 4, clamp16(z + (translate ? offset.z : 0)), true);
    };
    move(0, true); // centre
    let at = 10;
    const vertices = view.getInt16(at, true);
    at += 2;
    for (let i = 0; i < vertices; i++, at += 6) move(at, true);
    const normals = view.getInt16(at, true);
    at += 2;
    for (let i = 0; i < normals; i++, at += 6) move(at, false);
    return out;
}

/**
 * The level with one more object. Its meshes are meshes the level already
 * has, by their places in the mesh pointer table, which it shares, or new
 * ones, whose bytes go at the end of the mesh data. It has no animations,
 * and bones that offset nothing.
 */
export function addMeshObject(data: Uint8Array, level: LevelObjects, id: number, meshes: (number | Uint8Array)[]): Uint8Array {
    if (meshes.length === 0 || level.meshPointers.length + meshes.length > 0xffff) throw new Error('too many meshes');
    // New meshes, each at a 4-byte boundary of the mesh data.
    const added: Uint8Array[] = [];
    let meshBytes = level.meshDataEnd - level.meshDataStart;
    const pointers = new Uint8Array(meshes.length * 4);
    const pointerView = new DataView(pointers.buffer);
    meshes.forEach((mesh, i) => {
        if (typeof mesh === 'number') {
            pointerView.setUint32(i * 4, level.meshPointers[mesh], true);
            return;
        }
        const padding = (4 - (meshBytes % 4)) % 4;
        const bytes = new Uint8Array(padding + mesh.length + ((4 - (mesh.length % 4)) % 4));
        bytes.set(mesh, padding);
        pointerView.setUint32(i * 4, meshBytes + padding, true);
        added.push(bytes);
        meshBytes += bytes.length;
    });
    const newMeshes = new Uint8Array(meshBytes - (level.meshDataEnd - level.meshDataStart));
    let filled = 0;
    for (const bytes of added) {
        newMeshes.set(bytes, filled);
        filled += bytes.length;
    }
    const bones = new Uint8Array((meshes.length - 1) * 16);
    const record = new Uint8Array(18);
    const recordView = new DataView(record.buffer);
    recordView.setUint32(0, id, true);
    recordView.setUint16(4, meshes.length, true);
    recordView.setUint16(6, level.meshPointers.length, true);
    recordView.setUint32(8, level.boneCount, true);
    recordView.setUint32(12, 0, true);
    recordView.setUint16(16, 0xffff, true);

    const out = new Uint8Array(data.length + newMeshes.length + pointers.length + bones.length + record.length);
    let at = 0;
    const put = (part: Uint8Array) => {
        out.set(part, at);
        at += part.length;
    };
    put(data.subarray(0, level.meshDataEnd));
    put(newMeshes);
    put(data.subarray(level.meshDataEnd, level.meshPointersEnd));
    put(pointers);
    put(data.subarray(level.meshPointersEnd, level.bonesEnd));
    put(bones);
    put(data.subarray(level.bonesEnd, level.objectsEnd));
    put(record);
    put(data.subarray(level.objectsEnd));

    const view = new DataView(out.buffer);
    let shift = newMeshes.length;
    view.setInt32(level.meshDataAt, meshBytes / 2, true);
    view.setInt32(level.meshPointersAt + shift, level.meshPointers.length + meshes.length, true);
    shift += pointers.length;
    view.setInt32(level.bonesAt + shift, level.boneCount + (meshes.length - 1) * 4, true);
    shift += bones.length;
    view.setInt32(level.objectsAt + shift, level.objects.length + 1, true);
    return out;
}

/**
 * The level with the object in slot `to` drawn from the meshes of the one in
 * slot `from`, or null when it does not have both, with as many meshes each,
 * or has it so already.
 */
export function shareMeshes(data: Uint8Array, from: number, to: number): Uint8Array | null {
    const level = readLevelObjects(data);
    if (level === null) return null;
    const source = level.objects.find((object) => object.id === from);
    const at = level.objects.findIndex((object) => object.id === to);
    const target = level.objects[at];
    if (source === undefined || target === undefined) return null;
    if (source.meshCount !== target.meshCount || source.firstMesh === target.firstMesh) return null;
    const out = data.slice();
    // A record is 18 bytes, after the table's count: its slot, its number of meshes, its first mesh.
    new DataView(out.buffer).setUint16(level.objectsAt + 4 + at * 18 + 6, source.firstMesh, true);
    return out;
}

/**
 * The level with a frame for its last animation, or null when that has one:
 * an object whose first animation it is has none to be drawn with otherwise.
 * The frame leaves the object where it is, not turned. Tomb Raider I counts
 * an animation's frames another way, and is left alone.
 */
export function addLastFrame(data: Uint8Array): Uint8Array | null {
    const level = readLevelObjects(data);
    if (level === null || level.gameVersion === 1) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const last = view.getUint32(level.animationsAt, true) - 1;
    // An animation is 32 bytes, after the table's count: where its frames start, in bytes, then its speed and the length of a frame, in words.
    const at = level.animationsAt + 4 + last * 32;
    if (last < 0 || view.getUint32(at, true) !== level.framesEnd - level.framesStart) return null;
    // An object's record has its first animation 16 bytes in.
    const object = level.objects.find((_, index) => view.getInt16(level.objectsAt + 4 + index * 18 + 16, true) === last);
    if (object === undefined) return null;
    // A frame is a box, a place and a turn for each mesh, in one word when it is about a single axis.
    const words = Math.max(view.getUint8(at + 5), 9 + object.meshCount);
    const frame = new Uint8Array(words * 2);
    for (let mesh = 0; mesh < object.meshCount; mesh++) new DataView(frame.buffer).setUint16((9 + mesh) * 2, 0x4000, true);
    const out = new Uint8Array(data.length + frame.length);
    out.set(data.subarray(0, level.framesEnd));
    out.set(frame, level.framesEnd);
    out.set(data.subarray(level.framesEnd), level.framesEnd + frame.length);
    const written = new DataView(out.buffer);
    written.setUint8(at + 5, words);
    written.setUint32(level.framesStart - 4, (level.framesEnd - level.framesStart) / 2 + words, true);
    return out;
}

/**
 * The level with the object in slot `from` moved to slot `to`, or null when
 * it has no such object, `to` is taken, or an item of the level is one, as
 * the move would change what that item is.
 */
export function moveObject(data: Uint8Array, from: number, to: number): Uint8Array | null {
    const objects = readLevelObjects(data);
    const level = readLevel(data);
    if (objects === null || level === null) return null;
    const index = objects.objects.findIndex((object) => object.id === from);
    if (index < 0 || objects.objects.some((object) => object.id === to)) return null;
    if (level.items.some((item) => item.objectId === from)) return null;
    const out = data.slice();
    new DataView(out.buffer).setUint32(objects.objectsAt + 4 + index * 18, to, true);
    return out;
}

/**
 * The level without the object records of those slots, or null when it has
 * none of them. Their meshes, bones and frames stay, unused.
 */
export function removeObjects(data: Uint8Array, ids: Set<number>): Uint8Array | null {
    const objects = readLevelObjects(data);
    if (objects === null) return null;
    const keep = objects.objects.map((object, i) => ({ object, i })).filter(({ object }) => !ids.has(object.id));
    if (keep.length === objects.objects.length) return null;
    const records = new Uint8Array(keep.length * 18);
    keep.forEach(({ i }, n) => records.set(data.subarray(objects.objectsAt + 4 + i * 18, objects.objectsAt + 4 + (i + 1) * 18), n * 18));
    const out = new Uint8Array(data.length - (objects.objects.length - keep.length) * 18);
    out.set(data.subarray(0, objects.objectsAt));
    new DataView(out.buffer).setInt32(objects.objectsAt, keep.length, true);
    out.set(records, objects.objectsAt + 4);
    out.set(data.subarray(objects.objectsEnd), objects.objectsAt + 4 + records.length);
    return out;
}

/**
 * The level with the object in slot `from` in slot `to` instead, and every
 * item that is one of it too; null when the level has no such object, or
 * has one in `to` already.
 */
export function renumberObject(data: Uint8Array, from: number, to: number): Uint8Array | null {
    const objects = readLevelObjects(data);
    const level = readLevel(data);
    if (objects === null || level === null) return null;
    const index = objects.objects.findIndex((object) => object.id === from);
    if (index < 0 || objects.objects.some((object) => object.id === to)) return null;
    const out = data.slice();
    const view = new DataView(out.buffer);
    view.setUint32(objects.objectsAt + 4 + index * 18, to, true);
    for (const item of level.items) {
        if (item.objectId === from) view.setInt16(item.offset, to, true);
    }
    return out;
}

/** A textured quad or triangle: its corners, then the number of its texture. */
type Face = { at: number; corners: 4 | 3 };

type LevelFaces = {
    gameVersion: 1 | 2 | 3;
    /** The first texture page: all pages in 8 bits, then, from Tomb Raider II on, all of them in 16. */
    pagesAt: number;
    pageCount: number;
    /** Every textured face of the rooms and the object meshes. */
    faces: Face[];
    /** What follows the static objects: textures, sprites, cameras and the like. */
    restAt: number;
};

/** The faces of a level file, for the functions below. It throws at a file it cannot read. */
function readFaces(data: Uint8Array): LevelFaces | null {
    const r = new Reader(data);
    const game = gameOf(r.u32());
    if (game === null) return null;
    const faces: Face[] = [];
    /** The textured quads and triangles, one list after the other. */
    const collect = (): void => {
        for (const corners of [4, 3] as const) {
            for (let n = r.s16(); n > 0; n--) {
                faces.push({ at: r.at, corners });
                r.skip((corners + 1) * 2);
            }
        }
    };

    if (game !== 1) r.skip(1792); // palettes
    const pagesAt = r.at + 4;
    const pageCount = r.arr32(game === 1 ? TEXTURE_PAGE : TEXTURE_PAGE * 3);
    r.skip(4);
    const rooms = r.u16();
    for (let i = 0; i < rooms; i++) {
        r.skip(16);
        const length = r.s32() * 2;
        const end = r.at + length;
        r.skip(r.s16() * (game === 1 ? 8 : 12)); // vertices
        collect();
        r.at = end;
        r.arr16(32); // portals
        const sizeZ = r.s16();
        const sizeX = r.s16();
        r.skip(sizeZ * sizeX * 8);
        if (game === 1) {
            r.skip(2);
            r.arr16(18);
            r.arr16(18);
            r.skip(4);
        } else if (game === 2) {
            r.skip(6);
            r.arr16(24);
            r.arr16(20);
            r.skip(4);
        } else {
            r.skip(4);
            r.arr16(24);
            r.arr16(20);
            r.skip(7);
        }
    }
    r.arr32(2); // floor data
    const meshes = r.at + 4;
    r.arr32(2); // object meshes
    const pointers = new Set<number>();
    for (let n = r.s32(); n > 0; n--) pointers.add(r.u32());
    const afterMeshes = r.at;
    for (const pointer of pointers) {
        r.at = meshes + pointer + 10; // centre, collision radius
        r.skip(r.s16() * 6); // vertices
        const normals = r.s16();
        r.skip(normals > 0 ? normals * 6 : -normals * 2); // normals, or shades
        collect();
    }
    r.at = afterMeshes;
    r.arr32(32); // animations
    r.arr32(6); // animation changes
    r.arr32(8); // animation ranges
    r.arr32(2); // animation commands
    r.arr32(4); // animation bones
    r.arr32(2); // animation frames
    r.arr32(18); // objects
    r.arr32(32); // static objects
    return { gameVersion: game, pagesAt, pageCount, faces, restAt: r.at };
}

/**
 * Folds up every face that names a texture the level does not have, in
 * place: all its corners move to its first, so that nothing of it is drawn.
 * Returns how many there were.
 */
export function foldUntexturedFaces(data: Uint8Array): number {
    let level: LevelFaces | null;
    let textures = 0;
    try {
        level = readFaces(data);
        if (level === null) return 0;
        const r = new Reader(data);
        r.at = level.restAt;
        if (level.gameVersion === 3) skipToTextures(r);
        textures = r.arr32(20);
    } catch {
        return 0;
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let folded = 0;
    for (const { at, corners } of level.faces) {
        // The top bit marks a face with two sides.
        if ((view.getUint16(at + corners * 2, true) & 0x7fff) < textures) continue;
        const first = view.getUint16(at, true);
        for (let i = 1; i < corners; i++) view.setUint16(at + i * 2, first, true);
        view.setUint16(at + corners * 2, 0, true);
        folded++;
    }
    return folded;
}

/**
 * Reads on from the sprites of a Tomb Raider II or III level to behind its
 * animated textures, where Tomb Raider III keeps the textures. Returns where
 * the sprites and the sound sources start, and the textures that take turns.
 */
function skipToTextures(r: Reader): { sprites: Records; sources: Records; animated: number[][] } {
    const sprites = records(r, 16);
    r.arr32(8); // sprite sequences
    r.arr32(16); // cameras
    const sources = records(r, 16);
    const boxes = r.s32();
    r.skip(boxes * 8);
    r.arr32(2); // overlaps
    r.skip(boxes * 20); // zones
    const words = r.s32();
    const end = r.at + words * 2;
    const animated: number[][] = [];
    if (words > 0) {
        for (let n = r.u16(); n > 0 && r.at < end; n--) {
            const range: number[] = [];
            for (let k = r.u16(); k >= 0 && r.at < end; k--) range.push(r.u16());
            animated.push(range);
        }
    }
    r.at = end;
    r.skip(0);
    return { sprites, sources, animated };
}

type Records = { at: number; count: number };

function records(r: Reader, size: number): Records {
    const count = r.arr32(size);
    return { at: r.at - count * size, count };
}

/** Whether a texel of a 16-bit page is empty: the top bit of its colour says it shows. */
const SHOWS = 0x80;

/**
 * Paints the solid faces of a Tomb Raider II or III level whole.
 *
 * A texture says how its faces are drawn, solid or see-through, and the
 * original programs looked for empty texels only in the see-through ones. On
 * a solid face an empty texel showed the colour it holds, mostly black. TRX
 * leaves every empty texel out, so such a face gets holes there.
 *
 * So the empty texels of solid textures are marked as showing. Where a
 * see-through texture or a sprite has the same texels, and needs them empty,
 * the solid ones move to a copy of their page. Returns the level and how many
 * textures it was about, or null where there is nothing to do.
 */
export function paintSolidTextures(data: Uint8Array): { data: Uint8Array; textures: number; pages: number } | null {
    let level: LevelFaces | null;
    let textures: Records;
    let sprites: Records;
    let animated: number[][];
    try {
        level = readFaces(data);
        if (level === null || level.gameVersion === 1) return null;
        const r = new Reader(data);
        r.at = level.restAt;
        if (level.gameVersion === 2) {
            textures = records(r, 20);
            ({ sprites, animated } = skipToTextures(r));
        } else {
            ({ sprites, animated } = skipToTextures(r));
            textures = records(r, 20);
        }
    } catch {
        return null;
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

    // The textures faces show, with three corners or four, and the ones that
    // take turns with them.
    const uses = [new Set<number>(), new Set<number>()];
    for (const { at, corners } of level.faces) uses[corners - 3].add(view.getUint16(at + corners * 2, true) & 0x7fff);
    for (const use of uses) {
        for (const range of animated) {
            if (range.some((texture) => use.has(texture))) for (const texture of range) use.add(texture);
        }
    }

    const { pagesAt, pageCount } = level;
    const texels = pagesAt + pageCount * TEXTURE_PAGE;
    const isEmpty = (texel: number): boolean => (data[texels + texel * 2 + 1] & SHOWS) === 0;
    const seeThrough = new Uint8Array(pageCount * TEXTURE_PAGE);
    const solid: { at: number; page: number; areas: Area[] }[] = [];
    for (let i = 0; i < textures.count; i++) {
        const at = textures.at + i * 20;
        const page = view.getUint16(at + 2, true);
        const areas = [3, 4].filter((corners) => uses[corners - 3].has(i)).map((corners) => textureArea(view, at, corners));
        if (page >= pageCount || areas.length === 0) continue;
        if (view.getUint16(at, true) === 0) solid.push({ at, page, areas });
        else for (const area of areas) eachTexel(area, 1, (texel) => { seeThrough[page * TEXTURE_PAGE + texel] = 1; });
    }
    for (let i = 0; i < sprites.count; i++) {
        const at = sprites.at + i * 16;
        const page = view.getUint16(at, true);
        if (page >= pageCount) continue;
        const [left, top] = [data[at + 2], data[at + 3]];
        const right = Math.min(256, left + ((view.getUint16(at + 4, true) + 255) >> 8));
        const bottom = Math.min(256, top + ((view.getUint16(at + 6, true) + 255) >> 8));
        for (let y = top; y < bottom; y++) seeThrough.fill(1, page * TEXTURE_PAGE + y * 256 + left, page * TEXTURE_PAGE + y * 256 + right);
    }

    const paint = new Set<number>();
    const copies = new Map<number, number>();
    const moves: { at: number; page: number }[] = [];
    let painted = 0;
    for (const { at, page, areas } of solid) {
        let holes = 0;
        let shared = false;
        for (const area of areas) {
            eachTexel(area, 0, (texel) => {
                if (!isEmpty(page * TEXTURE_PAGE + texel)) return;
                holes++;
                shared ||= seeThrough[page * TEXTURE_PAGE + texel] === 1;
            });
        }
        if (holes === 0) continue;
        painted++;
        if (shared) {
            if (!copies.has(page)) copies.set(page, pageCount + copies.size);
            moves.push({ at, page: copies.get(page)! });
            continue;
        }
        // One texel more around it, as the filter blends its edge with those.
        for (const area of areas) {
            eachTexel(area, 1, (texel) => {
                const i = page * TEXTURE_PAGE + texel;
                if (isEmpty(i) && seeThrough[i] === 0) paint.add(i);
            });
        }
    }
    if (painted === 0) return null;

    const extra = copies.size * TEXTURE_PAGE;
    const out = new Uint8Array(data.length + extra * 3);
    const after = texels + pageCount * TEXTURE_PAGE * 2;
    out.set(data.subarray(0, texels));
    out.set(data.subarray(texels, after), texels + extra);
    out.set(data.subarray(after), after + extra * 3);
    for (const texel of paint) out[texels + extra + texel * 2 + 1] |= SHOWS;
    for (const [page, copy] of copies) {
        out.set(data.subarray(pagesAt + page * TEXTURE_PAGE, pagesAt + (page + 1) * TEXTURE_PAGE), pagesAt + copy * TEXTURE_PAGE);
        const to = texels + extra + copy * TEXTURE_PAGE * 2;
        out.set(data.subarray(texels + page * TEXTURE_PAGE * 2, texels + (page + 1) * TEXTURE_PAGE * 2), to);
        for (let i = 1; i < TEXTURE_PAGE * 2; i += 2) out[to + i] |= SHOWS;
    }
    const outView = new DataView(out.buffer);
    outView.setInt32(pagesAt - 4, pageCount + copies.size, true);
    for (const { at, page } of moves) outView.setUint16(at + extra * 3 + 2, page, true);
    return { data: out, textures: painted, pages: copies.size };
}

/** The part of its page a texture shows: a rectangle, or the polygon in it. */
type Area = { left: number; top: number; right: number; bottom: number; corners: [number, number][] | null };

function textureArea(view: DataView, at: number, count: number): Area {
    const xs: number[] = [];
    const ys: number[] = [];
    const corners: [number, number][] = [];
    for (let i = 0; i < count; i++) {
        // A corner names a texel, and in its low byte which side of it.
        const u = view.getUint16(at + 4 + i * 4, true);
        const v = view.getUint16(at + 6 + i * 4, true);
        xs.push(u >> 8);
        ys.push(v >> 8);
        corners.push([(u >> 8) + ((u >> 7) & 1), (v >> 8) + ((v >> 7) & 1)]);
    }
    const area = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    const upright = corners.every(([x, y], i) => {
        const [nextX, nextY] = corners[(i + 1) % count];
        return x === nextX || y === nextY;
    });
    if (upright) return { ...area, corners: null };
    // Turned one way at every corner, or the test below does not hold.
    let turn = 0;
    for (let i = 0; i < count; i++) {
        const [[ax, ay], [bx, by], [cx, cy]] = [corners[i], corners[(i + 1) % count], corners[(i + 2) % count]];
        const cross = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx));
        if (cross === 0) continue;
        if (turn !== 0 && cross !== turn) return { ...area, corners: null };
        turn = cross;
    }
    return { ...area, corners: turn < 0 ? corners.reverse() : corners };
}

/** Every texel of an area, and those up to `margin` texels around it, by its place in the page. */
function eachTexel(area: Area, margin: number, visit: (texel: number) => void): void {
    const edges = area.corners?.map(([x, y], i, all) => {
        const [nextX, nextY] = all[(i + 1) % all.length];
        const length = Math.hypot(nextX - x, nextY - y) || 1;
        return { x, y, dx: (nextX - x) / length, dy: (nextY - y) / length };
    }) ?? [];
    for (let y = Math.max(0, area.top - margin); y <= Math.min(255, area.bottom + margin); y++) {
        for (let x = Math.max(0, area.left - margin); x <= Math.min(255, area.right + margin); x++) {
            const inside = edges.every((edge) => edge.dx * (y + 0.5 - edge.y) - edge.dy * (x + 0.5 - edge.x) >= -margin - 0.01);
            if (inside) visit(y * 256 + x);
        }
    }
}

/** How many sounds TRX reads in the table of a Tomb Raider III level, as the original program does. */
const SOUNDS = 370;

/** Sounds the original has none for and TRX has no name for: only a level itself plays them. */
const SPARE_SOUNDS = [369, 368, 367, 366, 365, 364, 363];

/** An animation's command to play a sound, and how many words of its own each command has. */
const PLAY_SOUND = 5;
const COMMAND_WORDS: Record<number, number> = { 1: 3, 2: 2, [PLAY_SOUND]: 2, 6: 2 };

/**
 * A Tomb Raider III level with a sound table of the usual size, or null where
 * it has that already. A longer one is known by the file's end: read with the
 * usual size the file is too short, and with the real one it ends exactly
 * behind the samples. Sounds behind the usual ones that the level has get spare
 * numbers, and so does what plays them, its animations and sound sources.
 */
export function shortenSoundTable(data: Uint8Array): Uint8Array | null {
    const level = readLevelObjects(data);
    if (level === null || level.gameVersion !== 3) return null;
    let commands: Records;
    let animations: Records;
    let sources: Records;
    let table: number;
    try {
        const r = new Reader(data);
        r.at = level.animationsAt;
        animations = records(r, 32);
        r.arr32(6); // animation changes
        r.arr32(8); // animation ranges
        commands = records(r, 2);
        r.at = level.objectsEnd;
        r.arr32(32); // static objects
        ({ sources } = skipToTextures(r));
        r.arr32(20); // textures
        r.arr32(24); // items
        r.skip(8192); // light map
        r.arr16(16); // cinematic frames
        r.arr16(1); // demo data
        table = r.at;
    } catch {
        return null;
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const detailsOf = (sound: number): number => view.getInt16(table + sound * 2, true);
    // How many bytes the file has left behind its samples, or null where a table of this size cannot be right.
    const left = (sounds: number): number | null => {
        try {
            const r = new Reader(data);
            r.at = table + sounds * 2;
            const details = r.arr32(8);
            r.arr32(4); // samples
            for (let sound = 0; sound < sounds; sound++) if (detailsOf(sound) >= details) return null;
            return data.length - r.at;
        } catch {
            return null;
        }
    };
    if (left(SOUNDS) !== null) return null;
    let sounds = SOUNDS + 1;
    while (left(sounds) !== 0) if (++sounds > 2 * SOUNDS) return null;

    // Where the level plays which sound. The two top bits of a command's say when it plays.
    const plays: { at: number; sound: number }[] = [];
    for (let i = 0; i < animations.count; i++) {
        let count = view.getUint16(animations.at + i * 32 + 28, true);
        let word = view.getUint16(animations.at + i * 32 + 30, true);
        for (; count > 0 && word + 2 < commands.count; count--) {
            const command = view.getInt16(commands.at + word * 2, true);
            if (command === PLAY_SOUND) {
                const at = commands.at + (word + 2) * 2;
                plays.push({ at, sound: view.getUint16(at, true) & 0x3fff });
            }
            word += 1 + (COMMAND_WORDS[command] ?? 0);
        }
    }
    for (let i = 0; i < sources.count; i++) {
        const at = sources.at + i * 16 + 12;
        plays.push({ at, sound: view.getUint16(at, true) });
    }

    const extra = Array.from({ length: sounds - SOUNDS }, (_, i) => SOUNDS + i).filter((sound) => detailsOf(sound) >= 0);
    const spare = SPARE_SOUNDS.filter((sound) => detailsOf(sound) < 0 && !plays.some((play) => play.sound === sound));
    if (extra.length > spare.length) return null;
    const out = data.slice();
    const outView = new DataView(out.buffer);
    extra.forEach((sound, i) => outView.setInt16(table + spare[i] * 2, detailsOf(sound), true));
    // Two animations may share a command.
    const moved = new Map(plays.filter((play) => extra.includes(play.sound)).map((play) => [play.at, spare[extra.indexOf(play.sound)]]));
    for (const [at, sound] of moved) outView.setUint16(at, (outView.getUint16(at, true) & 0xc000) | sound, true);
    out.copyWithin(table + SOUNDS * 2, table + sounds * 2);
    return out.slice(0, out.length - (sounds - SOUNDS) * 2);
}

/**
 * A Tomb Raider II level that plays other samples of main.sfx, as `other` says
 * of each, or null where it stays the same or cannot be read.
 */
export function replaceSamples(data: Uint8Array, other: (sample: number) => number): Uint8Array | null {
    const level = readLevelObjects(data);
    if (level === null || level.gameVersion !== 2) return null;
    try {
        const r = new Reader(data);
        r.at = level.objectsEnd;
        r.arr32(32); // static objects
        r.arr32(20); // textures
        skipToTextures(r);
        r.arr32(24); // items
        r.skip(8192); // light map
        r.arr16(16); // cinematic frames
        r.arr16(1); // demo data
        r.skip(SOUNDS * 2);
        r.arr32(8); // sound details
        const samples = records(r, 4);
        const out = data.slice();
        const view = new DataView(out.buffer);
        let changed = false;
        for (let i = 0; i < samples.count; i++) {
            const at = samples.at + i * 4;
            const sample = view.getUint32(at, true);
            if (other(sample) === sample) continue;
            view.setUint32(at, other(sample), true);
            changed = true;
        }
        return changed ? out : null;
    } catch {
        return null;
    }
}

/** A lamp of a Tomb Raider III room, or its sun, whose light has no place. */
export type RoomLight = { sun: boolean; x: number; y: number; z: number; color: [number, number, number]; intensity: number; falloff: number };

/** A sector's floor and ceiling, and the rooms behind its wall, below and above, or null for none. */
export type Sector = { floor: number; ceiling: number; behind: number | null; below: number | null; above: number | null; split: boolean };

export type LitRoom = { x: number; z: number; sizeX: number; sizeZ: number; ambient: number; lights: RoomLight[]; water: boolean; sector: (x: number, z: number) => Sector };

export type Point = { x: number; y: number; z: number };

/** An object placed in the level, where its record starts, and the middle of the box around it as its animation starts. */
export type PlacedObject = Point & { at: number; id: number; room: number; shade: number; middle: Point };

/** What lights the objects of a Tomb Raider III level, and where they stand, or null for any other file. */
export function readLitRooms(data: Uint8Array): { rooms: LitRoom[]; objects: PlacedObject[] } | null {
    const level = readLevelObjects(data);
    if (level === null || level.gameVersion !== 3) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let floorData = 0;
    const sectorAt = (at: number): Sector => {
        const none = (room: number): number | null => (room === 0xff ? null : room);
        const sector: Sector = {
            floor: view.getInt8(at + 5) * 256, ceiling: view.getInt8(at + 7) * 256,
            behind: null, below: none(data[at + 4]), above: none(data[at + 6]), split: false,
        };
        let entry = view.getUint16(at, true);
        for (let more = entry !== 0; more;) {
            const word = view.getUint16(floorData + entry++ * 2, true);
            const kind = word & 0x1f;
            if (kind === 1) sector.behind = view.getUint16(floorData + entry * 2, true) & 0xff;
            if (kind >= 7 && kind <= 18) sector.split = true;
            if (kind >= 1 && kind <= 3 || sector.split && kind >= 7 && kind <= 18) entry++;
            // A trigger is as long as what it sets off, and stands last.
            more = kind !== 4 && (word & 0x8000) === 0;
        }
        return sector;
    };
    try {
        const r = new Reader(data);
        r.skip(4 + 1792);
        r.arr32(TEXTURE_PAGE * 3);
        r.skip(4);
        const rooms: LitRoom[] = [];
        for (let n = r.u16(); n > 0; n--) {
            const x = r.s32();
            const z = r.s32();
            r.skip(8);
            r.arr32(2);
            r.arr16(32);
            const sizeZ = r.s16();
            const sizeX = r.s16();
            const sectors = r.at;
            r.skip(sizeZ * sizeX * 8);
            const ambient = r.s16();
            r.skip(2);
            const lights: RoomLight[] = [];
            for (let k = r.u16(); k > 0; k--) {
                const at = r.at;
                r.skip(24);
                lights.push({
                    x: view.getInt32(at, true), y: view.getInt32(at + 4, true), z: view.getInt32(at + 8, true),
                    color: [data[at + 12], data[at + 13], data[at + 14]], sun: data[at + 15] !== 0,
                    intensity: view.getInt32(at + 16, true), falloff: view.getInt32(at + 20, true),
                });
            }
            r.arr16(20);
            const water = (view.getUint16(r.at + 2, true) & 1) !== 0;
            r.skip(7);
            rooms.push({ x, z, sizeX, sizeZ, ambient, lights, water, sector: (sx, sz) => sectorAt(sectors + (sx * sizeZ + sz) * 8) });
        }
        floorData = r.at + 4;
        r.arr32(2);
        r.arr32(2); // object meshes
        r.arr32(4); // mesh pointers
        const animations = records(r, 32);
        r.arr32(6); // state changes
        r.arr32(8); // their ranges
        r.arr32(2); // animation commands
        r.arr32(4); // bones
        const frames = records(r, 2);
        const models = records(r, 18);
        // The middle of the box of the first frame, seen from the object's own point.
        const middles = new Map<number, Point>();
        for (let i = 0; i < models.count; i++) {
            const model = models.at + i * 18;
            const animation = view.getInt16(model + 16, true);
            if (animation < 0) continue;
            const box = frames.at + view.getUint32(animations.at + animation * 32, true);
            const between = (side: number): number => (view.getInt16(box + side * 4, true) + view.getInt16(box + side * 4 + 2, true)) / 2;
            middles.set(view.getInt32(model, true), { x: between(0), y: between(1), z: between(2) });
        }
        r.arr32(32); // static objects
        skipToTextures(r);
        r.arr32(20); // textures
        const items = records(r, 24);
        const objects = Array.from({ length: items.count }, (_, i): PlacedObject => {
            const at = items.at + i * 24;
            const id = view.getInt16(at, true);
            const [x, y, z] = [4, 8, 12].map((offset) => view.getInt32(at + offset, true));
            const turn = (view.getInt16(at + 16, true) / 0x8000) * Math.PI;
            const to = middles.get(id) ?? { x: 0, y: 0, z: 0 };
            return {
                at, id, room: view.getInt16(at + 2, true), x, y, z, shade: view.getInt16(at + 18, true),
                middle: { x: x + to.x * Math.cos(turn) + to.z * Math.sin(turn), y: y + to.y, z: z - to.x * Math.sin(turn) + to.z * Math.cos(turn) },
            };
        });
        return { rooms, objects };
    } catch {
        return null;
    }
}
