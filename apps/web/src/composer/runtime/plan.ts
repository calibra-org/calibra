import type { SectionInstance } from "@calibra/composer";

/**
 * How a zone renders, decided before anything renders (pure, tested):
 *
 * - a section hidden on BOTH devices is skipped for shoppers (no load, no markup) and kept for the
 *   editor (so it stays selectable);
 * - a section type without a renderer is skipped (never a broken page);
 * - the first `eager` visible sections are awaited before the HTML is sent (above the fold, as the
 *   hand-written pages did); every later one streams behind its own Suspense boundary;
 * - each section gets its ordinal among the same type (the 2nd banner pair takes the next automatic
 *   pair) and its per-device visibility.
 */
export interface PlannedSection {
    section: SectionInstance;
    ordinal: number;
    eager: boolean;
    hideMobile: boolean;
    hideDesktop: boolean;
}

export function renderPlan(
    sections: readonly SectionInstance[],
    options: { eager: number; edit: boolean; known: (type: string) => boolean },
): PlannedSection[] {
    const ordinals = new Map<string, number>();
    const out: PlannedSection[] = [];
    let visible = 0;
    for (const section of sections) {
        if (!options.known(section.type)) continue;
        const hideMobile = section.hidden?.mobile === true;
        const hideDesktop = section.hidden?.desktop === true;
        const ordinal = ordinals.get(section.type) ?? 0;
        ordinals.set(section.type, ordinal + 1);
        if (hideMobile && hideDesktop && !options.edit) continue;
        out.push({ section, ordinal, eager: visible < options.eager, hideMobile, hideDesktop });
        visible += 1;
    }
    return out;
}
