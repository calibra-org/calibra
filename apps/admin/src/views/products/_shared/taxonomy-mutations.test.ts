import { beforeEach, describe, expect, it, vi } from "vitest";

const toastAdd = vi.fn();
vi.mock("#/components/ui/toast", () => ({ toast: { add: (...args: unknown[]) => toastAdd(...args) } }));

const { ProxyError } = await import("#/lib/queries/api-client");
const { deleteEach, notifyMutationError } = await import("./taxonomy-mutations");

describe("deleteEach", () => {
    it("deletes every id in order", async () => {
        const seen: number[] = [];
        await deleteEach([3, 1, 2], async (id) => {
            seen.push(id);
        });
        expect(seen).toEqual([3, 1, 2]);
    });

    it("treats a 404 as already deleted and keeps going", async () => {
        const seen: number[] = [];
        await deleteEach([1, 2, 3], async (id) => {
            seen.push(id);
            if (id === 2) throw new ProxyError("gone", 404);
        });
        expect(seen).toEqual([1, 2, 3]);
    });

    it("stops at the first non-404 failure and rethrows it", async () => {
        const seen: number[] = [];
        const failure = new ProxyError("conflict", 409);
        await expect(
            deleteEach([1, 2, 3], async (id) => {
                seen.push(id);
                if (id === 2) throw failure;
            }),
        ).rejects.toBe(failure);
        expect(seen).toEqual([1, 2]);
    });

    it("rethrows network errors that carry no status", async () => {
        const failure = new TypeError("Failed to fetch");
        await expect(deleteEach([1], () => Promise.reject(failure))).rejects.toBe(failure);
    });
});

describe("notifyMutationError", () => {
    beforeEach(() => toastAdd.mockClear());

    it("shows the server message when the body carries one", () => {
        notifyMutationError(new ProxyError("x", 422, { errors: [{ message: "Brand is in use" }] }), "Delete failed");
        expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Brand is in use", data: { tone: "error" } }));
    });

    it("falls back to the translated copy when the body is unreadable", () => {
        notifyMutationError(new ProxyError("x", 500, "<html>"), "Delete failed");
        expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Delete failed" }));
    });

    it("falls back for non-proxy errors", () => {
        notifyMutationError(new TypeError("Failed to fetch"), "Save failed");
        expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Save failed" }));
    });
});
