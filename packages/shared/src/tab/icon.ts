import type { TabMark } from "./state";
import { TAB_TILE } from "./tile";

/**
 * The marks on the 512-unit tile (32 units are one pixel in a 16px tab). Each has its own shape as
 * well as its own colour, and `cut` clears a one-pixel ring of the tile around it, so it stands off
 * the purple on any browser theme. News sits in the top corner, work in the bottom one.
 */
const MARKS: Record<TabMark, { cut: string; mark: string }> = {
    news: {
        cut: '<circle cx="400" cy="112" r="144"/>',
        mark: '<circle cx="400" cy="112" r="112" fill="#E5484D"/>',
    },
    running: {
        cut: '<circle cx="384" cy="384" r="160"/>',
        mark: '<circle cx="384" cy="384" r="92" fill="none" stroke="#B45309" stroke-width="72" stroke-dasharray="434 145" transform="rotate(-90 384 384)"/>',
    },
    done: {
        cut: '<circle cx="384" cy="384" r="160"/>',
        mark: '<circle cx="384" cy="384" r="128" fill="#18864B"/><path d="M316 388 L364 436 L452 336" fill="none" stroke="#FFFFFF" stroke-width="56"/>',
    },
    problem: {
        cut: '<rect x="224" y="224" width="320" height="320" rx="64"/>',
        mark: '<rect x="256" y="256" width="256" height="256" rx="40" fill="#D92D20"/><path fill="#FFFFFF" d="M352 288h64v96h-64zM352 416h64v64h-64z"/>',
    },
};

/** Raayti's tab icon carrying `mark`, as SVG. */
export function tabIconSvg(mark: TabMark): string {
    const { cut, mark: drawing } = MARKS[mark];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><mask id="cut"><rect width="512" height="512" fill="#FFFFFF"/><g fill="#000000">${cut}</g></mask><g mask="url(#cut)">${TAB_TILE}</g>${drawing}</svg>`;
}

const urls = new Map<TabMark, string>();

/** The same icon as a `data:` URL (Safari ignores `blob:` icons), built once per mark. */
export function tabIconUrl(mark: TabMark): string {
    const known = urls.get(mark);
    if (known !== undefined) return known;
    const url = `data:image/svg+xml,${encodeURIComponent(tabIconSvg(mark))}`;
    urls.set(mark, url);
    return url;
}
