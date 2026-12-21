import { errorCodeOf } from "#/lib/queries/query-errors";

import type { SupportEntry } from "./entry";

/**
 * «گزارش به پشتیبانی» on an error toast (`docs/support.md` §2 "Error toasts") and «گزارش مشکل» on a
 * record page. `runWithToast` lives outside React, and record views should not need the sheet stack
 * to render, so the shop shell registers how to open the new-ticket sheet (and the toast button's
 * translated label) here once it mounts; until then, and outside a shop, there is nothing to open.
 */

export interface SupportReporter {
    label: string;
    open: (requestId: string | null) => void;
    /** Opens the sheet with an entry point's topic and record (a record page's «گزارش مشکل»). */
    openEntry: (entry: SupportEntry) => void;
}

let reporter: SupportReporter | null = null;

export function registerSupportReporter(next: SupportReporter | null): void {
    reporter = next;
}

export function supportReporter(): SupportReporter | null {
    return reporter;
}

/**
 * Error codes the panel already explains in its own words (validation, conflicts, limits, access):
 * a member does not need support for those.
 */
const KNOWN_CODE =
    /^E_(VALIDATION|ROW_VALIDATION|.*_(NOT_FOUND|CONFLICT|STALE|LIMIT|EXISTS|TAKEN|FORBIDDEN|REQUIRED|INVALID|EXPIRED))/;

/** Whether a failed call is worth reporting: any 5xx, or a refusal the API gave no known code for. */
export function isReportableError(status: number | undefined, error: unknown): boolean {
    if (status === undefined || status === 0) return false;
    if (status >= 500) return true;
    if (status === 401 || status === 403 || status === 404 || status === 409 || status === 422 || status === 429) return false;
    const code = errorCodeOf(error);
    return code === null || !KNOWN_CODE.test(code);
}
