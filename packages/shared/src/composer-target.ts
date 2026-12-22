/**
 * What the Composer editor opens on: one of the template's fixed pages, or a merchant content page
 * by id (`page:<id>`). The admin's launch route, the editor's `/__editor/start` and `/__editor` all
 * read the `page` parameter through this one parser, so they accept exactly the same values (the API
 * enforces the same shape on the handoff).
 */

/** The fixed Composer pages, in switcher order. */
export const FIXED_DESIGN_PAGES = ["home", "product", "listing", "login"] as const;

export type FixedDesignPage = (typeof FIXED_DESIGN_PAGES)[number];

export type DesignTarget = { kind: "fixed"; key: FixedDesignPage } | { kind: "page"; id: number };

/** A content page target: `page:` and a positive id without leading zeros (at most 18 digits). */
const PAGE_TARGET = /^page:([1-9]\d{0,17})$/;

/** Parses a `page` parameter; `null` when it is neither a fixed page nor a valid `page:<id>`. */
export function parseDesignTarget(raw: unknown): DesignTarget | null {
    if (typeof raw !== "string") return null;
    if ((FIXED_DESIGN_PAGES as readonly string[]).includes(raw)) return { kind: "fixed", key: raw as FixedDesignPage };
    const match = PAGE_TARGET.exec(raw);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isSafeInteger(id) ? { kind: "page", id } : null;
}

/** The `page` parameter of a target (`home`, `page:12`). */
export function formatDesignTarget(target: DesignTarget): string {
    return target.kind === "fixed" ? target.key : `page:${target.id}`;
}
