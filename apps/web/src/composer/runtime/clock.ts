import type { EditState } from "./types";

/**
 * The clock for a page context (`PageContext.now`): only the editor's canvas renders get one, so a
 * DRAFT banner's schedule is applied as the merchant sees it. Those renders are never cached
 * (draft mode, `no-store`). Shopper renders get `undefined` and read no clock at all: the API
 * applies the published schedules, and every countdown runs on the browser's clock.
 */
export function draftClock(edit: EditState | null): number | undefined {
    // oxlint-disable-next-line calibra/no-render-clock -- editor-canvas renders only: they run in Draft Mode and are never cached
    return edit ? Date.now() : undefined;
}
