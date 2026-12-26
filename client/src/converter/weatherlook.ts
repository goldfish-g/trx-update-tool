// How rain and snow look in a game made for the original Tomb Raider III.
//
// TRX draws them its own way, in the original levels as well. Measured in Thames
// Wharf, Antarctica and builders' levels, each over 48 pictures from the same spot:
//
// - The original draws a raindrop as a line one pixel wide on a screen of 640 by
//   480. TRX's is two units of the level wide, less than a pixel from a block
//   away on, and fades out along its length. As many of them can be told apart,
//   but each shows less than half as much. Only TRX could change that: twice the
//   drops come close, and take a third of the pictures a slow device can draw.
// - The community's tomb3 has brighter rain of its own, which only ever lightens
//   what is behind it. The PlayStation's does so too, and TRX has that one as a
//   setting. The retail program's darkens a bright sky, as TRX's usual rain does.
// - No program for the PC had splashes where rain lands.
// - The original draws a snowflake up to 8 pixels wide however far it is. TRX's
//   is at most 16 units, and its picture leaves more than half of that empty.
//   With a picture that nearly fills it and twice the flakes there is between two
//   thirds and a little more of the white the original has in the air, instead of
//   a third. Snow is cheap to draw.
//
// The kind of rain is up to settings, which the players may change. The flake is
// an injection of the levels it snows in. How heavy it falls is up to the levels'
// scripts (levelrules.ts).

import { ICT_TEXTURE_DATA, ICT_TEXTURE_INFO, IDT_PALETTE, IDT_SPRITE_SEQUENCES, IDT_SPRITE_TEXTURES, IDT_TEXTURE_PAGES, OBJ_TYPE_OBJECT, PAGE, writeInjection } from './font.ts';
import { addStartingSettings } from './settings.ts';
import type { MappedFile } from './types.ts';

/** How heavy snow falls (trx.weather.severity). */
export const SNOW_SEVERITY = 2;

const FLAKE_FILE = 'original_snow.bin';

/** The object TRX draws the snow with (catalog_objects.csv of TR3). */
const SNOWFLAKE = 377;

/** The width of the flake's picture, how much of it the flake takes, and how much of the flake is its soft edge. */
const SIZE = 32;
const FILLED = 15 / 16;
const SOFT = 0.3;

/** An injection with a snowflake that nearly fills its picture. */
function flakeInjection(): Uint8Array {
    const pages = new Uint8Array(PAGE * 5); // 32 bits for each pixel, then its place in the palette
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const distance = Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) / (SIZE / 2 * FILLED);
            const light = Math.round(255 * Math.min(1, Math.max(0, (1 - distance) / SOFT)));
            if (light > 0) pages.set([light, light, light, 255], (y * 256 + x) * 4);
        }
    }
    const sprite = new Uint8Array(16); // page, x and y stay 0
    const spriteView = new DataView(sprite.buffer);
    [SIZE * 256 - 1, SIZE * 256 - 1, -SIZE, -SIZE, SIZE, SIZE].forEach((value, i) => spriteView.setInt16(4 + i * 2, value, true));
    const sequence = new Uint8Array(12);
    const sequenceView = new DataView(sequence.buffer);
    sequenceView.setInt32(0, OBJ_TYPE_OBJECT, true);
    sequenceView.setInt32(4, SNOWFLAKE, true);
    sequenceView.setInt16(8, -1, true); // one sprite, the first
    return writeInjection({
        major: 1,
        type: 0,
        tests: new Uint8Array(4), // none
        chunks: [
            { type: ICT_TEXTURE_DATA, version: 1, blocks: [
                { type: IDT_PALETTE, count: 256, data: new Uint8Array(768) },
                { type: IDT_TEXTURE_PAGES, count: 1, data: pages },
            ] },
            { type: ICT_TEXTURE_INFO, version: 1, blocks: [
                { type: IDT_SPRITE_TEXTURES, count: 1, data: sprite },
                { type: IDT_SPRITE_SEQUENCES, count: 1, data: sequence },
            ] },
        ],
    });
}

/** Gives the levels and cutscenes with rain or snow the look closest to that in the program they were made for. */
export function keepWeatherLook(files: MappedFile[], modDir: string, entries: { weather_type?: string; injections?: string[] }[], brightRain: boolean): void {
    if (entries.some((entry) => entry.weather_type === 'rain')) {
        addStartingSettings(files, modDir, 'visuals', { ...(brightRain ? { enable_ps1_rain: true } : {}), enable_rain_splashes: false });
    }
    const snowy = entries.filter((entry) => entry.weather_type === 'snow');
    if (snowy.length === 0) return;
    for (const entry of snowy) entry.injections = [...(entry.injections ?? []), FLAKE_FILE];
    files.push({ path: `games/${modDir}/injections/${FLAKE_FILE}`, data: flakeInjection() });
}
