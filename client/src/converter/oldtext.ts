// The fonts of the old games have no letters with accents. A sign written before a
// letter is drawn over it instead, so "Cl)e" is read as "Clé".
const ACCENTS: Record<string, readonly [over: string, alone: string]> = {
    ')': ['\u0301', '\\{acute accent}'],
    '(': ['\u0302', '\\{circumflex accent}'],
    '$': ['\u0300', '\\{grave accent}'],
    '~': ['\u0308', '\\{umlaut}'],
    '`': ['\u0300', '\\{grave accent}'],
};

// Some signs have the picture of another one in those fonts, the same in all of them.
const SIGNS: Record<string, string> = {
    '#': '&',
    '%': 'ß',
    '=': 'ß',
    '+': '=',
    '>': '+',
    ';': ':',
    '<': '"',
    '\\': '©',
    '@': 'A',
    '[': '\\{arrow up}',
    ']': '\\{arrow down}',
    '*': '\\{button empty}',
    '^': '\\{button l1}',
    '_': '\\{button r1}',
    '{': '\\{button r2}',
    '|': '\\{icon music}',
    '}': '\\{icon sound}',
};

/** Text of an old game flow with the letters and signs the player saw. */
export function readLetters(written: string): string {
    // The programs draw nothing for a letter their fonts do not have: "Estadísticas" reads "Estadsticas" there.
    // eslint-disable-next-line no-control-regex
    const text = written.replace(/[\x00-\x1f\x7f-\uffff]/g, '');
    let read = '';
    for (let i = 0; i < text.length; i++) {
        const accent = ACCENTS[text[i]];
        if (accent === undefined) {
            read += SIGNS[text[i]] ?? text[i];
            continue;
        }
        const letter = /[A-Za-z]/.test(text[i + 1] ?? '') ? (text[i + 1] + accent[0]).normalize('NFC') : '';
        // TRX's font has the letters of Europe's languages. Over any other the accent
        // stands by itself, as wide as nothing, which is how the old programs drew them all.
        if (letter.length === 1 && letter <= '\u017f') i++;
        read += letter.length === 1 && letter <= '\u017f' ? letter : accent[1];
    }
    return read;
}

/** The same for a text that names something, or null where it is none a player can read. */
export function readText(text: string): string | null {
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f]/.test(text)) return null;
    // An empty one says nothing, where TRX would put its own word for none at all.
    return readLetters(text).trim() || ' ';
}
