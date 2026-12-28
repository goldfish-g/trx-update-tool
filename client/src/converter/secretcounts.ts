// How many secrets a level of Tomb Raider I has, in the statistics after it.
//
// TRX counts those that lie in the level. The original program has a number
// built in for each of its files instead, 3 for the first of them, and says
// "0 of 3" also where the builder of the level put none there or more. Some
// authors changed these numbers in the program, one to "0 of 0" (TRCustoms
// 3316). So each is read where the program that comes with the level reads it.
//
// TRX has no setting for it, so a few lines of the game's script say it where
// they differ. Without the part of TRX they change, its own number stays.

import { addToGameScript } from './ending.ts';
import { findBytes, madeForOriginal } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import { secretsOf } from './level.ts';
import { besideProgram } from './programpictures.ts';
import type { MappedFile } from './types.ts';

/** The levels by their files, in the order of the program's list, with the numbers of the original and of Unfinished Business. */
const ORIGINAL = { gym: 0, level1: 3, level2: 3, level3a: 5, level3b: 3, level4: 4, level5: 3, level6: 3, level7a: 3, level7b: 2, level8a: 3, level8b: 3, level8c: 1, level10a: 3, level10b: 3, level10c: 3 };
const ADD_ON = { egypt: 3, cat: 4, end: 2, end2: 1 };

/** What a program does right before it reads the number, with the end of a loop over the secrets found: from a list of bytes, or of longs in the one of the add-on. */
const READS_NUMBER = [
    { addOn: false, code: Uint8Array.of(0x49, 0x75, 0xed, 0x0f, 0xbe, 0x8d) },
    { addOn: true, code: Uint8Array.of(0x49, 0x75, 0xed, 0x8b, 0x0c, 0xad) },
];

/** The numbers built into a program for Windows, in the order of its levels, or null where this is another one. */
function builtIn(program: Uint8Array): { addOn: boolean; numbers: number[] } | null {
    const view = new DataView(program.buffer, program.byteOffset, program.byteLength);
    for (const { addOn, code } of READS_NUMBER) {
        const read = findBytes(program, code);
        if (read < 0) continue;
        const header = view.getUint32(60, true);
        const address = view.getUint32(read + code.length, true) - view.getUint32(header + 52, true);
        const sections = header + 24 + view.getUint16(header + 20, true);
        for (let section = sections; section < sections + view.getUint16(header + 6, true) * 40; section += 40) {
            const at = address - view.getUint32(section + 12, true);
            if (at < 0 || at >= view.getUint32(section + 16, true)) continue;
            const start = view.getUint32(section + 20, true) + at;
            return { addOn, numbers: Object.keys(addOn ? ADD_ON : ORIGINAL).map((_, i) => (addOn ? view.getInt32(start + i * 4, true) : view.getInt8(start + i))) };
        }
    }
    return null;
}

export function countSecretsAsProgram(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[], gameScript: string): string[] {
    const prefix = `games/${modDir}/`;
    const flow = files.find(({ path }) => path === `${prefix}gameflow.json5`);
    if (gameVersion !== 1 || flow === undefined || !madeForOriginal(upload)) return [];
    const numbers: Record<string, number> = { ...ORIGINAL, ...ADD_ON };
    // Nobody changed them in a program for DOS, which a PC of today does not start where the other is there.
    const programs = [...besideProgram(upload)].filter(([path]) => /^[^/]+\.exe$/.test(path)).map(([, { data }]) => builtIn(data));
    for (const levels of [ORIGINAL, ADD_ON]) {
        const program = programs.find((some) => some !== null && some.addOn === (levels === ADD_ON));
        Object.keys(levels).forEach((level, i) => { numbers[level] = program?.numbers[i] ?? numbers[level]!; });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const levels = (parseJSON5(new TextDecoder().decode(flow.data)) as { levels: Record<string, any>[] }).levels;
    // TRX has no line at all where there are none, and Lara's home has no statistics.
    const differ = levels.filter(({ type }) => type !== 'gym').flatMap(({ path }) => {
        const key = String(path).replace(/^.*[\\/]|\.[^.]+$/g, '').toLowerCase();
        const level = files.find((some) => some.path.toLowerCase() === `${prefix}levels/${String(path)}`.toLowerCase());
        const number = numbers[key];
        return level === undefined || number === undefined || (number !== 0 && secretsOf(level.data).length === number) ? [] : [[key, number] as const];
    });
    if (differ.length === 0) return [];
    addToGameScript(files, modDir, gameScript, [
        'do',
        '  -- The program this game was made for has the number of secrets in each of',
        '  -- its levels built in, and shows these whatever lies there.',
        '  local SECRETS = {',
        ...[...new Map(differ)].map(([key, number]) => `    [${JSON.stringify(key)}] = ${number},`),
        '  }',
        '  local there, counts = pcall(require, "common.ui.screens.stats.counts")',
        '  if there and counts.level_totals ~= nil and counts.has_floor_secrets ~= nil then',
        '    local level_totals = counts.level_totals',
        '    function counts.level_totals(level)',
        '      local totals = level_totals(level)',
        '      local number = SECRETS[level.key]',
        '      if number ~= nil then',
        '        -- As a text, since the line is left out where this is the number 0.',
        '        totals.maxes.secrets = tostring(number)',
        '      end',
        '      return totals',
        '    end',
        '    local has_floor_secrets = counts.has_floor_secrets',
        '    function counts.has_floor_secrets(level)',
        '      return SECRETS[level.key] ~= nil or has_floor_secrets(level)',
        '    end',
        '  end',
        'end',
        '',
    ].join('\n'));
    return [`Says of ${differ.length === 1 ? 'a level' : `${differ.length} levels`} how many secrets there are as its program does.`];
}
