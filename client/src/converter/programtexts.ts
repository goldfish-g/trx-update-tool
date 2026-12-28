// The words of the original program that a game shows in TRX too: over its
// rings and on the passport, in its statistics, and the names of what Lara
// carries.
//
// The programs of Tomb Raider II and III take all their texts from the
// script, so an author could write them anew, in their own language or for
// their own story. A player on a PC reads those, whatever language they
// speak, so they stand in every language of the converted game. Where an
// author left what the English original says, TRX's own word stays, in the
// language of the player. Words of TRX's own menus, which the programs do not
// have, stay as they are.

import { readText } from './oldtext.ts';

/** The languages TRX comes with, besides the English of its first strings file. */
export const LANGUAGES = ['de', 'en-gb', 'es', 'fr', 'gd', 'it', 'pl', 'ru', 'uk'];

/** A text's place in the script of Tomb Raider II and of III, what it says there in English, and where TRX keeps it. */
type Text = readonly [two: number | null, three: number | null, original: string, path: string];

const GAME_TEXTS: readonly Text[] = [
    [0, 0, 'INVENTORY', 'general/inventory_ring/heading_inventory'],
    [1, 1, 'OPTION', 'general/inventory_ring/heading_option'],
    [2, 2, 'ITEMS', 'general/inventory_ring/heading_items'],
    [3, 3, 'GAME OVER', 'general/inventory_ring/heading_game_over'],
    [4, 4, 'Load Game', 'general/passport/load_game'],
    [5, 5, 'Save Game', 'general/passport/save_game'],
    [6, 6, 'New Game', 'general/passport/new_game'],
    [7, 7, 'Restart Level', 'general/passport/restart_level'],
    [8, 8, 'Exit to Title', 'general/passport/exit_to_title'],
    [10, 10, 'Exit Game', 'general/passport/exit_game'],
    [11, 11, 'Select Level', 'general/passport/select_level'],
    [35, 35, 'Statistics', 'objects/stopwatch_option/name'],
    [36, 36, 'Pistols', 'objects/pistols_item/name'],
    [37, 37, 'Shotgun', 'objects/shotgun_item/name'],
    [38, null, 'Automatic Pistols', 'objects/autos_item/name'],
    [null, 38, 'Desert Eagle', 'objects/desert_eagle_item/name'],
    [39, 39, 'Uzis', 'objects/uzis_item/name'],
    [40, 40, 'Harpoon Gun', 'objects/harpoon_gun_item/name'],
    [41, null, 'M16', 'objects/m16_item/name'],
    [null, 41, 'MP5', 'objects/mp5_item/name'],
    [null, 42, 'Rocket Launcher', 'objects/rocket_gun_item/name'],
    [42, 43, 'Grenade Launcher', 'objects/grenade_gun_item/name'],
    [43, 44, 'Flare', 'objects/flare_item/name'],
    [44, 45, 'Pistol Clips', 'objects/pistols_ammo_item/name'],
    [45, 46, 'Shotgun Shells', 'objects/shotgun_ammo_item/name'],
    [46, null, 'Automatic Pistol Clips', 'objects/autos_ammo_item/name'],
    [null, 47, 'Desert Eagle Clips', 'objects/desert_eagle_ammo_item/name'],
    [47, 48, 'Uzi Clips', 'objects/uzis_ammo_item/name'],
    [48, 49, 'Harpoons', 'objects/harpoon_gun_ammo_item/name'],
    [49, null, 'M16 Clips', 'objects/m16_ammo_item/name'],
    [null, 50, 'MP5 Clips', 'objects/mp5_ammo_item/name'],
    [null, 51, 'Rockets', 'objects/rocket_ammo_item/name'],
    [50, 52, 'Grenades', 'objects/grenade_ammo_item/name'],
    [51, 53, 'Small Medi Pack', 'objects/small_medipack_item/name'],
    [52, 54, 'Large Medi Pack', 'objects/large_medipack_item/name'],
    [56, 58, 'Game', 'objects/passport_option/name'],
    [57, 59, "Lara's Home", 'objects/photo_option/name'],
    [58, 60, 'LOADING', 'general/misc/loading'],
    [59, 61, 'Time Taken', 'general/stats/time_taken'],
    [60, 62, 'Secrets Found', 'general/stats/secrets'],
    [62, 64, 'Kills', 'general/stats/kills'],
    [63, 65, 'Ammo Used', 'general/stats/ammo_used'],
    [64, 66, 'Hits', 'general/stats/ammo_hits'],
    [66, 68, 'Distance Travelled', 'general/stats/distance_travelled'],
    [67, 69, 'Health Packs Used', 'general/stats/medipacks_used'],
    [69, 71, 'None', 'general/stats/none'],
    [70, 72, 'Finish', 'general/stats/assault_finish'],
    [71, 73, 'BEST TIMES', 'general/stats/assault_title'],
    [72, 74, 'No Times Set', 'general/stats/assault_no_times_set'],
    [75, 77, 'Final Statistics', 'general/stats/final_statistics'],
    [76, 78, 'of', 'general/stats/detail_fmt'],
    [77, 79, 'Story so far...', 'general/passport/story_so_far'],
    // The original English script has the names of the second and the fourth
    // artefact the wrong way round, and its program shows them so. TRX has
    // them right, which is what an author's are compared with.
    [null, 80, 'Infada Stone', 'objects/quest_item_1/name'],
    [null, 81, 'Element 115', 'objects/quest_item_2/name'],
    [null, 82, 'The Eye Of Isis', 'objects/quest_item_3/name'],
    [null, 83, 'Ora Dagger', 'objects/quest_item_4/name'],
    [null, 84, 'Savegame Crystal', 'objects/save_crystal_item/name'],
];

/** Those only the PC programs have, which stand behind the others. */
const PC_TEXTS: readonly Text[] = [
    [0, 0, 'Detail Levels', 'objects/graphics_option/name'],
    [1, 1, 'Demo Mode', 'general/misc/demo_mode'],
    [2, 2, 'Sound', 'objects/sound_option/name'],
    [3, 3, 'Controls', 'objects/controls_option/name'],
    [15, 15, '- EMPTY SLOT -', 'general/misc/empty_slot_fmt'],
];

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The author's own words, by the path TRX keeps them at. */
export function ownWords(gameTexts: readonly string[], pcTexts: readonly string[], gameVersion: number): Map<string, string> {
    const words = new Map<string, string>();
    for (const [table, texts] of [[GAME_TEXTS, gameTexts], [PC_TEXTS, pcTexts]] as const) {
        for (const [two, three, original, path] of table) {
            const place = gameVersion === 3 ? three : two;
            const text = place === null ? undefined : texts[place];
            if (text === undefined) continue;
            const word = readText(text);
            if (word === null || plain(word) === plain(original)) continue;
            words.set(path, path.endsWith('/detail_fmt') ? `%d ${word} %d` : word);
        }
    }
    return words;
}
