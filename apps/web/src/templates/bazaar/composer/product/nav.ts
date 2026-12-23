import type { SectionInstance } from "@raayti/composer";

/** One entry of the product page's sticky in-page tabs. */
export interface PdpNavEntry {
    /** Which classic anchor: `intro` (description), `specs` or `reviews`. */
    anchor: "intro" | "specs" | "reviews";
    /** Hidden on this device (the section is), so the tab is too. */
    hideOn: "mobile" | "desktop" | null;
}

const ANCHORS: Record<string, PdpNavEntry["anchor"]> = {
    "bazaar.pdp_description": "intro",
    "bazaar.pdp_specs": "specs",
    "bazaar.pdp_reviews": "reviews",
};

/**
 * The sticky tabs follow the `details` zone: one tab per description / specs / reviews block in the
 * merchant's order, skipping a block hidden on both devices and a block with nothing to show for
 * this product (no description, no specifications). Reviews always have a tab (the empty state
 * invites the first review). Other details blocks (badges, notes, trust) get no tab.
 */
export function pdpNavEntries(
    sections: readonly SectionInstance[],
    has: { description: boolean; specs: boolean },
): PdpNavEntry[] {
    const out: PdpNavEntry[] = [];
    for (const section of sections) {
        const anchor = ANCHORS[section.type];
        if (!anchor) continue;
        const mobile = section.hidden?.mobile === true;
        const desktop = section.hidden?.desktop === true;
        if (mobile && desktop) continue;
        if (anchor === "intro" && !has.description) continue;
        if (anchor === "specs" && !has.specs) continue;
        out.push({ anchor, hideOn: mobile ? "mobile" : desktop ? "desktop" : null });
    }
    return out;
}

/**
 * Per device, whether `section` is the first of its zone the shopper sees: every section before it
 * is hidden there or has nothing to show (`shows`). The first one sits right under the tabs' own
 * line, so it gets no separator.
 */
export function leadsZone(
    section: SectionInstance,
    zone: readonly SectionInstance[],
    shows: (section: SectionInstance) => boolean,
): { mobile: boolean; desktop: boolean } {
    const index = zone.findIndex((entry) => entry.id === section.id);
    const before = zone.slice(0, Math.max(index, 0)).filter(shows);
    return {
        mobile: before.every((entry) => entry.hidden?.mobile === true),
        desktop: before.every((entry) => entry.hidden?.desktop === true),
    };
}
