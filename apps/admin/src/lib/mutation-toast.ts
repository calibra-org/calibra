import { toast } from "#/components/ui/toast";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";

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
        toast.add({
            title: copy.error,
            description: serverMessage !== undefined && serverMessage !== copy.error ? serverMessage : undefined,
            timeout: 4000,
            data: { tone: "error" },
        });
        if (options.rethrow === true) throw error;
        return undefined;
    }
}
