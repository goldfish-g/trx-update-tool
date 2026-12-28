// Lara's look changing in the middle of a move.
//
// An animation can run effects 18, 19 and 20. The original then exchanges the
// meshes of the object that moves with those of mesh_swap_1, _2 or _3, and at
// effect 20 Lara puts on what lies in her place. The next time brings back
// what she wore. A few builders gave her a move that does so.
//
// TRX exchanges the meshes too, but dresses Lara from her outfit, so nothing
// shows. A script of the level's own does it here: it keeps whose meshes lie
// where, and puts them on her. TRX saves what the script keeps, so she wears
// the same after a load, and a level begins with her own look.
//
// A number a script claims no longer runs TRX's effect, for anyone in the
// level, and a look can be more than a change of clothes. So this is for the
// looks below, which were compared with the original program, in levels where
// nobody but Lara runs these effects.

import { madeForOriginal } from './engine.ts';
import { readLevelMoves } from './laramoves.ts';
import { readLevelObjects, type LevelObject, type LevelObjects } from './level.ts';
import type { MappedFile } from './types.ts';

const JOINTS = 15;
/** The animation command that runs an effect. */
const EFFECT = 6;

/** The effects, with the slot in Tomb Raider II and III and the name of the object they exchange meshes with. */
const EXCHANGES = [
    { effect: 18, slots: { 2: 97, 3: 122 }, key: 'mesh_swap_1' },
    { effect: 19, slots: { 2: 98, 3: 123 }, key: 'mesh_swap_2' },
    { effect: 20, slots: { 2: 99, 3: 124 }, key: 'mesh_swap_3' },
];

/** The looks, by the print of their meshes. */
const LOOKS = new Set([
    '19ff12e8', // TRCustoms 2271, jungle.tr2
    '5f57f83a', // 2280, jungle.tr2
    '507360e9', // 2626, midas.tr2
    '0ad501e3', // 3857, site.tr2
]);

/** A short name for the shape of an object's first 15 meshes. */
export function lookPrint(data: Uint8Array, level: LevelObjects, object: LevelObject): string | null {
    if (object.meshCount < JOINTS) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let hash = 0x811c9dc5;
    for (let i = 0; i < JOINTS; i++) {
        const pointer = level.meshPointers[object.firstMesh + i];
        if (pointer === undefined || level.meshDataStart + pointer + 12 > level.meshDataEnd) return null;
        const at = level.meshDataStart + pointer + 10;
        const corners = view.getInt16(at, true);
        if (corners < 0 || at + 2 + corners * 6 > level.meshDataEnd) return null;
        for (let j = 0; j < 2 + corners * 6; j += 2) hash = Math.imul(hash ^ view.getUint16(at + j, true), 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/**
 * The effects one of Lara's moves runs, each with the object it exchanges
 * meshes with; null where the look is not one of those above. For an object
 * the level lacks the original takes the level's first meshes, which are
 * Lara's own, so nothing changes hands (3857).
 */
function exchangesOf(data: Uint8Array, looks: ReadonlySet<string>): { effect: number; key: string | null }[] | null {
    const lara = readLevelMoves(data);
    const level = readLevelObjects(data);
    if (!lara || !level) return null;
    const run = new Set(lara.moves.flatMap((move) => move.commands).filter(([kind]) => kind === EFFECT).map((command) => command[2]! & 0x3fff));
    let known = false;
    const found: { effect: number; key: string | null }[] = [];
    for (const { effect, slots, key } of EXCHANGES) {
        if (!run.has(effect)) continue;
        const object = level.objects.find((other) => other.id === slots[lara.game]);
        found.push({ effect, key: object ? key : null });
        if (!object) continue;
        if (!looks.has(lookPrint(data, level, object) ?? '')) return null;
        known = true;
    }
    return known ? found : null;
}

function script(exchanges: readonly { effect: number; key: string | null }[]): string {
    return [
        'do',
        '  -- One of Lara\'s moves changes her look; see the converter\'s laralook.ts.',
        '  local trx = _G.trx',
        '  local lara = trx.lara',
        '  local store = trx.store.level',
        '',
        '  local function put_on(mesh)',
        '    local worn = store.look and store.look.worn or "lara"',
        '    if worn == "lara" then',
        '      lara.clear_mesh(mesh)',
        '    else',
        '      lara.set_mesh(mesh, trx.catalog.objects[worn], mesh)',
        '    end',
        '  end',
        '',
        '  local function dress()',
        `    for mesh = 0, ${JOINTS - 1} do put_on(mesh) end`,
        '  end',
        '',
        '  -- Runs an effect of the original: whose meshes lie in Lara\'s place and in',
        '  -- that of the other object, if the level has it, and what she wears.',
        '  local function run(effect, key, item_num)',
        '    if lara.item == nil or item_num ~= lara.item.num then return end',
        '    local look = store.look or { lara = "lara" }',
        '    if key ~= nil then look.lara, look[key] = look[key] or key, look.lara end',
        '    if effect == 20 then look.worn, look.bare = look.lara, true end',
        '    store.look = look',
        '    if effect == 20 then',
        '      dress()',
        '      -- The guns in her holsters lie on the thighs she took off, and come back',
        '      -- when she puts them away the next time.',
        '      lara.holsters_visible = false',
        '    end',
        '  end',
        '',
        ...exchanges.map(({ effect, key }) => `  trx.events.on_flip_effect(${effect}, function(_, item_num) run(${effect}, ${key === null ? 'nil' : `"${key}"`}, item_num) end)`),
        '  trx.events.on_game_start(function()',
        '    dress()',
        '    -- TRX shows the guns again after a load.',
        '    if store.look and store.look.bare then lara.holsters_visible = false end',
        '  end)',
        '',
        '  -- TRX gives her a fighting face while she shoots, as the original does, and',
        '  -- after it the head of her outfit; with another outfit too.',
        '  trx.events.after_control(function()',
        '    local look = store.look',
        '    if look == nil then return end',
        '    local shooting = lara.gun_status == lara.GunState.READY and trx.input.is_held(trx.input.Role.ACTION)',
        '    if look.worn and look.worn ~= "lara" and not shooting then put_on(lara.Mesh.HEAD) end',
        '    if look.bare and lara.holsters_visible then',
        '      look.bare = nil',
        '      store.look = look',
        '    end',
        '  end)',
        'end',
        '',
    ].join('\n');
}

/** Gives a level whose Lara changes her look in a move the script that does it. */
export function keepLaraLooks(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[], looks: ReadonlySet<string> = LOOKS): string[] {
    if ((gameVersion !== 2 && gameVersion !== 3) || !madeForOriginal(upload)) return [];
    const prefix = `games/${modDir}/`;
    const names: string[] = [];
    for (const file of files.filter((other) => other.path.startsWith(prefix + 'levels/') && /\.tr2$/i.test(other.path))) {
        const exchanges = exchangesOf(file.data, looks);
        if (!exchanges) continue;
        const name = file.path.slice(prefix.length + 'levels/'.length);
        const path = `${prefix}scripts/${name.split('/').pop()!.toLowerCase().replace(/\.[^.]+$/, '')}.lua`;
        const own = files.find((other) => other.path === path);
        const text = script(exchanges);
        if (own) own.data = new TextEncoder().encode(new TextDecoder().decode(own.data).replace(/\n*$/, '\n') + text);
        else files.push({ path, data: new TextEncoder().encode(text) });
        names.push(name);
    }
    if (names.length === 0) return [];
    return [`Lara's look changes in one of her moves in ${names.join(', ')}, as the builder made it.`];
}
