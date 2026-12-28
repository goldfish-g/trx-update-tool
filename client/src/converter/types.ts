export type MappedFile = {
    path: string;
    data: Uint8Array;
};

export type GameVersion = '1' | '2' | '3';

export type Language = {
    code: string;
    name: string;
};

export type ConversionOptions = {
    modId: string;
    gameVersion: number;
    useOutfitImport: boolean;
    language?: string;
};

export type ConversionResult = {
    files: MappedFile[];
    detectedLanguages: Language[];
    warnings: string[];
};

export type ScriptInfo = {
    filenames: string[];
    levelTitles: string[];
    /** What each level calls its keys, puzzle pieces and pickups, under TRX's names for them. */
    thingNames: Record<string, string>[];
    /** The words of the program itself the author wrote anew, by the path TRX keeps them at. */
    words: Map<string, string>;
    /** The numbers of the levels "New Game" goes through, as they come. */
    newGame: number[];
    musicTracks: number[];
    /** How many secrets a level has where its sequence says so (NUM_SECRETS). */
    secrets: (number | null)[];
    /** How many levels the program counts at the end, from the first one: all but those of the demos. */
    counted: number;
    sequences: (Record<string, unknown>[] | null)[];
    titleSoundId: number;
    // The title screen's files: its level, then its pictures.
    titleFiles: string[];
    fmvFiles: string[];
    /** What plays when the program starts, before the title: films and scenes. */
    titleEvents: Record<string, unknown>[];
    cutsceneFiles: string[];
    // The music each cutscene plays, from the track set just before it.
    cutsceneTracks: number[];
    // What the commands of the community's tomb3.exe set for each level.
    conditions: Conditions[];
    // The level each cutscene belongs to, whose place among the levels it keeps, and what was set by then.
    cutsceneConditions: { place: number; conditions: Conditions }[];
};

/**
 * What a level gets from the program that plays it rather than from its own
 * file, under the names of TRX's game flow (weather.ts).
 */
export type Conditions = {
    weather_type?: 'rain' | 'snow';
    water_particles?: true;
    death_tile?: 'rapids' | 'electric';
    water_color?: string;
    /** Lara's breath shows, and water chills her. In TRX a level's script says so of its rooms (levelrules.ts). */
    cold?: true;
};
