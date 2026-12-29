// How near to the camera a game for Tomb Raider I still draws its levels.
//
// What is nearer than this limit is cut away. The program of 1996 has it at
// 10 units, those of Tomb Raider II and III at 20. GLRage, the library the
// builders' TombATI runs with, puts 127 in the place of the 10, and
// Tomb1Main and TR1X did as it does, until TR1X 4.7 went down to 20, where
// TRX is. A block of the level is 1024 long.
//
// With 127 the camera looks past what it stands close to: a pillar between it
// and Lara is open there, and with 20 fills the screen (seen on TRCustoms
// 3639). So a game keeps the limit of the engine it came with.

import { executableVersion, names } from './engine.ts';
import { parseJSON5 } from './json5.ts';
import type { MappedFile } from './types.ts';

/** What GLRage puts there, and what the engines after it had. */
const LIMIT_OF_GLRAGE = 127;

/** The first TR1X with a nearer one. */
const NEARER_SINCE = [4, 7];

const fileName = (path: string): string => path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();

/** GLRage has its changes to the program as bytes in letters: 0A is the limit it finds, 7F the one it leaves. */
const movesLimit = (file: MappedFile): boolean => fileName(file.path) === 'glrage.dll' && names(file, '0A\0\0' + '7F\0');

/** The programs of the later engines. TRX 1.x has one of its own name, which is never this old. */
const LATER_ENGINE = /^(?:tr1x|tomb1main|trx)\.exe$/;

/** Whether what a game came with cuts at 127. A later engine counts before the old program that may lie beside it. */
function cutsFarther(upload: readonly MappedFile[]): boolean {
    const engine = upload.find(({ path }) => LATER_ENGINE.test(fileName(path)));
    if (engine === undefined) return upload.some(({ path }) => fileName(path) === 'tombati.exe') && upload.some(movesLimit);
    // "T1M 2.16", "TR1X 4.6.1", or in the older builds only "2.12.1".
    const version = /^(?:(?:TR1X|Tomb1Main|T1M)\s+)?v?(\d+)\.(\d+)/i.exec(executableVersion(engine.data) ?? '');
    if (!version || (fileName(engine.path) === 'trx.exe' && /^\d/.test(version[0]))) return false;
    const [major, minor] = [+version[1], +version[2]];
    return major < NEARER_SINCE[0] || (major === NEARER_SINCE[0] && minor < NEARER_SINCE[1]);
}

/** Gives a Tomb Raider I game the limit of its engine. Returns the note about it. */
export function keepNearLimit(files: MappedFile[], modDir: string, gameVersion: number, upload: readonly MappedFile[]): string[] {
    const flowFile = files.find((file) => file.path === `games/${modDir}/gameflow.json5`);
    if (gameVersion !== 1 || flowFile === undefined || !cutsFarther(upload)) return [];
    const flow = parseJSON5(new TextDecoder().decode(flowFile.data)) as Record<string, unknown>;
    flow.near_limit = LIMIT_OF_GLRAGE;
    flowFile.data = new TextEncoder().encode(JSON.stringify(flow, null, 4));
    return ['Draws what is close to the camera as the engine it came with.'];
}
