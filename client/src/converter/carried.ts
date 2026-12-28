// What Lara carries in a level that has no model of it for the inventory ring.

import { BASE_FILES } from '../templates/base/index.ts';
import { parseJSON5 } from './json5.ts';
import { addMeshObject, readLevelObjects, type LevelData } from './level.ts';
import type { MappedFile } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/** Each gun by what the ring shows for it, with the object of Lara's moves with it. */
const GUN_MOVES: Record<string, string> = Object.fromEntries(
    ['pistols', 'shotgun', 'desert_eagle', 'uzis', 'harpoon_gun', 'mp5', 'rocket_gun', 'grenade_gun'].map((gun) => [`${gun}_option`, `lara_${gun}`]),
);
/** What stays with her from level to level, and what she leaves behind at the end of one. */
const KEPT = /^(?:pistols|shotgun|desert_eagle|uzis|harpoon_gun|mp5|rocket|grenade)(?:_gun|_ammo)?_item$|_medipack_item$|^(?:flare|flares_box)_item$/;
const LEFT_BEHIND = /^(?:key|puzzle|pickup|quest)_item_\d$/;
/** What the ring shows for something she picks up. */
const ringObject = (item: string) => (item === 'flare_item' ? 'flares_box_option' : item.replace('_item', '_option'));
/** A mesh without anything in it: its centre, its size, and how many points, normals and faces of each kind it has. */
const EMPTY_MESH = new Uint8Array(22);

/** What the game flow gives Lara, at a start or for secrets. */
function giftsOf(gameflow: MappedFile | undefined): string[] {
    const flow = gameflow ? parseJSON5(new TextDecoder().decode(gameflow.data)) as AnyObj : {};
    return (Array.isArray(flow.levels) ? flow.levels : [])
        .flatMap((level: AnyObj) => (Array.isArray(level?.sequence) ? level.sequence : []))
        .filter((event: AnyObj) => (event?.type === 'give_item' || event?.type === 'add_secret_reward') && typeof event.object_id === 'string')
        .map((event: AnyObj) => event.object_id);
}

/**
 * Lets Lara have what a level of Tomb Raider III has no model of for the
 * inventory ring. tomb3.exe gave it to her all the same: the ring has a place
 * for it, with its name and nothing to see. TRX gives her only what the ring
 * can show, as tomb2.exe did, so she had no pistols, no medipacks or no key
 * there. So such a level gets a model without a mesh in it, for what the game
 * gives her and what lies in its levels. Returns how many levels got any.
 */
export function carryWithoutModels(
    levels: { numbers: Map<string, number>; data: Map<string, LevelData> },
    files: Map<string, MappedFile>,
    gameflow: MappedFile | undefined,
): number {
    const names = new Map([...(BASE_FILES['tr3/catalog_objects.csv'] ?? '').matchAll(/^(\d+),\s*(\w+)/gm)].map((m) => [+m[1]!, m[2]!]));
    const numbers = new Map([...names].map(([number, name]) => [name, number]));
    const lying = (key: string) => (levels.data.get(key)?.items ?? []).map((item) => names.get(item.objectId) ?? '');
    const kept = [
        'pistols_item', 'small_medipack_item', 'large_medipack_item', 'flare_item',
        ...giftsOf(gameflow), ...[...levels.numbers.keys()].flatMap(lying),
    ].filter((item) => KEPT.test(item));
    let changed = 0;
    for (const [key, number] of levels.numbers) {
        const file = files.get(key)!;
        const objects = new Map((readLevelObjects(file.data)?.objects ?? []).map((object) => [names.get(object.id), object]));
        if (!objects.has('lara')) continue;
        const here = lying(key);
        const wanted = new Set(['stopwatch_option']);
        // At home, level 0, she has nothing of what stays with her.
        for (const item of [...(number === 0 ? [] : kept), ...here.filter((name) => LEFT_BEHIND.test(name))]) {
            // TRX draws a thing on the floor from the ring's model where it has no mesh of its own.
            const own = objects.get(item);
            if (here.includes(item) && (own === undefined || own.meshCount > 0x7fff)) continue;
            // Without her moves with a gun Lara could not draw it.
            const moves = GUN_MOVES[ringObject(item)];
            if (moves === undefined || objects.has(moves)) wanted.add(ringObject(item));
        }
        const missing = [...wanted].filter((name) => numbers.has(name) && !objects.has(name));
        for (const name of missing) file.data = addMeshObject(file.data, readLevelObjects(file.data)!, numbers.get(name)!, [EMPTY_MESH]);
        if (missing.length > 0) changed++;
    }
    return changed;
}
