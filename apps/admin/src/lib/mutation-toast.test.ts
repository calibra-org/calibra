import { beforeEach, describe, expect, it, vi } from "vitest";

const add = vi.fn();
vi.mock("#/components/ui/toast", () => ({ toast: { add: (...args: unknown[]) => add(...args) } }));

const { runWithToast } = await import("./mutation-toast");
const { ProxyError } = await import("#/lib/queries/api-client");

const copy = { success: "Saved", error: "Couldn't save" };

beforeEach(() => {
    add.mockReset();
});

describe("runWithToast", () => {
    it("toasts the success title and returns the result", async () => {
        await expect(runWithToast(async () => 42, copy)).resolves.toBe(42);
        expect(add).toHaveBeenCalledTimes(1);
        expect(add.mock.calls[0][0]).toMatchObject({ title: "Saved", data: { tone: "success" } });
    });

    it("skips the success toast when no success copy is given", async () => {
        await runWithToast(async () => "ok", { error: "x" });
        expect(add).not.toHaveBeenCalled();
    });

    it("swallows a failure by default and toasts the translated error with the server message", async () => {
        const failure = new ProxyError("boom", 500, { errors: [{ message: "Database unavailable" }] });
        await expect(
            runWithToast(async () => {
                throw failure;
            }, copy),
        ).resolves.toBeUndefined();
        expect(add).toHaveBeenCalledTimes(1);
        expect(add.mock.calls[0][0]).toMatchObject({
            title: "Couldn't save",
            description: "Database unavailable",
            data: { tone: "error" },
        });
    });

    it("omits the description when the server sent nothing readable", async () => {
        await runWithToast(async () => {
            throw new Error("network down");
        }, copy);
        expect(add.mock.calls[0][0].description).toBeUndefined();
    });

    it("re-throws after toasting when rethrow is set", async () => {
        const failure = new ProxyError("boom", 500);
        await expect(
            runWithToast(
                async () => {
                    throw failure;
                },
                copy,
                { rethrow: true },
            ),
        ).rejects.toBe(failure);
        expect(add).toHaveBeenCalledTimes(1);
    });

    it("re-throws a passthrough status without toasting", async () => {
        const conflict = new ProxyError("conflict", 409);
        await expect(
            runWithToast(
                async () => {
                    throw conflict;
                },
                copy,
                { passthroughStatuses: [409] },
            ),
        ).rejects.toBe(conflict);
        expect(add).not.toHaveBeenCalled();
    });

    it("still toasts statuses outside the passthrough list", async () => {
        await runWithToast(
            async () => {
                throw new ProxyError("server", 500);
            },
            copy,
            { passthroughStatuses: [409] },
        );
        expect(add).toHaveBeenCalledTimes(1);
    });
});
