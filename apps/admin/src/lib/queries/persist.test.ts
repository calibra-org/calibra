import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import { describe, expect, it, vi } from "vitest";

import { skipUnchangedWrites, snapshotSignature } from "./persist";

function snapshot(queries: [hash: string, updatedAt: number][], buster = "v2"): PersistedClient {
    return {
        buster,
        timestamp: Date.now(),
        clientState: {
            mutations: [],
            queries: queries.map(([queryHash, dataUpdatedAt]) => ({
                queryHash,
                queryKey: [queryHash],
                state: { dataUpdatedAt, data: { n: dataUpdatedAt }, status: "success" },
            })),
        },
    } as unknown as PersistedClient;
}

function fakePersister(stored?: PersistedClient) {
    const inner = {
        persistClient: vi.fn<Persister["persistClient"]>(),
        restoreClient: vi.fn<Persister["restoreClient"]>(async () => stored),
        removeClient: vi.fn<Persister["removeClient"]>(),
    };
    return { inner, persister: skipUnchangedWrites(inner) };
}

describe("snapshotSignature", () => {
    it("ignores the write timestamp", () => {
        const a = snapshot([["dashboard-kpis", 1]]);
        const b = { ...snapshot([["dashboard-kpis", 1]]), timestamp: a.timestamp + 5000 };
        expect(snapshotSignature(a)).toBe(snapshotSignature(b));
    });

    it.each([
        ["a query refetched", snapshot([["dashboard-kpis", 2]])],
        [
            "a query was added",
            snapshot([
                ["dashboard-kpis", 1],
                ["dashboard-sales", 1],
            ]),
        ],
        ["a query was dropped", snapshot([])],
        ["the buster changed", snapshot([["dashboard-kpis", 1]], "v3")],
    ])("changes when %s", (_label, next) => {
        expect(snapshotSignature(next)).not.toBe(snapshotSignature(snapshot([["dashboard-kpis", 1]])));
    });
});

describe("skipUnchangedWrites", () => {
    it("writes the first snapshot and drops identical repeats", () => {
        const { inner, persister } = fakePersister();
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        expect(inner.persistClient).toHaveBeenCalledTimes(1);
    });

    it("writes again once the data changes", () => {
        const { inner, persister } = fakePersister();
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        persister.persistClient(snapshot([["dashboard-kpis", 2]]));
        expect(inner.persistClient).toHaveBeenCalledTimes(2);
    });

    it("treats the restored snapshot as already written", async () => {
        const { inner, persister } = fakePersister(snapshot([["dashboard-kpis", 7]]));
        await persister.restoreClient();
        persister.persistClient(snapshot([["dashboard-kpis", 7]]));
        expect(inner.persistClient).not.toHaveBeenCalled();
        persister.persistClient(snapshot([["dashboard-kpis", 8]]));
        expect(inner.persistClient).toHaveBeenCalledTimes(1);
    });

    it("writes after the stored snapshot was removed", async () => {
        const { inner, persister } = fakePersister();
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        await persister.removeClient();
        persister.persistClient(snapshot([["dashboard-kpis", 1]]));
        expect(inner.persistClient).toHaveBeenCalledTimes(2);
        expect(inner.removeClient).toHaveBeenCalledTimes(1);
    });
});
