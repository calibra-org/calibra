import { toast } from "#/components/ui/toast";
import type { BatchedResult } from "#/lib/bulk/run-batched";
import { proxyErrorMessage, proxyErrorRequestId, proxyErrorStatus } from "#/lib/queries/api-client";
import { isReportableError, supportReporter } from "#/lib/support/report";

export interface MutationToastCopy {
    /** Translated success title. Omit for actions whose outcome is already visible (navigation, a new tab). */
    success?: string;
    /** Translated failure title. The server's own (already localised) message rides along as the description. */
    error: string;
}

export interface MutationToastOptions {
    /**
     * Re-throw after toasting the failure. Pass `true` from a `ConfirmDialog` `onConfirm` so the
     * dialog stays open on failure (it closes on resolve, stays open on reject).
     */
    rethrow?: boolean;
    /**
     * Statuses the caller handles itself (e.g. a 409 that opens a "force?" confirm). The error is
     * re-thrown untouched and no toast is shown.
     */
    passthroughStatuses?: readonly number[];
}

/**
 * Runs one operator-triggered mutation and reports the outcome as a toast: the translated success
 * title on resolve, the translated error title (plus the API's localised message when it sent one)
 * on reject. Resolves to the mutation result, or `undefined` when it failed and was not re-thrown,
 * so fire-and-forget row actions never leak an unhandled rejection.
 */
export async function runWithToast<T>(
    run: () => Promise<T>,
    copy: MutationToastCopy,
    options: MutationToastOptions = {},
): Promise<T | undefined> {
    try {
        const result = await run();
        if (copy.success !== undefined) toast.add({ title: copy.success, timeout: 2500, data: { tone: "success" } });
        return result;
    } catch (error) {
        const status = proxyErrorStatus(error);
        if (status !== undefined && options.passthroughStatuses?.includes(status)) throw error;
        const serverMessage = proxyErrorMessage(error);
        /** A 5xx or an unexplained refusal offers «گزارش به پشتیبانی» with the failed call's request id. */
        const reporter = isReportableError(status, error) ? supportReporter() : null;
        const requestId = proxyErrorRequestId(error);
        toast.add({
            title: copy.error,
            description: serverMessage !== undefined && serverMessage !== copy.error ? serverMessage : undefined,
            timeout: reporter === null ? 4000 : 8000,
            data: {
                tone: "error",
                action: reporter === null ? undefined : { label: reporter.label, onAction: () => reporter.open(requestId) },
            },
        });
        if (options.rethrow === true) throw error;
        return undefined;
    }
}

export interface BatchToastCopy {
    /** Every item succeeded. Receives the succeeded count. */
    success: (count: number) => string;
    /** Some succeeded, some failed. */
    partial: (done: number, failed: number) => string;
    /** Nothing succeeded. */
    error: string;
}

/**
 * Reports a fanned-out bulk action ({@link BatchedResult} from `runBatched`) as one toast: success
 * when every item went through, a warning with both counts on a partial run, and the error copy
 * (plus the first server message) when nothing did. Returns `true` when at least one item succeeded,
 * so the caller knows whether to clear the selection.
 */
export function toastBatchResult<T>(result: BatchedResult<T>, copy: BatchToastCopy): boolean {
    const done = result.succeeded.length;
    const failed = result.failed.length;
    if (failed === 0) {
        toast.add({ title: copy.success(done), timeout: 2500, data: { tone: "success" } });
        return true;
    }
    if (done === 0) {
        toast.add({
            title: copy.error,
            description: proxyErrorMessage(result.failed[0]?.error),
            timeout: 4000,
            data: { tone: "error" },
        });
        return false;
    }
    toast.add({ title: copy.partial(done, failed), timeout: 5000, data: { tone: "warning" } });
    return true;
}
