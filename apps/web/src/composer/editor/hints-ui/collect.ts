import { type DesignDocument, type Hint, type Issue, runHints, type TemplateManifest } from "@calibra/composer";

/**
 * Every hint the editor shows for one page (pure): the package's best-practice rules (run here,
 * never on the server) plus the server's save-time warnings ("this section is empty: pick a
 * collection"), mapped onto the section they concern. Dismissed hints (`<section id>:<hint id>`)
 * are left out. Server warnings that a rule already covers are not doubled.
 */
export interface PageHints {
    bySection: Map<string, Hint[]>;
    page: Hint[];
    /** Number of visible hints on the page. */
    count: number;
}

/** Warning codes a package rule already reports for the same section. */
const COVERED_BY_RULES = new Set(["hidden_everywhere"]);

export const dismissKey = (sectionId: string | null, hintId: string) => `${sectionId ?? "page"}:${hintId}`;

/** Turns a server warning on `pages.<page>.zones.<zone>.<index>[.settings.<key>…]` into a section hint. */
export function warningHint(issue: Issue, doc: DesignDocument, page: string): { sectionId: string; hint: Hint } | null {
    const [root, pageKey, zones, zone, index, settings, key] = issue.path;
    if (root !== "pages" || pageKey !== page || zones !== "zones" || typeof zone !== "string" || typeof index !== "number")
        return null;
    if (COVERED_BY_RULES.has(issue.code)) return null;
    const section = doc.pages[page]?.zones[zone]?.[index];
    if (!section) return null;
    const field = settings === "settings" && typeof key === "string" ? key : null;
    return {
        sectionId: section.id,
        hint: {
            id: `issue:${issue.code}:${field ?? ""}`,
            level: "warning",
            message: `composer.editor.issues.${issue.code}`,
            ...(issue.params ? { params: issue.params } : {}),
            ...(field ? { action: { kind: "open_field" as const, field } } : {}),
        },
    };
}

export function collectHints(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    warnings: readonly Issue[],
    dismissed: ReadonlySet<string>,
): PageHints {
    const result = runHints(doc, manifest, page);
    const bySection = new Map<string, Hint[]>();
    const push = (sectionId: string, hint: Hint) => {
        if (dismissed.has(dismissKey(sectionId, hint.id))) return;
        const list = bySection.get(sectionId) ?? [];
        if (!list.some((existing) => existing.id === hint.id)) list.push(hint);
        bySection.set(sectionId, list);
    };
    for (const entry of result.sections) for (const hint of entry.hints) push(entry.sectionId, hint);
    for (const issue of warnings) {
        const mapped = warningHint(issue, doc, page);
        if (mapped) push(mapped.sectionId, mapped.hint);
    }
    for (const list of bySection.values()) list.sort((a, b) => Number(a.level === "tip") - Number(b.level === "tip"));
    const pageHints = result.page.filter((hint) => !dismissed.has(dismissKey(null, hint.id)));
    let count = pageHints.length;
    for (const list of bySection.values()) count += list.length;
    return { bySection, page: pageHints, count };
}
