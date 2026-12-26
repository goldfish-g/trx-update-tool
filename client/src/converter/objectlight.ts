// The light of objects that only play their animation.
//
// The original Tomb Raider III lights an object by the room it was put into.
// TRX does so too, but while an animating object (slots 349 to 354) is on, TRX
// first looks up its room anew, half a click above it. A builder may have put
// it into the room whose light suits it, or right under the room above. The boat
// of "Hawksmoor" (TRCustoms 3603) belongs to a lit room, stands behind its wall,
// and ends up black in the dark room above.
//
// An object can have a light of its own in the level file, and then its room
// does not matter. So where the other room's light is clearly different, the
// object gets the light the original gave it. That comes from all sides alike,
// so a lamp counts with the share that its side of a round object gets.

import { madeForOriginal } from './engine.ts';
import { readLitRooms, type LitRoom, type PlacedObject } from './level.ts';
import type { MappedFile } from './types.ts';

const ANIMATING = new Set([349, 350, 351, 352, 353, 354]);

/** How far above an object TRX looks for its room. */
const ABOVE = 128;

/** From where on a difference counts as clear, of the 255 between black and full light. */
const CLEAR = 15;

/** The side of a sphere that faces a lamp gets half of its light on average. */
const LAMP_SHARE = 1 / 2;

type Light = [number, number, number];

/** The room TRX finds a point in, coming from another, or null where a floor or ceiling is split. */
export function roomAt(rooms: LitRoom[], from: number, x: number, y: number, z: number): number | null {
    const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);
    const sectorOf = (room: LitRoom) => {
        const sz = clamp((z - room.z) >> 10, 0, room.sizeZ - 1);
        const edge = sz === 0 || sz === room.sizeZ - 1 ? 1 : 0;
        return room.sector(clamp((x - room.x) >> 10, edge, room.sizeX - 1 - edge), sz);
    };
    let at = from;
    let sector = sectorOf(rooms[at]);
    // More steps than there are rooms would go in a circle.
    let steps = rooms.length;
    const go = (room: number): void => {
        at = room;
        sector = sectorOf(rooms[at]);
    };
    while (sector.behind !== null && steps-- > 0) go(sector.behind);
    if (y >= sector.floor) while (sector.below !== null && !sector.split && y >= sector.floor && steps-- > 0) go(sector.below);
    else while (sector.above !== null && !sector.split && y < sector.ceiling && steps-- > 0) go(sector.above);
    return sector.split || steps < 0 ? null : at;
}

/** What S_CalculateLight of the original gives an object in a room. */
function lightIn(room: LitRoom, { x, y, z }: PlacedObject): Light {
    let everywhere = ((0x1fff - room.ambient) >> 5) + 1;
    let brightest = 0;
    let lamp: Light = [0, 0, 0];
    let sun: Light = [0, 0, 0];
    for (const light of room.lights) {
        if (light.sun) {
            sun = light.color;
            continue;
        }
        const distance = Math.hypot((light.x - x) >> 2, (light.y - y) >> 2, (light.z - z) >> 2);
        if (distance > light.falloff) continue;
        const shade = light.intensity - (light.intensity * distance) / light.falloff;
        everywhere += shade >> 7;
        if (shade <= brightest) continue;
        brightest = shade;
        lamp = light.color.map((part) => (shade * part) / 0x2000) as Light;
    }
    return lamp.map((part, i) => Math.min(255, everywhere + (part + sun[i]) * LAMP_SHARE)) as Light;
}

const brightness = (light: Light): number => (light[0] + light[1] + light[2]) / 3;

export function keepObjectLight(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    if (gameVersion !== 3 || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/levels/`;
    const notes: string[] = [];
    for (const file of files) {
        if (!file.path.startsWith(prefix)) continue;
        const level = readLitRooms(file.data);
        if (level === null) continue;
        const own: [number, Light][] = [];
        for (const object of level.objects) {
            if (!ANIMATING.has(object.id) || object.shade >= 0 || !level.rooms[object.room]) continue;
            const room = roomAt(level.rooms, object.room, object.x, object.y - ABOVE, object.z);
            if (room === null || room === object.room) continue;
            const light = lightIn(level.rooms[object.room], object);
            if (Math.abs(brightness(light) - brightness(lightIn(level.rooms[room], object))) >= CLEAR) own.push([object.at + 18, light]);
        }
        if (own.length === 0) continue;
        file.data = file.data.slice();
        const view = new DataView(file.data.buffer);
        // Five bits for each of blue, green and red, in steps of eight.
        for (const [at, light] of own) view.setInt16(at, light.reduceRight((bits, part) => (bits << 5) | Math.min(31, Math.round(part / 8)), 0), true);
        notes.push(`Kept the light of ${own.length} animating object${own.length === 1 ? '' : 's'} of ${file.path.slice(prefix.length)}, which TRX moves into another room.`);
    }
    return notes;
}
