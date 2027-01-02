// Brings a game made for an older TRX up to date with the current one, as
// TRX's migration guide (docs/trx/MIGRATING.md) describes: its scripts reach
// the API of the release they were written for through a compatibility
// module (lua.ts), Lara's outfits match the objects her levels carry
// (outfits.ts), its other data files take the current names and layout
// (datafiles.ts), and TRX's font is rebuilt with the lettering its levels
// bring (font.ts), and its injections leave a level's meshes alone where they
// do not fit them (meshedits.ts). A face without a texture goes (faces.ts), a
// solid one with empty spots is painted whole (paintfaces.ts), a plain one keeps
// its colour (colours.ts), an animation without a frame gets one (frames.ts), and
// no sunset falls that the script does not turn on (sunset.ts). Lara is never
// invisible (larashown.ts). The picture a builder put before the title is shown there
// (startpicture.ts), and those with the names of who made it at the end (endpictures.ts).
// What is close to the camera shows as with the engine the game came with (nearlimit.ts).

import { keepAuthorSettings } from './authorsettings.ts';
import { migrateDataFiles } from './datafiles.ts';
import { keepPlainColours } from './colours.ts';
import { closeAfterLastLevel } from './ending.ts';
import { keepEndPictures } from './endpictures.ts';
import { madeForOriginal } from './engine.ts';
import { keepReleaseDefaults } from './laterdefaults.ts';
import { foldFaces } from './faces.ts';
import { rebuildFonts } from './font.ts';
import { addMissingFrames } from './frames.ts';
import { applyLevelRules } from './levelrules.ts';
import { keepLighting } from './lighting.ts';
import { blackenSkies } from './sky.ts';
import { keepLaraLooks } from './laralook.ts';
import { keepLaraMoves } from './laramoves.ts';
import { keepSpecialMoves } from './specialmoves.ts';
import { showLara } from './larashown.ts';
import { settleSoundTables } from './soundtable.ts';
import { endSunsets } from './sunset.ts';
import { baseGame } from './basegame.ts';
import { CURRENT_RELEASE, detectRelease, migrateScripts, settleStockScripts } from './lua.ts';
import { fitMeshEdits } from './meshedits.ts';
import { migrateOutfits } from './outfits.ts';
import { LEGACY_MARKER, type WaysOn } from './legacy.ts';
import { nameTracks, splitCdAudio } from './cdaudio.ts';
import { MUSIC_NOTE } from './gameflow.ts';
import { keepNearLimit } from './nearlimit.ts';
import { takeOwnScripts } from './ownscripts.ts';
import { keepObjectLight } from './objectlight.ts';
import { namePlainObjects } from './plainobjects.ts';
import { paintSolidFaces } from './paintfaces.ts';
import { keepMissingPictures, keepOwnPictures } from './pictures.ts';
import { checkPlayable, settleObjects, settleReferences, type BaseNeed } from './references.ts';
import { nameAsProgram } from './programnames.ts';
import { countSecretsAsProgram } from './secretcounts.ts';
import { keepOwnPresets, keepStartingSettings, keepWhatFollowsScenes, wearPickedOutfit } from './settings.ts';
import { settleSingleLevels } from './singlelevels.ts';
import { keepStartPicture } from './startpicture.ts';
import { carryEngineStrings, settleTranslations } from './strings.ts';
import { keepTitlePictures } from './titlepictures.ts';
import type { MappedFile } from './types.ts';
import { keepViewDistance } from './viewdistance.ts';
import { gameConditions, keepWeather } from './weather.ts';

export type MigrationResult = {
    files: MappedFile[];
    /** Files of the original game it needs and does not bring, for the caller to fetch (with fetchBase). */
    needs: BaseNeed[];
    // What changed, for the person converting.
    notes: string[];
};

export type MigrationOptions = {
    modDir: string;
    gameVersion: number;
    // The archive as uploaded, whose engine says which TRX it ran on.
    upload: MappedFile[];
    /**
     * Whether the files of the original game the game needs come from the
     * caller (returned as needs), rather than the game doing without them.
     */
    fetchBase?: boolean;
};

export async function migrateToCurrentTRX(files: MappedFile[], options: MigrationOptions): Promise<MigrationResult> {
    const notes: string[] = [];
    const legacy = files.find((f) => f.path === `games/${options.modDir}/${LEGACY_MARKER}`);
    // Whether it was made for an engine before TRX.
    let beforeTRX = false;
    let ways: WaysOn = {};
    if (legacy) {
        try {
            const marker = JSON.parse(new TextDecoder().decode(legacy.data)) as { release?: number; notes?: string[]; ways?: WaysOn };
            ways = marker.ways ?? {};
            beforeTRX = marker.release === undefined;
            notes.push(...(marker.notes ?? []));
        } catch {
            // The notes are only for the person converting.
        }
    }
    const guess = detectRelease(options.upload, files);
    if (legacy) {
        // Its own note says what it was made for.
    } else if (guess.release !== null && guess.release < CURRENT_RELEASE) {
        notes.push(`Made for TRX 1.${guess.release} (from ${guess.from}).`);
    }

    // Tomb Raider II and III have a script, and Tomb Raider I has it in its
    // program, but a level can come without either.
    const script = files.some((f) => f.path === `games/${options.modDir}/tombpc.dat`);
    const original = madeForOriginal(options.upload);
    const scriptless = !script && original
        && (options.gameVersion !== 1 || !options.upload.some((f) => /\.exe$/i.test(f.path)));

    const music = files.find((f) => f.path === `games/${options.modDir}/${MUSIC_NOTE}`);
    if (music && scriptless) {
        const n = Number(new TextDecoder().decode(music.data));
        if (n > 0) notes.push(`Renumbered the music ${n} level trigger${n === 1 ? ' plays' : 's play'} to the files the original engine played for it, as TRX numbers music.`);
    } else if (music) {
        const n = Number(new TextDecoder().decode(music.data));
        notes.push(n > 0
            ? `Renumbered the music its script and ${n} level trigger${n === 1 ? '' : 's'} play to the files the original engine played for them, as TRX numbers music.`
            : 'Renumbered the music its script plays to the files the original engine played for it, as TRX numbers music.');
    }
    const base = baseGame(files, options.modDir, options.gameVersion);
    if (base.lostArtifact) notes.push('Made for The Lost Artifact, which it keeps apart from Tomb Raider III.');
    const stockScripts = await settleStockScripts(files, options.modDir, options.gameVersion, guess.release);
    notes.push(...stockScripts.notes);
    const ownScripts = await takeOwnScripts(stockScripts.files, options.modDir, guess.release, options.upload);
    notes.push(...ownScripts.notes);
    const scripts = migrateScripts(ownScripts.files, options.modDir, options.gameVersion, guess.release, base.gameScript, stockScripts.current, ownScripts.startup);
    notes.push(...scripts.notes);
    notes.push(...await migrateOutfits(scripts.files, options.modDir, guess.release, options.gameVersion));
    const conditions = gameConditions(scripts.files, options.modDir, options.gameVersion, options.upload);
    const rules = applyLevelRules(scripts.files, options.modDir, options.gameVersion, guess.release, base, conditions, ways, scriptless, original);
    notes.push(...rules.notes);
    const data = await migrateDataFiles(rules.files, options.modDir, options.gameVersion, guess.release);
    notes.push(...data.notes);
    notes.push(...await rebuildFonts(data.files, options.modDir, options.gameVersion));
    notes.push(...keepStartingSettings(data.files, options.modDir, options.gameVersion));
    notes.push(...keepLighting(data.files, options.modDir, options.gameVersion, options.upload, guess.release));
    notes.push(...keepViewDistance(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...blackenSkies(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...keepWeather(data.files, options.modDir, conditions));
    notes.push(...keepAuthorSettings(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...keepReleaseDefaults(data.files, options.modDir, options.upload, guess.release));
    notes.push(...keepNearLimit(data.files, options.modDir, options.gameVersion, options.upload));
    const presets = await keepOwnPresets(data.files, options.modDir, options.gameVersion);
    notes.push(...presets.notes);
    notes.push(...nameAsProgram(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...await carryEngineStrings(data.files, options.modDir, guess.release, options.gameVersion, presets.names));
    notes.push(...await keepStartPicture(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...await keepTitlePictures(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...await keepEndPictures(data.files, options.modDir, options.gameVersion, options.upload));
    const pictures = await keepOwnPictures(data.files, options.modDir);
    data.files = pictures.files;
    notes.push(...pictures.notes);
    notes.push(...await settleSingleLevels(data.files, options.modDir, options.upload));
    if (options.gameVersion === 2) {
        const soundtrack = splitCdAudio(data.files, options.modDir, script || scriptless);
        data.files = soundtrack.files;
        notes.push(...soundtrack.notes);
    }
    if (madeForOriginal(options.upload)) notes.push(...nameTracks(data.files, options.modDir));
    const ending = closeAfterLastLevel(data.files, options.modDir, options.gameVersion, options.upload, base.gameScript, ways);
    notes.push(...ending.notes);
    notes.push(...countSecretsAsProgram(data.files, options.modDir, options.gameVersion, options.upload, base.gameScript));
    const needs: BaseNeed[] = [];
    notes.push(...settleReferences(data.files, options.modDir, options.gameVersion, { fetchBase: options.fetchBase, needs, ways, last: ending.last }));
    notes.push(...keepWhatFollowsScenes(data.files, options.modDir, options.gameVersion));
    notes.push(...wearPickedOutfit(data.files, options.modDir, options.gameVersion));
    notes.push(...settleObjects(data.files, options.modDir, options.gameVersion));
    notes.push(...namePlainObjects(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...showLara(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...await keepLaraMoves(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...keepLaraLooks(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...await keepSpecialMoves(data.files, options.modDir, options.gameVersion, madeForOriginal(options.upload) || beforeTRX));
    notes.push(...fitMeshEdits(data.files, options.modDir));
    notes.push(...addMissingFrames(data.files, options.modDir));
    notes.push(...settleSoundTables(data.files, options.modDir));
    notes.push(...keepPlainColours(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...endSunsets(data.files, options.modDir, options.gameVersion, options.upload));
    notes.push(...keepObjectLight(data.files, options.modDir, options.gameVersion, options.upload, conditions));
    notes.push(...foldFaces(data.files, options.modDir));
    notes.push(...paintSolidFaces(data.files, options.modDir, options.upload));
    notes.push(...keepMissingPictures(data.files, options.modDir, options.upload));
    notes.push(...settleTranslations(data.files, options.modDir));
    checkPlayable(data.files, options.modDir, options.gameVersion, options.upload);

    // Working files of the converter's own.
    const out = data.files.filter((file) => !/^games\/[^/]+\/(_meta|_loose)\//i.test(file.path));
    return { files: out, notes, needs };
}
