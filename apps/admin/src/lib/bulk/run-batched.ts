/** Outcome of a {@link runBatched} sweep: which inputs succeeded and which threw. */
export interface BatchedResult<T> {
    succeeded: T[];
    failed: { item: T; error: unknown }[];
}

export interface RunBatchedOptions {
    /** Max in-flight workers. Defaults to 3 — gentle on the API's admin-writes limiter. */
    concurrency?: number;
    /** Called after every settled item with the running `done` count and the `total`. */
    onProgress?: (done: number, total: number) => void;
}

/**
 * Runs `worker` over `items` with bounded concurrency and never rejects: each item's failure is
 * collected instead of aborting the sweep, so a bulk action can report "8 sent, 2 failed" rather
 * than stopping at the first error. Use for bulk actions that only have a per-row endpoint.
 */
export async function runBatched<T>(
    items: readonly T[],
    worker: (item: T) => Promise<unknown>,
    { concurrency = 3, onProgress }: RunBatchedOptions = {},
): Promise<BatchedResult<T>> {
    const result: BatchedResult<T> = { succeeded: [], failed: [] };
    let cursor = 0;
    let done = 0;
    const lanes = Math.max(1, Math.min(concurrency, items.length));

    const lane = async () => {
        while (cursor < items.length) {
            const item = items[cursor++] as T;
            try {
                await worker(item);
                result.succeeded.push(item);
            } catch (error) {
                result.failed.push({ item, error });
            }
            done++;
            onProgress?.(done, items.length);
        }
    };

    await Promise.all(Array.from({ length: lanes }, lane));
    return result;
}
