"use client";

/**
 * Shape of the importer wizard state machine. The wizard drives a single page through 5 logical
 * steps:
 *
 *   1. `upload`     — operator drops / pastes / picks the CSV or XLSX file.
 *   2. `mapping`    — operator confirms the column ↔ field mapping, which arrives already
 *                     suggested.
 *   3. `review`     — dedicated step where the operator picks ONE import mode (create + update /
 *                     only new / only existing) plus a policy for rows with warnings, and sees
 *                     exactly what the run will do before pulling the trigger.
 *   4. `importing`  — runner streams chunked progress + counters.
 *   5. `done`       — summary, editable error rows + per-row retry, undo banner.
 *
 * Review is intentionally its own step (not the WP-style "scroll down past the table"). It gives
 * the operator a focused workspace to decide on the import's scope without the noisy mapping
 * table competing for attention.
 *
 * State is held in the top-level `ImportWizard` component and threaded down to each step view
 * as props — no global store; the wizard is self-contained per route.
 */

import type { ProductImportRow } from "#/lib/imports/types";

import type { ColumnMapping, MappingOrigins } from "./column-mapping";
import type { PreviewCache, ReviewChoice } from "./import-mode";

export type WizardStep = "upload" | "mapping" | "review" | "importing" | "done";

export interface UploadState {
    step: "upload";
}

export interface MappingState {
    step: "mapping";
    importRow: ProductImportRow;
    headers: string[];
    samples: Record<string, string[]>;
    presetMatch: { id: number; name: string; last_used_at: string | null } | null;
    mapping: ColumnMapping;
    /** Where each column's destination came from (suggested / last import / changed by the operator). */
    origins: MappingOrigins;
    /** The review choice, remembered across a trip back to mapping. */
    choice: ReviewChoice;
}

export interface ReviewState {
    step: "review";
    importRow: ProductImportRow;
    headers: string[];
    samples: Record<string, string[]>;
    presetMatch: { id: number; name: string; last_used_at: string | null } | null;
    mapping: ColumnMapping;
    origins: MappingOrigins;
    /** Server previews fetched so far, one per `update_existing` value. */
    previews: PreviewCache;
    choice: ReviewChoice;
}

export interface ImportingState {
    step: "importing";
    importRow: ProductImportRow;
}

export interface DoneState {
    step: "done";
    importRow: ProductImportRow;
}

export type WizardState = UploadState | MappingState | ReviewState | ImportingState | DoneState;

export const INITIAL_STATE: WizardState = { step: "upload" };

/**
 * Map an import row's status into the wizard step the operator should land on. Used when the
 * route is hydrated with an `?id=` query parameter — e.g. the operator clicked the persistent
 * header badge to come back from a background-mode import.
 */
export function stepFromStatus(row: ProductImportRow): WizardStep {
    switch (row.status) {
        case "queued":
        case "validating":
            return row.processed_rows > 0 ? "importing" : "mapping";
        case "running":
            return "importing";
        case "completed":
        case "completed_with_errors":
        case "failed":
        case "cancelled":
        case "rolled_back":
            return "done";
        default:
            return "mapping";
    }
}
