// How many secrets there are, in the statistics after a level and at the end.
//
// TRX counts those that lie in the levels. The original programs have numbers
// of their own instead, and say "0 of 3" also where the builder of the level
// put none there or more:
//
// - Tomb Raider I has one built in for each of its files, 3 for the first.
//   Some authors changed them in the program, one to "0 of 0" (TRCustoms 3316).
// - Tomb Raider III has one built in for each place in the list of levels, 6
//   for the first, says "None" for 0, and adds them all up at the end, those
//   of levels the game does not have too. Authors changed these as well. The
//   community's own program takes the number from the script where it has one.
// - Tomb Raider II draws the dragons found, or says "None", unless the script
//   says there are none. At the end it counts three for each level but the
//   last two. TR2Main counts those as well, and takes the script's number
//   where it has one.
//
// TRX has no setting for it, so a few lines of the game's script say it where
// they differ. Without the part of TRX they change, its own numbers stay.

import { addToGameScript } from './ending.ts';
import { findBytes, madeForOriginal, names as hasName } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { readLevel, secretsOf } from './level.ts';
import { besideProgram } from './programpictures.ts';
import { parseTR2Script } from './tombpc.ts';
import type { MappedFile } from './types.ts';

/** The levels of Tomb Raider I by their files, in the order of the program's list, with the numbers of the original and of Unfinished Business. */
const ORIGINAL = { gym: 0, level1: 3, level2: 3, level3a: 5, level3b: 3, level4: 4, level5: 3, level6: 3, level7a: 3, level7b: 2, level8a: 3, level8b: 3, level8c: 1, level10a: 3, level10b: 3, level10c: 3 };
const ADD_ON = { egypt: 3, cat: 4, end: 2, end2: 1 };

/** The numbers of Tomb Raider III, in the order of its levels. */
const ORIGINAL_3 = [0, 6, 4, 5, 0, 3, 3, 3, 1, 5, 5, 6, 1, 3, 2, 3, 3, 3, 3];

/** The dragons of Tomb Raider II, by their numbers as objects. */
const DRAGONS = [190, 191, 192];

/** Where a program reads the number of a level: what stands before and behind the address of its list, and how wide the numbers are. */
type Read = { before: number[]; behind: number[]; width: 1 | 2 | 4 };

/** Tomb Raider I, with the end of a loop over the secrets found: from a list of bytes, or of longs in the program of the add-on. */
const READS_FIRST: Read = { before: [0x49, 0x75, 0xed, 0x0f, 0xbe, 0x8d], behind: [], width: 1 };
const READS_ADD_ON: Read = { before: [0x49, 0x75, 0xed, 0x8b, 0x0c, 0xad], behind: [], width: 4 };
/** Tomb Raider III, with a jump past the number where it is 0: the original program, and the community's. */
const READS_THIRD: Read = { before: [0x66, 0x8b, 0x04, 0x45], behind: [0x66, 0x3b, 0xc6, 0x74], width: 2 };
const READS_COMMUNITY: Read = { before: [0x0f, 0xb7, 0x04, 0x45], behind: [0x66, 0x85, 0xc0, 0x74], width: 2 };

/** What stands before that list in the program of Tomb Raider I for DOS: the end of a list of the numbers 0 to 21. */
const DOS_BEFORE = [0x12, 0, 0x13, 0, 0x14, 0, 0x15, 0, 0xff, 0xff];

/** So many numbers of the list the program for DOS has built in, or null where this is another one. */
function builtInForDOS(program: Uint8Array, count: number): number[] | null {
    const start = findBytes(program, Uint8Array.from(DOS_BEFORE)) + DOS_BEFORE.length;
    return start < DOS_BEFORE.length || start + count > program.length ? null : [...new Int8Array(program.slice(start, start + count).buffer)];
}

/** So many numbers of the list a program for Windows has built in, or null where this is another one. */
function builtIn(program: Uint8Array, { before, behind, width }: Read, count: number): number[] | null {
    const view = new DataView(program.buffer, program.byteOffset, program.byteLength);
    for (let read = 0; (read = findBytes(program, Uint8Array.from(before), read)) >= 0; read++) {
        const place = read + before.length;
        if (behind.some((byte, i) => program[place + 4 + i] !== byte)) continue;
        const header = view.getUint32(60, true);
        const address = view.getUint32(place, true) - view.getUint32(header + 52, true);
        const sections = header + 24 + view.getUint16(header + 20, true);
        for (let section = sections; section < sections + view.getUint16(header + 6, true) * 40; section += 40) {
            const at = address - view.getUint32(section + 12, true);
            if (at < 0 || at >= view.getUint32(section + 16, true)) continue;
            const start = view.getUint32(section + 20, true) + at;
            return Array.from({ length: count }, (_, i) => (width === 1 ? view.getInt8(start + i) : width === 2 ? view.getInt16(start + i * 2, true) : view.getInt32(start + i * 4, true)));
        }
    }
    return null;
}

/** The programs beside a game: the one that starts it before a library it loads. */
function programsOf(upload: readonly MappedFile[]): Uint8Array[] {
    const beside = [...besideProgram(upload)].filter(([path]) => /^[^/]+\.(exe|dll)$/.test(path));
    return beside.sort(([a], [b]) => Number(a.endsWith('.dll')) - Number(b.endsWith('.dll'))).map(([, { data }]) => data);
}

const first = <T>(programs: Uint8Array[], read: (program: Uint8Array) => T | null): T | null =>
    programs.reduce<T | null>((found, program) => found ?? read(program), null);

/** What the program says: how many secrets a level has, by its file, and for the end the sum and the levels it looks for them in. */
type Said = { levels: Record<string, number>; all: number; within: string[] };

const stem = (path: unknown): string => String(path).replace(/^.*[\\/]|\.[^.]+$/g, '').toLowerCase();

function said(gameVersion: number, upload: readonly MappedFile[], script: ReturnType<typeof parseTR2Script>): Said | null {
    if (gameVersion === 1) {
        // A PC of today does not start the program for DOS where the other is there. The demo of 1996 has 2 for the second level (TRCustoms 2492).
        const programs = programsOf(upload);
        const levels = [[ORIGINAL, READS_FIRST], [ADD_ON, READS_ADD_ON]].flatMap(([list, reads]) => {
            const count = Object.keys(list!).length;
            const own = first(programs, (program) => builtIn(program, reads as Read, count)) ?? (list === ORIGINAL ? first(programs, (program) => builtInForDOS(program, count)) : null);
            return Object.entries(list!).map(([name, number], i) => [name, own?.[i] ?? number as number] as const);
        });
        return { levels: Object.fromEntries(levels), all: 0, within: [] };
    }
    if (script === null) return null;
    const names = script.filenames.map(stem);
    if (gameVersion === 2) {
        const levels = Object.fromEntries(names.map((name, i) => [name, script.secrets[i] ?? 3]));
        const tr2Main = besideProgram(upload).get('tr2main.dll');
        // Its first builds count as the original program does.
        if (tr2Main !== undefined && hasName(tr2Main, 'StatsBackgroundMode')) {
            const all = script.secrets.slice(1, script.counted).reduce<number>((sum, number) => sum + (number ?? 3), 0);
            return { levels, all, within: names.slice(1, script.counted) };
        }
        const within = names.slice(1, Math.max(1, script.counted - 2));
        return { levels, all: 3 * within.length, within };
    }
    const programs = programsOf(upload);
    const community = first(programs, (program) => builtIn(program, READS_COMMUNITY, names.length));
    const numbers = community ?? first(programs, (program) => builtIn(program, READS_THIRD, names.length)) ?? names.map((_, i) => ORIGINAL_3[i] ?? 0);
    if (community !== null) script.newGame.forEach((i) => { numbers[i] = script.secrets[i] ?? numbers[i]!; });
    return { levels: Object.fromEntries(names.map((name, i) => [name, numbers[i]!])), all: numbers.slice(0, script.counted).reduce((sum, number) => sum + number, 0), within: names };
}

/** The lines that say so. The numbers go in as text where TRX leaves out the line for the number 0. */
function lines(gameVersion: number, levels: Map<string, number>, end: Said | null): string {
    const none = '_G.trx.locale.text("general/stats/none")';
    return [
        'do',
        '  -- The program this game was made for has the number of secrets in each of',
        '  -- its levels built in, and shows these whatever lies there.',
        '  local SECRETS = {',
        ...[...levels].map(([key, number]) => `    [${JSON.stringify(key)}] = ${number},`),
        '  }',
        '  local there, counts = pcall(require, "common.ui.screens.stats.counts")',
        '  if',
        '    there',
        '    and counts.level_totals ~= nil',
        '    and counts.has_floor_secrets ~= nil',
        '    and counts.icon_secrets ~= nil',
        '    and counts.final_totals ~= nil',
        '  then',
        '    local level_totals = counts.level_totals',
        '    function counts.level_totals(level)',
        '      local totals = level_totals(level)',
        '      local number = SECRETS[level.key]',
        '      if number ~= nil then',
        ...(gameVersion === 2
            ? ['        totals.maxes.secrets = number']
            : ['        -- As a text, since the line is left out where this is the number 0.', '        totals.maxes.secrets = tostring(number)']),
        '      end',
        '      return totals',
        '    end',
        '    -- Whether the line has numbers, and not the glyphs of the secrets.',
        '    local has_floor_secrets = counts.has_floor_secrets',
        '    function counts.has_floor_secrets(level)',
        '      local number = SECRETS[level.key]',
        '      if number ~= nil then',
        `        return ${gameVersion === 1 ? 'true' : gameVersion === 2 ? 'false' : 'number ~= 0'}`,
        '      end',
        '      return has_floor_secrets(level)',
        '    end',
        ...(gameVersion === 1 ? [] : [
            '    local icon_secrets = counts.icon_secrets',
            '    function counts.icon_secrets(level)',
            ...(gameVersion === 2
                ? ['      local icons = icon_secrets(level)', `      return icons ~= "" and icons or ${none}`]
                : [`      return SECRETS[level.key] == 0 and ${none}`, '        or icon_secrets(level)']),
            '    end',
        ]),
        ...(end === null ? [] : [
            '    local final_totals = counts.final_totals',
            '    function counts.final_totals(...)',
            '      local totals = final_totals(...)',
            `      totals.maxes.secrets = "${end.all}"`,
            ...(gameVersion !== 2 ? [] : [
                '      -- Of what was found, it counts the dragons in these levels.',
                `      local within = { ${end.within.map((name) => `[${JSON.stringify(name)}] = true`).join(', ')} }`,
                '      totals.counts.secrets = 0',
                '      for _, level in ipairs(_G.trx.game.levels) do',
                '        local stats = within[level.key] and level.stats or nil',
                '        for _, secret in ipairs(stats ~= nil and stats:secret_list() or {}) do',
                '          if secret.found and secret.icon ~= nil then',
                '            totals.counts.secrets = totals.counts.secrets + 1',
                '          end',
                '        end',
                '      end',
            ]),
            '      return totals',
            '    end',
        ]),
        '  end',
        'end',
        '',
    ].join('\n');
}

export function countSecretsAsProgram(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[], gameScript: string): string[] {
    const prefix = `games/${modDir}/`;
    const flow = files.find(({ path }) => path === `${prefix}gameflow.json5`);
    if (flow === undefined || !madeForOriginal(upload)) return [];
    const tombpc = gameVersion === 1 ? undefined : files.find(({ path }) => path === `${prefix}tombpc.dat`);
    const program = said(gameVersion, upload, tombpc === undefined ? null : parseTR2Script(tombpc.data, gameVersion));
    if (program === null) return [];

    const differ = new Map<string, number>();
    let ends = false;
    let all = 0;
    let others = false; // secrets the program does not count at the end
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const { type, path, sequence } of (parseJSON5(new TextDecoder().decode(flow.data)) as { levels: Record<string, any>[] }).levels) {
        const key = stem(path);
        const level = files.find((some) => some.path.toLowerCase() === `${prefix}levels/${String(path)}`.toLowerCase());
        const number = program.levels[key];
        // Lara's home has no statistics.
        if (type === 'gym' || level === undefined || number === undefined) continue;
        ends ||= Array.isArray(sequence) && sequence.some((event) => event.type === 'total_stats');
        const triggers = secretsOf(level.data).length;
        const items = gameVersion === 2 ? readLevel(level.data)?.items ?? [] : [];
        const dragons = DRAGONS.filter((id) => items.some(({ objectId }) => objectId === id)).length;
        all += triggers + dragons;
        others ||= gameVersion === 2 && (triggers > 0 || (dragons > 0 && !program.within.includes(key)));
        // TRX has no line at all where there are none.
        const same = gameVersion !== 2 ? number !== 0 && triggers === number : number === 0 ? triggers + dragons === 0 : dragons > 0 && triggers === 0;
        if (!same) differ.set(key, number);
    }
    const end = ends && (others || all !== program.all) ? program : null;
    if (differ.size === 0 && end === null) return [];
    addToGameScript(files, modDir, gameScript, lines(gameVersion, differ, end));
    const places = [...(differ.size === 0 ? [] : [`after ${differ.size === 1 ? 'a level' : `${differ.size} levels`}`]), ...(end === null ? [] : ['at the end'])];
    return [`Says ${places.join(' and ')} how many secrets there are as its program does.`];
}
