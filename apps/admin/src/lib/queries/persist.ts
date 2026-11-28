import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";

/**
 * What a persisted snapshot holds, reduced to a comparable string: the buster plus every dehydrated
 * query's hash and `dataUpdatedAt`. Two snapshots with the same signature carry the same data, so
 * writing the second one again would only re-serialise and re-store identical bytes.
 */
export function snapshotSignature(client: PersistedClient): string {
    const queries = client.clientState.queries.map((query) => `${query.queryHash}@${query.state.dataUpdatedAt}`);
    return `${client.buster}|${queries.join("|")}`;
}

/**
 * Wraps a persister so a save whose snapshot matches the last one written (or restored) is dropped.
 *
 * The persist subscription saves on every query-cache event across the whole app, but only the
 * dashboard roots are persisted: without this, working on orders or products re-serialised and
 * re-wrote the unchanged dashboard snapshot (~140KB) to IndexedDB once per throttle window.
 */
export function skipUnchangedWrites(persister: Persister): Persister {
    let last: string | null = null;
    return {
        persistClient: (client) => {
            const signature = snapshotSignature(client);
            if (signature === last) return;
            last = signature;
            return persister.persistClient(client);
        },
        restoreClient: async () => {
            const client = await persister.restoreClient();
            last = client === undefined ? null : snapshotSignature(client);
            return client;
        },
        removeClient: () => {
            last = null;
            return persister.removeClient();
        },
    };
}
