// The Russian letters some builders drew into the font of their levels.
//
// The old programs know no letters but those of English, so a Russian game
// draws its own over them and writes its words in what lies below: "BOKSAD"
// reads "ВОКЗАЛ" there. TRX has places of their own for Russian letters.
// The builder's go there, the words are written in them, and the letters
// they were drawn over are free again for the words of TRX's own.

import { CYRILLIC_PLACES } from './glyphs.generated.ts';
import { glyphFingerprint, type Glyph } from './level.ts';

/** What the old programs have at the first 52 places of their font. */
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** The font of Lara Croft Returns: under which letter each Russian one is drawn, and how it looks in the levels that have it (glyphFingerprint in level.ts). */
const DRAWN: Record<string, readonly [letter: string, ...shapes: string[]]> = {
    D: ['Л', '14x13:4967083b', '16x13:1ede5fc7', '14x13:b21cec1f', '15x13:49ef4289'],
    F: ['П', '14x13:6e90d1fc', '14x13:1d11ba58', '14x13:0fd85fe9', '14x13:77ea2ceb'],
    G: ['Ю', '16x13:84f8dba0', '16x14:33bb6288', '16x13:d1ab2e01', '16x14:337e0511'],
    I: ['У', '13x13:8a7ccb89', '15x13:4140becd', '13x13:390d633a', '14x13:14988618'],
    J: ['Б', '12x13:9e284f2f', '12x13:d1ac81c2', '12x13:1477cfe5', '12x13:34461898'],
    L: ['Г', '10x13:c8e7d6c3', '10x13:ee2dbee7', '10x13:6b9a8b01', '10x13:5bb5ec38'],
    N: ['И', '15x13:2b9ebdcf', '16x13:3f737c68', '16x13:c76868fe', '15x13:ba30dedb'],
    Q: ['Ы', '14x13:99372eb7', '14x13:e9cd935a'],
    R: ['Я', '13x13:26503a53', '12x13:e290b769', '12x13:9ad6a393', '13x13:a89efe8f'],
    S: ['З', '10x14:14d5c58e', '10x14:56a62aef', '10x14:cbef9dfc', '10x14:55a6295c'],
    U: ['Ж', '15x13:ed604a19', '16x14:d9332d01', '16x14:74df0e50', '15x13:abeb3109'],
    V: ['Д', '12x14:730fdc75', '12x14:9d7386e6', '11x14:d1de37cb', '12x14:1bb3fbc8'],
    W: ['Ш', '14x13:d585e2a4', '14x16:021295d2', '14x13:e0cc0c8c', '14x16:5a7cbd37'],
    Y: ['Й', '14x15:06e6ce0a', '14x16:f52ad0a9', '14x15:39d6f6ce', '14x16:9ab8a46d'],
    Z: ['Щ', '15x14:ecdcb2e5', '16x14:9daecb79', '14x14:45669abd', '15x14:6cf6288a'],
    b: ['Э', '11x14:79812698', '11x14:490bcb3d', '11x14:289c36b6', '11x14:c8fcb1c4'],
    c: ['Ъ', '13x13:cd5ad85a', '14x13:f2a359a3', '13x13:c8b7ced4', '14x13:6aef6e8f'],
    e: ['Ь', '12x13:00019ea2', '12x13:c3e04ba3', '12x13:7609c7ac', '12x13:f052c94d'],
    k: ['Ц', '13x15:a4404b59', '13x15:588c608b', '13x15:1cd5697b', '13x15:80a410d1'],
    w: ['Ф', '14x13:f0820acc', '16x13:423d5883', '15x13:ac83cd46', '15x13:ce69f883'],
    z: ['Ч', '13x13:c8c5737a', '14x13:b263abf2', '13x13:1efcdbd7', '14x13:47755e6e'],
};

/** Fewer than this many could be a likeness. */
const ENOUGH = 11;

/** The letters both alphabets have. */
const SHARED: Record<string, string> = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х' };

/** Whether the sprites a builder drew are Russian letters in the places of English ones. */
export function drawsRussian(glyphs: ReadonlyMap<number, Glyph>): boolean {
    let known = 0;
    for (const [place, glyph] of glyphs) {
        if (DRAWN[LATIN[place] ?? '']?.includes(glyphFingerprint(glyph)?.shape ?? '', 1)) known++;
    }
    return known >= ENOUGH;
}

/** What a letter of the old font reads. */
const russian = (sign: string): string | undefined => DRAWN[sign]?.[0] ?? SHARED[sign];

/** Those sprites, with each Russian letter at the place TRX has for it. The English ones, which no word of such a game is in, are TRX's. */
export function inRussianPlaces(glyphs: ReadonlyMap<number, Glyph>): Map<number, Glyph> {
    const placed = new Map<number, Glyph>();
    for (const [place, glyph] of glyphs) {
        const letter = russian(LATIN[place] ?? '');
        if (letter !== undefined) placed.set(CYRILLIC_PLACES[letter], glyph);
        else if (place >= LATIN.length) placed.set(place, glyph);
    }
    return placed;
}

/** A text written for such a font, in the letters a player read. TRX's signs (\{...}) and the numbers it fills in (%d) stay. */
export const readRussian = (text: string): string =>
    text.replace(/\\\{[^}]*\}|%\w|[A-Za-z]/g, (sign) => russian(sign) ?? sign);
