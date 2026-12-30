import type { MappedFile } from './types.ts';
import { parseJSON5 } from './json5.ts';
import { parseTR2Script, tr2RealTrack } from './tombpc.ts';
import { originalLevel } from './originalscript.ts';
import { readLetters } from './oldtext.ts';
import { readLevel, remapMusicTriggers } from './level.ts';
import { getTemplate, getTemplateFiles, getCfgFile } from '../templates/index.ts';
import { cfgGameflow, dressClassicGame, translateLegacy } from './legacy.ts';
import { currentInjectionName, originalCutscene } from './stock.ts';
import { LANGUAGES } from './programtexts.ts';
import { setPath } from './strings.ts';
import { BASE_FILES, BASE_INJECTIONS } from '../templates/base/index.ts';
import sceneDivingSuit from './lua/scenes/diving_suit.lua?raw';
import sceneDrinkCan from './lua/scenes/drink_can.lua?raw';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/**
 * Where setupCustomGameflow leaves how many music triggers of a TR2 game it
 * renumbered to the files tomb2.exe played, for migrate.ts to say so.
 */
export const MUSIC_NOTE = '_meta/music_renumbered';

// Lara's home in each game, which the passport offers apart from the levels
// a new game plays. The house.tr2 of Tomb Raider II is its last level.
const HOME_LEVELS: Record<number, string> = {
    1: 'gym.phd',
    2: 'assault.tr2',
    3: 'house.tr2',
};

// What the cutscenes of TRX's own games load. Lara acts in them by the
// animations of the scene's own file, which lara_animations.bin, one of the
// injections every level inherits, would put her usual ones in place of.
const CUTSCENE_INJECTIONS: Record<number, string[]> = {
    2: ['font.bin', 'photo.bin', 'misc_sprites.bin', 'lara_outfits.bin'],
    3: ['misc_sprites.bin', 'font.bin', 'lara_outfits.bin', 'sparks_gfx.bin', 'inv_background.bin'],
};

// Scenes of the original games that exchange a part of Lara as they play. She
// wears an outfit in TRX, which the exchange does not reach, so a script does
// it. TRX has scripts of its own for them, but the one for cut3 adds muzzle
// flashes the original does not have, and the one for cut8 fits only the
// outfits of TRX.
const SCENE_SCRIPTS: Record<string, string> = {
    'tr2/cut3': sceneDivingSuit,
    'tr3/cut8': sceneDrinkCan,
};

/** The injections of a cutscene. One of the original game's own, unchanged, gets what TRX plays its actors by as well. */
function cutsceneInjections(scene: string | null, gameVersion: number): string[] {
    const setup = `${scene}_setup.bin`;
    const ships = scene !== null && (BASE_INJECTIONS[`tr${gameVersion}`] ?? []).includes(setup);
    return [...(ships ? [setup] : []), ...(CUTSCENE_INJECTIONS[gameVersion] ?? [])];
}

// The levels tombati.exe and Unfinished Business play, in the order the
// programs have built in. Their games have no script that says it.
export const TR1_PROGRAM_LEVELS = [
    ['level1', 'level2', 'level3a', 'level3b', 'level4', 'level5', 'level6', 'level7a', 'level7b', 'level8a', 'level8b', 'level8c', 'level10a', 'level10b', 'level10c'],
    ['egypt', 'cat', 'end', 'end2'],
] as const;
const TR1_LEVELS: string[] = ['gym', ...TR1_PROGRAM_LEVELS.flat()];

// The music those two programs start a level with, also built in, and the track they
// play at the title. The same table stands in every tombati.exe and tomb.exe sent with a level.
const TR1_TITLE_MUSIC = 2;
const TR1_MUSIC: Record<string, number> = {
    level1: 57, level2: 57, level3a: 57, level3b: 57, level4: 59, level5: 59, level6: 59, level7a: 58, level7b: 58,
    level8a: 59, level8b: 59, level8c: 59, level10a: 58, level10b: 60, level10c: 60,
    egypt: 59, cat: 59, end: 60, end2: 60,
};

/** The levels of a TR1 game without a script in the order the original program plays them, any others after them. */
function orderTR1Levels(names: string[]): string[] {
    const place = (name: string): number => {
        const index = TR1_LEVELS.indexOf(name.replace(/\.[^.]+$/, '').toLowerCase());
        return index < 0 ? TR1_LEVELS.length : index;
    };
    // Its cutscenes are files beside the levels. The program plays them after
    // a level of its own choosing, never as levels. They are left out: the
    // builders who changed one made it a scene that ends at once.
    return names.filter((name) => !/^cut[1-4]\.phd$/i.test(name)).sort((a, b) => place(a) - place(b));
}

// The name TRX knows an injection by: no directory, and its current name.
function currentInjection(path: string): string {
    return currentInjectionName(path.split('/').pop()!);
}

// The file name a script gives, as the archive maps it: lower case, with no
// directory, whichever slashes the script used.
function baseName(path: string): string {
    return path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();
}

/**
 * What the original program gave Lara at the start of the first level, besides
 * what the game flow gives her there: things of her own in level number 1, and
 * none in another number that a game starts with. A flow that takes the weapons
 * left her the shells of the shotgun, and the medipacks and flares, which went
 * with the ammunition; tomb3.exe left a small medipack.
 */
function startingItems(sequence: AnyObj[], number: number, gameVersion: number): AnyObj[] {
    const has = (type: string) => sequence.some((event) => event.type === type);
    const noWeapons = has('remove_weapons'), noAmmo = has('remove_ammo');
    const own = number === 1;
    const give = (item: string, quantity?: number): AnyObj =>
        ({ type: 'give_item', object_id: item, ...(quantity ? { quantity } : {}) });
    const items: AnyObj[] = [];
    if (own && gameVersion === 2 && !noWeapons) items.push(give('shotgun_item'));
    if (own && gameVersion === 2 && noWeapons && !noAmmo) items.push(give('shotgun_ammo_item'));
    if (own && !noAmmo) items.push(give('small_medipack_item'), give('large_medipack_item'), give('flare_item', 2));
    if (gameVersion === 3 && noAmmo) items.push(give('small_medipack_item'));
    return items;
}

/**
 * The number each level is played as, which is its own as a rule. Some builders put
 * a level in the list twice and have "New Game" go to the later number, which then
 * is what the first of the two is played as too. Where "New Game" does not come to
 * every file of the archive, or only behind a missing one, or where another level
 * follows the second copies, nothing changes.
 */
function playedNumbers(files: string[], newGame: number[], there: (file: string) => boolean): number[] {
    const own = files.map((_, i) => i);
    const missing = newGame.findIndex((i) => !there(files[i]));
    const played = missing < 0 ? newGame : newGame.slice(0, missing);
    if (files.slice(1).some((file) => there(file) && !played.some((i) => files[i] === file))) return own;
    const numbers = own.map((i) => i === 0 || played.includes(i) ? i : played.find((number) => number > i && files[number] === files[i]) ?? i);
    const brought = numbers.filter((_, i) => there(files[i]));
    const isCopy = brought.map((number, i) => brought.indexOf(number) < i);
    return isCopy.includes(true) && isCopy.slice(isCopy.indexOf(true)).includes(false) ? own : numbers;
}

/**
 * Ends the game before the second copies of its levels, which stay in the list as
 * they are: a save knows its level by the place there, and one made in a copy, when
 * it was played, loads and leads on as before.
 */
function endBeforeCopies(levels: AnyObj[], copies: AnyObj[]): void {
    if (copies.length === 0) return;
    const last = levels.filter((level) => !copies.includes(level)).pop();
    const events: AnyObj[] = (last?.sequence ?? []).slice();
    if (last && events.pop()?.type === 'level_complete') last.sequence = [...events, { type: 'exit_to_title' }];
}

/** Renumbers the music the levels' triggers play to the files tomb2.exe played for it, and keeps how many did for the note. */
function renumberMusic(files: MappedFile[], modPrefix: string): void {
    let triggers = 0;
    for (const file of files) {
        if (!/\/(levels|cuts)\/[^/]+\.tr2$/i.test(file.path)) continue;
        const level = readLevel(file.data);
        if (level === null) continue;
        const copy = file.data.slice();
        const n = remapMusicTriggers(copy, level, tr2RealTrack);
        if (n > 0) {
            file.data = copy;
            triggers += n;
        }
    }
    files.push({ path: modPrefix + MUSIC_NOTE, data: new TextEncoder().encode(String(triggers)) });
}

/**
 * Whether TRX takes longer to decode a film than it lasts, so that only its
 * sound comes, over a black screen: one in HEVC of more than Full HD.
 */
function tooLargeFilm(data: Uint8Array): boolean {
    const says = (at: number, name: string): boolean => [...name].every((letter, i) => data[at + i] === letter.charCodeAt(0));
    // What an MP4 says of a track: its format, and a picture's width and height.
    for (let at = data.indexOf(0x73); at >= 0; at = data.indexOf(0x73, at + 1)) {
        if (!says(at, 'stsd') || !(says(at + 16, 'hvc1') || says(at + 16, 'hev1'))) continue;
        const [width, height] = [at + 44, at + 46].map((i) => data[i] << 8 | data[i + 1]);
        return width * height > 1920 * 1088;
    }
    return false;
}

export async function setupCustomGameflow(
    mappedFiles: MappedFile[],
    modDir: string,
    gameVersion: number,
    useOutfitImport: boolean,
    modTitle: string = '',
): Promise<MappedFile[]> {
    const result = await buildGameflow(mappedFiles, modDir, gameVersion, useOutfitImport, modTitle);
    if (useOutfitImport) addOutfitLabel(result, modDir);
    return result;
}

async function buildGameflow(
    mappedFiles: MappedFile[],
    modDir: string,
    gameVersion: number,
    useOutfitImport: boolean,
    modTitle: string,
): Promise<MappedFile[]> {
    const modPrefix = 'games/' + modDir + '/';
    // A game made for an engine before TRX (Tomb1Main, TR1X, TR2X and their
    // kin) takes TRX 1.0's shape first.
    if (!mappedFiles.some((f) => f.path === modPrefix + 'gameflow.json5')) {
        const legacy = await translateLegacy(mappedFiles, modDir, gameVersion, modTitle);
        if (legacy) return legacy.files;
    }
    const result = mappedFiles.slice();
    const templateMod = `tr${gameVersion}-level`;
    const extendsBase = `tr${gameVersion}`;
    const defaultOutfit = useOutfitImport
        ? 'level_default'
        : `tr${gameVersion}_classic`;

    const outfitFiles: MappedFile[] = [];
    if (useOutfitImport) {
        outfitFiles.push(...injectLevelDefaultOutfit(modDir, gameVersion));
    }

    let hasGameflow = false;
    let hasStrings = false;
    let scriptEntry: MappedFile | null = null;
    let gfEntry: MappedFile | null = null;
    for (let i = 0; i < result.length; i++) {
        if (result[i].path === modPrefix + 'gameflow.json5') {
            hasGameflow = true;
            gfEntry = result[i];
        }
        if (result[i].path.indexOf(modPrefix + 'strings') === 0
            && result[i].path.endsWith('.json5')) {
            hasStrings = true;
        }
        if (result[i].path === modPrefix + 'tombpc.dat') {
            scriptEntry = result[i];
        }
    }

    if (hasGameflow && gfEntry) {
        const gfText = new TextDecoder().decode(gfEntry.data);

        if (gfText.indexOf('"PLACEHOLDER"') !== -1) {
            const fullGfData = cfgGameflow(result, modDir)?.data ?? null;
            if (fullGfData) {
                const fullText = new TextDecoder().decode(fullGfData);
                const fullGf = parseJSON5(fullText) as AnyObj;
                const uploadedLevels: Record<string, boolean> = {};
                for (let fi = 0; fi < result.length; fi++) {
                    const p = result[fi].path;
                    if (p.indexOf(modPrefix + 'levels/') === 0) {
                        const fn = p.split('/').pop()!;
                        uploadedLevels[fn] = true;
                    }
                }
                const filteredLevels: AnyObj[] = [];
                let titleEntry: AnyObj | null = null;
                const fullLevels: AnyObj[] = fullGf.levels || [];
                for (let li = 0; li < fullLevels.length; li++) {
                    const src = fullLevels[li];
                    const lvlPath = (src.path || '').split('/').pop().toLowerCase();
                    if (!uploadedLevels[lvlPath]) continue;
                    const lvl: AnyObj = {
                        path: lvlPath,
                        music_track: src.music_track != null ? src.music_track : -1,
                        lara_outfit: src.lara_outfit || defaultOutfit,
                        sequence: src.sequence || [],
                    };
                    if (src.injections) {
                        lvl.injections = src.injections.map(function(p: string) {
                            return p.split('/').pop();
                        });
                    }
                    if (src.type === 'gym_home' || lvlPath === 'title.tr2') {
                        titleEntry = {
                            path: lvlPath,
                            music_track: -1,
                            sequence: [
                                { type: 'exit_to_title' },
                            ],
                        };
                    } else {
                        filteredLevels.push(lvl);
                    }
                }
                if (filteredLevels.length > 0) {
                    const tplText = getTemplate(templateMod, 'gameflow.json5');
                    const tplGf = parseJSON5(tplText) as AnyObj;
                    tplGf.levels = filteredLevels;
                    if (fullGf.title) {
                        const ft = fullGf.title;
                        titleEntry = {
                            path: (ft.path || '').split('/').pop().toLowerCase(),
                            music_track: ft.music_track != null ? ft.music_track : -1,
                            sequence: [{ type: 'exit_to_title' }],
                        };
                    }
                    if (titleEntry) {
                        tplGf.title = titleEntry;
                    }
                    tplGf.engine = gameVersion;
                    tplGf.extends = extendsBase;
                    if (modTitle) {
                        tplGf.name = modTitle;
                    }
                    const gfJson = JSON.stringify(tplGf, null, 4);
                    const gfBytes = new TextEncoder().encode(gfJson);
                    gfEntry.data = gfBytes;
                    const strFiles = generateStrings(modDir, templateMod,
                        filteredLevels.map(function(l: AnyObj) {
                            const p: string = l.path || '';
                            return { title: p.replace(/\.[^.]+$/, '') };
                        }));
                    result.push(...outfitFiles, ...strFiles);
                    return result;
                }
            }
            hasGameflow = false;
            hasStrings = false;
        }
    }

    if (hasGameflow && gfEntry) {
        const gfText = new TextDecoder().decode(gfEntry.data);
        const gameflow = parseJSON5(gfText) as AnyObj;

        let gfDirty = false;
        // TRX shows a title that names no picture as the level it is, such as a
        // flight through rooms made for it (TRCustoms 3985). The original's
        // picture is only for a game that brings no title level either.
        if (!gameflow.main_menu_picture && typeof gameflow.title?.path !== 'string') {
            const tplText = getTemplate(templateMod, 'gameflow.json5');
            const tplGf = parseJSON5(tplText) as AnyObj;
            gameflow.main_menu_picture = tplGf.main_menu_picture;
            gfDirty = true;
        }
        const levels: AnyObj[] = gameflow.levels || [];
        for (let li = 0; li < levels.length; li++) {
            if (levels[li].type === 'title'
                || levels[li].type === 'dummy'
                || levels[li].type === 'current') continue;
            if (!levels[li].lara_outfit) {
                levels[li].lara_outfit = `tr${gameVersion}_classic`;
                gfDirty = true;
            }
            if (levels[li].injections) {
                const inj: string[] = levels[li].injections;
                for (let ii = 0; ii < inj.length; ii++) {
                    const stripped = currentInjection(inj[ii]);
                    if (stripped !== inj[ii]) {
                        inj[ii] = stripped;
                        gfDirty = true;
                    }
                }
            }
        }
        if (gameflow.injections) {
            for (let ii = 0; ii < gameflow.injections.length; ii++) {
                const stripped = currentInjection(gameflow.injections[ii]);
                if (stripped !== gameflow.injections[ii]) {
                    gameflow.injections[ii] = stripped;
                    gfDirty = true;
                }
            }
        }
        gameflow.engine = gameVersion;
        gameflow.extends = extendsBase;
        gfDirty = true;
        if (modTitle) {
            gameflow.name = modTitle;
        }
        if (gfDirty) {
            const gfJson = JSON.stringify(gameflow, null, 4);
            const gfBytes = new TextEncoder().encode(gfJson);
            gfEntry.data = gfBytes;
        }

        if (!hasStrings) {
            const strFiles = generateStrings(modDir, templateMod,
                levels.map(function(l: AnyObj) {
                    const p: string = l.path || '';
                    return { title: p.replace(/\.[^.]+$/, '') };
                }));
            result.push(...outfitFiles, ...strFiles);
        } else {
            result.push(...outfitFiles);
        }
        // An engine that reads a game flow of its own never reads a
        // TOMBPC.DAT the archive carries beside it, left over from the
        // original game; taken for the game's script, it would have the
        // game played by the original engine's rules (levelrules.ts).
        return scriptEntry ? result.filter((f) => f !== scriptEntry) : result;
    }

    if (scriptEntry && gameVersion >= 2) {
        try {
            const scriptInfo = parseTR2Script(scriptEntry.data, gameVersion);
            // A TR2 script numbers music as tomb2.exe did (tr2RealTrack).
            const scriptTrack = (track: number): number => (gameVersion === 2 ? tr2RealTrack(track) : track);
            if (scriptInfo && scriptInfo.filenames.length > 1) {
                const tplText = getTemplate(templateMod, 'gameflow.json5');
                const gameflow = parseJSON5(tplText) as AnyObj;
                const templateLevel = gameflow.levels[0];

                // What the archive brought, by the name a script gives it.
                const uploaded: Record<string, MappedFile> = {};
                const films: string[] = [];
                for (let i = 0; i < result.length; i++) {
                    if (result[i].path.indexOf(modPrefix) === 0) {
                        uploaded[baseName(result[i].path)] = result[i];
                        if (result[i].path.startsWith(modPrefix + 'fmv/') && !tooLargeFilm(result[i].data)) films.push(baseName(result[i].path));
                    }
                }

                // The title level is the first level among the title
                // screen's files; the rest are its pictures.
                let titlePath: string | null = null;
                for (let i = 0; i < scriptInfo.titleFiles.length; i++) {
                    const base = baseName(scriptInfo.titleFiles[i]);
                    if (/\.(tr2|phd|tub)$/.test(base) || uploaded[base]?.path.startsWith(modPrefix + 'levels/')) {
                        titlePath = base;
                        break;
                    }
                }
                if (titlePath === null || !uploaded[titlePath]) {
                    for (const name in uploaded) {
                        if (/^title\.(tr2|phd|tub)$/.test(name)) titlePath = name;
                    }
                }
                gameflow.title = {
                    path: titlePath ?? 'title.tr2',
                    music_track: scriptTrack(scriptInfo.titleSoundId),
                    sequence: [{ type: 'exit_to_title' }],
                };

                // Only the FMVs and cutscenes the archive brought can play,
                // numbered as the gameflow lists them. TR2Main plays
                // intro.mp4 where the script says intro.rpl, even with both there.
                const fmvIds: Record<number, number> = {};
                gameflow.fmvs = [];
                for (let i = 0; i < scriptInfo.fmvFiles.length; i++) {
                    const stem = baseName(scriptInfo.fmvFiles[i]).replace(/\.[^.]*$/, '');
                    const found = films.filter((name) => name.replace(/\.[^.]*$/, '') === stem);
                    const base = found.find((name) => name.endsWith('.mp4')) ?? found[0];
                    if (base === undefined) continue;
                    fmvIds[i] = gameflow.fmvs.length;
                    gameflow.fmvs.push({ path: base });
                }
                const cutsceneIds: Record<number, number> = {};
                gameflow.cutscenes = [];
                for (let i = 0; i < scriptInfo.cutsceneFiles.length; i++) {
                    const base = baseName(scriptInfo.cutsceneFiles[i]);
                    if (!uploaded[base]) continue;
                    cutsceneIds[i] = gameflow.cutscenes.length;
                    const file = result.find((f) => f.path.startsWith(modPrefix) && baseName(f.path) === base);
                    const scene = file ? await originalCutscene(file, gameVersion) : null;
                    const script = SCENE_SCRIPTS[`tr${gameVersion}/${scene}`];
                    if (script) {
                        const path = `${modPrefix}scripts/${base.replace(/\.[^.]+$/, '')}.lua`;
                        if (!result.some((f) => f.path === path)) result.push({ path, data: new TextEncoder().encode(script) });
                    }
                    gameflow.cutscenes.push({
                        path: base,
                        music_track: scriptTrack(scriptInfo.cutsceneTracks[i]),
                        lara_outfit: defaultOutfit,
                        sequence: [{ type: 'loop_game' }],
                        inherit_injections: false,
                        injections: cutsceneInjections(scene, gameVersion),
                    });
                }
                gameflow.title.sequence.unshift(...renumber(scriptInfo.titleEvents));
                function renumber(sequence: AnyObj[]): AnyObj[] {
                    const out: AnyObj[] = [];
                    for (let i = 0; i < sequence.length; i++) {
                        const event = sequence[i];
                        if (event.type === 'play_fmv') {
                            if (!(event.fmv_id in fmvIds)) continue;
                            out.push({ ...event, fmv_id: fmvIds[event.fmv_id] });
                        } else if (event.type === 'play_cutscene') {
                            if (!(event.cutscene_id in cutsceneIds)) continue;
                            out.push({ ...event, cutscene_id: cutsceneIds[event.cutscene_id] });
                        } else if (event.type === 'play_music') {
                            out.push({ ...event, music_track: scriptTrack(event.music_track) });
                        } else {
                            out.push(event);
                        }
                    }
                    return out;
                }

                // The script lists every level of the game it was made
                // from; only the ones the archive brought can play. The
                // first is Lara's home.
                gameflow.levels = [];
                const levelTexts: LevelTexts[] = [];
                const toHave = new Set<string>();
                let namesThings = false;
                const numbers: number[] = [];
                const copies: AnyObj[] = [];
                const playedAs = playedNumbers(scriptInfo.filenames.map(baseName), scriptInfo.newGame,
                    (base) => uploaded[base] && base !== titlePath);
                for (let place = 0; place < scriptInfo.filenames.length; place++) {
                    const base = baseName(scriptInfo.filenames[place]);
                    if (!uploaded[base] || base === titlePath) continue;
                    const i = playedAs[place];
                    const entry: AnyObj = JSON.parse(
                        JSON.stringify(templateLevel));
                    entry.path = base;
                    entry.lara_outfit = defaultOutfit;
                    entry.music_track = scriptTrack(scriptInfo.musicTracks[i]);
                    if (scriptInfo.sequences[i]) {
                        entry.sequence = renumber(scriptInfo.sequences[i] as AnyObj[]);
                    }
                    if (i === 0) entry.type = 'gym';
                    if (numbers.includes(i)) copies.push(entry);
                    gameflow.levels.push(entry);
                    numbers.push(i);

                    const title =
                        (i < scriptInfo.levelTitles.length
                         && scriptInfo.levelTitles[i])
                            ? readLetters(scriptInfo.levelTitles[i])
                            : base.replace(/\.[^.]+$/, '');
                    // A placeholder is the name of a thing on a PC as well. Where the level
                    // has no such thing nobody reads it.
                    const things = thingsToHave(uploaded[base], entry.sequence, gameVersion);
                    things.forEach((thing) => toHave.add(thing));
                    const names = Object.entries(scriptInfo.thingNames[i] ?? {}).filter(([thing, name]) => things.has(thing) || !PLACEHOLDER.test(name));
                    if (names.some(([thing]) => things.has(thing))) namesThings = true;
                    levelTexts.push({
                        title: title,
                        ...(names.length > 0
                            && { objects: Object.fromEntries(names.map(([thing, name]) => [thing, { name }])) }),
                    });
                }

                // Lara starts the first level proper, not her home, with
                // what she carries.
                const first = gameflow.levels.findIndex((level: AnyObj) => level.type !== 'gym');
                if (first >= 0) {
                    const seq: AnyObj[] = gameflow.levels[first].sequence || [];
                    const loopIdx = seq.findIndex((event) => event.type === 'loop_game');
                    seq.splice(Math.max(loopIdx, 0), 0, ...startingItems(seq, numbers[first], gameVersion));
                    gameflow.levels[first].sequence = seq;
                }
                // Where a later level takes the ammunition, the flares and
                // medipacks she carries there go with it.
                for (const level of gameflow.levels.slice(first + 1)) {
                    const seq: AnyObj[] = level.sequence || [];
                    const at = seq.findIndex((event) => event.type === 'remove_ammo');
                    if (at < 0 || level.type === 'gym') continue;
                    seq.splice(at + 1, 0, { type: 'remove_flares' }, { type: 'remove_medipacks' });
                    if (gameVersion === 3) seq.splice(at + 3, 0, { type: 'give_item', object_id: 'small_medipack_item' });
                }

                // The original engines gave Lara her pistols back on the
                // level after one that took her weapons, unless that takes
                // them too; TRX's own game flows say so for the Diving Area
                // and Area 51.
                const levelList: AnyObj[] = gameflow.levels;
                for (let i = 1; i < levelList.length; i++) {
                    const before: AnyObj[] = levelList[i - 1].sequence || [];
                    if (!before.some((e) => e.type === 'remove_weapons')) continue;
                    const seq: AnyObj[] = levelList[i].sequence || [];
                    if (seq.some((e) => e.type === 'give_item' && e.object_id === 'pistols_item')) continue;
                    if (seq.slice(0, seq.findIndex((e) => e.type === 'loop_game')).some((e) => e.type === 'remove_weapons')) continue;
                    const pistols = { type: 'give_item', object_id: 'pistols_item', quantity: 1 };
                    const loopIdx = seq.findIndex((e) => e.type === 'loop_game');
                    if (loopIdx >= 0) seq.splice(loopIdx, 0, pistols);
                    else seq.unshift(pistols);
                    levelList[i].sequence = seq;
                }
                endBeforeCopies(gameflow.levels, copies);

                gameflow.engine = gameVersion;
                gameflow.extends = extendsBase;
                if (modTitle) {
                    gameflow.name = modTitle;
                }
                const gfJson = JSON.stringify(gameflow, null, 4);
                const gfData = new TextEncoder().encode(gfJson);
                const gfPath = modPrefix + 'gameflow.json5';
                result.push({ path: gfPath, data: gfData });

                // Tomb Raider III has names for its artefacts in every script, which only
                // show in a game that has one.
                const words = new Map([...scriptInfo.words].filter(([path]) => !path.startsWith('objects/quest_item_') || toHave.has(path.split('/')[1])));
                const strFiles = generateStrings(modDir, templateMod, levelTexts, words, namesThings);
                result.push(...outfitFiles, ...strFiles);

                // tomb2.exe played the file Music_GetRealTrack gave for the
                // numbers its script and the levels' triggers name, which TRX
                // plays as they stand (tombpc.ts tr2RealTrack): both are
                // renumbered to the files, and the game's own music keeps
                // the names the original engine looked it up by.
                if (gameVersion === 2) renumberMusic(result, modPrefix);
                // The original engine drew Lara from her levels.
                dressClassicGame(result, modDir, gameVersion);
                return result;
            }
        } catch (e) {
            console.warn('[TRX] TOMBPC.DAT processing failed, '
                + 'falling back to auto-generation:', e);
        }
    }

    // Auto-generate gameflow from template (fallback)
    const tplText = getTemplate(templateMod, 'gameflow.json5');
    const gameflow = parseJSON5(tplText) as AnyObj;
    const templateLevel = gameflow.levels[0];

    const levelPrefix = modPrefix + 'levels/';
    let levelFiles: string[] = [];
    let titleFile: string | null = null;
    for (let i = 0; i < result.length; i++) {
        if (result[i].path.indexOf(levelPrefix) === 0) {
            const filename = result[i].path.substring(levelPrefix.length);
            const baseName = filename.replace(/\.[^.]+$/, '').toLowerCase();
            if (baseName === 'title') {
                titleFile = filename;
            } else {
                levelFiles.push(filename);
            }
        }
    }
    levelFiles.sort();
    if (gameVersion === 1) levelFiles = orderTR1Levels(levelFiles);

    gameflow.title = {
        path: titleFile || levelFiles[0] || 'PLACEHOLDER',
        music_track: gameVersion === 1 ? TR1_TITLE_MUSIC : -1,
        sequence: [
            { type: 'exit_to_title' },
        ],
    };

    gameflow.levels = levelFiles.map(function(filename: string) {
        const entry: AnyObj = JSON.parse(JSON.stringify(templateLevel));
        entry.path = filename;
        entry.lara_outfit = defaultOutfit;
        if (gameVersion === 1) entry.music_track = TR1_MUSIC[filename.replace(/\.[^.]+$/, '').toLowerCase()] ?? 0;
        else entry.music_track = originalLevel(gameVersion, filename).music;
        // On a PC the game's own script plays such a level, and its third one, Bartoli's
        // Hideout, is the only one that script gives a sunset.
        if (gameVersion === 2 && filename.toLowerCase() === 'venice.tr2') {
            entry.sequence.unshift({ type: 'enable_sunset' });
        }
        if (HOME_LEVELS[gameVersion] === filename.toLowerCase()) {
            entry.type = 'gym';
        }
        return entry;
    });

    gameflow.engine = gameVersion;
    gameflow.extends = extendsBase;
    if (modTitle) {
        gameflow.name = modTitle;
    }
    // The triggers of such a level have the numbers of tomb2.exe as well.
    if (gameVersion === 2) renumberMusic(result, modPrefix);

    const gameflowJson = JSON.stringify(gameflow, null, 4);
    const gameflowData = new TextEncoder().encode(gameflowJson);
    const gameflowPath = modPrefix + 'gameflow.json5';
    result.push({ path: gameflowPath, data: gameflowData });

    const strFiles = generateStrings(modDir, templateMod,
        levelFiles.map(function(f: string) {
            return { title: f.replace(/\.[^.]+$/, '') };
        }));
    result.push(...outfitFiles, ...strFiles);
    // The original engine drew Lara from her levels.
    dressClassicGame(result, modDir, gameVersion);

    return result;
}

// An outfit of the meshes the level itself gives Lara. A game's outfits file
// replaces the shipped one, so this writes the shipped one as the TRX the
// converter targets has it, plus this outfit, built like the game's classic
// outfit: the braid and guns of TRX's own objects, on Lara's level meshes.
export function injectLevelDefaultOutfit(modDir: string, gameVersion: number): MappedFile[] {
    const outfits = parseJSON5(getCfgFile('outfits.json5')) as AnyObj;
    const classic = outfits.outfits && outfits.outfits[`tr${gameVersion}_classic`];
    if (!classic || outfits.outfits.level_default) return [];
    const own: AnyObj = JSON.parse(JSON.stringify(classic));
    own.name_gs = 'dynamic/enums/lara_outfit/level_default';
    own.mesh_object = 'lara';
    // Lara's level object has no combat face or holster-less thighs of its
    // own, and no extra outfits to turn into.
    own.combat_face_offset = -1;
    delete own.no_holster_offsets;
    delete own.extra_outfits;
    delete own.speech_faces;
    outfits.outfits.level_default = own;
    return [{
        path: 'games/' + modDir + '/outfits.json5',
        data: new TextEncoder().encode(JSON.stringify(outfits, null, 4)),
    }];
}

// The name the settings show for that outfit, in the game's own strings.
export function addOutfitLabel(files: MappedFile[], modDir: string): void {
    const path = 'games/' + modDir + '/strings.json5';
    let file = files.find((f) => f.path === path);
    let strings: AnyObj = {};
    if (file) {
        try {
            strings = parseJSON5(new TextDecoder().decode(file.data)) as AnyObj;
        } catch {
            return;
        }
    } else {
        file = { path, data: new Uint8Array() };
        files.push(file);
    }
    strings.dynamic = strings.dynamic || {};
    strings.dynamic.enums = strings.dynamic.enums || {};
    strings.dynamic.enums.lara_outfit = strings.dynamic.enums.lara_outfit || {};
    strings.dynamic.enums.lara_outfit.level_default = 'Level Default';
    file.data = new TextEncoder().encode(JSON.stringify(strings, null, 4));
}

/** What the lists of the builders' tools call a thing nobody named, and no name at all. */
const PLACEHOLDER = /^\s*(?:[PK][1-4])?\s*$/i;

/** The keys, puzzle pieces, pickups and artefacts that lie in a level or that its script gives. */
export function thingsToHave(file: MappedFile, sequence: AnyObj[], gameVersion: number): Set<string> {
    const names = new Map([...(BASE_FILES[`tr${gameVersion}/catalog_objects.csv`] ?? '').matchAll(/^(\d+),\s*((?:puzzle|pickup|key|quest)_item_\d)\b/gm)].map(([, id, name]) => [Number(id), name]));
    const lying = (readLevel(file.data)?.items ?? []).map(({ objectId }) => names.get(objectId));
    const given = sequence.filter(({ type }) => type === 'give_item' || type === 'add_secret_reward').map(({ object_id }) => object_id as string);
    return new Set([...lying, ...given].filter((name) => name !== undefined));
}

/** What TRX's strings files hold of a level: its title and its own names for things. */
type LevelTexts = { title: string; objects?: Record<string, { name: string }> };

function generateStrings(
    modDir: string,
    templateMod: string,
    levels: LevelTexts[],
    words: ReadonlyMap<string, string> = new Map(),
    namesThings = false,
): MappedFile[] {
    const files: MappedFile[] = [];
    try {
        const entries = getTemplateFiles(templateMod);
        for (let i = 0; i < entries.length; i++) {
            if (entries[i].indexOf('strings') === 0
                && entries[i].endsWith('.json5')) {
                const tplStrText = getTemplate(templateMod, entries[i]);
                const strObj = parseJSON5(tplStrText) as AnyObj;
                strObj.levels = levels;
                words.forEach((word, path) => setPath(strObj, path, word));
                const strJson = JSON.stringify(strObj, null, 4);
                const strData = new TextEncoder().encode(strJson);
                const strPath = 'games/' + modDir + '/' + entries[i];
                files.push({ path: strPath, data: strData });
            }
        }
        // TRX reads its own words in a player's language after the game's first file, so
        // the author's have to stand in a file for each of them.
        for (const language of words.size > 0 || namesThings ? LANGUAGES : []) {
            const path = `games/${modDir}/strings-${language}.json5`;
            if (files.some((file) => file.path === path)) continue;
            const strObj: AnyObj = { levels };
            words.forEach((word, place) => setPath(strObj, place, word));
            files.push({ path, data: new TextEncoder().encode(JSON.stringify(strObj, null, 4)) });
        }
    } catch { /* ignore */ }
    return files;
}
