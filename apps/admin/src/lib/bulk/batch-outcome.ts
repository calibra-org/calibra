import type { BatchedResult } from "./run-batched";

/** Raised for an id a batch endpoint answered 2xx for but did not actually apply. */
export class BatchItemSkippedError extends Error {
    constructor(readonly id: number) {
        super(`batch skipped id ${id}`);
        this.name = "BatchItemSkippedError";
    }
}

/**
 * Batch endpoints that `continue` past rows they can't touch (e.g. coupons' `POST /batch` skips
 * trashed or missing ids) still answer 200, listing only the ids they applied. Splits the requested
 * ids into a {@link BatchedResult} against that list so the caller can report "3 done, 1 failed"
 * instead of a blanket success.
 */
export function splitBatchOutcome(
    requested: readonly number[],
    applied: readonly (number | string)[] | undefined,
): BatchedResult<number> {
    const appliedSet = new Set((applied ?? []).map(Number));
    const result: BatchedResult<number> = { succeeded: [], failed: [] };
    for (const id of requested) {
        if (appliedSet.has(id)) result.succeeded.push(id);
        else result.failed.push({ item: id, error: new BatchItemSkippedError(id) });
    }
    return result;
}
