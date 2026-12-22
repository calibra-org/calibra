import {
    type ContentPageMeta,
    type DesignDocument,
    type Hint,
    type Issue,
    runHints,
    type SectionInstance,
    SHOP_LOCALES,
    settingsDefaults,
    type TemplateManifest,
    type TextLocale,
    pageView,
    sectionPathOf,
} from "@raayti/composer";

import { same } from "../state/delta";

/**
 * Every hint the editor shows for one page (pure): the package's best-practice rules (run here,
 * never on the server) plus the server's save-time warnings ("pick a collection"), mapped onto the
 * section they concern. One problem is one hint everywhere (settings, outline badge, toolbar dot):
 *
 * - **Deduplicated per section and per field.** A rule and a server warning about the same field
 *   ("pick a category" and `picker_empty` on `category`) are one hint, the rule's (its copy is the
 *   one the canvas placeholder shows too); a field never carries two hints.
 * - **Toned.** `warning` (it keeps the section from showing as meant), `tip` (advice), and `setup`:
 *   a section still exactly as the gallery inserted it has nothing *wrong*, it is simply not set up
 *   yet, so its warnings read as a neutral "set up" step instead of an amber alert.
 * - Dismissed hints (`<section id>:<hint id>`) are left out.
 */
export type HintTone = "setup" | "warning" | "tip";

export interface ShownHint extends Hint {
    /** The setting it concerns (from its "open the field" fix), shown inline under that field. */
    field: string | null;
    tone: HintTone;
}

export interface PageHints {
    bySection: Map<string, ShownHint[]>;
    page: Hint[];
    /** Number of visible hints on the page. */
    count: number;
}

/** Warning codes a package rule already reports for the same section. */
const COVERED_BY_RULES = new Set(["hidden_everywhere"]);

export const dismissKey = (sectionId: string | null, hintId: string) => `${sectionId ?? "page"}:${hintId}`;

/** The field a hint points at (its "open the field" fix), if any. */
export const hintField = (hint: Hint): string | null => (hint.action?.kind === "open_field" ? hint.action.field : null);

/**
 * Turns a server warning on `pages.<page>.zones.<zone>.<index>[.settings.<key>…]` (or on a site-wide
 * section, `site.zones.<zone>.<index>…`, shown on every page) into a section hint.
 */
export function warningHint(issue: Issue, doc: DesignDocument, page: string): { sectionId: string; hint: Hint } | null {
    const located = sectionPathOf(issue.path, page);
    if (!located) return null;
    if (COVERED_BY_RULES.has(issue.code)) return null;
    const section = pageView(doc, page)?.zones[located.zone]?.[located.index];
    if (!section) return null;
    const [settings, key] = located.rest;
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

/**
 * Whether the merchant has not touched a section yet: shown on both devices and its settings still
 * exactly what an insert gives it (the defaults plus one of its presets). Derived from the document,
 * so it holds after a reload too, and the first real edit ends it.
 */
export function isUntouched(section: SectionInstance, manifest: TemplateManifest): boolean {
    if (section.hidden?.mobile || section.hidden?.desktop) return false;
    const definition = manifest.sections[section.type];
    if (!definition) return false;
    const defaults = settingsDefaults(definition.settings);
    const inserted =
        definition.presets.length > 0 ? definition.presets.map((preset) => ({ ...defaults, ...preset.settings })) : [defaults];
    return inserted.some((settings) => same(settings, section.settings));
}

const rank = (hint: Pick<ShownHint, "tone">) => (hint.tone === "tip" ? 1 : 0);

/**
 * One section's hints as shown (pure): in arrival order (rules before server warnings), at most one
 * per id, per message and per field — a field keeps its most serious hint — then warnings / set-up
 * steps before tips.
 */
export function dedupeHints(hints: readonly Hint[], untouched: boolean): ShownHint[] {
    const shown: ShownHint[] = [];
    for (const hint of hints) {
        const field = hintField(hint);
        const tone: HintTone = hint.level === "tip" ? "tip" : untouched ? "setup" : "warning";
        const next: ShownHint = { ...hint, field, tone };
        if (shown.some((other) => other.id === hint.id || (other.message === hint.message && same(other.params, hint.params))))
            continue;
        const sameField = field === null ? -1 : shown.findIndex((other) => other.field === field);
        if (sameField >= 0) {
            if (rank(next) < rank(shown[sameField]!)) shown[sameField] = next;
            continue;
        }
        shown.push(next);
    }
    return shown.sort((a, b) => rank(a) - rank(b));
}

/**
 * How one section's hints are laid out: the one thing to do first (`primary`: a set-up step or a
 * warning, shown once as the panel's calm summary with a "go to the field" button), the rest under
 * the field they concern (`byField`), and those with no field (`general`).
 */
export interface SectionHintView {
    primary: ShownHint | null;
    byField: Map<string, ShownHint>;
    general: ShownHint[];
    /** The section's overall state for badges and dots (`null`: nothing to say). */
    tone: HintTone | null;
}

export function sectionHintView(hints: readonly ShownHint[]): SectionHintView {
    const primary = hints.find((hint) => hint.tone !== "tip") ?? null;
    const byField = new Map<string, ShownHint>();
    const general: ShownHint[] = [];
    for (const hint of hints) {
        if (hint === primary) continue;
        if (hint.field) byField.set(hint.field, hint);
        else general.push(hint);
    }
    return { primary, byField, general, tone: primary?.tone ?? (hints.length > 0 ? "tip" : null) };
}

export function collectHints(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    warnings: readonly Issue[],
    dismissed: ReadonlySet<string>,
    /** A content page's meta (its page-wide rules) and the editor's own extra hints (placeholders, footer links). */
    extra: {
        contentPage?: ContentPageMeta;
        hints?: readonly { sectionId: string; hint: Hint }[];
        /** The languages the shop serves (default: `SHOP_LOCALES`). */
        locales?: readonly TextLocale[];
    } = {},
): PageHints {
    /** A content page with no English title is Persian-only: "translate this" tips would only nag. */
    const persianOnly = extra.contentPage !== undefined && !extra.contentPage.title.en?.trim();
    const result = runHints(doc, manifest, page, undefined, {
        contentPage: extra.contentPage,
        locales: persianOnly ? ["fa"] : (extra.locales ?? SHOP_LOCALES),
    });
    const raw = new Map<string, Hint[]>();
    const push = (sectionId: string, hint: Hint) => {
        if (dismissed.has(dismissKey(sectionId, hint.id))) return;
        raw.set(sectionId, [...(raw.get(sectionId) ?? []), hint]);
    };
    for (const entry of result.sections) for (const hint of entry.hints) push(entry.sectionId, hint);
    for (const item of extra.hints ?? []) push(item.sectionId, item.hint);
    for (const issue of warnings) {
        const mapped = warningHint(issue, doc, page);
        if (mapped) push(mapped.sectionId, mapped.hint);
    }
    const sections = new Map<string, SectionInstance>();
    for (const list of Object.values(pageView(doc, page)?.zones ?? {}))
        for (const section of list) sections.set(section.id, section);
    const bySection = new Map<string, ShownHint[]>();
    let count = 0;
    for (const [sectionId, hints] of raw) {
        const section = sections.get(sectionId);
        const shown = dedupeHints(hints, section ? isUntouched(section, manifest) : false);
        bySection.set(sectionId, shown);
        count += shown.length;
    }
    const pageHints = result.page.filter((hint) => !dismissed.has(dismissKey(null, hint.id)));
    return { bySection, page: pageHints, count: count + pageHints.length };
}
