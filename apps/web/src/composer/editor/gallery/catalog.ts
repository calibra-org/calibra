import {
    canApply,
    type ConstraintReason,
    type DesignDocument,
    isSiteZone,
    pageDefinitionOf,
    type SectionDefinition,
    type SectionGroup,
    SITE_SCOPE,
    type TemplateManifest,
} from "@calibra/composer";

/**
 * What the "add a section" gallery offers at one insertion point (pure): every type the page and
 * zone accept and that may be inserted at all, grouped by purpose, each with whether the insert
 * would succeed right there and, if not, the reason ("only once per page"). Unavailable types stay
 * listed (greyed with the reason) so the merchant learns the rule instead of wondering where a
 * section went.
 */
export interface GalleryEntry {
    definition: SectionDefinition;
    reason: ConstraintReason | null;
}

export interface GalleryGroup {
    group: SectionGroup;
    entries: GalleryEntry[];
}

export const GROUP_ORDER: readonly SectionGroup[] = ["banners", "products", "navigation", "trust", "content"];

export function galleryFor(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    zone: string,
    index: number,
): GalleryGroup[] {
    const zoneDefinition = pageDefinitionOf(manifest, page)?.zones.find((z) => z.key === zone);
    if (!zoneDefinition || zoneDefinition.locked) return [];
    const entries = zoneDefinition.accepts
        .map((type) => manifest.sections[type])
        .filter(
            (definition): definition is SectionDefinition =>
                definition !== undefined &&
                definition.limits.insertable !== false &&
                definition.pages.includes(isSiteZone(manifest, page, zone) ? SITE_SCOPE : page),
        )
        .map((definition) => {
            const result = canApply(doc, manifest, { op: "insert", page, zone, index, type: definition.type });
            return { definition, reason: result.ok ? null : result.reason };
        });
    return GROUP_ORDER.map((group) => ({
        group,
        entries: entries
            .filter((entry) => entry.definition.group === group)
            .sort((a, b) => Number(a.reason !== null) - Number(b.reason !== null)),
    })).filter((group) => group.entries.length > 0);
}

/** ZWNJ and the Arabic diacritics (harakat, U+064B–U+065F), which a search should look through. */
const ignored = (char: string) => {
    const code = char.codePointAt(0) ?? 0;
    return code === 0x200c || (code >= 0x064b && code <= 0x065f);
};

/** Normalizes text for search: Arabic → Persian letters, no ZWNJ / diacritics, lower case. */
export function searchable(text: string): string {
    return [...text]
        .filter((char) => !ignored(char))
        .join("")
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

/** Keeps the entries whose label or description contains every word of the query. */
export function filterGallery(
    groups: GalleryGroup[],
    query: string,
    text: (definition: SectionDefinition) => string,
): GalleryGroup[] {
    const words = searchable(query).split(" ").filter(Boolean);
    if (words.length === 0) return groups;
    return groups
        .map((group) => ({
            ...group,
            entries: group.entries.filter((entry) => {
                const haystack = searchable(text(entry.definition));
                return words.every((word) => haystack.includes(word));
            }),
        }))
        .filter((group) => group.entries.length > 0);
}

/**
 * The gallery as the sidebar lists it: the groups of what can be added right here, and, apart, the
 * types that cannot (each with its reason), for the collapsed "Not available here" group at the end.
 */
export function splitGallery(groups: GalleryGroup[]): { available: GalleryGroup[]; unavailable: GalleryEntry[] } {
    const available = groups
        .map((group) => ({ ...group, entries: group.entries.filter((entry) => entry.reason === null) }))
        .filter((group) => group.entries.length > 0);
    const unavailable = groups.flatMap((group) => group.entries.filter((entry) => entry.reason !== null));
    return { available, unavailable };
}

/** The first entry that can actually be added (the gallery's initial focus). */
export function firstAvailable(groups: GalleryGroup[]): GalleryEntry | null {
    for (const group of groups) {
        const entry = group.entries.find((candidate) => candidate.reason === null);
        if (entry) return entry;
    }
    return null;
}
