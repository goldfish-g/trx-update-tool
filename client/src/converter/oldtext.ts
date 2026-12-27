// The fonts of the old games have no letters with accents. A sign written before a
// letter is drawn over it instead, so "Cl)e" is read as "Clé".
const ACCENTS: Record<string, string> = {
    ')': '\u0301',
    '(': '\u0302',
    '$': '\u0300',
    '~': '\u0308',
};

/** Text of an old game flow with the letters the player saw. Brackets around words stay brackets. */
export function readLetters(text: string): string {
    return text
        .replace(/\(([^()]*)\)(?![A-Za-z])|([)][A-Za-z]|[($~][AEIOUYaeiouy])/g, (found, inBrackets?: string) => {
            if (inBrackets !== undefined) return `(${readLetters(inBrackets)})`;
            const letter = (found[1] + ACCENTS[found[0]]).normalize('NFC');
            return letter.length === 1 && letter <= '\u017f' ? letter : found;
        })
        .replaceAll('\u00b4', "'");
}

/**
 * The name an author gave a key, a puzzle piece or a pickup, or null where the list only
 * holds the builders' placeholder ("P1", "K1") or no text at all.
 */
export function readThingName(text: string): string | null {
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f\x7f-\x9f]/.test(text)) return null;
    // To TRX a dollar sign in front makes a name a reference, a bar parts it in two and
    // a backslash starts a sign of its own.
    const name = readLetters(text).replace(/^\s*\$+|[|\\]/g, '').trim();
    return name === '' || /^[PK][1-4]$/i.test(name) ? null : name;
}
