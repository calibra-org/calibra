import type { PreviewResult } from "#/lib/imports/types";

/**
 * The one decision the review step asks for: what the import is allowed to do to the catalogue.
 * The API speaks in four overlapping flags; the operator only ever means one of these three.
 */
export type ImportMode = "createAndUpdate" | "createOnly" | "updateOnly";

/** What happens to rows the anomaly detector flagged — a secondary, independent policy. */
export type WarningPolicy = "import" | "skip";

export interface ReviewChoice {
    mode: ImportMode;
    warningRows: WarningPolicy;
}

export const IMPORT_MODES: readonly ImportMode[] = ["createAndUpdate", "createOnly", "updateOnly"];

export const DEFAULT_REVIEW_CHOICE: ReviewChoice = { mode: "createAndUpdate", warningRows: "import" };

/** The `/start` flags a review choice translates to. */
export interface ImportFlags {
    update_existing: boolean;
    skip_new: boolean;
    skip_updates: boolean;
    skip_warning_rows: boolean;
}

/**
 * Map the operator's choice onto the API flags. "Only add new" turns updates off at the source
 * (`update_existing=false`, matching SKUs are skipped as duplicates); "only update" keeps updates
 * on and skips the rows that would create.
 */
export function choiceToFlags(choice: ReviewChoice): ImportFlags {
    return {
        update_existing: choice.mode !== "createOnly",
        skip_new: choice.mode === "updateOnly",
        skip_updates: false,
        skip_warning_rows: choice.warningRows === "skip",
    };
}

/**
 * The server preview only depends on `update_existing`, so the three modes share two previews:
 * `true` for create+update and update-only, `false` for create-only.
 */
export function previewKeyFor(mode: ImportMode): boolean {
    return mode !== "createOnly";
}

/** The previews fetched so far, keyed by the `update_existing` value they were computed with. */
export interface PreviewCache {
    withUpdates?: PreviewResult;
    withoutUpdates?: PreviewResult;
}

export function previewFor(cache: PreviewCache, mode: ImportMode): PreviewResult | undefined {
    return previewKeyFor(mode) ? cache.withUpdates : cache.withoutUpdates;
}

export function withPreview(cache: PreviewCache, updateExisting: boolean, preview: PreviewResult): PreviewCache {
    return updateExisting ? { ...cache, withUpdates: preview } : { ...cache, withoutUpdates: preview };
}

/** What the run will do, given a preview and a choice — the single source for every count on the review step. */
export interface EffectiveOutcome {
    create: number;
    update: number;
    skip: number;
    fail: number;
    /** Distinct rows flagged by at least one warning that would otherwise import. */
    warningRows: number;
    /** Rows skipped because of the chosen mode (new rows in update-only mode). */
    skippedByMode: number;
    /** Rows skipped because the operator chose to skip rows with warnings. */
    skippedByWarnings: number;
    /** Rows the server already skips: existing SKUs in create-only mode, empty rows, … */
    skippedByFile: number;
}

/**
 * Warning rows split by the outcome they would otherwise have. Older API builds don't send the
 * split; fall back to the distinct flagged rows, attributed to creates first, capped by each bucket.
 */
export function warningRowOutcomes(preview: PreviewResult): { create: number; update: number } {
    if (preview.warningRowOutcomes !== undefined) return preview.warningRowOutcomes;
    const flagged = new Set(preview.warnings.flatMap((finding) => finding.rowNumbers)).size;
    const create = Math.min(flagged, preview.totals.create);
    return { create, update: Math.min(flagged - create, preview.totals.update) };
}

/**
 * Compute what the run will commit. Mirrors the runner: failures stay failures; in update-only mode
 * every new row is skipped by the mode; with "skip warning rows" every remaining warning row that
 * would import is skipped too. Each skipped row is attributed to exactly one reason.
 */
export function effectiveOutcome(preview: PreviewResult, choice: ReviewChoice): EffectiveOutcome {
    const warn = warningRowOutcomes(preview);
    const updateOnly = choice.mode === "updateOnly";
    const warningRows = updateOnly ? warn.update : warn.create + warn.update;
    const skippedByWarnings = choice.warningRows === "skip" ? warningRows : 0;
    const skippedByMode = updateOnly ? preview.totals.create : 0;

    let create = updateOnly ? 0 : preview.totals.create;
    let update = preview.totals.update;
    if (choice.warningRows === "skip") {
        if (!updateOnly) create -= warn.create;
        update -= warn.update;
    }

    return {
        create,
        update,
        skip: preview.totals.skip + skippedByWarnings + skippedByMode,
        fail: preview.totals.fail,
        warningRows,
        skippedByMode,
        skippedByWarnings,
        skippedByFile: preview.totals.skip,
    };
}
