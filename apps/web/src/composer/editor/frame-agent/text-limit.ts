/**
 * How much of `insert` fits into an inline-edited text of at most `max` characters (code points, as
 * the package's plain-text rule counts them), given `current` text and `replaced` selected
 * characters the insert overwrites. Newlines and tabs become spaces (inline titles are one line).
 */
export function applyTextLimit(current: string, insert: string, replaced: number, max: number): string {
    const clean = insert.replace(/[\r\n\t]+/g, " ");
    const room = Math.max(0, max - ([...current].length - replaced));
    const chars = [...clean];
    return chars.length <= room ? clean : chars.slice(0, room).join("");
}
