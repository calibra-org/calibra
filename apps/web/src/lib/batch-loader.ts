/**
 * A tiny request-scoped batcher (DataLoader-style): every `load(key)` made before the next macrotask
 * joins one dispatch, so independent loaders that each ask for one list (the home's rails, a
 * landing's tiles, a listing's price probes) cost one API round trip together instead of one each.
 * Identical keys share one result. Pure: the dispatcher and the scheduler are injected (tests drive
 * both), and nothing here knows about HTTP or React.
 */
export interface BatchLoader<Key, Value> {
    load(key: Key): Promise<Value>;
}

export interface BatchLoaderOptions<Key> {
    /** The most keys one dispatch carries; a bigger window is split into several dispatches. */
    maxBatchSize: number;
    /** Runs `flush` once the current window closes (default: the next macrotask). */
    schedule?: (flush: () => void) => void;
    /** Keys that must never share a dispatch with others (each goes alone, as a batch of one). */
    solo?: (key: Key) => boolean;
}

/**
 * `dispatch(keys)` resolves one value per key, in the same order (a shorter or longer answer
 * rejects every caller of that dispatch). A rejected dispatch rejects only its own callers.
 */
export function createBatchLoader<Key extends string, Value>(
    dispatch: (keys: Key[]) => Promise<Value[]>,
    options: BatchLoaderOptions<Key>,
): BatchLoader<Key, Value> {
    const schedule = options.schedule ?? ((flush: () => void) => void setTimeout(flush, 0));
    const results = new Map<Key, Promise<Value>>();
    let pending: { key: Key; resolve: (value: Value) => void; reject: (error: unknown) => void }[] = [];

    const run = (batch: typeof pending) => {
        dispatch(batch.map((entry) => entry.key)).then(
            (values) => {
                if (values.length !== batch.length) {
                    const error = new Error(`batch answered ${values.length} values for ${batch.length} keys`);
                    for (const entry of batch) entry.reject(error);
                    return;
                }
                batch.forEach((entry, index) => entry.resolve(values[index]!));
            },
            (error: unknown) => {
                for (const entry of batch) entry.reject(error);
            },
        );
    };

    const flush = () => {
        const window = pending;
        pending = [];
        const grouped = window.filter((entry) => !options.solo?.(entry.key));
        for (const entry of window) if (options.solo?.(entry.key)) run([entry]);
        for (let start = 0; start < grouped.length; start += options.maxBatchSize) {
            run(grouped.slice(start, start + options.maxBatchSize));
        }
    };

    return {
        load(key) {
            const known = results.get(key);
            if (known) return known;
            const promise = new Promise<Value>((resolve, reject) => {
                if (pending.length === 0) schedule(flush);
                pending.push({ key, resolve, reject });
            });
            results.set(key, promise);
            return promise;
        },
    };
}
