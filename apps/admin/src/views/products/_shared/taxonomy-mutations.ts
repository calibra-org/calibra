"use client";

import { toast } from "#/components/ui/toast";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";

/**
 * Error toast for a failed taxonomy mutation. Prefers the API's own message (a VineJS 422, a
 * "still referenced by products" domain error, …) and falls back to the caller's translated copy
 * when the response carries nothing readable (network failure, bare 5xx).
 */
export function notifyMutationError(error: unknown, fallback: string): void {
    toast.add({ title: proxyErrorMessage(error) ?? fallback, timeout: 4000, data: { tone: "error" } });
}

/**
 * Sequentially deletes every id. A 404 counts as already deleted, so retrying a bulk delete that
 * failed halfway through does not trip over the rows the first attempt already removed. Any other
 * failure aborts the sweep and rejects with that error.
 */
export async function deleteEach(ids: readonly number[], deleteOne: (id: number) => Promise<unknown>): Promise<void> {
    for (const id of ids) {
        try {
            await deleteOne(id);
        } catch (error) {
            if (proxyErrorStatus(error) !== 404) throw error;
        }
    }
}
