import { canonicalJson, type DesignDocument, type SectionInstance, SITE_SCOPE, type TemplateManifest } from "@calibra/composer";

/**
 * What a publish would change, for the publish dialog (pure): per page, the sections added,
 * deleted, moved, edited and re-shown/hidden, plus whether the theme or the page settings changed.
 * "Moved" is minimal: the sections outside the longest common order of the two versions, so one
 * drag counts as one move, not as every section it shifted.
 */
export interface PageChanges {
    page: string;
    added: SectionInstance[];
    removed: SectionInstance[];
    moved: SectionInstance[];
    edited: SectionInstance[];
    visibility: SectionInstance[];
    settings: boolean;
}

export interface ChangeSummary {
    theme: boolean;
    pages: PageChanges[];
    /** Number of individual changes (0 = nothing to publish). */
    total: number;
}

/** The longest common subsequence of two id lists (n ≤ 25 per page: the quadratic table is fine). */
function lcs(a: string[], b: string[]): Set<string> {
    const table = Array.from({ length: a.length + 1 }, () => Array.from({ length: b.length + 1 }, () => 0));
    for (let i = a.length - 1; i >= 0; i -= 1) {
        for (let j = b.length - 1; j >= 0; j -= 1) {
            table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
        }
    }
    const kept = new Set<string>();
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            kept.add(a[i]!);
            i += 1;
            j += 1;
        } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i += 1;
        else j += 1;
    }
    return kept;
}

/** The composition and zones of a scope: a page's own (site zones excluded), or the site's. */
function scopeOf(doc: DesignDocument | null, manifest: TemplateManifest, scope: string) {
    if (scope === SITE_SCOPE) return { composition: doc?.site, zones: manifest.site?.zones ?? [] };
    return { composition: doc?.pages[scope], zones: (manifest.pages[scope]?.zones ?? []).filter((zone) => !zone.site) };
}

/** A scope's sections in render order, zone by zone, each tagged with its zone. */
function ordered(
    doc: DesignDocument | null,
    manifest: TemplateManifest,
    scope: string,
): { zone: string; section: SectionInstance }[] {
    const { composition, zones } = scopeOf(doc, manifest, scope);
    if (!composition) return [];
    return zones.flatMap((zone) => (composition.zones[zone.key] ?? []).map((section) => ({ zone: zone.key, section })));
}

const hiddenKey = (section: SectionInstance) =>
    `${section.hidden?.mobile === true ? 1 : 0}${section.hidden?.desktop === true ? 1 : 0}`;

/**
 * Compares the published design (`before`; `null` before the first publish, when shoppers see the
 * template's default layout) with the draft (`after`).
 */
export function summarizeChanges(
    before: DesignDocument | null,
    after: DesignDocument,
    manifest: TemplateManifest,
): ChangeSummary {
    const base: DesignDocument = before ?? {
        ...after,
        pages: Object.fromEntries(Object.entries(manifest.pages).map(([key, page]) => [key, page.defaultComposition()])),
        site: manifest.site ? manifest.site.defaultComposition() : after.site,
    };
    const pages: PageChanges[] = [];
    let total = 0;
    /** Every page, then the site-wide regions (the footer) once, under {@link SITE_SCOPE}. */
    for (const page of [...Object.keys(manifest.pages), ...(manifest.site ? [SITE_SCOPE] : [])]) {
        const was = ordered(base, manifest, page);
        const now = ordered(after, manifest, page);
        const wasById = new Map(was.map((entry) => [entry.section.id, entry]));
        const nowIds = new Set(now.map((entry) => entry.section.id));
        const added = now.filter((entry) => !wasById.has(entry.section.id)).map((entry) => entry.section);
        const removed = was.filter((entry) => !nowIds.has(entry.section.id)).map((entry) => entry.section);
        const common = now.filter((entry) => wasById.has(entry.section.id));
        const wasOrder = was.filter((entry) => nowIds.has(entry.section.id)).map((e) => `${e.zone}/${e.section.id}`);
        const kept = lcs(
            wasOrder,
            common.map((e) => `${e.zone}/${e.section.id}`),
        );
        const moved = common.filter((entry) => !kept.has(`${entry.zone}/${entry.section.id}`)).map((entry) => entry.section);
        const edited = common
            .filter(
                (entry) =>
                    canonicalJson(entry.section.settings) !== canonicalJson(wasById.get(entry.section.id)!.section.settings),
            )
            .map((entry) => entry.section);
        const visibility = common
            .filter((entry) => hiddenKey(entry.section) !== hiddenKey(wasById.get(entry.section.id)!.section))
            .map((entry) => entry.section);
        const settings =
            canonicalJson(scopeOf(after, manifest, page).composition?.settings ?? {}) !==
            canonicalJson(scopeOf(base, manifest, page).composition?.settings ?? {});
        const count = added.length + removed.length + moved.length + edited.length + visibility.length + Number(settings);
        if (count > 0) pages.push({ page, added, removed, moved, edited, visibility, settings });
        total += count;
    }
    const theme = before !== null && canonicalJson(before.theme) !== canonicalJson(after.theme);
    return { theme, pages, total: total + Number(theme) };
}
