// How a game ends whose list of levels goes on to one its author did not
// send, most often because the list was made from the original's. The
// original programs, and TR1X, TR2X and TRX, show the statistics of the last
// level there is and then close, as they cannot open the next. So does the
// converted game, through a few lines of its game script. TR1X, TR2X and TRX
// close as well where a level ends with a scene that is missing, the original
// programs of II and III pass over it.
//
// A Tomb Raider I game has no script. Its program has the list of levels built
// in, with a scene after some of them, and closes at the first of these files
// that is missing, a scene as well. Lara's home is no part of the list: it
// leads back to the title, without statistics.
//
// Where the original's levels stand behind the last one, they stay in the
// list and are fetched (references.ts): a save made in one of them, when the
// game still went on into them, loads as before. Nothing leads to them.

import { BASE_GAME_FILES } from './basefiles.generated.ts';
import { madeForOriginal, names } from './engine.ts';
import { TR1_PROGRAM_LEVELS } from './gameflow.ts';
import { parseJSON5 } from './json5.ts';
import { wayKey, type WaysOn } from './legacy.ts';
import { GAME_ENDS } from './references.ts';
import { STARTING_SETTINGS } from './settings.ts';
import { parseTR2Script } from './tombpc.ts';
import type { MappedFile } from './types.ts';

type AnyObj = Record<string, any>;

const isObject = (value: unknown): value is AnyObj => value !== null && typeof value === 'object' && !Array.isArray(value);
const fileName = (path: unknown): string => (typeof path === 'string' ? path : '').replace(/^.*[\\/]/, '').toLowerCase();

const TEXT = /\.(txt|html?|rtf|doc|md|me|1st|nfo)$/i;
const DATA_FOLDER = String.raw`(?:\bdata\b['"\s]*(?:sub-?)?(?:folder|directory|dir|portfolio)\b|\b(?:folder|directory|carpeta|directorio|cartella|r.pertoire|ordner|verzeichnis)\b[\s"'\\/]*data\b)`;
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
        && INTO_DATA.test(new TextDecoder('latin1').decode(file.data).replace(/\0/g, '').replace(/<\/?[a-z!][^<>]{0,300}>/gi, ' ')));
}

/** The scenes Tomb Raider I plays after a level, and whether the statistics of that level come first. */
const TR1_SCENES: Record<string, { scene: string; afterStats: boolean }> = {
    'level3b.phd': { scene: 'cut1.phd', afterStats: false },
    'level7b.phd': { scene: 'cut2.phd', afterStats: false },
    'level10a.phd': { scene: 'cut3.phd', afterStats: true },
    'level10b.phd': { scene: 'cut4.phd', afterStats: false },
};

/**
 * The lists of levels the Tomb Raider I programs that come with a game have
 * built in: that of the game, of its add-on, or both. None where the title
 * level is missing, as such a game starts only in the player's own copy of the
 * original, where its levels are.
 */
function levelsBuiltIn(upload: readonly MappedFile[]): string[][] {
    if (!upload.some(({ path }) => fileName(path) === 'title.phd')) return [];
    const programs = upload.filter(({ path }) => /\.exe$/i.test(path));
    return TR1_PROGRAM_LEVELS.map((list) => list.map((name) => `${name}.phd`)).filter((list) => programs.some((program) => list.every((name) => names(program, `data\\${name}`))));
}

/** A level in the order of play: its file, its place in the list, and whether the game ends by itself after it. */
type Step = { name: string; place: number; ends: boolean };

const endsGame = (events: unknown[]): boolean => events.some((event) => isObject(event) && GAME_ENDS.has(event.type));

/** Puts more at the end of the game's script. One of its own replaces the shipped one, so a new one starts with the shipped set-up. */
export function addToGameScript(files: MappedFile[], modDir: string, gameScript: string, text: string): void {
    const path = `games/${modDir}/scripts/_game.lua`;
    const own = files.find((f) => f.path === path);
    const before = own ? new TextDecoder().decode(own.data) : gameScript;
    const data = new TextEncoder().encode(before.replace(/\n*$/, '\n') + text);
    if (own) own.data = data;
    else files.push({ path, data });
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
    const scenes: unknown[] = Array.isArray(flow?.cutscenes) ? flow.cutscenes : [];
    const brought = new Set(files.filter((f) => f.path.startsWith(prefix + 'levels/')).map((f) => fileName(f.path)));
    for (const path of [flow.title?.path].flat()) brought.delete(fileName(path));
    const settings = files.find((f) => f.path === prefix + STARTING_SETTINGS);
    const plays = !settings || !/"enable_cutscenes"\s*:\s*false/.test(new TextDecoder().decode(settings.data));
    /** The missing scene an event plays, by the name of its file. */
    const missingScene = (event: unknown): string | null => {
        if (!plays || !isObject(event) || event.type !== 'play_cutscene') return null;
        const scene = scenes[event.cutscene_id];
        const name = fileName(isObject(scene) ? [scene.path].flat()[0] : null);
        return name === '' || brought.has(name) ? null : name;
    };

    // The files of the levels in the order they are played, home left out.
    // The converted list leaves out what a script names and the archive
    // lacks, so there the script itself says it.
    const dat = files.find((f) => f.path === prefix + 'tombpc.dat');
    const script = dat && gameVersion >= 2 ? parseTR2Script(dat.data, gameVersion) : null;
    const order: Step[] = [];
    /** The first level that ends with a missing scene, by its place in the order. */
    let sceneAt = -1;
    const builtIn = gameVersion === 1 && madeForOriginal(upload) ? levelsBuiltIn(upload) : [];
    for (const level of levels) {
        if (builtIn.length === 0 || !isObject(level) || level.type !== 'gym' || !Array.isArray(level.sequence)) continue;
        level.sequence = [...level.sequence.filter((event) => !isObject(event) || (event.type !== 'level_stats' && event.type !== 'level_complete')), { type: 'exit_to_title' }];
        file.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    }
    // Where home is all there is, a new game finds no first level: the program closes.
    if (builtIn.length > 0 && levels.length > 0 && levels.every((level) => isObject(level) && level.type === 'gym')) {
        addToGameScript(files, modDir, gameScript, [
            'do',
            '  -- Lara\'s home is all there is. A new game closes, as it does on a PC, where',
            '  -- the program does not find its first level.',
            '  local trx = _G.trx',
            '  trx.game.start_new_game = function()',
            '    trx.game.exit_game()',
            '  end',
            'end',
            '',
        ].join('\n'));
        return none;
    }
    // A program whose first level is missing closes at once. Where both start, the way through ours leads from one to the other.
    const [played, another] = builtIn.filter(([first]) => brought.has(first!));
    if (another !== undefined) return none;
    if (played !== undefined) {
        played.forEach((name, i) => {
            order.push({ name, place: levels.findIndex((level) => isObject(level) && fileName(level.path) === name), ends: i === played.length - 1 });
            const scene = TR1_SCENES[name]?.scene;
            if (sceneAt < 0 && brought.has(name) && scene !== undefined && !brought.has(scene)) sceneAt = i;
        });
    } else if (script) {
        for (const number of script.newGame) {
            const name = fileName(script.filenames[number]);
            order.push({ name, place: levels.findIndex((level) => isObject(level) && level.type !== 'gym' && fileName(level.path) === name), ends: endsGame(script.sequences[number] ?? []) });
        }
    } else {
        const seen = new Set<number>();
        for (let place = 0; place < levels.length && !seen.has(place); place++) {
            seen.add(place);
            const level = levels[place];
            if (!isObject(level) || level.type === 'gym' || level.type === 'dummy' || level.type === 'current') continue;
            const events: unknown[] = Array.isArray(level.sequence) ? level.sequence : [];
            order.push({ name: fileName([level.path].flat()[0]), place, ends: endsGame(events) });
            if (sceneAt < 0 && brought.has(order.at(-1)!.name) && events.some((event) => missingScene(event) !== null)) sceneAt = order.length - 1;
            if (order.at(-1)!.ends) break;
            const way = ways[wayKey(level.path)];
            if (way !== undefined) place = way - 1;
        }
    }
    const there = order.map(({ name, place }) => place >= 0 && brought.has(name));
    /** Beside the original, what is missing here may be there. */
    const inOriginal = (name: string): boolean => played === undefined && name in (BASE_GAME_FILES[gameVersion]?.levels ?? {}) && goesIntoTheOriginal(upload);
    let closing: Step[] = [];
    const at = there.lastIndexOf(true);
    if (at >= 0 && at < order.length - 1 && !order[at].ends && !inOriginal(order[at + 1].name)) {
        closing = [order[at]];
        // A list with a second copy of its levels goes to the title before
        // the copies (gameflow.ts). Here the game closes instead.
        const { sequence } = levels[order[at].place] as AnyObj;
        if (script && Array.isArray(sequence) && sequence.at(-1)?.type === 'exit_to_title') {
            sequence[sequence.length - 1] = { type: 'level_complete' };
            file.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
        }
    }
    if (sceneAt >= 0) {
        const level = levels[order[sceneAt].place] as AnyObj;
        const events = level.sequence as unknown[];
        const built = played === undefined ? undefined : TR1_SCENES[order[sceneAt].name];
        if (!inOriginal(built?.scene ?? events.map(missingScene).find((name) => name !== null)!)) {
            // An own level behind it is only for the saves made there.
            closing = [order[sceneAt], ...closing.filter((entry) => entry !== order[sceneAt])];
            level.sequence = events.filter((event) => missingScene(event) === null && (built?.afterStats !== false || !isObject(event) || event.type !== 'level_stats'));
            file.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
        }
    }
    if (closing.length === 0) return none;

    const is = closing.map(({ name }) => `level.key == ${JSON.stringify(name.replace(/\.[^.]+$/, ''))}`).join(' or ');
    const text = [
        'do',
        '  -- No level follows this one: its author did not send what comes next. The',
        '  -- game closes after its statistics, as it does on a PC.',
        '  local trx = _G.trx',
        '  local played',
        '  trx.events.on_level_unload(function()',
        '    local level = trx.game.current_level',
        '    -- A scene after the level is a level of its own.',
        '    if level ~= nil and level.type == trx.game.LevelType.CUTSCENE then',
        '      level = played',
        '    end',
        '    played = level',
        `    if level ~= nil and ${closing.length > 1 ? `(${is})` : is} and level.is_completed then`,
        '      trx.game.exit_game()',
        '    end',
        '  end)',
        'end',
        '',
    ].join('\n');
    addToGameScript(files, modDir, gameScript, text);
    const scene = closing[0] === order[sceneAt];
    return { notes: [`Closes after ${scene ? closing[0].name : 'the last level it brings'}, as on a PC: ${scene ? 'that level ends with a scene' : 'its list goes on to a level'} its author did not send.`], last: closing[0].place };
}
