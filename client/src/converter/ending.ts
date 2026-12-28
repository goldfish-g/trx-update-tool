// How a game ends whose list of levels goes on to one its author did not
// send, most often because the list was made from the original's. The
// original programs, and TR1X, TR2X and TRX, show the statistics of the last
// level there is and then close, as they cannot open the next. So does the
// converted game, through a few lines of its game script.
//
// Where the original's levels stand behind the last one, they stay in the
// list and are fetched (references.ts): a save made in one of them, when the
// game still went on into them, loads as before. Nothing leads to them.

import { BASE_GAME_FILES } from './basefiles.generated.ts';
import { parseJSON5 } from './json5.ts';
import { wayKey, type WaysOn } from './legacy.ts';
import { GAME_ENDS } from './references.ts';
import { parseTR2Script } from './tombpc.ts';
import type { MappedFile } from './types.ts';

type AnyObj = Record<string, any>;

const isObject = (value: unknown): value is AnyObj => value !== null && typeof value === 'object' && !Array.isArray(value);
const fileName = (path: unknown): string => (typeof path === 'string' ? path : '').replace(/^.*[\\/]/, '').toLowerCase();

const TEXT = /\.(txt|html?|rtf|doc|md|me|1st|nfo)$/i;
const DATA_FOLDER = String.raw`(?:\bdata\b['"\s]*(?:sub-?)?(?:folder|directory|dir|portfolio)\b|\b(?:folder|directory|carpeta|directorio|cartella|directory|r.pertoire|ordner|verzeichnis)\b[\s"'\\/]*data\b)`;
const PUT = String.raw`\b(?:cop(?:y|ied|ia|ie|iar|iare|ier|iez)|kopier\w*|paste|extract|unzip|d.zipp\w*|entpack\w*|estra\w*|place[d]?|put|reempla\w*|sostitu\w*)\b`;
const INTO_DATA = new RegExp(`${PUT}[^]{0,160}?${DATA_FOLDER}|${DATA_FOLDER}[^]{0,80}?${PUT}|\\bhow to install tr ?[23] levels\\b`, 'i');

/**
 * Whether the files are to go into the player's own copy of the original,
 * where its levels are: no program comes with them, or a text of the author
 * says to put them into the game's data folder.
 */
export function goesIntoTheOriginal(upload: readonly MappedFile[]): boolean {
    if (!upload.some((file) => /\.exe$/i.test(file.path) && !/(setup|config|install|unins)[^\\/]*$/i.test(file.path))) return true;
    return upload.some((file) => TEXT.test(file.path) && file.data.length < 1e6
        && INTO_DATA.test(new TextDecoder('latin1').decode(file.data).replace(/\0/g, '').replace(/<[^>]*>/g, ' ')));
}

export type Ending = {
    notes: string[];
    /** The place in the list of the last level the player comes to. */
    last: number | null;
};

/**
 * Closes the game after the last level its author sent where the list goes
 * on to one that is missing. A game that has the way to a level of its own
 * behind a missing one stays as it is.
 */
export function closeAfterLastLevel(
    files: MappedFile[],
    modDir: string,
    gameVersion: number,
    upload: readonly MappedFile[],
    gameScript: string,
    ways: WaysOn = {},
): Ending {
    const none: Ending = { notes: [], last: null };
    const prefix = `games/${modDir}/`;
    const file = files.find((f) => f.path === prefix + 'gameflow.json5');
    if (!file) return none;
    let flow: AnyObj;
    try {
        flow = parseJSON5(new TextDecoder().decode(file.data)) as AnyObj;
    } catch {
        return none;
    }
    const levels: unknown[] = Array.isArray(flow?.levels) ? flow.levels : [];
    const brought = new Set(files.filter((f) => f.path.startsWith(prefix + 'levels/')).map((f) => fileName(f.path)));
    for (const path of [flow.title?.path].flat()) brought.delete(fileName(path));

    // The files of the levels in the order they are played, home left out.
    // The converted list leaves out what a script names and the archive
    // lacks, so there the script itself says it.
    const dat = files.find((f) => f.path === prefix + 'tombpc.dat');
    const script = dat && gameVersion >= 2 ? parseTR2Script(dat.data, gameVersion) : null;
    const order: { name: string; place: number }[] = [];
    if (script) {
        for (const number of script.newGame) {
            const name = fileName(script.filenames[number]);
            order.push({ name, place: levels.findIndex((level) => isObject(level) && level.type !== 'gym' && fileName(level.path) === name) });
        }
    } else {
        const seen = new Set<number>();
        for (let place = 0; place < levels.length && !seen.has(place); place++) {
            seen.add(place);
            const level = levels[place];
            if (!isObject(level) || level.type === 'gym' || level.type === 'dummy' || level.type === 'current') continue;
            order.push({ name: fileName([level.path].flat()[0]), place });
            if ((Array.isArray(level.sequence) ? level.sequence : []).some((event: unknown) => isObject(event) && GAME_ENDS.has(event.type))) break;
            const way = ways[wayKey(level.path)];
            if (way !== undefined) place = way - 1;
        }
    }
    const there = order.map(({ name, place }) => place >= 0 && brought.has(name));
    const at = there.lastIndexOf(true);
    if (at < 0 || at === order.length - 1) return none;
    const { name, place } = order[at];
    const level = levels[place] as AnyObj;
    if ((Array.isArray(level.sequence) ? level.sequence : []).some((event: unknown) => isObject(event) && GAME_ENDS.has(event.type))) return none;
    // Beside the original the next level may be there.
    const next = order[at + 1].name;
    if (next in (BASE_GAME_FILES[gameVersion]?.levels ?? {}) && goesIntoTheOriginal(upload)) return none;

    const key = name.replace(/\.[^.]+$/, '');
    const text = [
        'do',
        '  -- No level follows this one: its author did not send the next. The game',
        '  -- closes after its statistics, as it does on a PC.',
        '  local trx = _G.trx',
        '  trx.events.on_level_unload(function()',
        '    local level = trx.game.current_level',
        `    if level ~= nil and level.key == ${JSON.stringify(key)} and level.is_completed then`,
        '      trx.game.exit_game()',
        '    end',
        '  end)',
        'end',
        '',
    ].join('\n');
    const path = prefix + 'scripts/_game.lua';
    const own = files.find((f) => f.path === path);
    // A game script of the game's own replaces the shipped one, so a new one
    // starts with the shipped set-up.
    const before = own ? new TextDecoder().decode(own.data) : gameScript;
    const data = new TextEncoder().encode(before.replace(/\n*$/, '\n') + text);
    if (own) own.data = data;
    else files.push({ path, data });
    return { notes: ['Closes after the last level it brings, as on a PC: its list goes on to a level its author did not send.'], last: place };
}
