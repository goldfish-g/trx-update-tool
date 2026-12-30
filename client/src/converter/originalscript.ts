// What the scripts of Tomb Raider II and III say of their own levels.
//
// A level can come without a script, as its file alone. On a PC such a file
// takes the place of the original level of its name, and the game's own
// script plays it: by that level's number, with that level's music.

/** The levels in the script's order, each with the music it starts with, as the file TRX plays (tombpc.ts tr2RealTrack), or -1. */
const LEVELS: Record<number, [file: string, music: number][]> = {
    2: [
        ['assault', -1], ['wall', 29], ['boat', -1], ['venice', -1], ['opera', 27], ['rig', 54], ['platform', 54], ['unwater', 30],
        ['keel', 27], ['living', 30], ['deck', 27], ['skidoo', 29], ['monastry', -1], ['catacomb', 27], ['icecave', 27],
        ['emprtomb', 55], ['floating', 55], ['xian', 55], ['house', -1],
    ],
    3: [
        ['house', -1], ['jungle', 34], ['temple', 34], ['quadchas', 34], ['tonyboss', 30], ['shore', 32], ['crash', 33],
        ['rapids', 36], ['triboss', 30], ['roofs', 73], ['sewer', 74], ['tower', 31], ['office', 78], ['nevada', 33],
        ['compound', 27], ['area51', 27], ['antarc', 28], ['mines', 30], ['city', 26], ['chamber', 26], ['stpaul', 30],
    ],
};

/** The number and the music of the original level of this name, both -1 for another name. */
export function originalLevel(gameVersion: number, file: string): { number: number; music: number } {
    const name = file.split(/[\\/]/).pop()!.toLowerCase().replace(/\.[^.]+$/, '');
    const levels = LEVELS[gameVersion] ?? [];
    const number = levels.findIndex(([level]) => level === name);
    return { number, music: levels[number]?.[1] ?? -1 };
}
